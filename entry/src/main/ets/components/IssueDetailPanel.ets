import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import {
  ISSUE_COMMENT_MAX_BODY,
  ISSUE_CREATE_MAX_BODY,
  ISSUE_CREATE_MAX_TITLE,
  ISSUE_REACTION_CONTENTS,
  isGitHostIssueTracker,
  isIssueAuthorizationError,
  isIssueUnavailableError,
  IssueActor,
  issueAgentPrompt,
  IssueAgentTaskOption,
  issueAgentTaskOptions,
  IssueAssigneeCandidate,
  issueAssigneesAfterPicks,
  IssueCandidates,
  IssueComment,
  IssueCommentAudience,
  IssueDetail,
  issueErrorMessage,
  IssueEvent,
  IssueEventReference,
  issueEventSentence,
  IssueLabel,
  IssueLabelCandidate,
  issueLabelsAfterPicks,
  IssueLinkedPullRequest,
  IssueLinkedThread,
  IssueListEntry,
  IssueReaction,
  issueReactionEmoji,
  IssueRef,
  issueSafeWebUrl,
  IssueScopeRef,
  issueSessionIdentityKey,
  issueSessionPrincipalKey,
  IssueState,
  IssueStatusPresentation,
  issueStatusPresentation,
  IssueUpdatePatch,
  IssueWriteAccess,
  issueWriteAccess,
  mergeIssueComments,
  ThreadIssueKey
} from '../protocol/Issues';
import { relativeTime } from '../protocol/Projects';
import {
  allWorkflowRunNodes,
  groupWorkflowRuns,
  isWorkflowAuthorizationError,
  parseWorkflowRunsAbout,
  readWorkflowQuestion,
  WorkflowRunNode,
  workflowRunsAboutPayload,
  workflowRunState,
  WorkflowRunTone
} from '../protocol/Workflows';
import { T3Client } from '../services/T3Client';
import { MarkdownView } from './MarkdownView';
import { WorkflowChip } from './WorkflowsPanel';
import { AppButton } from './ui/AppButton';
import { GroupCard } from './ui/GroupCard';
import { IconButton } from './ui/IconButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { TopBar } from './ui/TopBar';

interface IssueEditDraft {
  title: string;
  body: string;
}

interface IssueTimelineItem {
  kind: 'comment' | 'event';
  key: string;
  createdAt: string;
  timestampMs: number;
  orderIndex: number;
  comment?: IssueComment;
  event?: IssueEvent;
}

interface IssueLabelPickRow {
  name: string;
  color: string | null;
  description: string | null;
  selected: boolean;
}

interface IssueAssigneePickRow {
  id: string;
  login: string;
  name: string | null;
  selected: boolean;
}

interface IssueReactionBadge {
  content: string;
  emoji: string;
  count: number;
  viewerHasReacted: boolean;
}

interface IssueReactionChoice {
  content: string;
  emoji: string;
  reacted: boolean;
}

const MAX_RETAINED_DRAFTS: number = 64;
const retainedCommentDrafts: Map<string, string> = new Map();
const retainedCommentAudienceDrafts: Map<string, IssueCommentAudience> = new Map();
const retainedEditDrafts: Map<string, IssueEditDraft> = new Map();

function putBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > MAX_RETAINED_DRAFTS) {
    const oldest = map.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

function emptyWriteAccess(): IssueWriteAccess {
  return {
    blocked: '',
    comment: false,
    edit: false,
    labels: false,
    assignees: false,
    react: false,
    states: []
  };
}

function safeLabelHexColor(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned;
  }
  return '';
}

function actorDisplayName(actor: IssueActor | null | undefined, fallback: string): string {
  if (actor === null || actor === undefined) return fallback;
  if (actor.name !== null && actor.name.trim().length > 0 && actor.name.trim() !== actor.login) {
    return actor.name.trim() + ' (@' + actor.login + ')';
  }
  return actor.login || fallback;
}

function linkedPrBadgeText(pr: IssueLinkedPullRequest): string {
  const stateLower = pr.state.toLowerCase();
  if (stateLower === 'merged') return '已合并';
  if (stateLower === 'closed') return '已关闭';
  if (pr.isDraft) return '草稿';
  return '开放';
}

function linkedPrBadgeTone(pr: IssueLinkedPullRequest): BadgeTone {
  const stateLower = pr.state.toLowerCase();
  if (stateLower === 'merged') return 'info';
  if (stateLower === 'closed') return 'neutral';
  if (pr.isDraft) return 'neutral';
  return 'success';
}

function workflowRunBadgeTone(tone: WorkflowRunTone): BadgeTone {
  if (tone === 'input') return 'warning';
  if (tone === 'failed') return 'danger';
  if (tone === 'working') return 'info';
  if (tone === 'done') return 'success';
  return 'neutral';
}

function safeJsonKey(parts: Object[], fallbackIndex: number): string {
  try {
    return JSON.stringify(parts);
  } catch (_) {
    return String(fallbackIndex);
  }
}

function reactionSummarySignature(reactions: IssueReaction[] | undefined): Object[] {
  if (reactions === undefined) return [];
  const out: Object[] = [];
  for (let i = 0; i < reactions.length; i += 1) {
    const r = reactions[i];
    out.push([r.content, r.count, r.viewerHasReacted ? 1 : 0]);
  }
  return out;
}

function earliestCommentId(comments: IssueComment[]): string {
  if (comments.length === 0) return '';
  let earliest = comments[0];
  const firstParsed = Date.parse(earliest.createdAt);
  let earliestMs = Number.isFinite(firstParsed) ? firstParsed : Number.MAX_SAFE_INTEGER;
  for (let i = 1; i < comments.length; i += 1) {
    const candidate = comments[i];
    const parsed = Date.parse(candidate.createdAt);
    if (Number.isFinite(parsed) && parsed < earliestMs) {
      earliest = candidate;
      earliestMs = parsed;
    }
  }
  return earliest.id;
}

export class IssueDetailPanelController {
  handleBack: () => boolean = () => false;
}

export interface IssueSummaryProvenance {
  client: T3Client;
  generation: number;
  environmentId: string;
  sessionRef: Object | undefined;
  sessionSig: string;
  sessionPrincipal: string;
}

@Component
export struct IssueDetailPanel {
  connection: T3Client | undefined = undefined;
  controller: IssueDetailPanelController | undefined = undefined;
  @StorageLink('t3Foreground') @Watch('foregroundChanged') foreground: boolean = true;
  @Prop @Watch('targetChanged') localId: string = '';
  @Prop @Watch('targetChanged') environmentId: string = '';
  @Prop environmentLabel: string = '';
  @Prop @Watch('targetChanged') projectId: string = '';
  @Prop @Watch('targetChanged') tracker: string = '';
  @Prop @Watch('targetChanged') host: string = '';
  @Prop @Watch('targetChanged') scope: string = '';
  @Prop @Watch('targetChanged') issueKey: string = '';
  initialSummary: IssueListEntry | undefined = undefined;
  initialSummaryOwner: IssueSummaryProvenance | undefined = undefined;
  @Prop @Watch('onRefreshTick') refreshTick: number = 0;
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
  onOpenIssueRef: (
    localId: string,
    environmentId: string,
    projectId: string,
    tracker: string,
    scope: string,
    key: string,
    host: string,
    url: string
  ) => void = () => {};
  onRefreshList: (localId: string) => void = () => {};
  onAccessDeniedOrDisabled: (
    localId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object
  ) => void = () => {};

  @State detail: IssueDetail | undefined = undefined;
  @State summary: IssueListEntry | undefined = undefined;
  @State loading: boolean = false;
  @State error: string = '';
  @State accessRevoked: boolean = false;
  @State accessRevokedReason: string = '';
  @State mutationError: string = '';
  @State mutationNotice: string = '';
  @State olderCommentsLoading: boolean = false;
  @State olderCommentsError: string = '';
  @State comments: IssueComment[] = [];
  @State commentsCursor: string | null = null;
  @State timelineItems: IssueTimelineItem[] = [];
  @State activeAccess: IssueWriteAccess = emptyWriteAccess();
  @State activeStatus: IssueStatusPresentation = { label: 'Open', tone: 'success', closedNotPlanned: false };
  @State agentOptions: IssueAgentTaskOption[] = [];
  @State linkedThreads: IssueLinkedThread[] = [];
  @State aboutWorkflowRuns: WorkflowRunNode[] = [];
  @State displayTitleText: string = '';
  @State displayKeyText: string = '';
  @State displayAuthorText: string = '';
  @State displayTimeText: string = '';
  @State topBarSubtitle: string = '';
  @State safeWebUrl: string = '';
  @State isOffline: boolean = false;
  @State environmentMismatch: boolean = false;
  @State issuesUnsupported: boolean = false;
  @State canReadIssues: boolean = false;
  @State permissionDenied: boolean = false;
  @State permissionPending: boolean = false;
  @State showCommentComposer: boolean = false;
  @State showLinkedThreadsCard: boolean = false;
  @State showWorkflowRunsCard: boolean = false;
  @State activeLabels: IssueLabel[] = [];
  @State activeAssignees: IssueActor[] = [];
  @State activeLinkedPrs: IssueLinkedPullRequest[] = [];
  @State issueReactionItems: IssueReactionBadge[] = [];
  @State issueReactionChoices: IssueReactionChoice[] = [];
  @State hasIssueReactionsSection: boolean = false;

  @State stateSubmitting: boolean = false;
  @State editingOpen: boolean = false;
  @State editTitle: string = '';
  @State editBody: string = '';
  @State editSubmitting: boolean = false;
  @State editError: string = '';

  @State pickerMode: '' | 'labels' | 'assignees' = '';
  @State pickerQuery: string = '';
  @State pickerLoading: boolean = false;
  @State pickerError: string = '';
  @State pickerSubmitting: boolean = false;
  @State pickerTruncated: boolean = false;
  @State pickerAssigneeServerSearch: boolean = false;
  @State labelCandidateRows: IssueLabelPickRow[] = [];
  @State assigneeCandidateRows: IssueAssigneePickRow[] = [];

  @State reactBusyKey: string = '';
  @State addReactionOpenTarget: string = '';

  @State commentBody: string = '';
  @State commentAudience: IssueCommentAudience = 'internal';
  @State commentSubmitting: boolean = false;

  @State nowMs: number = Date.now();
  @State nowMinute: number = Math.floor(Date.now() / 60000);

  private alive: boolean = false;
  private boundBackHandler: (() => boolean) | undefined = undefined;
  private lastTargetKey: string = '';
  private lastClientGen: number = -1;
  private lastLoadClient: T3Client | undefined = undefined;
  private lastLoadEnvId: string = '';
  private lastLoadSessionRef: Object | undefined = undefined;
  private lastLoadSessionSig: string = '';
  private detailOwnerClient: T3Client | undefined = undefined;
  private detailOwnerGen: number = -1;
  private detailOwnerEnvId: string = '';
  private detailOwnerTargetKey: string = '';
  private detailOwnerSessionRef: Object | undefined = undefined;
  private detailOwnerSessionSig: string = '';
  private summaryOwnerClient: T3Client | undefined = undefined;
  private summaryOwnerGen: number = -1;
  private summaryOwnerEnvId: string = '';
  private summaryOwnerTargetKey: string = '';
  private summaryOwnerSessionRef: Object | undefined = undefined;
  private summaryOwnerSessionSig: string = '';
  private loadedOlderComments: IssueComment[] = [];
  private olderCommentsAnchorId: string = '';
  private activeDraftClient: T3Client | undefined = undefined;
  private activeDraftGen: number = -1;
  private activeDraftEnvId: string = '';
  private activeDraftSessionRef: Object | undefined = undefined;
  private activeDraftPrincipalKey: string = '';
  private activeDraftSessionSig: string = '';
  private localEditDraft: IssueEditDraft | undefined = undefined;
  private loadSeq: number = 0;
  private olderCommentsSeq: number = 0;
  private linkedThreadsSeq: number = 0;
  private linkedThreadsOwnerClient: T3Client | undefined = undefined;
  private linkedThreadsOwnerGen: number = -1;
  private linkedThreadsOwnerEnvId: string = '';
  private linkedThreadsOwnerTargetKey: string = '';
  private linkedThreadsOwnerSessionRef: Object | undefined = undefined;
  private linkedThreadsOwnerSessionSig: string = '';
  private aboutWorkflowSeq: number = 0;
  private aboutWorkflowLoadedKey: string = '';
  private aboutWorkflowOwnerSessionRef: Object | undefined = undefined;
  private candidatesSeq: number = 0;
  private candidateSearchTimer: number = -1;
  private clockTimer: number = -1;
  private unsubscribeLinkedThreads: (() => void) | undefined = undefined;
  private subscribedLinkedClient: T3Client | undefined = undefined;
  private subscribedLinkedGen: number = -1;
  private subscribedLinkedEnvId: string = '';
  private subscribedLinkedSessionRef: Object | undefined = undefined;
  private subscribedLinkedSessionSig: string = '';

  private loadedLabelCandidates: IssueLabelCandidate[] = [];
  private loadedAssigneeCandidates: IssueAssigneeCandidate[] = [];
  private knownAssigneeCandidates: Map<string, IssueAssigneeCandidate> = new Map();
  private selectedLabelSet: Set<string> = new Set();
  private selectedAssigneeSet: Set<string> = new Set();

  aboutToAppear(): void {
    this.alive = true;
    if (this.controller !== undefined) {
      const handler = (): boolean => this.handleSystemBack();
      this.boundBackHandler = handler;
      this.controller.handleBack = handler;
    }
    this.nowMs = Date.now();
    this.nowMinute = Math.floor(this.nowMs / 60000);
    this.lastTargetKey = this.issueTargetKey();
    this.applyInitialSummaryIfMatching();
    this.recordActiveDraftOwner(this.connection);
    this.restoreDraftsForCurrentTarget(this.connection);
    this.syncViewState();
    this.clockTimer = setInterval(() => {
      if (!this.alive) return;
      this.nowMs = Date.now();
      this.nowMinute = Math.floor(this.nowMs / 60000);
      this.syncViewState();
    }, 60000) as number;
    void this.loadDetail(false);
    this.syncLinkedThreadSubscription();
  }

  aboutToDisappear(): void {
    this.alive = false;
    if (this.controller !== undefined && this.controller.handleBack === this.boundBackHandler) {
      this.controller.handleBack = () => false;
    }
    this.boundBackHandler = undefined;
    this.loadSeq += 1;
    this.olderCommentsSeq += 1;
    this.linkedThreadsSeq += 1;
    this.aboutWorkflowSeq += 1;
    this.candidatesSeq += 1;
    this.clearCandidateSearchTimer();
    this.teardownLinkedThreadSubscription();
    this.localEditDraft = undefined;
    if (this.clockTimer !== -1) {
      clearInterval(this.clockTimer);
      this.clockTimer = -1;
    }
  }

  private handleSystemBack(): boolean {
    if (!this.alive) return false;
    if (this.pickerMode !== '') {
      this.closePicker();
      return true;
    }
    if (this.editingOpen) {
      this.editingOpen = false;
      this.editError = '';
      return true;
    }
    return false;
  }

  private foregroundChanged(): void {
    if (!this.alive) return;
    if (!this.foreground) {
      this.teardownLinkedThreadSubscription();
      return;
    }
    this.nowMs = Date.now();
    this.nowMinute = Math.floor(this.nowMs / 60000);
    this.syncViewState();
    this.syncLinkedThreadSubscription();
    if (this.canReadIssues && !this.accessRevoked) {
      void this.loadLinkedThreads();
    }
  }

  private liveEnvironmentId(client: T3Client | undefined): string {
    if (client === undefined) return '';
    return client.currentEnvironmentId().trim();
  }

  private hasExpectedEnvironmentMatch(client: T3Client | undefined): boolean {
    if (client === undefined || client.ready !== true) return false;
    const expectedEnv = this.environmentId.trim();
    const liveEnv = this.liveEnvironmentId(client);
    return expectedEnv.length > 0 && liveEnv.length > 0 && liveEnv === expectedEnv;
  }

  private canReadCurrentConnection(client: T3Client | undefined): boolean {
    return (
      client !== undefined &&
      client.ready === true &&
      this.hasExpectedEnvironmentMatch(client) &&
      client.supportsIssues() === true &&
      client.canScope('orchestration:read') === true
    );
  }

  private canWriteCurrentConnection(client: T3Client | undefined): boolean {
    return this.canReadCurrentConnection(client) && client!.canScope('source-control:write') === true;
  }

  private sessionSignature(client: T3Client | undefined): string {
    if (client === undefined || client.sessionAccess === undefined) return '';
    const identityKey = issueSessionIdentityKey(client.sessionAccess);
    if (identityKey.length === 0) return '';
    const readPerm = client.canScope('orchestration:read');
    const writePerm = client.canScope('source-control:write');
    const readFlag = readPerm === true ? '1' : (readPerm === false ? '0' : 'u');
    const writeFlag = writePerm === true ? '1' : (writePerm === false ? '0' : 'u');
    return safeJsonKey([identityKey, readFlag, writeFlag], 0);
  }

  private sameSessionAccess(
    capturedRef: Object | undefined,
    capturedSig: string,
    liveRef: Object | undefined,
    liveSig: string
  ): boolean {
    if (capturedSig !== liveSig) {
      return false;
    }
    if (capturedRef === liveRef) {
      return true;
    }
    if (capturedRef === undefined || liveRef === undefined) {
      return false;
    }
    const capturedPrincipal = issueSessionPrincipalKey(capturedRef);
    if (capturedPrincipal.length === 0) {
      return false;
    }
    return (
      capturedPrincipal === issueSessionPrincipalKey(liveRef) &&
      issueSessionIdentityKey(capturedRef) === issueSessionIdentityKey(liveRef)
    );
  }

  private resetDetailOwner(): void {
    this.detailOwnerClient = undefined;
    this.detailOwnerGen = -1;
    this.detailOwnerEnvId = '';
    this.detailOwnerTargetKey = '';
    this.detailOwnerSessionRef = undefined;
    this.detailOwnerSessionSig = '';
  }

  private resetSummaryOwner(): void {
    this.summaryOwnerClient = undefined;
    this.summaryOwnerGen = -1;
    this.summaryOwnerEnvId = '';
    this.summaryOwnerTargetKey = '';
    this.summaryOwnerSessionRef = undefined;
    this.summaryOwnerSessionSig = '';
  }

  private detailOwnerMatches(
    client: T3Client | undefined,
    clientGen: number,
    liveEnvId: string,
    targetKey: string,
    sessionRef: Object | undefined,
    sessionSig: string
  ): boolean {
    return (
      client !== undefined &&
      sessionRef !== undefined &&
      sessionSig.length > 0 &&
      this.detailOwnerClient === client &&
      this.detailOwnerGen === clientGen &&
      this.detailOwnerEnvId === liveEnvId &&
      this.detailOwnerTargetKey === targetKey &&
      this.sameSessionAccess(this.detailOwnerSessionRef, this.detailOwnerSessionSig, sessionRef, sessionSig)
    );
  }

  private detailOwnerMatchesLive(client: T3Client | undefined): boolean {
    if (client === undefined) return false;
    return this.detailOwnerMatches(
      client,
      client.generationValue(),
      this.liveEnvironmentId(client),
      this.issueTargetKey(),
      client.sessionAccess,
      this.sessionSignature(client)
    );
  }

  private summaryOwnerMatches(
    client: T3Client | undefined,
    clientGen: number,
    liveEnvId: string,
    targetKey: string,
    sessionRef: Object | undefined,
    sessionSig: string
  ): boolean {
    return (
      client !== undefined &&
      sessionRef !== undefined &&
      sessionSig.length > 0 &&
      this.summaryOwnerClient === client &&
      this.summaryOwnerGen === clientGen &&
      this.summaryOwnerEnvId === liveEnvId &&
      this.summaryOwnerTargetKey === targetKey &&
      this.sameSessionAccess(this.summaryOwnerSessionRef, this.summaryOwnerSessionSig, sessionRef, sessionSig)
    );
  }

  private summaryOwnerMatchesLive(client: T3Client | undefined): boolean {
    if (client === undefined) return false;
    return this.summaryOwnerMatches(
      client,
      client.generationValue(),
      this.liveEnvironmentId(client),
      this.issueTargetKey(),
      client.sessionAccess,
      this.sessionSignature(client)
    );
  }

  private resetLinkedThreadsOwner(): void {
    this.linkedThreadsOwnerClient = undefined;
    this.linkedThreadsOwnerGen = -1;
    this.linkedThreadsOwnerEnvId = '';
    this.linkedThreadsOwnerTargetKey = '';
    this.linkedThreadsOwnerSessionRef = undefined;
    this.linkedThreadsOwnerSessionSig = '';
  }

  private linkedThreadsOwnerMatchesLive(client: T3Client | undefined): boolean {
    if (client === undefined) return false;
    const liveSessionRef = client.sessionAccess;
    const liveSessionSig = this.sessionSignature(client);
    return (
      liveSessionRef !== undefined &&
      liveSessionSig.length > 0 &&
      this.linkedThreadsOwnerClient === client &&
      this.linkedThreadsOwnerGen === client.generationValue() &&
      this.linkedThreadsOwnerEnvId === this.liveEnvironmentId(client) &&
      this.linkedThreadsOwnerTargetKey === this.issueTargetKey() &&
      this.sameSessionAccess(
        this.linkedThreadsOwnerSessionRef,
        this.linkedThreadsOwnerSessionSig,
        liveSessionRef,
        liveSessionSig
      )
    );
  }

  private isRenderedContentAuthorized(): boolean {
    const client = this.connection;
    if (!this.canReadCurrentConnection(client)) {
      return false;
    }
    if (this.detail !== undefined) {
      return this.detailOwnerMatchesLive(client);
    }
    if (this.summary !== undefined) {
      return this.summaryOwnerMatchesLive(client);
    }
    return false;
  }

  private clearCandidateSearchTimer(): void {
    if (this.candidateSearchTimer !== -1) {
      clearTimeout(this.candidateSearchTimer);
      this.candidateSearchTimer = -1;
    }
  }

  private clearPickerState(): void {
    this.candidatesSeq += 1;
    this.clearCandidateSearchTimer();
    this.pickerMode = '';
    this.pickerQuery = '';
    this.pickerLoading = false;
    this.pickerError = '';
    this.pickerSubmitting = false;
    this.pickerTruncated = false;
    this.pickerAssigneeServerSearch = false;
    this.loadedLabelCandidates = [];
    this.loadedAssigneeCandidates = [];
    this.knownAssigneeCandidates.clear();
    this.selectedLabelSet.clear();
    this.selectedAssigneeSet.clear();
    this.labelCandidateRows = [];
    this.assigneeCandidateRows = [];
  }

  private teardownLinkedThreadSubscription(): void {
    const unsub = this.unsubscribeLinkedThreads;
    this.unsubscribeLinkedThreads = undefined;
    this.subscribedLinkedClient = undefined;
    this.subscribedLinkedGen = -1;
    this.subscribedLinkedEnvId = '';
    this.subscribedLinkedSessionRef = undefined;
    this.subscribedLinkedSessionSig = '';
    if (unsub !== undefined) {
      try {
        unsub();
      } catch (_) {}
    }
  }

  private issueTargetKey(): string {
    return JSON.stringify([
      this.localId,
      this.environmentId,
      this.projectId,
      this.tracker.trim().toLowerCase(),
      this.host.trim().toLowerCase(),
      this.scope.trim().toLowerCase(),
      this.issueKey.trim().toLowerCase()
    ]);
  }

  private issueDraftKeyFor(client: T3Client | undefined): string {
    const principal = issueSessionPrincipalKey(client?.sessionAccess);
    if (principal.length === 0) return '';
    return principal + '\u0000' + this.issueTargetKey();
  }

  private issueDraftKey(): string {
    return this.issueDraftKeyFor(this.connection);
  }

  private recordActiveDraftOwner(client: T3Client | undefined): void {
    const nextSessionRef = client?.sessionAccess;
    this.activeDraftClient = client;
    this.activeDraftGen = client !== undefined ? client.generationValue() : -1;
    this.activeDraftEnvId = this.liveEnvironmentId(client);
    this.activeDraftSessionRef = nextSessionRef;
    this.activeDraftPrincipalKey = issueSessionPrincipalKey(nextSessionRef);
    this.activeDraftSessionSig = this.sessionSignature(client);
  }

  private doesDraftOwnerMatchLive(client: T3Client | undefined): boolean {
    if (
      client === undefined ||
      client !== this.activeDraftClient ||
      client.generationValue() !== this.activeDraftGen
    ) {
      return false;
    }
    const liveEnvId = this.liveEnvironmentId(client);
    if (liveEnvId.length === 0 || liveEnvId !== this.activeDraftEnvId) {
      return false;
    }
    const liveSessionRef = client.sessionAccess;
    const liveSessionSig = this.sessionSignature(client);
    const livePrincipal = issueSessionPrincipalKey(liveSessionRef);
    return (
      liveSessionRef !== undefined &&
      this.activeDraftSessionSig.length > 0 &&
      liveSessionSig === this.activeDraftSessionSig &&
      livePrincipal === this.activeDraftPrincipalKey &&
      this.sameSessionAccess(
        this.activeDraftSessionRef,
        this.activeDraftSessionSig,
        liveSessionRef,
        liveSessionSig
      )
    );
  }

  private syncDraftIdentity(client: T3Client | undefined): void {
    const nextGen = client !== undefined ? client.generationValue() : -1;
    const nextEnvId = this.liveEnvironmentId(client);
    const nextSessionRef = client?.sessionAccess;
    const nextPrincipal = issueSessionPrincipalKey(nextSessionRef);
    const nextSessionSig = this.sessionSignature(client);

    const sameVerifiedPrincipal =
      nextPrincipal.length > 0 &&
      nextPrincipal === this.activeDraftPrincipalKey &&
      nextEnvId.length > 0 &&
      nextEnvId === this.activeDraftEnvId &&
      nextSessionSig.length > 0 &&
      nextSessionSig === this.activeDraftSessionSig;

    if (sameVerifiedPrincipal) {
      if (client !== this.activeDraftClient || nextGen !== this.activeDraftGen) {
        this.localEditDraft = undefined;
      }
      this.activeDraftClient = client;
      this.activeDraftGen = nextGen;
      this.activeDraftEnvId = nextEnvId;
      this.activeDraftSessionRef = nextSessionRef;
      this.activeDraftPrincipalKey = nextPrincipal;
      this.activeDraftSessionSig = nextSessionSig;
      return;
    }

    const changed =
      client !== this.activeDraftClient ||
      nextGen !== this.activeDraftGen ||
      nextEnvId !== this.activeDraftEnvId ||
      nextSessionRef !== this.activeDraftSessionRef ||
      nextPrincipal !== this.activeDraftPrincipalKey ||
      nextSessionSig !== this.activeDraftSessionSig;

    if (!changed) {
      return;
    }

    this.activeDraftClient = client;
    this.activeDraftGen = nextGen;
    this.activeDraftEnvId = nextEnvId;
    this.activeDraftSessionRef = nextSessionRef;
    this.activeDraftPrincipalKey = nextPrincipal;
    this.activeDraftSessionSig = nextSessionSig;

    this.commentBody = '';
    this.commentAudience = 'internal';
    this.editingOpen = false;
    this.editTitle = '';
    this.editBody = '';
    this.editError = '';
    this.localEditDraft = undefined;

    if (this.canReadCurrentConnection(client) && this.issueDraftKeyFor(client).length > 0) {
      this.restoreDraftsForCurrentTarget(client);
    }
  }

  private currentRef(): IssueRef | undefined {
    if (!this.projectId || !this.tracker || !this.scope || !this.issueKey) return undefined;
    const effectiveHost = (this.detail?.host || this.host || this.summary?.host || '').trim();
    const ref: IssueRef = {
      projectId: this.projectId,
      tracker: this.tracker,
      scope: this.scope,
      key: this.issueKey
    };
    if (effectiveHost.length > 0) {
      ref.host = effectiveHost;
    }
    return ref;
  }

  private currentScopeRef(): IssueScopeRef | undefined {
    const ref = this.currentRef();
    if (ref === undefined) return undefined;
    const scopeRef: IssueScopeRef = {
      projectId: ref.projectId,
      tracker: ref.tracker,
      scope: ref.scope
    };
    if (ref.host !== undefined) {
      scopeRef.host = ref.host;
    }
    return scopeRef;
  }

  private applyInitialSummaryIfMatching(): void {
    const client = this.connection;
    const canReadNow = this.canReadCurrentConnection(client);
    const candidate = this.initialSummary;
    const expectedHost = this.host.trim().toLowerCase();
    const candidateHost = candidate !== undefined ? (candidate.host || '').trim().toLowerCase() : '';
    const hostMatches =
      expectedHost.length === 0
        ? candidateHost.length === 0
        : candidateHost === expectedHost;
    const expectedEnv = this.environmentId.trim();
    const candidateEnv =
      candidate !== undefined && typeof candidate.environmentId === 'string'
        ? candidate.environmentId.trim()
        : '';
    const envMatches = candidateEnv.length === 0 || candidateEnv === expectedEnv;
    const provenance = this.initialSummaryOwner;
    let provenanceMatches = true;
    if (provenance !== undefined) {
      if (!canReadNow || client === undefined) {
        provenanceMatches = false;
      } else {
        const liveEnvId = this.liveEnvironmentId(client);
        const liveIdentitySig = issueSessionIdentityKey(client.sessionAccess);
        const livePrincipal = issueSessionPrincipalKey(client.sessionAccess);
        provenanceMatches =
          provenance.client === client &&
          provenance.generation === client.generationValue() &&
          provenance.environmentId.length > 0 &&
          provenance.environmentId === liveEnvId &&
          provenance.sessionSig.length > 0 &&
          liveIdentitySig === provenance.sessionSig &&
          provenance.sessionPrincipal === livePrincipal &&
          (livePrincipal.length > 0 || provenance.sessionRef === client.sessionAccess);
      }
    }
    const normalizedTracker = this.tracker.trim().toLowerCase();
    const normalizedScope = this.scope.trim().toLowerCase();
    const normalizedKey = this.issueKey.trim().toLowerCase();
    const candidateTracker = candidate !== undefined ? candidate.tracker.trim().toLowerCase() : '';
    const candidateScope = candidate !== undefined ? candidate.scope.trim().toLowerCase() : '';
    const candidateKey = candidate !== undefined ? candidate.key.trim().toLowerCase() : '';
    if (
      canReadNow &&
      provenanceMatches &&
      candidate !== undefined &&
      candidate.projectId === this.projectId &&
      candidateTracker === normalizedTracker &&
      candidateScope === normalizedScope &&
      candidateKey === normalizedKey &&
      hostMatches &&
      envMatches
    ) {
      this.summary = candidate;
      this.summaryOwnerClient = client;
      this.summaryOwnerGen = client!.generationValue();
      this.summaryOwnerEnvId = this.liveEnvironmentId(client);
      this.summaryOwnerTargetKey = this.issueTargetKey();
      this.summaryOwnerSessionRef = client!.sessionAccess;
      this.summaryOwnerSessionSig = this.sessionSignature(client);
    } else {
      this.summary = undefined;
      this.resetSummaryOwner();
    }
  }

  private restoreDraftsForCurrentTarget(client?: T3Client): void {
    const effectiveClient = client !== undefined ? client : this.connection;
    const key = this.issueDraftKeyFor(effectiveClient);
    if (!this.canReadCurrentConnection(effectiveClient) || key.length === 0) {
      this.commentBody = '';
      this.commentAudience = 'internal';
      this.editTitle = '';
      this.editBody = '';
      return;
    }
    const savedBody = retainedCommentDrafts.get(key) ?? '';
    if (savedBody.trim().length > 0) {
      this.commentBody = savedBody;
      this.commentAudience = retainedCommentAudienceDrafts.get(key) ?? 'internal';
    } else {
      this.commentBody = '';
      this.commentAudience = 'internal';
      retainedCommentDrafts.delete(key);
      retainedCommentAudienceDrafts.delete(key);
    }
    const editDraft = retainedEditDrafts.get(key);
    if (editDraft !== undefined) {
      this.editTitle = editDraft.title;
      this.editBody = editDraft.body;
    } else {
      const canRead = this.canReadCurrentConnection(effectiveClient);
      const liveGen = effectiveClient !== undefined ? effectiveClient.generationValue() : -1;
      const liveEnvId = this.liveEnvironmentId(effectiveClient);
      const targetKey = this.issueTargetKey();
      const liveSessionRef = effectiveClient?.sessionAccess;
      const sessionSig = this.sessionSignature(effectiveClient);
      const detailMatches =
        canRead &&
        this.detail !== undefined &&
        this.detailOwnerMatches(effectiveClient, liveGen, liveEnvId, targetKey, liveSessionRef, sessionSig);
      const summaryMatches =
        canRead &&
        this.summary !== undefined &&
        this.summaryOwnerMatches(effectiveClient, liveGen, liveEnvId, targetKey, liveSessionRef, sessionSig);
      this.editTitle = detailMatches ? this.detail!.title : (summaryMatches ? this.summary!.title : '');
      this.editBody = detailMatches ? this.detail!.body : '';
    }
  }

  private persistCommentDraft(value: string): void {
    const client = this.connection;
    if (!this.doesDraftOwnerMatchLive(client)) {
      this.syncDraftIdentity(client);
      this.syncViewState();
      return;
    }
    const key = this.issueDraftKeyFor(client);
    if (value.trim().length === 0) {
      if (key.length > 0) {
        retainedCommentDrafts.delete(key);
        retainedCommentAudienceDrafts.delete(key);
      }
      this.commentAudience = 'internal';
      return;
    }
    if (key.length === 0) return;
    putBounded(retainedCommentDrafts, key, value);
    if (this.commentAudience === 'public') {
      putBounded(retainedCommentAudienceDrafts, key, 'public');
    } else {
      retainedCommentAudienceDrafts.delete(key);
    }
  }

  private setCommentAudience(audience: IssueCommentAudience): void {
    const client = this.connection;
    if (!this.doesDraftOwnerMatchLive(client)) {
      this.syncDraftIdentity(client);
      this.syncViewState();
      return;
    }
    this.commentAudience = audience;
    this.persistCommentAudience(audience);
  }

  private persistCommentAudience(audience: IssueCommentAudience): void {
    const client = this.connection;
    if (!this.doesDraftOwnerMatchLive(client)) {
      this.syncDraftIdentity(client);
      this.syncViewState();
      return;
    }
    const key = this.issueDraftKeyFor(client);
    if (key.length === 0) return;
    if (audience === 'public' && this.commentBody.trim().length > 0) {
      putBounded(retainedCommentAudienceDrafts, key, 'public');
    } else {
      retainedCommentAudienceDrafts.delete(key);
    }
  }

  private persistEditDraft(title: string, body: string): void {
    const client = this.connection;
    if (!this.doesDraftOwnerMatchLive(client)) {
      this.syncDraftIdentity(client);
      this.syncViewState();
      return;
    }
    const key = this.issueDraftKeyFor(client);
    if (this.detail !== undefined && title === this.detail.title && body === this.detail.body) {
      this.localEditDraft = undefined;
      if (key.length > 0) {
        retainedEditDrafts.delete(key);
      }
      return;
    }
    const draft: IssueEditDraft = { title, body };
    this.localEditDraft = draft;
    if (key.length > 0) {
      putBounded(retainedEditDrafts, key, draft);
    }
  }

  private clearEditDraft(client?: T3Client): void {
    this.localEditDraft = undefined;
    const key = this.issueDraftKeyFor(client !== undefined ? client : this.connection);
    if (key.length === 0) return;
    retainedEditDrafts.delete(key);
  }

  private targetChanged(): void {
    this.syncDraftIdentity(this.connection);
    const nextKey = this.issueTargetKey();
    if (nextKey === this.lastTargetKey) return;
    this.lastTargetKey = nextKey;
    this.loadSeq += 1;
    this.olderCommentsSeq += 1;
    this.linkedThreadsSeq += 1;
    this.aboutWorkflowSeq += 1;
    this.aboutWorkflowLoadedKey = '';
    this.aboutWorkflowOwnerSessionRef = undefined;
    this.teardownLinkedThreadSubscription();
    this.resetDetailOwner();
    this.resetSummaryOwner();
    this.lastClientGen = -1;
    this.lastLoadClient = undefined;
    this.lastLoadEnvId = '';
    this.lastLoadSessionRef = undefined;
    this.lastLoadSessionSig = '';

    this.detail = undefined;
    this.loadedOlderComments = [];
    this.olderCommentsAnchorId = '';
    this.applyInitialSummaryIfMatching();
    this.loading = false;
    this.error = '';
    this.accessRevoked = false;
    this.accessRevokedReason = '';
    this.mutationError = '';
    this.mutationNotice = '';
    this.olderCommentsLoading = false;
    this.olderCommentsError = '';
    this.comments = [];
    this.commentsCursor = null;
    this.linkedThreads = [];
    this.resetLinkedThreadsOwner();
    this.aboutWorkflowRuns = [];
    this.stateSubmitting = false;
    this.editingOpen = false;
    this.editSubmitting = false;
    this.editError = '';
    this.localEditDraft = undefined;
    this.clearPickerState();
    this.reactBusyKey = '';
    this.addReactionOpenTarget = '';
    this.commentSubmitting = false;

    this.restoreDraftsForCurrentTarget(this.connection);
    this.syncViewState();
    if (this.alive) {
      void this.loadDetail(false);
      this.syncLinkedThreadSubscription();
    }
  }

  private onRefreshTick(): void {
    if (!this.alive) return;
    const prevCanRead = this.canReadIssues;
    const hadDetailBeforeSync = this.detail !== undefined;
    const liveClient = this.connection;
    const liveGen = liveClient !== undefined ? liveClient.generationValue() : -1;
    const liveEnvId = this.liveEnvironmentId(liveClient);
    const liveSessionRef = liveClient?.sessionAccess;
    const liveSessionSig = this.sessionSignature(liveClient);
    this.syncDraftIdentity(liveClient);
    const loadSessionChanged =
      liveSessionRef !== undefined &&
      liveSessionSig.length > 0 &&
      !this.sameSessionAccess(
        this.lastLoadSessionRef,
        this.lastLoadSessionSig,
        liveSessionRef,
        liveSessionSig
      );
    if (
      this.accessRevoked &&
      liveClient !== undefined &&
      ((liveGen !== -1 && liveGen !== this.lastClientGen) ||
        liveClient !== this.lastLoadClient ||
        (liveEnvId.length > 0 && liveEnvId !== this.lastLoadEnvId) ||
        loadSessionChanged)
    ) {
      this.accessRevoked = false;
      this.accessRevokedReason = '';
    }
    this.syncViewState();
    this.syncLinkedThreadSubscription();
    const sessionChanged =
      liveClient !== undefined &&
      (liveClient !== this.lastLoadClient ||
        liveGen !== this.lastClientGen ||
        liveEnvId !== this.lastLoadEnvId ||
        !this.sameSessionAccess(
          this.lastLoadSessionRef,
          this.lastLoadSessionSig,
          liveSessionRef,
          liveSessionSig
        ));
    if (
      this.canReadIssues &&
      !this.accessRevoked &&
      (sessionChanged ||
        (!this.loading &&
          ((!prevCanRead && this.detail === undefined) ||
            (hadDetailBeforeSync && this.detail === undefined))))
    ) {
      void this.loadDetail(false);
      return;
    }
    if (this.canReadIssues && this.detail !== undefined && !this.accessRevoked) {
      void this.loadLinkedThreads();
      void this.loadAboutWorkflowRuns(false);
    }
  }

  private clearProtectedCache(stopLoading: boolean = true): void {
    this.detail = undefined;
    this.summary = undefined;
    this.resetDetailOwner();
    this.resetSummaryOwner();
    this.loadedOlderComments = [];
    this.olderCommentsAnchorId = '';
    this.comments = [];
    this.commentsCursor = null;
    this.olderCommentsSeq += 1;
    this.olderCommentsLoading = false;
    this.olderCommentsError = '';
    this.timelineItems = [];
    this.linkedThreads = [];
    this.resetLinkedThreadsOwner();
    this.linkedThreadsSeq += 1;
    this.aboutWorkflowRuns = [];
    this.aboutWorkflowLoadedKey = '';
    this.aboutWorkflowOwnerSessionRef = undefined;
    this.aboutWorkflowSeq += 1;
    this.activeAccess = emptyWriteAccess();
    this.editingOpen = false;
    this.localEditDraft = undefined;
    this.clearPickerState();
    this.addReactionOpenTarget = '';
    if (stopLoading) {
      this.loadSeq += 1;
      this.loading = false;
      this.teardownLinkedThreadSubscription();
    }
  }

  private handleAccessErrorIfNeeded(
    targetLocalId: string,
    client: T3Client,
    clientGen: number,
    err: Object,
    requestTargetKey?: string,
    isCurrentLoadSeq?: boolean,
    capturedEnvId?: string,
    capturedSessionRef?: Object | undefined,
    capturedSessionSig?: string
  ): boolean {
    const isAuth = isIssueAuthorizationError(err);
    const isUnavail = isIssueUnavailableError(err);
    if (!isAuth && !isUnavail) return false;
    const sameGen = client.generationValue() === clientGen;
    const sameEnv = capturedEnvId === undefined || this.liveEnvironmentId(client) === capturedEnvId;
    let sameSession = true;
    if (capturedSessionRef !== undefined && capturedSessionSig !== undefined) {
      sameSession = this.sameSessionAccess(
        capturedSessionRef,
        capturedSessionSig,
        client.sessionAccess,
        this.sessionSignature(client)
      );
    } else if (capturedSessionRef !== undefined) {
      sameSession = this.sameSessionAccess(
        capturedSessionRef,
        '',
        client.sessionAccess,
        ''
      );
    } else if (capturedSessionSig !== undefined) {
      sameSession = this.sessionSignature(client) === capturedSessionSig;
    }
    if (!sameGen || !sameEnv || !sameSession) {
      return true;
    }
    // Check client generation/env/session BEFORE checking this.alive so unmounted panels still clear stale parent caches.
    if (isAuth) {
      void client.refreshSessionAccess().catch(() => {});
    }
    this.onAccessDeniedOrDisabled(targetLocalId, client, clientGen, err);
    const matchesConnection =
      this.alive &&
      this.localId === targetLocalId &&
      this.connection === client &&
      client.generationValue() === clientGen;
    if (!matchesConnection) {
      return true;
    }
    if (isAuth) {
      this.accessRevoked = true;
      this.accessRevokedReason = issueErrorMessage(err);
      this.clearProtectedCache(true);
      this.syncViewState();
      return true;
    }
    const matchesTarget = requestTargetKey === undefined || this.issueTargetKey() === requestTargetKey;
    if (matchesTarget && isCurrentLoadSeq !== false) {
      this.accessRevoked = true;
      this.accessRevokedReason = issueErrorMessage(err);
      this.error = this.accessRevokedReason;
      this.clearProtectedCache(true);
      this.syncViewState();
    }
    return true;
  }

  private syncViewState(): void {
    const liveClient = this.connection;
    const connected = liveClient !== undefined && liveClient.ready === true;
    const envMatches = this.hasExpectedEnvironmentMatch(liveClient);
    const envMismatch = connected && !envMatches;
    const supportsIssues = liveClient !== undefined && liveClient.supportsIssues() === true;
    const readPerm = liveClient !== undefined ? liveClient.canScope('orchestration:read') : undefined;
    const canReadNow = this.canReadCurrentConnection(liveClient);
    const writeAllowed = this.canWriteCurrentConnection(liveClient);
    const liveGen = liveClient !== undefined ? liveClient.generationValue() : -1;
    const liveEnvId = this.liveEnvironmentId(liveClient);
    const targetKey = this.issueTargetKey();
    const liveSessionRef = liveClient?.sessionAccess;
    const liveSessionSig = this.sessionSignature(liveClient);
    const ownerMatches = this.detailOwnerMatches(
      liveClient,
      liveGen,
      liveEnvId,
      targetKey,
      liveSessionRef,
      liveSessionSig
    );
    const summaryOwnerMatches = this.summaryOwnerMatches(
      liveClient,
      liveGen,
      liveEnvId,
      targetKey,
      liveSessionRef,
      liveSessionSig
    );

    this.isOffline = !connected;
    this.environmentMismatch = envMismatch;
    this.issuesUnsupported = connected && envMatches && !supportsIssues;
    this.permissionDenied = connected && envMatches && readPerm === false;
    this.permissionPending = connected && envMatches && supportsIssues && readPerm === undefined;
    this.canReadIssues = canReadNow;

    const hasCachedPickerState =
      this.pickerMode !== '' ||
      this.pickerQuery.length > 0 ||
      this.pickerLoading ||
      this.pickerError.length > 0 ||
      this.pickerTruncated ||
      this.pickerAssigneeServerSearch ||
      this.loadedLabelCandidates.length > 0 ||
      this.loadedAssigneeCandidates.length > 0 ||
      this.knownAssigneeCandidates.size > 0 ||
      this.selectedLabelSet.size > 0 ||
      this.selectedAssigneeSet.size > 0 ||
      this.labelCandidateRows.length > 0 ||
      this.assigneeCandidateRows.length > 0 ||
      this.candidateSearchTimer !== -1;

    const hasCachedProtectedState =
      this.detail !== undefined ||
      this.summary !== undefined ||
      this.loadedOlderComments.length > 0 ||
      this.comments.length > 0 ||
      this.commentsCursor !== null ||
      this.linkedThreads.length > 0 ||
      this.aboutWorkflowRuns.length > 0 ||
      this.timelineItems.length > 0 ||
      this.detailOwnerClient !== undefined ||
      this.summaryOwnerClient !== undefined ||
      this.localEditDraft !== undefined ||
      hasCachedPickerState;

    if (!canReadNow) {
      if (hasCachedProtectedState || this.loading || this.unsubscribeLinkedThreads !== undefined) {
        this.clearProtectedCache(true);
      } else {
        this.activeAccess = emptyWriteAccess();
      }
      if (envMismatch) {
        this.error = '目标环境身份不匹配，已取消加载';
      }
    } else {
      if (this.error === '目标环境身份不匹配，已取消加载') {
        this.error = '';
      }
      if (
        (this.detail !== undefined ||
          this.detailOwnerClient !== undefined ||
          this.localEditDraft !== undefined ||
          hasCachedPickerState) &&
        !ownerMatches
      ) {
        this.clearProtectedCache(false);
      } else if (this.summary !== undefined && !summaryOwnerMatches) {
        this.summary = undefined;
        this.resetSummaryOwner();
      }
    }

    this.syncDraftIdentity(liveClient);

    const canRenderProtected = canReadNow && !this.accessRevoked && !this.permissionDenied;
    const base = canRenderProtected ? (this.detail ?? this.summary) : undefined;
    this.displayKeyText = (base?.displayKey || this.issueKey || '议题');
    this.displayTitleText = base?.title || '';
    this.displayAuthorText = base !== undefined ? actorDisplayName(base.author, '未知作者') : '';
    if (base !== undefined) {
      if (base.closedAt !== null && base.closedAt.length > 0) {
        this.displayTimeText = '关闭于 ' + relativeTime(base.closedAt, this.nowMs);
      } else if (base.createdAt.length > 0) {
        this.displayTimeText = '创建于 ' + relativeTime(base.createdAt, this.nowMs);
      } else {
        this.displayTimeText = '';
      }
    } else {
      this.displayTimeText = '';
    }

    const scopeLabel = this.scope || base?.scope || '';
    this.topBarSubtitle = this.isOffline
      ? (scopeLabel ? scopeLabel + ' · 离线' : '离线')
      : scopeLabel;

    const rawUrl = base?.url || '';
    this.safeWebUrl = issueSafeWebUrl(rawUrl) ?? '';

    this.activeStatus = base !== undefined
      ? issueStatusPresentation(base.state)
      : { label: 'Open', tone: 'success', closedNotPlanned: false };

    this.activeLabels = base !== undefined ? base.labels.slice() : [];
    this.activeAssignees = base !== undefined ? base.assignees.slice() : [];

    if (this.detail !== undefined && canRenderProtected && ownerMatches) {
      this.activeAccess = issueWriteAccess(this.detail, writeAllowed, connected);
      this.agentOptions = issueAgentTaskOptions(this.detail);
      this.activeLinkedPrs = this.detail.linkedPullRequests.slice();
      this.showCommentComposer = this.detail.capabilities.comment === true;
      this.hasIssueReactionsSection = this.detail.reactions !== undefined;
      this.issueReactionItems = this.buildReactionBadges(this.detail.reactions);
      this.issueReactionChoices = this.buildReactionChoices(this.detail.reactions);
      this.timelineItems = this.buildTimelineItems(this.comments, this.detail.events);
    } else {
      this.activeAccess = emptyWriteAccess();
      this.agentOptions = [];
      this.activeLinkedPrs = [];
      this.showCommentComposer = false;
      this.hasIssueReactionsSection = false;
      this.issueReactionItems = [];
      this.issueReactionChoices = [];
      this.timelineItems = [];
    }

    const effectiveHost = (this.detail?.host || this.host || this.summary?.host || '').trim();
    this.showLinkedThreadsCard =
      canRenderProtected &&
      connected &&
      liveClient!.supportsIssueLinkedThreads() === true &&
      effectiveHost.length > 0 &&
      this.linkedThreads.length > 0;

    this.showWorkflowRunsCard =
      canRenderProtected &&
      connected &&
      liveClient!.workflowsEnabled === true &&
      liveClient!.canScope('orchestration:read') === true &&
      this.detail !== undefined &&
      ownerMatches &&
      this.detail.url.trim().length > 0 &&
      this.aboutWorkflowRuns.length > 0;
  }

  private buildReactionBadges(reactions: IssueReaction[] | undefined): IssueReactionBadge[] {
    if (reactions === undefined) return [];
    const badges: IssueReactionBadge[] = [];
    for (let i = 0; i < reactions.length; i += 1) {
      const r = reactions[i];
      if (r.count > 0 || r.viewerHasReacted) {
        badges.push({
          content: r.content,
          emoji: issueReactionEmoji(r.content),
          count: r.count,
          viewerHasReacted: r.viewerHasReacted
        });
      }
    }
    return badges;
  }

  private buildReactionChoices(reactions: IssueReaction[] | undefined): IssueReactionChoice[] {
    const reactedSet: Set<string> = new Set();
    if (reactions !== undefined) {
      for (let i = 0; i < reactions.length; i += 1) {
        if (reactions[i].viewerHasReacted) {
          reactedSet.add(reactions[i].content);
        }
      }
    }
    const choices: IssueReactionChoice[] = [];
    for (let i = 0; i < ISSUE_REACTION_CONTENTS.length; i += 1) {
      const content = ISSUE_REACTION_CONTENTS[i];
      choices.push({
        content,
        emoji: issueReactionEmoji(content),
        reacted: reactedSet.has(content)
      });
    }
    return choices;
  }

  private buildTimelineItems(comments: IssueComment[], events: IssueEvent[]): IssueTimelineItem[] {
    const items: IssueTimelineItem[] = [];
    let order = 0;
    for (let i = 0; i < comments.length; i += 1) {
      const c = comments[i];
      const parsed = Date.parse(c.createdAt);
      items.push({
        kind: 'comment',
        key: 'c:' + c.id,
        createdAt: c.createdAt,
        timestampMs: Number.isFinite(parsed) ? parsed : 0,
        orderIndex: order++,
        comment: c
      });
    }
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i];
      const parsed = Date.parse(e.createdAt);
      items.push({
        kind: 'event',
        key: 'e:' + e.id,
        createdAt: e.createdAt,
        timestampMs: Number.isFinite(parsed) ? parsed : 0,
        orderIndex: order++,
        event: e
      });
    }
    items.sort((left: IssueTimelineItem, right: IssueTimelineItem): number => {
      if (left.timestampMs !== right.timestampMs) {
        return left.timestampMs - right.timestampMs;
      }
      return left.orderIndex - right.orderIndex;
    });
    return items;
  }

  private syncLinkedThreadSubscription(): void {
    const client = this.connection;
    const shouldSubscribe =
      this.alive &&
      this.foreground &&
      !this.accessRevoked &&
      !this.permissionDenied &&
      this.canReadCurrentConnection(client) &&
      client!.supportsIssueLinkedThreads() === true &&
      client!.supportsLinkedThreadRefreshes() === true;

    if (!shouldSubscribe) {
      this.teardownLinkedThreadSubscription();
      return;
    }
    const gen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const capturedSessionRef = client!.sessionAccess;
    const capturedSessionSig = this.sessionSignature(client);
    if (
      this.subscribedLinkedClient === client &&
      this.subscribedLinkedGen === gen &&
      this.subscribedLinkedEnvId === expectedEnv &&
      this.sameSessionAccess(
        this.subscribedLinkedSessionRef,
        this.subscribedLinkedSessionSig,
        capturedSessionRef,
        capturedSessionSig
      ) &&
      this.unsubscribeLinkedThreads !== undefined
    ) {
      return;
    }
    this.teardownLinkedThreadSubscription();
    this.subscribedLinkedClient = client;
    this.subscribedLinkedGen = gen;
    this.subscribedLinkedEnvId = expectedEnv;
    this.subscribedLinkedSessionRef = capturedSessionRef;
    this.subscribedLinkedSessionSig = capturedSessionSig;
    const targetLocalId = this.localId;
    const targetKey = this.issueTargetKey();
    try {
      const unsub = client!.subscribeLinkedThreadRefreshes(
        (_revision: number) => {
          if (
            !this.alive ||
            !this.foreground ||
            this.connection !== client ||
            client!.generationValue() !== gen ||
            this.liveEnvironmentId(client) !== expectedEnv ||
            !this.sameSessionAccess(
              capturedSessionRef,
              capturedSessionSig,
              client!.sessionAccess,
              this.sessionSignature(client)
            ) ||
            !this.hasExpectedEnvironmentMatch(client)
          ) {
            return;
          }
          void this.loadLinkedThreads();
        },
        (error: Error) => {
          this.handleAccessErrorIfNeeded(
            targetLocalId,
            client!,
            gen,
            error as Object,
            targetKey,
            undefined,
            expectedEnv,
            capturedSessionRef,
            capturedSessionSig
          );
        },
        () => {
          if (this.subscribedLinkedClient === client && this.subscribedLinkedGen === gen) {
            this.unsubscribeLinkedThreads = undefined;
            this.subscribedLinkedClient = undefined;
            this.subscribedLinkedGen = -1;
            this.subscribedLinkedEnvId = '';
            this.subscribedLinkedSessionRef = undefined;
            this.subscribedLinkedSessionSig = '';
          }
        }
      );
      if (this.subscribedLinkedClient === client && this.subscribedLinkedGen === gen) {
        this.unsubscribeLinkedThreads = unsub;
      }
    } catch (_) {
      if (this.subscribedLinkedClient === client && this.subscribedLinkedGen === gen) {
        this.unsubscribeLinkedThreads = undefined;
        this.subscribedLinkedClient = undefined;
        this.subscribedLinkedGen = -1;
        this.subscribedLinkedEnvId = '';
        this.subscribedLinkedSessionRef = undefined;
        this.subscribedLinkedSessionSig = '';
      }
    }
  }

  private async loadDetail(manualRefresh: boolean): Promise<void> {
    const ref = this.currentRef();
    const client = this.connection;
    if (!this.alive || ref === undefined) return;
    this.syncDraftIdentity(client);
    if (!client || client.ready !== true) {
      this.clearProtectedCache(true);
      this.error = '当前环境离线，暂无法加载议题详情。';
      this.syncViewState();
      return;
    }
    if (!this.hasExpectedEnvironmentMatch(client)) {
      this.clearProtectedCache(true);
      this.error = '目标环境身份不匹配，已取消加载';
      this.syncViewState();
      return;
    }
    if (client.supportsIssues() !== true) {
      this.clearProtectedCache(true);
      this.error = '当前服务端暂不支持议题功能。';
      this.syncViewState();
      return;
    }
    const readPerm = client.canScope('orchestration:read');
    if (readPerm !== true) {
      this.clearProtectedCache(true);
      this.error = readPerm === false
        ? '当前连接无查看议题权限。'
        : '会话权限尚未确认，暂无法加载议题详情。';
      this.syncViewState();
      return;
    }

    const seq = ++this.loadSeq;
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    this.lastClientGen = clientGen;
    this.lastLoadClient = client;
    this.lastLoadEnvId = liveEnvId;
    this.lastLoadSessionRef = capturedSessionRef;
    this.lastLoadSessionSig = sessionSig;

    this.loading = true;
    this.error = '';
    try {
      const fetched = await client.issueDetail(ref, manualRefresh);
      if (
        !this.alive ||
        seq !== this.loadSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client.generationValue() !== clientGen
      ) {
        return;
      }
      if (!this.hasExpectedEnvironmentMatch(client)) {
        this.clearProtectedCache(true);
        this.error = '目标环境身份不匹配，已取消加载';
        this.syncViewState();
        return;
      }
      if (
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client.sessionAccess,
          this.sessionSignature(client)
        )
      ) {
        return;
      }
      if (!this.canReadCurrentConnection(client)) {
        this.clearProtectedCache(true);
        this.syncViewState();
        return;
      }
      const ownerMatchedBefore = this.detailOwnerMatches(
        client,
        clientGen,
        liveEnvId,
        targetKey,
        capturedSessionRef,
        sessionSig
      );
      const sameSession = !manualRefresh && this.detail !== undefined && ownerMatchedBefore;
      if (!ownerMatchedBefore) {
        this.localEditDraft = undefined;
        this.linkedThreads = [];
        this.linkedThreadsSeq += 1;
        this.aboutWorkflowRuns = [];
        this.aboutWorkflowLoadedKey = '';
        this.aboutWorkflowOwnerSessionRef = undefined;
        this.aboutWorkflowSeq += 1;
        this.clearPickerState();
      }
      if (!sameSession) {
        this.loadedOlderComments = [];
        this.olderCommentsAnchorId = '';
        this.olderCommentsSeq += 1;
        this.olderCommentsLoading = false;
        this.olderCommentsError = '';
      }
      this.detailOwnerClient = client;
      this.detailOwnerGen = clientGen;
      this.detailOwnerEnvId = liveEnvId;
      this.detailOwnerTargetKey = targetKey;
      this.detailOwnerSessionRef = capturedSessionRef;
      this.detailOwnerSessionSig = sessionSig;
      this.accessRevoked = false;
      this.accessRevokedReason = '';
      this.detail = fetched;
      this.error = '';
      if (fetched.commentsUnavailable === true || fetched.commentsCursor === null || fetched.commentsCursor.length === 0) {
        // Upstream defines commentsCursor: null (or commentsUnavailable: true) as non-pageable; drop older pages and invalidate in-flight paging.
        this.loadedOlderComments = [];
        this.olderCommentsAnchorId = '';
        this.olderCommentsSeq += 1;
        this.olderCommentsLoading = false;
        this.olderCommentsError = '';
        this.comments = fetched.comments.slice();
        this.commentsCursor = null;
      } else if (sameSession && this.loadedOlderComments.length > 0) {
        const fetchedIds: Set<string> = new Set();
        for (let i = 0; i < fetched.comments.length; i += 1) {
          fetchedIds.add(fetched.comments[i].id);
        }
        const anchorPresent =
          this.olderCommentsAnchorId.length > 0 && fetchedIds.has(this.olderCommentsAnchorId);
        const hasOverlapWithOlder = this.loadedOlderComments.some((c: IssueComment) => fetchedIds.has(c.id));
        const boundaryShifted =
          this.olderCommentsAnchorId.length > 0 &&
          !anchorPresent &&
          !hasOverlapWithOlder;
        if (boundaryShifted) {
          this.loadedOlderComments = [];
          this.olderCommentsAnchorId = '';
          this.olderCommentsSeq += 1;
          this.olderCommentsLoading = false;
          this.olderCommentsError = '';
          this.comments = fetched.comments.slice();
          this.commentsCursor = fetched.commentsCursor;
        } else {
          if (!anchorPresent && hasOverlapWithOlder && fetched.comments.length > 0) {
            this.olderCommentsAnchorId = earliestCommentId(fetched.comments);
          }
          // Merge only explicitly paged older comments from this same session; never carry over removed comments.
          this.comments = mergeIssueComments(this.loadedOlderComments, fetched.comments);
        }
      } else {
        this.olderCommentsAnchorId = '';
        this.comments = fetched.comments.slice();
        this.commentsCursor = fetched.commentsCursor;
      }
      const draftKey = this.issueDraftKeyFor(client);
      const hasEditDraft =
        draftKey.length > 0
          ? retainedEditDrafts.has(draftKey)
          : (ownerMatchedBefore && this.localEditDraft !== undefined);
      if (!hasEditDraft && (draftKey.length > 0 || !this.editingOpen || !sameSession)) {
        this.editTitle = fetched.title;
        this.editBody = fetched.body;
      }
      this.syncViewState();
      this.syncLinkedThreadSubscription();
      void this.loadLinkedThreads();
      void this.loadAboutWorkflowRuns(manualRefresh);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client,
          clientGen,
          errObj,
          targetKey,
          seq === this.loadSeq,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        !this.alive ||
        seq !== this.loadSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.error = issueErrorMessage(errObj, '加载议题详情失败，请重试。');
      this.syncViewState();
    } finally {
      if (this.alive && seq === this.loadSeq) {
        this.loading = false;
      }
    }
  }

  private async loadOlderComments(): Promise<void> {
    const ref = this.currentRef();
    const client = this.connection;
    const cursor = this.commentsCursor;
    if (
      !this.alive ||
      ref === undefined ||
      this.detail === undefined ||
      !this.canReadCurrentConnection(client) ||
      cursor === null ||
      cursor.length === 0 ||
      this.olderCommentsLoading
    ) {
      return;
    }
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }
    const initialAnchorId =
      this.loadedOlderComments.length === 0 && this.detail.comments.length > 0
        ? earliestCommentId(this.detail.comments)
        : this.olderCommentsAnchorId;
    const seq = ++this.olderCommentsSeq;
    this.olderCommentsLoading = true;
    this.olderCommentsError = '';
    try {
      const page = await client!.issueComments(ref, cursor);
      if (
        !this.alive ||
        seq !== this.olderCommentsSeq ||
        this.commentsCursor === null ||
        this.commentsCursor.length === 0 ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.canReadCurrentConnection(client) ||
        this.detail === undefined ||
        !this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)
      ) {
        return;
      }
      const detailIds: Set<string> = new Set();
      for (let i = 0; i < this.detail.comments.length; i += 1) {
        detailIds.add(this.detail.comments[i].id);
      }
      const anchorStillPresent = initialAnchorId.length === 0 || detailIds.has(initialAnchorId);
      const hasOverlapWithDetail =
        page.comments.some((c: IssueComment) => detailIds.has(c.id)) ||
        this.loadedOlderComments.some((c: IssueComment) => detailIds.has(c.id));
      if (
        !anchorStillPresent &&
        !hasOverlapWithDetail &&
        this.detail.commentsCursor !== null &&
        this.detail.commentsCursor.length > 0
      ) {
        this.loadedOlderComments = [];
        this.olderCommentsAnchorId = '';
        this.comments = this.detail.comments.slice();
        this.commentsCursor = this.detail.commentsCursor;
        this.syncViewState();
        return;
      }
      if (this.loadedOlderComments.length === 0 && initialAnchorId.length > 0) {
        this.olderCommentsAnchorId = anchorStillPresent
          ? initialAnchorId
          : earliestCommentId(this.detail.comments);
      }
      this.loadedOlderComments = mergeIssueComments(page.comments, this.loadedOlderComments);
      this.comments = mergeIssueComments(this.loadedOlderComments, this.detail.comments);
      this.commentsCursor = page.nextCursor;
      this.syncViewState();
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          seq === this.olderCommentsSeq,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        !this.alive ||
        seq !== this.olderCommentsSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.olderCommentsError = issueErrorMessage(errObj, '加载更早评论失败，请重试。');
    } finally {
      if (this.alive && seq === this.olderCommentsSeq) {
        this.olderCommentsLoading = false;
      }
    }
  }

  private async loadLinkedThreads(): Promise<void> {
    const client = this.connection;
    if (
      !this.alive ||
      !this.canReadCurrentConnection(client) ||
      client!.supportsIssueLinkedThreads() !== true
    ) {
      return;
    }
    const effectiveHost = (this.detail?.host || this.host || this.summary?.host || '').trim();
    if (!this.tracker || !effectiveHost || !this.scope || !this.issueKey) return;
    const seq = ++this.linkedThreadsSeq;
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    const keyPayload: ThreadIssueKey = {
      tracker: this.tracker,
      host: effectiveHost,
      scope: this.scope,
      key: this.issueKey
    };
    try {
      const res = await client!.issueLinkedThreads(keyPayload);
      if (
        !this.alive ||
        seq !== this.linkedThreadsSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.canReadCurrentConnection(client) ||
        client!.supportsIssueLinkedThreads() !== true
      ) {
        return;
      }
      this.linkedThreads = res.threads.slice();
      this.linkedThreadsOwnerClient = client;
      this.linkedThreadsOwnerGen = clientGen;
      this.linkedThreadsOwnerEnvId = liveEnvId;
      this.linkedThreadsOwnerTargetKey = targetKey;
      this.linkedThreadsOwnerSessionRef = capturedSessionRef;
      this.linkedThreadsOwnerSessionSig = sessionSig;
      this.syncViewState();
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          seq === this.linkedThreadsSeq,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
    }
  }

  private async loadAboutWorkflowRuns(force: boolean): Promise<void> {
    const client = this.connection;
    const detail = this.detail;
    if (
      !this.alive ||
      !client ||
      client.ready !== true ||
      !this.hasExpectedEnvironmentMatch(client) ||
      client.workflowsEnabled !== true ||
      client.canScope('orchestration:read') !== true ||
      detail === undefined ||
      detail.url.trim().length === 0
    ) {
      if (this.aboutWorkflowRuns.length > 0) {
        this.aboutWorkflowRuns = [];
        this.aboutWorkflowLoadedKey = '';
        this.aboutWorkflowOwnerSessionRef = undefined;
        this.syncViewState();
      }
      return;
    }
    const clientGen = client.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    const targetKey = this.issueTargetKey();
    const loadKey = safeJsonKey([clientGen, liveEnvId, sessionSig, targetKey, detail.url], 0);
    if (
      !force &&
      this.aboutWorkflowLoadedKey === loadKey &&
      this.sameSessionAccess(
        this.aboutWorkflowOwnerSessionRef,
        sessionSig,
        capturedSessionRef,
        sessionSig
      )
    ) {
      return;
    }
    const seq = ++this.aboutWorkflowSeq;
    this.aboutWorkflowLoadedKey = loadKey;
    this.aboutWorkflowOwnerSessionRef = capturedSessionRef;
    const issueObj: Record<string, Object> = {};
    issueObj['projectId'] = detail.projectId || this.projectId;
    issueObj['tracker'] = detail.tracker || this.tracker;
    issueObj['scope'] = detail.scope || this.scope;
    issueObj['key'] = detail.key || this.issueKey;
    const effectiveHost = detail.host || this.host || '';
    if (effectiveHost.trim().length > 0) {
      issueObj['host'] = effectiveHost;
    }
    try {
      const payload = workflowRunsAboutPayload(detail.url, undefined, issueObj);
      const raw = await client.workflowRunsAbout(payload);
      if (
        !this.alive ||
        seq !== this.aboutWorkflowSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client.sessionAccess,
          this.sessionSignature(client)
        ) ||
        client.ready !== true ||
        !this.hasExpectedEnvironmentMatch(client) ||
        client.workflowsEnabled !== true ||
        client.canScope('orchestration:read') !== true
      ) {
        return;
      }
      const about = parseWorkflowRunsAbout(raw);
      const groups = groupWorkflowRuns([], about.runs, about.questions);
      this.aboutWorkflowRuns = allWorkflowRunNodes(groups);
      this.syncViewState();
    } catch (err) {
      const errObj = err as Object;
      if (
        (isWorkflowAuthorizationError(errObj) || isIssueAuthorizationError(errObj)) &&
        client.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client.sessionAccess,
          this.sessionSignature(client)
        )
      ) {
        void client.refreshSessionAccess().catch(() => {});
      }
      if (this.alive && seq === this.aboutWorkflowSeq) {
        this.aboutWorkflowRuns = [];
        this.aboutWorkflowLoadedKey = '';
        this.aboutWorkflowOwnerSessionRef = undefined;
        this.syncViewState();
      }
    }
  }

  private async changeIssueState(nextStateName: string): Promise<void> {
    const ref = this.currentRef();
    const client = this.connection;
    if (
      !this.alive ||
      this.stateSubmitting ||
      ref === undefined ||
      this.activeAccess.states.length === 0
    ) {
      return;
    }
    if (!this.canWriteCurrentConnection(client)) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }
    this.stateSubmitting = true;
    this.mutationError = '';
    this.mutationNotice = '';
    try {
      await client!.setIssueState(ref, nextStateName);
      if (
        !this.alive ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.mutationNotice = '已将状态更新为「' + nextStateName + '」。';
      this.onRefreshList(targetLocalId);
      void this.loadDetail(false);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          undefined,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        this.alive &&
        this.issueTargetKey() === targetKey &&
        this.connection === client &&
        client!.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.liveEnvironmentId(client) === liveEnvId &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) &&
        this.hasExpectedEnvironmentMatch(client)
      ) {
        this.mutationError = issueErrorMessage(errObj, '更新议题状态失败。');
      }
    } finally {
      if (this.alive && this.issueTargetKey() === targetKey) {
        this.stateSubmitting = false;
      }
    }
  }

  private toggleEditCard(): void {
    if (!this.activeAccess.edit || this.detail === undefined) return;
    if (this.editingOpen) {
      this.editingOpen = false;
      this.editError = '';
      return;
    }
    const client = this.connection;
    if (
      !this.doesDraftOwnerMatchLive(client) ||
      !this.canWriteCurrentConnection(client) ||
      !this.detailOwnerMatchesLive(client)
    ) {
      this.syncDraftIdentity(client);
      this.syncViewState();
      return;
    }
    const key = this.issueDraftKeyFor(client);
    const retained = key.length > 0 ? retainedEditDrafts.get(key) : undefined;
    const saved = retained !== undefined ? retained : this.localEditDraft;
    if (saved !== undefined) {
      this.editTitle = saved.title;
      this.editBody = saved.body;
    } else {
      this.editTitle = this.detail.title;
      this.editBody = this.detail.body;
    }
    this.editError = '';
    this.editingOpen = true;
  }

  private async saveIssueEdit(): Promise<void> {
    const ref = this.currentRef();
    const detail = this.detail;
    const client = this.connection;
    if (
      !this.alive ||
      this.editSubmitting ||
      ref === undefined ||
      detail === undefined ||
      !this.activeAccess.edit
    ) {
      return;
    }
    if (!this.canWriteCurrentConnection(client)) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    const trimmedTitle = this.editTitle.trim();
    if (trimmedTitle.length === 0) {
      this.editError = '标题不能为空。';
      return;
    }
    const patch: IssueUpdatePatch = {};
    let hasChange = false;
    if (trimmedTitle !== detail.title) {
      patch.title = trimmedTitle;
      hasChange = true;
    }
    // Never trim editBody: preserve leading/trailing whitespace and markdown indentation verbatim.
    if (this.editBody !== detail.body) {
      patch.body = this.editBody;
      hasChange = true;
    }
    if (!hasChange) {
      this.editingOpen = false;
      this.editError = '';
      return;
    }
    const targetKey = this.issueTargetKey();
    const draftKey = this.issueDraftKeyFor(client);
    const submittedTitle = this.editTitle;
    const submittedBody = this.editBody;
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }
    this.editSubmitting = true;
    this.editError = '';
    this.mutationError = '';
    this.mutationNotice = '';
    try {
      await client!.updateIssue(ref, patch);
      if (draftKey.length > 0) {
        const saved = retainedEditDrafts.get(draftKey);
        if (saved !== undefined && saved.title === submittedTitle && saved.body === submittedBody) {
          retainedEditDrafts.delete(draftKey);
        }
      }
      if (
        !this.alive ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.localEditDraft = undefined;
      this.clearEditDraft(client);
      this.editingOpen = false;
      this.mutationNotice = '已保存议题修改。';
      this.onRefreshList(targetLocalId);
      void this.loadDetail(false);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          undefined,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        this.alive &&
        this.issueTargetKey() === targetKey &&
        this.connection === client &&
        client!.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.liveEnvironmentId(client) === liveEnvId &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) &&
        this.hasExpectedEnvironmentMatch(client)
      ) {
        this.editError = issueErrorMessage(errObj, '保存议题修改失败，已保留你的草稿。');
      }
    } finally {
      if (this.alive && this.issueTargetKey() === targetKey) {
        this.editSubmitting = false;
      }
    }
  }

  private ensurePickerOwnerAuthorized(requireWrite: boolean = false): boolean {
    const client = this.connection;
    if (
      !this.canReadCurrentConnection(client) ||
      !this.detailOwnerMatchesLive(client) ||
      (requireWrite && !this.canWriteCurrentConnection(client))
    ) {
      this.syncViewState();
      return false;
    }
    return true;
  }

  private openLabelPicker(): void {
    if (!this.activeAccess.labels || this.detail === undefined) return;
    if (this.pickerMode === 'labels') {
      this.closePicker();
      return;
    }
    if (!this.ensurePickerOwnerAuthorized(true)) return;
    this.clearCandidateSearchTimer();
    this.pickerMode = 'labels';
    this.pickerQuery = '';
    this.pickerError = '';
    this.selectedLabelSet = new Set<string>();
    for (let i = 0; i < this.detail.labels.length; i += 1) {
      this.selectedLabelSet.add(this.detail.labels[i].name);
    }
    this.rebuildPickerRows();
    void this.loadCandidates(undefined);
  }

  private openAssigneePicker(): void {
    if (!this.activeAccess.assignees || this.detail === undefined) return;
    if (this.pickerMode === 'assignees') {
      this.closePicker();
      return;
    }
    if (!this.ensurePickerOwnerAuthorized(true)) return;
    this.clearCandidateSearchTimer();
    this.pickerMode = 'assignees';
    this.pickerQuery = '';
    this.pickerError = '';
    this.selectedAssigneeSet = new Set<string>();
    for (let i = 0; i < this.detail.assignees.length; i += 1) {
      this.selectedAssigneeSet.add(this.detail.assignees[i].login.toLowerCase());
    }
    this.rebuildPickerRows();
    void this.loadCandidates(undefined);
  }

  private closePicker(): void {
    this.clearCandidateSearchTimer();
    this.candidatesSeq += 1;
    this.pickerMode = '';
    this.pickerQuery = '';
    this.pickerError = '';
    this.pickerLoading = false;
  }

  private async loadCandidates(query: string | undefined): Promise<void> {
    const scopeRef = this.currentScopeRef();
    const client = this.connection;
    if (
      !this.alive ||
      scopeRef === undefined ||
      !this.canReadCurrentConnection(client)
    ) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    const seq = ++this.candidatesSeq;
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const capturedSessionSig = this.sessionSignature(client);
    this.pickerLoading = true;
    this.pickerError = '';
    if (this.pickerMode === 'assignees' && this.pickerAssigneeServerSearch && query !== undefined) {
      this.loadedAssigneeCandidates = [];
      this.assigneeCandidateRows = [];
    }
    try {
      const result: IssueCandidates = await client!.issueCandidates(scopeRef, query);
      if (
        !this.alive ||
        seq !== this.candidatesSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          capturedSessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.canReadCurrentConnection(client)
      ) {
        return;
      }
      if (query === undefined || query.trim().length === 0) {
        this.loadedLabelCandidates = result.labels.slice();
      }
      this.loadedAssigneeCandidates = result.assignees.slice();
      for (let i = 0; i < result.assignees.length; i += 1) {
        const actor = result.assignees[i];
        this.knownAssigneeCandidates.set(actor.login.toLowerCase(), actor);
      }
      this.pickerAssigneeServerSearch = result.assigneeSearch === true;
      this.pickerTruncated = result.truncated === true;
      const isInitialUnfilteredLoad = query === undefined || query.trim().length === 0;
      const pendingQuery = this.pickerQuery.trim();
      if (
        isInitialUnfilteredLoad &&
        this.pickerMode === 'assignees' &&
        this.pickerAssigneeServerSearch &&
        pendingQuery.length > 0
      ) {
        this.clearCandidateSearchTimer();
        this.loadedAssigneeCandidates = [];
        this.assigneeCandidateRows = [];
        this.pickerLoading = true;
        await this.loadCandidates(pendingQuery);
        return;
      }
      this.pickerLoading = false;
      this.rebuildPickerRows();
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          seq === this.candidatesSeq,
          expectedEnv,
          capturedSessionRef,
          capturedSessionSig
        )
      ) {
        return;
      }
      if (
        !this.alive ||
        seq !== this.candidatesSeq ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          capturedSessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.pickerError = issueErrorMessage(errObj, '加载候选项失败，请重试。');
    } finally {
      if (this.alive && seq === this.candidatesSeq) {
        this.pickerLoading = false;
      }
    }
  }

  private onPickerQueryChange(value: string): void {
    if (!this.ensurePickerOwnerAuthorized()) return;
    this.pickerQuery = value;
    if (this.pickerMode === 'assignees' && this.pickerAssigneeServerSearch) {
      this.candidatesSeq += 1;
      this.clearCandidateSearchTimer();
      this.loadedAssigneeCandidates = [];
      this.assigneeCandidateRows = [];
      this.pickerError = '';
      this.pickerLoading = true;
      const captured = value;
      const pendingSeq = this.candidatesSeq;
      const timerClient = this.connection;
      const timerGen = timerClient !== undefined ? timerClient.generationValue() : -1;
      const timerEnv = this.liveEnvironmentId(timerClient);
      const timerSessionRef = timerClient?.sessionAccess;
      const timerSessionSig = this.sessionSignature(timerClient);
      const timerTargetKey = this.issueTargetKey();
      this.candidateSearchTimer = setTimeout(() => {
        this.candidateSearchTimer = -1;
        if (
          !this.alive ||
          pendingSeq !== this.candidatesSeq ||
          this.pickerMode !== 'assignees' ||
          timerClient === undefined ||
          this.connection !== timerClient ||
          timerClient.generationValue() !== timerGen ||
          this.liveEnvironmentId(timerClient) !== timerEnv ||
          !this.sameSessionAccess(
            timerSessionRef,
            timerSessionSig,
            timerClient.sessionAccess,
            this.sessionSignature(timerClient)
          ) ||
          this.issueTargetKey() !== timerTargetKey ||
          !this.canReadCurrentConnection(timerClient)
        ) {
          if (this.alive && pendingSeq === this.candidatesSeq) {
            this.pickerLoading = false;
          }
          return;
        }
        const trimmed = captured.trim();
        void this.loadCandidates(trimmed.length > 0 ? trimmed : undefined);
      }, 300) as number;
      return;
    }
    this.rebuildPickerRows();
  }

  private rebuildPickerRows(): void {
    if (!this.ensurePickerOwnerAuthorized()) return;
    const needle = this.pickerQuery.trim().toLowerCase();
    if (this.pickerMode === 'labels') {
      const byName: Map<string, IssueLabelPickRow> = new Map();
      const currentLabels = this.detail?.labels ?? [];
      for (let i = 0; i < currentLabels.length; i += 1) {
        const lbl = currentLabels[i];
        byName.set(lbl.name, {
          name: lbl.name,
          color: lbl.color,
          description: lbl.description ?? null,
          selected: this.selectedLabelSet.has(lbl.name)
        });
      }
      for (let i = 0; i < this.loadedLabelCandidates.length; i += 1) {
        const cand = this.loadedLabelCandidates[i];
        byName.set(cand.name, {
          name: cand.name,
          color: cand.color,
          description: cand.description,
          selected: this.selectedLabelSet.has(cand.name)
        });
      }
      const rows: IssueLabelPickRow[] = [];
      const all = Array.from(byName.values());
      for (let i = 0; i < all.length; i += 1) {
        const item = all[i];
        if (
          needle.length === 0 ||
          item.name.toLowerCase().includes(needle) ||
          (item.description !== null && item.description.toLowerCase().includes(needle))
        ) {
          rows.push(item);
        }
      }
      rows.sort((a: IssueLabelPickRow, b: IssueLabelPickRow): number => {
        if (a.selected !== b.selected) return a.selected ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      this.labelCandidateRows = rows;
    } else if (this.pickerMode === 'assignees') {
      if (
        this.pickerAssigneeServerSearch &&
        (this.candidateSearchTimer !== -1 || (this.pickerLoading && needle.length > 0))
      ) {
        this.assigneeCandidateRows = [];
        return;
      }
      const byLoginLower: Map<string, IssueAssigneePickRow> = new Map();
      const currentAssignees = this.detail?.assignees ?? [];
      for (let i = 0; i < currentAssignees.length; i += 1) {
        const actor = currentAssignees[i];
        const lower = actor.login.toLowerCase();
        byLoginLower.set(lower, {
          id: actor.login,
          login: actor.login,
          name: actor.name,
          selected: this.selectedAssigneeSet.has(lower)
        });
      }
      for (let i = 0; i < this.loadedAssigneeCandidates.length; i += 1) {
        const cand = this.loadedAssigneeCandidates[i];
        const lower = cand.login.toLowerCase();
        byLoginLower.set(lower, {
          id: cand.id,
          login: cand.login,
          name: cand.name,
          selected: this.selectedAssigneeSet.has(lower)
        });
      }
      const rows: IssueAssigneePickRow[] = [];
      const all = Array.from(byLoginLower.values());
      for (let i = 0; i < all.length; i += 1) {
        const item = all[i];
        if (
          this.pickerAssigneeServerSearch ||
          needle.length === 0 ||
          item.login.toLowerCase().includes(needle) ||
          (item.name !== null && item.name.toLowerCase().includes(needle))
        ) {
          rows.push(item);
        }
      }
      rows.sort((a: IssueAssigneePickRow, b: IssueAssigneePickRow): number => {
        if (a.selected !== b.selected) return a.selected ? -1 : 1;
        return a.login.localeCompare(b.login);
      });
      this.assigneeCandidateRows = rows;
    }
  }

  private togglePickedLabel(name: string): void {
    if (this.pickerSubmitting) return;
    if (!this.ensurePickerOwnerAuthorized()) return;
    if (this.selectedLabelSet.has(name)) {
      this.selectedLabelSet.delete(name);
    } else {
      this.selectedLabelSet.add(name);
    }
    this.rebuildPickerRows();
  }

  private togglePickedAssignee(login: string): void {
    if (this.pickerSubmitting) return;
    if (!this.ensurePickerOwnerAuthorized()) return;
    const lower = login.toLowerCase();
    if (this.selectedAssigneeSet.has(lower)) {
      this.selectedAssigneeSet.delete(lower);
    } else {
      this.selectedAssigneeSet.add(lower);
    }
    this.rebuildPickerRows();
  }

  private async applyPickerChanges(): Promise<void> {
    const ref = this.currentRef();
    const detail = this.detail;
    const client = this.connection;
    if (
      !this.alive ||
      this.pickerSubmitting ||
      ref === undefined ||
      detail === undefined
    ) {
      return;
    }
    if (!this.canWriteCurrentConnection(client)) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    const mode = this.pickerMode;
    if (mode !== 'labels' && mode !== 'assignees') return;
    const patch: IssueUpdatePatch = {};
    if (mode === 'labels') {
      if (!this.activeAccess.labels) return;
      patch.labels = issueLabelsAfterPicks(detail.labels, Array.from(this.selectedLabelSet));
    } else {
      if (!this.activeAccess.assignees) return;
      const selectedLogins: string[] = [];
      for (const lower of Array.from(this.selectedAssigneeSet)) {
        const cand = this.knownAssigneeCandidates.get(lower);
        selectedLogins.push(cand !== undefined ? cand.login : lower);
      }
      patch.assignees = issueAssigneesAfterPicks(
        detail.assignees,
        selectedLogins,
        Array.from(this.knownAssigneeCandidates.values())
      );
    }

    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }
    this.pickerSubmitting = true;
    this.pickerError = '';
    this.mutationError = '';
    this.mutationNotice = '';
    try {
      await client!.updateIssue(ref, patch);
      if (
        !this.alive ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.closePicker();
      this.mutationNotice = mode === 'labels' ? '已更新标签。' : '已更新经办人。';
      this.onRefreshList(targetLocalId);
      void this.loadDetail(false);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          undefined,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        this.alive &&
        this.issueTargetKey() === targetKey &&
        this.connection === client &&
        client!.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.liveEnvironmentId(client) === liveEnvId &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) &&
        this.hasExpectedEnvironmentMatch(client)
      ) {
        this.pickerError = issueErrorMessage(errObj, mode === 'labels' ? '更新标签失败。' : '更新经办人失败。');
      }
    } finally {
      if (this.alive && this.issueTargetKey() === targetKey) {
        this.pickerSubmitting = false;
      }
    }
  }

  private async toggleReaction(content: string, currentlyReacted: boolean, subjectId?: string): Promise<void> {
    const ref = this.currentRef();
    const client = this.connection;
    if (
      !this.alive ||
      this.reactBusyKey.length > 0 ||
      ref === undefined ||
      !this.activeAccess.react
    ) {
      return;
    }
    if (!this.canWriteCurrentConnection(client)) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    const targetKey = this.issueTargetKey();
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }
    const busyKey = (subjectId ?? '__issue__') + ':' + content;
    this.reactBusyKey = busyKey;
    this.mutationError = '';
    try {
      await client!.reactToIssue(ref, content, !currentlyReacted, subjectId);
      if (
        !this.alive ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      this.addReactionOpenTarget = '';
      void this.loadDetail(false);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          undefined,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        this.alive &&
        this.issueTargetKey() === targetKey &&
        this.connection === client &&
        client!.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.liveEnvironmentId(client) === liveEnvId &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) &&
        this.hasExpectedEnvironmentMatch(client)
      ) {
        this.mutationError = issueErrorMessage(errObj, '更新表情回应失败。');
      }
    } finally {
      if (this.alive && this.reactBusyKey === busyKey) {
        this.reactBusyKey = '';
      }
    }
  }

  private async submitComment(): Promise<void> {
    const ref = this.currentRef();
    const detail = this.detail;
    const client = this.connection;
    if (
      !this.alive ||
      this.commentSubmitting ||
      ref === undefined ||
      detail === undefined ||
      !this.activeAccess.comment
    ) {
      return;
    }
    if (!this.canWriteCurrentConnection(client)) {
      if (client !== undefined && client.ready === true && !this.hasExpectedEnvironmentMatch(client)) {
        this.syncViewState();
      }
      return;
    }
    // Check trimmed length for enablement, but send raw body verbatim without trimming.
    const rawBody = this.commentBody;
    if (rawBody.trim().length === 0) return;

    const audience: IssueCommentAudience | undefined =
      detail.commentAudiences === true ? this.commentAudience : undefined;
    const targetKey = this.issueTargetKey();
    const draftKey = this.issueDraftKeyFor(client);
    const targetLocalId = this.localId;
    const clientGen = client!.generationValue();
    const expectedEnv = this.environmentId.trim();
    const liveEnvId = this.liveEnvironmentId(client);
    const capturedSessionRef = client!.sessionAccess;
    const sessionSig = this.sessionSignature(client);
    if (!this.detailOwnerMatches(client, clientGen, liveEnvId, targetKey, capturedSessionRef, sessionSig)) {
      this.syncViewState();
      return;
    }

    this.commentSubmitting = true;
    this.mutationError = '';
    this.mutationNotice = '';
    try {
      await client!.commentOnIssue(ref, rawBody, audience);
      if (draftKey.length > 0 && retainedCommentDrafts.get(draftKey) === rawBody) {
        retainedCommentDrafts.delete(draftKey);
        retainedCommentAudienceDrafts.delete(draftKey);
      }
      if (
        !this.alive ||
        this.issueTargetKey() !== targetKey ||
        this.connection !== client ||
        client!.generationValue() !== clientGen ||
        this.liveEnvironmentId(client) !== expectedEnv ||
        this.liveEnvironmentId(client) !== liveEnvId ||
        !this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) ||
        !this.hasExpectedEnvironmentMatch(client)
      ) {
        return;
      }
      if (this.commentBody === rawBody) {
        this.commentBody = '';
      }
      this.commentAudience = 'internal';
      if (draftKey.length > 0) {
        retainedCommentDrafts.delete(draftKey);
        retainedCommentAudienceDrafts.delete(draftKey);
      }
      this.mutationNotice = audience === 'internal' ? '已发表内部备注。' : '评论已发表。';
      this.onRefreshList(targetLocalId);
      void this.loadDetail(false);
    } catch (err) {
      const errObj = err as Object;
      if (
        this.handleAccessErrorIfNeeded(
          targetLocalId,
          client!,
          clientGen,
          errObj,
          targetKey,
          undefined,
          expectedEnv,
          capturedSessionRef,
          sessionSig
        )
      ) {
        return;
      }
      if (
        this.alive &&
        this.issueTargetKey() === targetKey &&
        this.connection === client &&
        client!.generationValue() === clientGen &&
        this.liveEnvironmentId(client) === expectedEnv &&
        this.liveEnvironmentId(client) === liveEnvId &&
        this.sameSessionAccess(
          capturedSessionRef,
          sessionSig,
          client!.sessionAccess,
          this.sessionSignature(client)
        ) &&
        this.hasExpectedEnvironmentMatch(client)
      ) {
        this.mutationError = issueErrorMessage(errObj, '发表评论失败，已保留你的草稿。');
      }
    } finally {
      if (this.alive && this.issueTargetKey() === targetKey) {
        this.commentSubmitting = false;
      }
    }
  }

  private copyProtectedText(value: string): void {
    if (!value) return;
    if (!this.isRenderedContentAuthorized()) {
      this.syncViewState();
      return;
    }
    this.onCopy(value);
  }

  private openProtectedExternalLink(rawUrl: string): void {
    const safe = issueSafeWebUrl(rawUrl);
    if (safe === null) return;
    if (!this.isRenderedContentAuthorized()) {
      this.syncViewState();
      return;
    }
    this.onOpenExternalLink(safe);
  }

  private openLinkedThreadRow(threadId: string): void {
    const client = this.connection;
    if (
      !this.canReadCurrentConnection(client) ||
      !this.linkedThreadsOwnerMatchesLive(client) ||
      (this.detail !== undefined && !this.detailOwnerMatchesLive(client))
    ) {
      this.syncViewState();
      return;
    }
    this.onOpenThread(this.localId, this.environmentId, threadId);
  }

  private openLinkedWorkflowRunRow(runId: string): void {
    const client = this.connection;
    if (
      !this.isRenderedContentAuthorized() ||
      client === undefined ||
      client.workflowsEnabled !== true ||
      !this.sameSessionAccess(
        this.aboutWorkflowOwnerSessionRef,
        this.sessionSignature(client),
        client.sessionAccess,
        this.sessionSignature(client)
      )
    ) {
      this.syncViewState();
      return;
    }
    this.onOpenWorkflowRun(this.localId, this.environmentId, runId);
  }

  private handleMarkdownLink(rawUrl: string): void {
    if (!this.isRenderedContentAuthorized()) {
      this.syncViewState();
      return;
    }
    const safe = issueSafeWebUrl(rawUrl);
    if (safe !== null) {
      this.onOpenExternalLink(safe);
    } else if (rawUrl.trim().length > 0) {
      this.onCopy(rawUrl);
    }
  }

  private openPullRequestReference(
    projectId: string,
    repository: string,
    number: number,
    host: string,
    url: string
  ): void {
    if (!this.isRenderedContentAuthorized()) {
      this.syncViewState();
      return;
    }
    const effectiveTracker = (this.detail?.tracker || this.tracker).trim();
    if (isGitHostIssueTracker(effectiveTracker)) {
      this.onOpenPullRequest(
        this.localId,
        this.environmentId,
        projectId,
        repository,
        number,
        host,
        url
      );
      return;
    }
    const safeUrl = issueSafeWebUrl(url);
    if (safeUrl !== null) {
      this.onOpenExternalLink(safeUrl);
    } else {
      this.onStatus('外部 PR 链接无效');
    }
  }

  private handleEventReferenceTap(reference: IssueEventReference): void {
    if (!this.isRenderedContentAuthorized()) {
      this.syncViewState();
      return;
    }
    const effectiveHost = (this.detail?.host || this.host || '').trim();
    const effectiveTracker = (this.detail?.tracker || this.tracker).trim();
    if (reference.kind === 'issue') {
      this.onOpenIssueRef(
        this.localId,
        this.environmentId,
        this.projectId,
        effectiveTracker,
        reference.repository,
        String(reference.number),
        effectiveHost,
        reference.url
      );
      return;
    }
    if (reference.kind === 'pull-request') {
      this.openPullRequestReference(
        this.detail?.projectId || this.projectId,
        reference.repository,
        reference.number,
        effectiveHost,
        reference.url
      );
      return;
    }
    const safe = issueSafeWebUrl(reference.url);
    if (safe !== null) {
      this.onOpenExternalLink(safe);
    } else {
      this.onStatus('外部链接无效');
    }
  }

  private commentReactionBadges(comment: IssueComment): IssueReactionBadge[] {
    return this.buildReactionBadges(comment.reactions);
  }

  private commentReactionChoices(comment: IssueComment): IssueReactionChoice[] {
    return this.buildReactionChoices(comment.reactions);
  }

  private commentSubtitleTime(iso: string): string {
    return iso ? relativeTime(iso, this.nowMs) : '';
  }

  private workflowRunSubtitle(node: WorkflowRunNode): string {
    if (node.questions.length > 0) {
      return '待回答：' + readWorkflowQuestion(node.questions[0]).title;
    }
    const title = node.run.title ? node.run.title.trim() : '';
    if (node.run.workflow && node.run.workflow !== title) {
      return node.run.workflow;
    }
    return '';
  }

  private commentsUnavailableActive(): boolean {
    return this.detail !== undefined && this.detail.commentsUnavailable === true;
  }

  private activityEmptyNotice(): string {
    if (this.commentsUnavailableActive()) {
      return '评论暂不可用';
    }
    return '暂无评论或动态记录。';
  }

  private activitySectionTitle(): string {
    if (this.detail !== undefined && this.detail.commentCount > 0) {
      return '动态 · ' + String(this.detail.commentCount) + ' 条评论';
    }
    return '动态';
  }

  @Builder
  topHeader() {
    TopBar({
      title: this.displayKeyText,
      subtitle: this.topBarSubtitle,
      showBack: true,
      backLabel: '返回议题列表',
      onBack: () => this.onBack()
    }) {
      if (this.safeWebUrl.length > 0) {
        IconButton({
          icon: $r('app.media.ui_globe'),
          label: '在浏览器中打开外链',
          onTap: () => this.openProtectedExternalLink(this.safeWebUrl)
        })
        IconButton({
          icon: $r('app.media.ui_copy'),
          label: '复制议题链接',
          onTap: () => this.copyProtectedText(this.safeWebUrl)
        })
      }
      AppButton({
        label: '刷新',
        kind: 'text',
        compact: true,
        disabled: this.loading,
        onTap: () => {
          void this.loadDetail(true);
        }
      })
    }
  }

  @Builder
  restrictedCard() {
    Column({ space: Space.md }) {
      Column({ space: Space.sm }) {
        Text(this.permissionDenied ? '无权查看此议题' : '暂无法查看此议题')
          .fontSize(FontSize.headline)
          .lineHeight(LineHeight.headline)
          .fontWeight(Weight.bold)
          .fontColor($r('app.color.ink'))
          .textAlign(TextAlign.Center)
        Text(
          this.accessRevokedReason ||
            (this.permissionDenied
              ? '当前会话缺少查看议题的读取权限，已清除本地缓存详情。'
              : '当前环境暂不支持或无法访问议题详情。')
        )
          .fontSize(FontSize.callout)
          .lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted'))
          .textAlign(TextAlign.Center)
        AppButton({
          label: '返回',
          kind: 'primary',
          compact: true,
          onTap: () => this.onBack()
        })
      }
      .width('100%')
      .padding({ left: Space.lg, right: Space.lg, top: Space.xl, bottom: Space.xl })
      .backgroundColor($r('app.color.card'))
      .borderRadius(Radius.card)
      .alignItems(HorizontalAlign.Center)
    }
    .width('100%')
    .layoutWeight(1)
    .padding(Space.page)
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
  }

  @Builder
  identityCard() {
    Column({ space: Space.sm }) {
      Row({ space: Space.xs }) {
        StatusBadge({
          text: this.activeStatus.label,
          tone: this.activeStatus.tone
        })
        if (this.environmentLabel.length > 0) {
          Text(this.environmentLabel)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
        } else {
          Blank()
        }
        if (this.activeAccess.edit && this.detail !== undefined) {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Row({ space: 4 }) {
              Text(this.editingOpen ? '收起编辑' : '编辑标题与正文')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .flexShrink(1)
            }
            .constraintSize({ maxWidth: '100%' })
            .clip(true)
            .alignItems(VerticalAlign.Center)
          }
          .height(28)
          .padding({ left: 10, right: 10 })
          .constraintSize({ maxWidth: '100%' })
          .clip(true)
          .backgroundColor($r('app.color.info_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
          .borderRadius(Radius.full)
          .onClick(() => this.toggleEditCard())
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.activeAccess.states.length > 0) {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(
            this.activeAccess.states,
            (targetState: IssueState) => {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 4 }) {
                  Text('→ ' + targetState.name)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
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
              .backgroundColor($r('app.color.control'))
              .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
              .borderRadius(Radius.full)
              .enabled(!this.stateSubmitting)
              .opacity(this.stateSubmitting ? Opacity.disabled : 1)
              .onClick(() => {
                void this.changeIssueState(targetState.name);
              })
            },
            (targetState: IssueState, index: number) =>
              safeJsonKey([
                'state',
                targetState.category,
                targetState.name,
                targetState.closeReason ?? '',
                this.stateSubmitting ? 1 : 0
              ], index)
          )
        }
        .width('100%')
      }

      Text(this.displayTitleText || this.displayKeyText)
        .fontSize(FontSize.headline)
        .lineHeight(LineHeight.headline)
        .fontWeight(Weight.bold)
        .fontColor($r('app.color.ink'))
        .copyOption(CopyOptions.None)
        .width('100%')

      Row({ space: Space.xs }) {
        Text(this.displayAuthorText || '未知作者')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontWeight(Weight.medium)
          .fontColor($r('app.color.ink'))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        if (this.displayTimeText.length > 0) {
          Text(this.displayTimeText)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .maxLines(1)
            .flexShrink(0)
        }
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)

      if (this.detail !== undefined && this.activeAccess.blocked.length > 0) {
        Text(this.activeAccess.blocked)
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.warning'))
          .width('100%')
          .padding(Space.xs)
          .backgroundColor($r('app.color.warning_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.warning_border'), radius: Radius.tool })
          .borderRadius(Radius.tool)
      }

      if (this.activeLabels.length > 0 || this.activeAccess.labels) {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(
            this.activeLabels,
            (label: IssueLabel) => {
              Row({ space: 5 }) {
                if (safeLabelHexColor(label.color).length > 0) {
                  Row()
                    .width(8)
                    .height(8)
                    .borderRadius(Radius.full)
                    .backgroundColor(safeLabelHexColor(label.color))
                    .flexShrink(0)
                }
                Text(label.name)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.ink'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .flexShrink(1)
              }
              .height(26)
              .padding({ left: 9, right: 9 })
              .margin({ right: 6, bottom: 6 })
              .constraintSize({ maxWidth: '100%' })
              .clip(true)
              .backgroundColor($r('app.color.control'))
              .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
              .borderRadius(Radius.full)
              .alignItems(VerticalAlign.Center)
            },
            (label: IssueLabel, index: number) =>
              safeJsonKey(['lbl', label.name, label.color ?? ''], index)
          )

          if (this.activeAccess.labels) {
            Button({ type: ButtonType.Normal, stateEffect: true }) {
              Row({ space: 4 }) {
                Text(this.pickerMode === 'labels' ? '收起标签' : '编辑标签')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .flexShrink(1)
              }
              .constraintSize({ maxWidth: '100%' })
              .clip(true)
              .alignItems(VerticalAlign.Center)
            }
            .height(26)
            .padding({ left: 10, right: 10 })
            .margin({ right: 6, bottom: 6 })
            .constraintSize({ maxWidth: '100%' })
            .clip(true)
            .backgroundColor($r('app.color.info_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
            .borderRadius(Radius.full)
            .onClick(() => this.openLabelPicker())
          }
        }
        .width('100%')
      }

      Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
        Text('经办人：')
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .margin({ right: 4, bottom: 6 })

        if (this.activeAssignees.length === 0) {
          Text('未指派')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted_tertiary'))
            .margin({ right: 8, bottom: 6 })
        }

        ForEach(
          this.activeAssignees,
          (actor: IssueActor) => {
            Row({ space: 4 }) {
              Text(actorDisplayName(actor, actor.login))
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.ink'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .flexShrink(1)
            }
            .height(26)
            .padding({ left: 9, right: 9 })
            .margin({ right: 6, bottom: 6 })
            .constraintSize({ maxWidth: '100%' })
            .clip(true)
            .backgroundColor($r('app.color.control'))
            .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
            .borderRadius(Radius.full)
            .alignItems(VerticalAlign.Center)
          },
          (actor: IssueActor, index: number) =>
            safeJsonKey(['asg', actor.login, actor.name ?? '', actor.isBot === true ? 1 : 0], index)
        )

        if (this.activeAccess.assignees) {
          Button({ type: ButtonType.Normal, stateEffect: true }) {
            Row({ space: 4 }) {
              Text(this.pickerMode === 'assignees' ? '收起经办人' : '编辑经办人')
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .flexShrink(1)
            }
            .constraintSize({ maxWidth: '100%' })
            .clip(true)
            .alignItems(VerticalAlign.Center)
          }
          .height(26)
          .padding({ left: 10, right: 10 })
          .margin({ right: 6, bottom: 6 })
          .constraintSize({ maxWidth: '100%' })
          .clip(true)
          .backgroundColor($r('app.color.info_bg'))
          .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
          .borderRadius(Radius.full)
          .onClick(() => this.openAssigneePicker())
        }
      }
      .width('100%')
    }
    .width('100%')
    .padding(Space.md)
    .backgroundColor($r('app.color.card'))
    .borderRadius(Radius.card)
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  inlineEditCard() {
    if (this.editingOpen && this.activeAccess.edit && this.detail !== undefined) {
      GroupCard({ title: '编辑标题与正文' }) {
        Column({ space: Space.xs }) {
          Text('标题')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
          TextInput({ placeholder: '输入议题标题', text: this.editTitle })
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
            .enabled(!this.editSubmitting)
            .onChange((val: string) => {
              if (!this.doesDraftOwnerMatchLive(this.connection)) {
                this.syncDraftIdentity(this.connection);
                this.syncViewState();
                return;
              }
              if (val === this.editTitle) return;
              this.editTitle = val;
              this.persistEditDraft(val, this.editBody);
            })

          Text('正文（支持 Markdown）')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
          TextArea({ placeholder: '输入议题描述…', text: this.editBody })
            .width('100%')
            .constraintSize({ minHeight: 120, maxHeight: 260 })
            .maxLength(ISSUE_CREATE_MAX_BODY)
            .fontSize(FontSize.body)
            .fontColor($r('app.color.ink'))
            .placeholderColor($r('app.color.placeholder'))
            .backgroundColor($r('app.color.input_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.input_border'), radius: Radius.tool })
            .borderRadius(Radius.tool)
            .padding(Space.xs)
            .copyOption(CopyOptions.None)
            .enabled(!this.editSubmitting)
            .onChange((val: string) => {
              if (!this.doesDraftOwnerMatchLive(this.connection)) {
                this.syncDraftIdentity(this.connection);
                this.syncViewState();
                return;
              }
              if (val === this.editBody) return;
              this.editBody = val;
              this.persistEditDraft(this.editTitle, val);
            })

          if (this.editError.length > 0) {
            Text(this.editError)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.danger'))
              .width('100%')
          }

          Row({ space: Space.xs }) {
            Column() {
              AppButton({
                label: '取消',
                kind: 'secondary',
                compact: true,
                fill: true,
                disabled: this.editSubmitting,
                onTap: () => {
                  this.editingOpen = false;
                  this.editError = '';
                }
              })
            }
            .layoutWeight(1)

            Column() {
              AppButton({
                label: '保存修改',
                kind: 'primary',
                compact: true,
                fill: true,
                loading: this.editSubmitting,
                disabled: this.editSubmitting || this.editTitle.trim().length === 0,
                onTap: () => {
                  void this.saveIssueEdit();
                }
              })
            }
            .layoutWeight(1)
          }
          .width('100%')
          .padding({ top: Space.xxs })
        }
        .width('100%')
        .padding(Space.md)
        .alignItems(HorizontalAlign.Start)
      }
    }
  }

  @Builder
  candidatePickerCard() {
    if (this.pickerMode === 'labels' || this.pickerMode === 'assignees') {
      GroupCard({ title: this.pickerMode === 'labels' ? '编辑标签' : '编辑经办人' }) {
        Column({ space: Space.xs }) {
          Row({ space: Space.xs }) {
            Image($r('app.media.ui_search'))
              .width(15)
              .height(15)
              .opacity(0.6)
              .accessibilityLevel('no')
            TextInput({
              placeholder: this.pickerMode === 'labels' ? '筛选标签…' : '搜索经办人…',
              text: this.pickerQuery
            })
              .layoutWeight(1)
              .height(38)
              .fontSize(FontSize.body)
              .fontColor($r('app.color.ink'))
              .placeholderColor($r('app.color.placeholder'))
              .backgroundColor(Color.Transparent)
              .padding(0)
              .enabled(!this.pickerSubmitting)
              .onChange((val: string) => this.onPickerQueryChange(val))
              .onSubmit(() => {
                if (this.pickerMode === 'assignees' && this.pickerAssigneeServerSearch) {
                  this.clearCandidateSearchTimer();
                  const trimmed = this.pickerQuery.trim();
                  void this.loadCandidates(trimmed.length > 0 ? trimmed : undefined);
                }
              })
            if (this.pickerQuery.length > 0) {
              AppButton({
                label: '清除',
                kind: 'text',
                compact: true,
                onTap: () => this.onPickerQueryChange('')
              })
            }
          }
          .width('100%')
          .padding({ left: Space.sm, right: 6 })
          .backgroundColor($r('app.color.control'))
          .borderRadius(Radius.tool)
          .alignItems(VerticalAlign.Center)

          if (this.pickerError.length > 0) {
            Row({ space: Space.xs }) {
              Text(this.pickerError)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.danger'))
                .layoutWeight(1)
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  const q = this.pickerMode === 'assignees' && this.pickerAssigneeServerSearch &&
                    this.pickerQuery.trim().length > 0
                    ? this.pickerQuery.trim()
                    : undefined;
                  void this.loadCandidates(q);
                }
              })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
          }

          if (this.pickerLoading) {
            Row({ space: Space.xs }) {
              LoadingProgress().width(16).height(16).color($r('app.color.muted'))
              Text('正在加载候选项…')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
            }
            .width('100%')
            .padding({ top: Space.xs, bottom: Space.xs })
            .alignItems(VerticalAlign.Center)
          }

          if (this.pickerMode === 'labels') {
            if (this.labelCandidateRows.length === 0 && !this.pickerLoading) {
              Text(this.pickerQuery.trim().length > 0 ? '没有匹配的标签' : '暂无可选标签')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ top: Space.xs, bottom: Space.xs })
            } else {
              Column({ space: 0 }) {
                ForEach(
                  this.labelCandidateRows,
                  (row: IssueLabelPickRow, index: number) => {
                    Row({ space: Space.xs }) {
                      if (safeLabelHexColor(row.color).length > 0) {
                        Row()
                          .width(10)
                          .height(10)
                          .borderRadius(Radius.full)
                          .backgroundColor(safeLabelHexColor(row.color))
                          .flexShrink(0)
                      }
                      Column({ space: 2 }) {
                        Text(row.name)
                          .fontSize(FontSize.callout)
                          .lineHeight(LineHeight.callout)
                          .fontWeight(row.selected ? Weight.semibold : Weight.medium)
                          .fontColor($r('app.color.ink'))
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .width('100%')
                        if (row.description !== null && row.description.trim().length > 0) {
                          Text(row.description)
                            .fontSize(FontSize.caption)
                            .lineHeight(LineHeight.caption)
                            .fontColor($r('app.color.muted'))
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .width('100%')
                        }
                      }
                      .layoutWeight(1)
                      .alignItems(HorizontalAlign.Start)

                      Text(row.selected ? '✓' : '')
                        .fontSize(FontSize.headline)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.primary_text'))
                        .width(20)
                        .textAlign(TextAlign.End)
                        .flexShrink(0)
                    }
                    .width('100%')
                    .constraintSize({ minHeight: 42 })
                    .padding({ top: 6, bottom: 6 })
                    .border({
                      width: { top: index === 0 ? 0 : Sizes.hairline },
                      color: { top: $r('app.color.separator') }
                    })
                    .alignItems(VerticalAlign.Center)
                    .onClick(() => this.togglePickedLabel(row.name))
                  },
                  (row: IssueLabelPickRow, index: number) =>
                    safeJsonKey([
                      'pick-lbl',
                      row.name,
                      row.color ?? '',
                      row.description ?? '',
                      row.selected ? 1 : 0,
                      this.pickerSubmitting ? 1 : 0
                    ], index)
                )
              }
              .width('100%')
            }
          } else {
            if (this.assigneeCandidateRows.length === 0 && !this.pickerLoading) {
              Text(this.pickerQuery.trim().length > 0 ? '没有匹配的经办人' : '暂无可选经办人')
                .fontSize(FontSize.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
                .padding({ top: Space.xs, bottom: Space.xs })
            } else {
              Column({ space: 0 }) {
                ForEach(
                  this.assigneeCandidateRows,
                  (row: IssueAssigneePickRow, index: number) => {
                    Row({ space: Space.xs }) {
                      Column({ space: 2 }) {
                        Text(row.name !== null && row.name.trim().length > 0 ? row.name : row.login)
                          .fontSize(FontSize.callout)
                          .lineHeight(LineHeight.callout)
                          .fontWeight(row.selected ? Weight.semibold : Weight.medium)
                          .fontColor($r('app.color.ink'))
                          .maxLines(1)
                          .textOverflow({ overflow: TextOverflow.Ellipsis })
                          .width('100%')
                        if (row.name !== null && row.name.trim().length > 0 && row.name !== row.login) {
                          Text('@' + row.login)
                            .fontSize(FontSize.caption)
                            .lineHeight(LineHeight.caption)
                            .fontColor($r('app.color.muted'))
                            .maxLines(1)
                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                            .width('100%')
                        }
                      }
                      .layoutWeight(1)
                      .alignItems(HorizontalAlign.Start)

                      Text(row.selected ? '✓' : '')
                        .fontSize(FontSize.headline)
                        .fontWeight(Weight.semibold)
                        .fontColor($r('app.color.primary_text'))
                        .width(20)
                        .textAlign(TextAlign.End)
                        .flexShrink(0)
                    }
                    .width('100%')
                    .constraintSize({ minHeight: 42 })
                    .padding({ top: 6, bottom: 6 })
                    .border({
                      width: { top: index === 0 ? 0 : Sizes.hairline },
                      color: { top: $r('app.color.separator') }
                    })
                    .alignItems(VerticalAlign.Center)
                    .onClick(() => this.togglePickedAssignee(row.login))
                  },
                  (row: IssueAssigneePickRow, index: number) =>
                    safeJsonKey([
                      'pick-asg',
                      row.id,
                      row.login,
                      row.name ?? '',
                      row.selected ? 1 : 0,
                      this.pickerSubmitting ? 1 : 0
                    ], index)
                )
              }
              .width('100%')
            }
          }

          if (this.pickerTruncated) {
            Text('候选项过多，部分未完整列出，请输入关键词进一步筛选。')
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }

          Row({ space: Space.xs }) {
            Column() {
              AppButton({
                label: '取消',
                kind: 'secondary',
                compact: true,
                fill: true,
                disabled: this.pickerSubmitting,
                onTap: () => this.closePicker()
              })
            }
            .layoutWeight(1)

            Column() {
              AppButton({
                label: this.pickerMode === 'labels' ? '应用标签' : '应用经办人',
                kind: 'primary',
                compact: true,
                fill: true,
                loading: this.pickerSubmitting,
                disabled: this.pickerSubmitting,
                onTap: () => {
                  void this.applyPickerChanges();
                }
              })
            }
            .layoutWeight(1)
          }
          .width('100%')
          .padding({ top: Space.xxs })
        }
        .width('100%')
        .padding(Space.md)
        .alignItems(HorizontalAlign.Start)
      }
    }
  }

  @Builder
  descriptionCard() {
    if (this.detail !== undefined) {
      GroupCard({ title: '描述' }) {
        Column({ space: Space.sm }) {
          if (this.detail.body.trim().length > 0) {
            MarkdownView({
              markdown: this.detail.body,
              selectable: false,
              onCopy: (val: string) => this.copyProtectedText(val),
              onOpenLink: (url: string) => this.handleMarkdownLink(url),
              onOpenImage: (url: string) => this.handleMarkdownLink(url)
            })
          } else {
            Text('暂无描述')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }

          if (this.hasIssueReactionsSection && (this.issueReactionItems.length > 0 || this.activeAccess.react)) {
            Flex({ wrap: FlexWrap.Wrap }) {
              ForEach(
                this.issueReactionItems,
                (item: IssueReactionBadge) => {
                  Button({ type: ButtonType.Normal, stateEffect: true }) {
                    Text(item.emoji + ' ' + String(item.count))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontWeight(item.viewerHasReacted ? Weight.semibold : Weight.medium)
                      .fontColor(item.viewerHasReacted ? $r('app.color.primary_text') : $r('app.color.ink'))
                  }
                  .height(28)
                  .padding({ left: 10, right: 10 })
                  .margin({ right: 6, bottom: 6 })
                  .backgroundColor(item.viewerHasReacted ? $r('app.color.info_bg') : $r('app.color.control'))
                  .border({
                    width: Sizes.hairline,
                    color: item.viewerHasReacted ? $r('app.color.primary') : $r('app.color.border'),
                    radius: Radius.full
                  })
                  .borderRadius(Radius.full)
                  .enabled(this.activeAccess.react && this.reactBusyKey.length === 0)
                  .onClick(() => {
                    if (this.activeAccess.react) {
                      void this.toggleReaction(item.content, item.viewerHasReacted, undefined);
                    }
                  })
                },
                (item: IssueReactionBadge, index: number) =>
                  safeJsonKey([
                    'react-issue',
                    item.content,
                    item.count,
                    item.viewerHasReacted ? 1 : 0,
                    this.reactBusyKey,
                    this.activeAccess.react ? 1 : 0
                  ], index)
              )

              if (this.activeAccess.react) {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Text(this.addReactionOpenTarget === '__issue__' ? '收起' : '+ 回应')
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                }
                .height(28)
                .padding({ left: 10, right: 10 })
                .margin({ right: 6, bottom: 6 })
                .backgroundColor($r('app.color.card'))
                .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
                .borderRadius(Radius.full)
                .enabled(this.reactBusyKey.length === 0)
                .onClick(() => {
                  this.addReactionOpenTarget = this.addReactionOpenTarget === '__issue__' ? '' : '__issue__';
                })
              }
            }
            .width('100%')
          }

          if (this.activeAccess.react && this.addReactionOpenTarget === '__issue__') {
            Flex({ wrap: FlexWrap.Wrap }) {
              ForEach(
                this.issueReactionChoices,
                (choice: IssueReactionChoice) => {
                  Button({ type: ButtonType.Normal, stateEffect: true }) {
                    Text(choice.emoji)
                      .fontSize(FontSize.callout)
                  }
                  .height(30)
                  .padding({ left: 10, right: 10 })
                  .margin({ right: 6, bottom: 6 })
                  .backgroundColor(choice.reacted ? $r('app.color.info_bg') : $r('app.color.control'))
                  .border({
                    width: Sizes.hairline,
                    color: choice.reacted ? $r('app.color.primary') : $r('app.color.border'),
                    radius: Radius.full
                  })
                  .borderRadius(Radius.full)
                  .enabled(this.reactBusyKey.length === 0)
                  .onClick(() => {
                    void this.toggleReaction(choice.content, choice.reacted, undefined);
                  })
                },
                (choice: IssueReactionChoice, index: number) =>
                  safeJsonKey(['add-react-issue', choice.content, choice.reacted ? 1 : 0, this.reactBusyKey], index)
              )
            }
            .width('100%')
          }
        }
        .width('100%')
        .padding(Space.md)
        .alignItems(HorizontalAlign.Start)
      }
    }
  }

  @Builder
  linkedPullRequestsCard() {
    if (this.activeLinkedPrs.length > 0) {
      GroupCard({ title: '关联拉取请求' }) {
        Column({ space: 0 }) {
          ForEach(
            this.activeLinkedPrs,
            (pr: IssueLinkedPullRequest, index: number) => {
              Row({ space: Space.xs }) {
                Column({ space: 3 }) {
                  Text(pr.title)
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                  Row({ space: Space.xs }) {
                    Text(pr.repository + '#' + String(pr.number))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor($r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                    if (pr.closesIssue) {
                      Row() {
                        StatusBadge({ text: '关闭此议题', tone: 'info' })
                      }
                      .flexShrink(0)
                    }
                  }
                  .constraintSize({ maxWidth: '100%' })
                  .clip(true)
                  .alignItems(VerticalAlign.Center)
                }
                .layoutWeight(1)
                .alignItems(HorizontalAlign.Start)

                Row() {
                  StatusBadge({
                    text: linkedPrBadgeText(pr),
                    tone: linkedPrBadgeTone(pr)
                  })
                }
                .flexShrink(0)
                Image($r('app.media.ui_chevron_right'))
                  .width(Sizes.chevron)
                  .height(Sizes.chevron)
                  .opacity(0.6)
                  .flexShrink(0)
                  .accessibilityLevel('no')
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .border({
                width: { top: index === 0 ? 0 : Sizes.hairline },
                color: { top: $r('app.color.separator') }
              })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                this.openPullRequestReference(
                  this.detail?.projectId || this.projectId,
                  pr.repository,
                  pr.number,
                  (this.detail?.host || this.host || '').trim(),
                  pr.url
                );
              })
            },
            (pr: IssueLinkedPullRequest, index: number) =>
              safeJsonKey([
                'lpr',
                pr.repository,
                pr.number,
                pr.title,
                pr.state,
                pr.isDraft ? 1 : 0,
                pr.closesIssue ? 1 : 0,
                pr.url,
                this.localId,
                this.environmentId,
                this.projectId,
                this.tracker,
                this.host
              ], index)
          )
        }
        .width('100%')
      }
    }
  }

  @Builder
  linkedThreadsCard() {
    if (this.showLinkedThreadsCard) {
      GroupCard({ title: '关联会话' }) {
        Column({ space: 0 }) {
          ForEach(
            this.linkedThreads,
            (thread: IssueLinkedThread, index: number) => {
              Row({ space: Space.xs }) {
                Column({ space: 2 }) {
                  Text(thread.title || '未命名会话')
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                }
                .layoutWeight(1)
                .alignItems(HorizontalAlign.Start)

                if (thread.archivedAt !== null) {
                  StatusBadge({ text: '已归档', tone: 'neutral' })
                } else if (thread.settled) {
                  StatusBadge({ text: '已整理', tone: 'success' })
                }
                Image($r('app.media.ui_chevron_right'))
                  .width(Sizes.chevron)
                  .height(Sizes.chevron)
                  .opacity(0.6)
                  .flexShrink(0)
                  .accessibilityLevel('no')
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .border({
                width: { top: index === 0 ? 0 : Sizes.hairline },
                color: { top: $r('app.color.separator') }
              })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                this.openLinkedThreadRow(thread.id);
              })
            },
            (thread: IssueLinkedThread, index: number) =>
              safeJsonKey([
                'lth',
                thread.id,
                thread.projectId,
                thread.title,
                thread.archivedAt ?? '',
                thread.settled ? 1 : 0,
                this.localId,
                this.environmentId
              ], index)
          )
        }
        .width('100%')
      }
    }
  }

  @Builder
  linkedWorkflowRunsCard() {
    if (this.showWorkflowRunsCard) {
      GroupCard({ title: '关联工作流运行' }) {
        Column({ space: 0 }) {
          ForEach(
            this.aboutWorkflowRuns,
            (node: WorkflowRunNode, index: number) => {
              Row({ space: Space.sm }) {
                WorkflowChip({ name: node.run.workflow })
                Column({ space: 2 }) {
                  Text(node.run.title || node.run.workflow || node.run.runId)
                    .fontSize(FontSize.callout)
                    .lineHeight(LineHeight.callout)
                    .fontWeight(Weight.medium)
                    .fontColor($r('app.color.ink'))
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                    .width('100%')
                  if (this.workflowRunSubtitle(node).length > 0) {
                    Text(this.workflowRunSubtitle(node))
                      .fontSize(FontSize.caption)
                      .lineHeight(LineHeight.caption)
                      .fontColor(node.questions.length > 0 ? $r('app.color.warning') : $r('app.color.muted'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .width('100%')
                  }
                }
                .layoutWeight(1)
                .alignItems(HorizontalAlign.Start)

                StatusBadge({
                  text: workflowRunState(node).word,
                  tone: workflowRunBadgeTone(workflowRunState(node).tone)
                })
                Image($r('app.media.ui_chevron_right'))
                  .width(Sizes.chevron)
                  .height(Sizes.chevron)
                  .opacity(0.6)
                  .flexShrink(0)
                  .accessibilityLevel('no')
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .border({
                width: { top: index === 0 ? 0 : Sizes.hairline },
                color: { top: $r('app.color.separator') }
              })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                this.openLinkedWorkflowRunRow(node.run.runId);
              })
            },
            (node: WorkflowRunNode, index: number) =>
              safeJsonKey([
                'lwf',
                node.run.runId,
                node.run.workflow,
                node.run.title,
                node.run.status,
                node.run.updatedAt,
                node.questions.length,
                this.localId,
                this.environmentId,
                this.refreshTick
              ], index)
          )
        }
        .width('100%')
      }
    }
  }

  @Builder
  agentAssistCard() {
    if (this.detail !== undefined && this.agentOptions.length > 0) {
      GroupCard({ title: '让 Agent 协助' }) {
        Column({ space: 0 }) {
          ForEach(
            this.agentOptions,
            (opt: IssueAgentTaskOption, index: number) => {
              Row({ space: Space.xs }) {
                Column({ space: 2 }) {
                  Text(opt.title)
                    .fontSize(FontSize.body)
                    .lineHeight(LineHeight.body)
                    .fontWeight(Weight.medium)
                    .fontColor(opt.disabled ? $r('app.color.muted') : $r('app.color.ink'))
                    .width('100%')
                  Text(opt.subtitle)
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                }
                .layoutWeight(1)
                .alignItems(HorizontalAlign.Start)

                if (!opt.disabled) {
                  Image($r('app.media.ui_chevron_right'))
                    .width(Sizes.chevron)
                    .height(Sizes.chevron)
                    .opacity(0.6)
                    .flexShrink(0)
                    .accessibilityLevel('no')
                }
              }
              .width('100%')
              .constraintSize({ minHeight: Sizes.formRowMin })
              .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
              .opacity(opt.disabled ? 0.55 : 1)
              .border({
                width: { top: index === 0 ? 0 : Sizes.hairline },
                color: { top: $r('app.color.separator') }
              })
              .alignItems(VerticalAlign.Center)
              .onClick(() => {
                if (opt.disabled || this.detail === undefined) return;
                const client = this.connection;
                if (
                  !this.canReadCurrentConnection(client) ||
                  !this.detailOwnerMatchesLive(client)
                ) {
                  this.syncDraftIdentity(client);
                  this.syncViewState();
                  return;
                }
                if (client!.canScope('orchestration:operate') !== true) {
                  this.onStatus('当前连接没有发起新任务的权限');
                  return;
                }
                this.onStartAgentTask(
                  this.localId,
                  this.detail.projectId || this.projectId,
                  issueAgentPrompt(opt.task, this.detail),
                  this.environmentId
                );
              })
            },
            (opt: IssueAgentTaskOption, index: number) =>
              safeJsonKey([
                'agent',
                opt.task,
                opt.title,
                opt.subtitle,
                opt.disabled ? 1 : 0,
                this.localId,
                this.environmentId,
                this.projectId
              ], index)
          )
        }
        .width('100%')
      }
    }
  }

  @Builder
  activityTimelineSection() {
    if (this.detail !== undefined) {
      Column({ space: Space.xs }) {
        Text(this.activitySectionTitle())
          .fontSize(FontSize.caption)
          .lineHeight(LineHeight.caption)
          .fontColor($r('app.color.muted'))
          .padding({ left: Space.xxs, right: Space.xxs, top: Space.sm })
          .width('100%')

        if (this.commentsCursor !== null && this.commentsCursor.length > 0) {
          AppButton({
            label: this.olderCommentsLoading ? '正在加载更早评论…' : '加载更早评论',
            kind: 'secondary',
            compact: true,
            fill: true,
            loading: this.olderCommentsLoading,
            disabled: this.olderCommentsLoading,
            onTap: () => {
              void this.loadOlderComments();
            }
          })
        }

        if (this.olderCommentsError.length > 0) {
          Text(this.olderCommentsError)
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.danger'))
            .width('100%')
        }

        if (this.commentsUnavailableActive()) {
          Text('评论暂不可用')
            .fontSize(FontSize.callout)
            .lineHeight(LineHeight.callout)
            .fontColor($r('app.color.muted'))
            .width('100%')
            .padding(Space.md)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
        }

        if (this.timelineItems.length === 0) {
          if (!this.commentsUnavailableActive()) {
            Text('暂无评论或动态记录。')
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
              .padding(Space.md)
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.card)
          }
        } else {
          Column({ space: Space.xs }) {
            ForEach(
              this.timelineItems,
              (item: IssueTimelineItem) => {
                if (item.kind === 'comment' && item.comment !== undefined) {
                  Column({ space: Space.xs }) {
                    Row({ space: Space.xs }) {
                      Text(actorDisplayName(item.comment.author, '未知作者'))
                        .fontSize(FontSize.callout)
                        .lineHeight(LineHeight.callout)
                        .fontWeight(Weight.medium)
                        .fontColor($r('app.color.ink'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis })
                        .layoutWeight(1)
                      if (item.comment.internal === true) {
                        StatusBadge({ text: '内部备注', tone: 'warning' })
                      }
                      if (item.comment.createdAt.length > 0) {
                        Text(this.commentSubtitleTime(item.comment.createdAt))
                          .fontSize(FontSize.caption)
                          .lineHeight(LineHeight.caption)
                          .fontColor($r('app.color.muted_tertiary'))
                          .flexShrink(0)
                      }
                    }
                    .width('100%')
                    .alignItems(VerticalAlign.Center)

                    MarkdownView({
                      markdown: item.comment.body,
                      selectable: false,
                      onCopy: (val: string) => this.copyProtectedText(val),
                      onOpenLink: (url: string) => this.handleMarkdownLink(url),
                      onOpenImage: (url: string) => this.handleMarkdownLink(url)
                    })

                    if (
                      item.comment.reactions !== undefined &&
                      (this.commentReactionBadges(item.comment).length > 0 || this.activeAccess.react)
                    ) {
                      Flex({ wrap: FlexWrap.Wrap }) {
                        ForEach(
                          this.commentReactionBadges(item.comment),
                          (badge: IssueReactionBadge) => {
                            Button({ type: ButtonType.Normal, stateEffect: true }) {
                              Text(badge.emoji + ' ' + String(badge.count))
                                .fontSize(FontSize.caption)
                                .lineHeight(LineHeight.caption)
                                .fontWeight(badge.viewerHasReacted ? Weight.semibold : Weight.medium)
                                .fontColor(badge.viewerHasReacted ? $r('app.color.primary_text') : $r('app.color.ink'))
                            }
                            .height(26)
                            .padding({ left: 9, right: 9 })
                            .margin({ right: 6, bottom: 4 })
                            .backgroundColor(badge.viewerHasReacted ? $r('app.color.info_bg') : $r('app.color.control'))
                            .border({
                              width: Sizes.hairline,
                              color: badge.viewerHasReacted ? $r('app.color.primary') : $r('app.color.border'),
                              radius: Radius.full
                            })
                            .borderRadius(Radius.full)
                            .enabled(this.activeAccess.react && this.reactBusyKey.length === 0)
                            .onClick(() => {
                              if (this.activeAccess.react && item.comment !== undefined) {
                                void this.toggleReaction(badge.content, badge.viewerHasReacted, item.comment.id);
                              }
                            })
                          },
                          (badge: IssueReactionBadge, bIndex: number) =>
                            safeJsonKey([
                              'react-c',
                              item.comment ? item.comment.id : '',
                              badge.content,
                              badge.count,
                              badge.viewerHasReacted ? 1 : 0,
                              this.reactBusyKey,
                              this.activeAccess.react ? 1 : 0
                            ], bIndex)
                        )

                        if (this.activeAccess.react) {
                          Button({ type: ButtonType.Normal, stateEffect: true }) {
                            Text(
                              this.addReactionOpenTarget === item.comment.id ? '收起' : '+ 回应'
                            )
                              .fontSize(FontSize.caption)
                              .lineHeight(LineHeight.caption)
                              .fontColor($r('app.color.muted'))
                          }
                          .height(26)
                          .padding({ left: 9, right: 9 })
                          .margin({ right: 6, bottom: 4 })
                          .backgroundColor($r('app.color.card'))
                          .border({ width: Sizes.hairline, color: $r('app.color.border'), radius: Radius.full })
                          .borderRadius(Radius.full)
                          .enabled(this.reactBusyKey.length === 0)
                          .onClick(() => {
                            if (item.comment !== undefined) {
                              this.addReactionOpenTarget =
                                this.addReactionOpenTarget === item.comment.id ? '' : item.comment.id;
                            }
                          })
                        }
                      }
                      .width('100%')
                    }

                    if (this.activeAccess.react && this.addReactionOpenTarget === item.comment.id) {
                      Flex({ wrap: FlexWrap.Wrap }) {
                        ForEach(
                          this.commentReactionChoices(item.comment),
                          (choice: IssueReactionChoice) => {
                            Button({ type: ButtonType.Normal, stateEffect: true }) {
                              Text(choice.emoji)
                                .fontSize(FontSize.callout)
                            }
                            .height(28)
                            .padding({ left: 9, right: 9 })
                            .margin({ right: 6, bottom: 4 })
                            .backgroundColor(choice.reacted ? $r('app.color.info_bg') : $r('app.color.control'))
                            .border({
                              width: Sizes.hairline,
                              color: choice.reacted ? $r('app.color.primary') : $r('app.color.border'),
                              radius: Radius.full
                            })
                            .borderRadius(Radius.full)
                            .enabled(this.reactBusyKey.length === 0)
                            .onClick(() => {
                              if (item.comment !== undefined) {
                                void this.toggleReaction(choice.content, choice.reacted, item.comment.id);
                              }
                            })
                          },
                          (choice: IssueReactionChoice, cIndex: number) =>
                            safeJsonKey([
                              'add-react-c',
                              item.comment ? item.comment.id : '',
                              choice.content,
                              choice.reacted ? 1 : 0,
                              this.reactBusyKey
                            ], cIndex)
                        )
                      }
                      .width('100%')
                    }
                  }
                  .width('100%')
                  .padding(Space.md)
                  .backgroundColor(item.comment.internal === true ? $r('app.color.warning_bg') : $r('app.color.card'))
                  .border({
                    width: Sizes.hairline,
                    color: item.comment.internal === true ? $r('app.color.warning_border') : $r('app.color.border'),
                    radius: Radius.card
                  })
                  .borderRadius(Radius.card)
                  .alignItems(HorizontalAlign.Start)
                } else if (item.kind === 'event' && item.event !== undefined) {
                  Column({ space: 6 }) {
                    Row({ space: Space.xs }) {
                      Text(actorDisplayName(item.event.actor, '有人') + ' ' + issueEventSentence(item.event))
                        .fontSize(FontSize.caption)
                        .lineHeight(LineHeight.caption)
                        .fontColor($r('app.color.muted'))
                        .layoutWeight(1)
                      if (item.event.createdAt.length > 0) {
                        Text(this.commentSubtitleTime(item.event.createdAt))
                          .fontSize(FontSize.caption)
                          .lineHeight(LineHeight.caption)
                          .fontColor($r('app.color.muted_tertiary'))
                          .flexShrink(0)
                      }
                    }
                    .width('100%')
                    .alignItems(VerticalAlign.Top)

                    if (item.event.reference !== undefined) {
                      Button({ type: ButtonType.Normal, stateEffect: true }) {
                        Row({ space: 4 }) {
                          Text(
                            (item.event.reference.kind === 'pull-request' ? 'PR ' : '') +
                              item.event.reference.repository + '#' + String(item.event.reference.number)
                          )
                            .fontSize(FontSize.caption)
                            .lineHeight(LineHeight.caption)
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
                      .height(28)
                      .padding({ left: 10, right: 8 })
                      .constraintSize({ maxWidth: '100%' })
                      .clip(true)
                      .backgroundColor($r('app.color.info_bg'))
                      .border({ width: Sizes.hairline, color: $r('app.color.primary'), radius: Radius.full })
                      .borderRadius(Radius.full)
                      .onClick(() => {
                        if (item.event !== undefined && item.event.reference !== undefined) {
                          this.handleEventReferenceTap(item.event.reference);
                        }
                      })
                    }
                  }
                  .width('100%')
                  .padding({ left: Space.xs, right: Space.xs, top: 4, bottom: 4 })
                  .alignItems(HorizontalAlign.Start)
                }
              },
              (item: IssueTimelineItem, index: number) => {
                if (item.kind === 'comment' && item.comment !== undefined) {
                  return safeJsonKey([
                    'c',
                    item.comment.id,
                    item.comment.createdAt,
                    item.comment.body,
                    item.comment.internal === true ? 1 : 0,
                    item.comment.author?.login ?? '',
                    reactionSummarySignature(item.comment.reactions),
                    this.reactBusyKey,
                    this.addReactionOpenTarget === item.comment.id ? 1 : 0,
                    this.activeAccess.react ? 1 : 0,
                    this.nowMinute
                  ], index);
                }
                if (item.kind === 'event' && item.event !== undefined) {
                  const ref = item.event.reference;
                  return safeJsonKey([
                    'e',
                    item.event.id,
                    item.event.kind,
                    item.event.createdAt,
                    item.event.detail ?? '',
                    item.event.actor?.login ?? '',
                    ref !== undefined ? [ref.kind, ref.repository, ref.number, ref.url] : '',
                    this.localId,
                    this.environmentId,
                    this.projectId,
                    this.tracker,
                    this.host,
                    this.nowMinute
                  ], index);
                }
                return safeJsonKey(['t', item.key, index], index);
              }
            )
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  stickyCommentComposer() {
    if (this.canReadIssues && !this.accessRevoked && !this.permissionDenied && this.showCommentComposer && this.detail !== undefined) {
      Column({ space: Space.xs }) {
        if (!this.activeAccess.comment) {
          Text(this.activeAccess.blocked || '当前无权在此议题发表评论。')
            .fontSize(FontSize.caption)
            .lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted'))
            .width('100%')
            .padding({ top: 4, bottom: 4 })
        } else {
          if (this.detail.commentAudiences === true) {
            Row({ space: Space.xs }) {
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Text('内部备注')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(this.commentAudience === 'internal' ? Weight.semibold : Weight.medium)
                  .fontColor(this.commentAudience === 'internal' ? $r('app.color.warning') : $r('app.color.muted'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor(this.commentAudience === 'internal' ? $r('app.color.warning_bg') : $r('app.color.control'))
              .border({
                width: Sizes.hairline,
                color: this.commentAudience === 'internal' ? $r('app.color.warning_border') : $r('app.color.border'),
                radius: Radius.full
              })
              .borderRadius(Radius.full)
              .enabled(!this.commentSubmitting)
              .onClick(() => {
                this.setCommentAudience('internal');
              })

              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Text('公开回复')
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontWeight(this.commentAudience === 'public' ? Weight.semibold : Weight.medium)
                  .fontColor(this.commentAudience === 'public' ? $r('app.color.primary_text') : $r('app.color.muted'))
                  .maxLines(1)
              }
              .height(28)
              .padding({ left: 10, right: 10 })
              .backgroundColor(this.commentAudience === 'public' ? $r('app.color.info_bg') : $r('app.color.control'))
              .border({
                width: Sizes.hairline,
                color: this.commentAudience === 'public' ? $r('app.color.primary') : $r('app.color.border'),
                radius: Radius.full
              })
              .borderRadius(Radius.full)
              .enabled(!this.commentSubmitting)
              .onClick(() => {
                this.setCommentAudience('public');
              })
            }
            .width('100%')
            .alignItems(VerticalAlign.Center)
          }

          Row({ space: Space.xs }) {
            TextArea({
              placeholder: this.detail.commentAudiences === true && this.commentAudience === 'internal'
                ? '添加仅团队可见的内部备注…'
                : '发表评论…',
              text: this.commentBody
            })
              .layoutWeight(1)
              .constraintSize({ minHeight: 42, maxHeight: 120 })
              .maxLength(ISSUE_COMMENT_MAX_BODY)
              .fontSize(FontSize.body)
              .fontColor($r('app.color.ink'))
              .placeholderColor($r('app.color.placeholder'))
              .backgroundColor(
                this.detail.commentAudiences === true && this.commentAudience === 'internal'
                  ? $r('app.color.warning_bg')
                  : $r('app.color.input_bg')
              )
              .border({
                width: Sizes.hairline,
                color: this.detail.commentAudiences === true && this.commentAudience === 'internal'
                  ? $r('app.color.warning_border')
                  : $r('app.color.input_border'),
                radius: Radius.card
              })
              .borderRadius(Radius.card)
              .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
              .enabled(!this.commentSubmitting)
              .onChange((val: string) => {
                if (!this.doesDraftOwnerMatchLive(this.connection)) {
                  this.syncDraftIdentity(this.connection);
                  this.syncViewState();
                  return;
                }
                if (val === this.commentBody) return;
                this.commentBody = val;
                this.persistCommentDraft(val);
              })

            AppButton({
              label: this.commentSubmitting ? '发送中' : '发送',
              kind: 'primary',
              compact: true,
              loading: this.commentSubmitting,
              disabled: this.commentSubmitting || this.commentBody.trim().length === 0,
              onTap: () => {
                void this.submitComment();
              }
            })
          }
          .width('100%')
          .alignItems(VerticalAlign.Bottom)
        }
      }
      .width('100%')
      .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.sm })
      .backgroundColor($r('app.color.card'))
      .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.border') } })
      .alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  detailScrollBody() {
    Scroll() {
      Column({ space: Space.sm }) {
        if (!this.canReadIssues || (this.detail === undefined && this.summary === undefined)) {
          if (this.environmentMismatch) {
            Column({ space: Space.sm }) {
              Text('环境身份不匹配')
                .fontSize(FontSize.headline)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
              Text(this.error || '目标环境身份不匹配，已取消加载')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.danger'))
                .textAlign(TextAlign.Center)
              AppButton({
                label: '返回',
                kind: 'secondary',
                compact: true,
                onTap: () => this.onBack()
              })
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(HorizontalAlign.Center)
          } else if (this.loading || this.permissionPending) {
            Row({ space: Space.xs }) {
              LoadingProgress().width(20).height(20).color($r('app.color.muted'))
              Text(this.permissionPending ? '会话权限尚未确认，正在确认读取权限…' : '正在加载议题详情…')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.muted'))
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .justifyContent(FlexAlign.Center)
          } else if (this.isOffline) {
            Column({ space: Space.sm }) {
              Text('当前环境离线')
                .fontSize(FontSize.headline)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
              Text(this.error || '当前环境未连接，已清除本地缓存详情，连接恢复后将自动重新加载。')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.muted'))
                .textAlign(TextAlign.Center)
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadDetail(true);
                }
              })
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(HorizontalAlign.Center)
          } else if (this.issuesUnsupported) {
            Column({ space: Space.sm }) {
              Text('暂不支持议题功能')
                .fontSize(FontSize.headline)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
              Text(this.error || '当前服务端暂不支持议题功能。')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.muted'))
                .textAlign(TextAlign.Center)
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadDetail(true);
                }
              })
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(HorizontalAlign.Center)
          } else if (this.error.length > 0) {
            Column({ space: Space.sm }) {
              Text('无法加载此议题')
                .fontSize(FontSize.headline)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
              Text(this.error)
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.danger'))
                .textAlign(TextAlign.Center)
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadDetail(true);
                }
              })
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(HorizontalAlign.Center)
          } else {
            Column({ space: Space.sm }) {
              Text('暂无法查看此议题')
                .fontSize(FontSize.headline)
                .fontWeight(Weight.semibold)
                .fontColor($r('app.color.ink'))
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadDetail(true);
                }
              })
            }
            .width('100%')
            .padding(Space.lg)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(HorizontalAlign.Center)
          }
        } else {
          this.identityCard()

          if (this.mutationError.length > 0) {
            Text(this.mutationError)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.danger'))
              .width('100%')
              .padding(Space.sm)
              .backgroundColor($r('app.color.danger_bg'))
              .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
              .borderRadius(Radius.tool)
          }

          if (this.mutationNotice.length > 0) {
            Text(this.mutationNotice)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.primary_text'))
              .width('100%')
              .padding(Space.sm)
              .backgroundColor($r('app.color.info_bg'))
              .borderRadius(Radius.tool)
          }

          if (this.error.length > 0) {
            Row({ space: Space.xs }) {
              Text(this.error)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.danger'))
                .layoutWeight(1)
              AppButton({
                label: '重试',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  void this.loadDetail(true);
                }
              })
            }
            .width('100%')
            .padding(Space.sm)
            .backgroundColor($r('app.color.danger_bg'))
            .border({ width: Sizes.hairline, color: $r('app.color.danger_border'), radius: Radius.tool })
            .borderRadius(Radius.tool)
            .alignItems(VerticalAlign.Center)
          }

          this.inlineEditCard()
          this.candidatePickerCard()

          if (this.detail === undefined) {
            Row({ space: Space.xs }) {
              LoadingProgress().width(18).height(18).color($r('app.color.muted'))
              Text(this.permissionPending ? '正在确认读取权限…' : '正在加载正文与动态…')
                .fontSize(FontSize.callout)
                .fontColor($r('app.color.muted'))
            }
            .width('100%')
            .padding(Space.md)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .alignItems(VerticalAlign.Center)
          } else {
            this.descriptionCard()
            this.linkedPullRequestsCard()
            this.linkedThreadsCard()
            this.linkedWorkflowRunsCard()
            this.agentAssistCard()
            this.activityTimelineSection()
          }
        }
      }
      .width('100%')
      .padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.xl })
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .layoutWeight(1)
    .scrollBar(BarState.Off)
    .align(Alignment.TopStart)
  }

  build() {
    Column({ space: 0 }) {
      this.topHeader()
      if (this.accessRevoked || this.permissionDenied) {
        this.restrictedCard()
      } else {
        this.detailScrollBody()
        this.stickyCommentComposer()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .foregroundColor($r('app.color.ink'))
  }
}
