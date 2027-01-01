import { peekShortcut, consumeShortcut } from '../services/ShortcutInbox';
import { DraftDefaults, readDraftDefaults } from '../protocol/DraftDefaults';
import { registerSharedFile } from '../services/ShareCache';
import { AndroidDevicePanel } from '../components/AndroidDevicePanel';
import { LengthMetrics } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import {
  ChatSearchMatch,
  chatMessageListIndex,
  chatScrollStepVp,
  findChatSearchMatches,
  isReservedAppShortcutKey,
  KEY_ESCAPE,
  KeyboardCommands,
  KeyboardContext,
  KeyboardFocusZone,
  KeyboardInput,
  parseJumpThreadAction,
  resolveFocusedThreadEntry,
  shouldShowListSelectionHighlight,
  stepChatSearchIndex,
  stepFocusedThreadEntry,
  threadFocusKey,
  VisibleThreadListEntry,
  visibleThreadListEntries
} from '../protocol/Keyboard';
import { followUpDelivery } from '../protocol/Settings';
import { DevicePickerPanel } from '../components/DevicePickerPanel';
import { DevicePreviewPanel } from '../components/DevicePreviewPanel';
import { DevicePreviewChoice, DeviceStreamAccess, parseDeviceSession, safeDeviceHubBase } from '../protocol/DevicePreview';
import { ComposerVoiceBanner, ComposerVoiceBar } from '../components/ComposerVoiceBar';
import { FloatingVoicePill } from '../components/FloatingVoicePill';
import { ReadAloudBar } from '../components/ReadAloudBar';
import { PromptSuggestionBar } from '../components/PromptSuggestionBar';
import {
  PromptSuggestionRunEligibility,
  resolvePromptSuggestionRunEligibility
} from '../protocol/PromptSuggestion';
import {
  BatchTriageOutcome,
  buildThreadGroupSetCommand,
  listedThreadGroups,
  newestAgentSidebarRowLayout,
  parseThreadGroup,
  planThreadGroupEdits,
  sameThreadGroup,
  SidebarRowLayout,
  ThreadGroup,
  ThreadGroupDraft,
  ThreadGroupHeading,
  ThreadGroupIcon,
  threadGroupEditTargets,
  threadGroupIcons,
  threadGroupPinTargets,
  ThreadListSectionKind,
  toggleThreadGroupCollapse
} from '../protocol/ThreadGroups';
import { ReadAloudSettings } from '../protocol/ReadAloud';
import { readAloudController, ReadAloudSpeakOptions } from '../services/ReadAloudController';
import {
  ComposerVoiceSlotLayout,
  createInitialVoiceSessionSnapshot,
  isVoiceMicrophoneActive,
  isVoiceSessionActive,
  parseVoiceOwnerKey,
  resolveComposerVoiceSlotLayout,
  shouldShowFloatingVoicePill,
  VoiceDraftCommitStatus,
  VoiceDraftSnapshot,
  VoiceSessionSnapshot,
  VoiceTextSelection
} from '../protocol/Voice';
import { VoiceSendEntrySnapshot } from '../protocol/VoiceProtocol';
import { voiceSession, VoicePermissionResult } from '../services/VoiceSession';
import {
  NotificationEnvironmentCandidate,
  NotificationTarget,
  notificationTargetKey,
  resolveNotificationEnvironment
} from '../protocol/LocalNotifications';
import {
  configureNotificationTargets,
  lastObservedNotificationChangeSeq,
  observeShellNotifications,
  pauseObservedNotificationEnvironment,
  peekNotificationEntry,
  peekNotificationTarget,
  clearNotificationTarget,
  setVisibleNotificationThread
} from '../services/LocalNotifications';
import { onPrivacyConsentAcceptedForPush } from '../services/PushRegistration';
import { PreviewPanel } from '../components/PreviewPanel';
import { image } from '@kit.ImageKit';
import { PreviewCaptureAttachment, PreviewTab, previewTabs, PreviewResizeViewport, PreviewViewport, PreviewZoomResult,
  previewResizeInput, verifyPreviewResize, previewZoomInput, previewZoomTarget, verifyPreviewZoom, previewNeedsZoomRepair, repairPreviewZoom100,
  ThreadPreviewTabsState, emptyThreadPreviewTabsState, applyPreviewListResult, applyPreviewEvent } from '../protocol/Preview';
import { ShareImportPanel } from '../components/ShareImportPanel';
import { loadStagedShareThumbnail, peekIncomingShare, removeIncomingShare, removeIncomingShareAttachment, withStagedShareAttachment } from '../services/ShareInbox';
import { IncomingShareAttachment, MAX_SHARED_TEXT_CHARS, SharePart, shareDraftText } from '../protocol/IncomingShare';
import { TerminalPanel } from '../components/TerminalPanel';
import { TerminalSize, terminalInput, terminalAccess } from '../protocol/Terminal';
import {
  TaskSettings, ModelSelection, OptionSelection, ProviderRuntimeModeLimit, QueuedRun, queuedRuns, validateTaskSettings, modelOptionsSummary,
  ModelFavoriteEntry,
  CompactEditorGeometry, ExpandedModelLayout, shouldExpandComposer, resolveCompactEditorGeometry, layoutExpandedModelControl,
  composerAttachmentKind
} from '../protocol/Composer';
import { BranchView, branches, ComposerContextRecord, ComposerDraft, composerDraftLabel, composerDraft, contextRecord,
  draftSettings, emptyWorkspace, DraftWorkspace, mergeBranchPages, switchDraftWorkspaceMode, draftWorkspaceForBranch, mentionContext, skillContext, attachmentLimitError,
  terminalContext, R4_MAX_CONTEXT_RECORDS,
  BranchView as R4Branch, proposedPlans, PlanView, SubagentView, GuestShareView, GuestMessageView,
  BackgroundTaskView, tokenUsage, TokenUsage, DraftAttachment } from '../protocol/R4';
import {
  ComposerInlineTrigger, deterministicEnvironmentContext, deterministicFileContext,
  deterministicPullRequestContext, deterministicSkillContext, deterministicThreadContext,
  detectInlineMentionTrigger, extractMentionModelCandidates, formatComposerModelMention,
  matchMentionEnvironments, matchMentionModels, matchMentionPullRequests, matchMentionSkillNames,
  matchMentionThreads, MentionEnvironmentCandidate, MentionFileEntry, mentionFileItems,
  MentionItem, MentionPullRequestCandidate, parseComposerContextHref, parseMentionQuery,
  replaceTextRange
} from '../protocol/Mentions';
import { draftStore } from '../storage/DraftStore';
import { ComposerCommandPanel } from '../components/ComposerCommandPanel';
import { ComposerAttachmentStrip } from '../components/ComposerAttachmentStrip';
import { ComposerMentionPopover } from '../components/ComposerMentionPopover';
import { ThreadExtrasPanel } from '../components/ThreadExtrasPanel';
import { FloatingStatusCapsule } from '../components/FloatingStatusCapsule';
import { ThreadAgentsPanel } from '../components/ThreadAgentsPanel';
import { ThreadBackgroundWorkPanel } from '../components/ThreadBackgroundWorkPanel';
import {
  BACKGROUND_WORK_STOP_RETRY_AFTER_MS,
  BackgroundStopRequest,
  DelayedConnectionUiState,
  deriveFloatingCapsuleModel,
  emptyFloatingCapsule,
  FloatingCapsuleModel,
  initialDelayedConnectionUiState,
  isBackgroundWorkStopPending,
  PendingBackgroundTaskView,
  runStopRequested,
  stepDelayedConnectionUi
} from '../protocol/FloatingStatus';
import { MessageFooter } from '../components/MessageFooter';
import { CollapsibleUserMessageBody } from '../components/CollapsibleUserMessageBody';
import { MessageWorkSlot, ThreadActivity, ThreadThinkingRow } from '../components/ThreadActivity';
import {
  ActivityLine, buildMessageFooterMap, deriveLiveThinkingRow, emptyLiveThinkingRow, emptyWorkMap,
  extractHandoffRequests, formatMessageTimestamp, groupWorkByMessage, HandoffRequestView,
  isPlainUserText, LiveThinkingRow,
  MessageFooterMeta, MessageWorkMap, toggleExpandedUserMessage, TurnWorkGroup, visibleWorkItems
} from '../protocol/ThreadItems';
import { HtmlRenderEntry, htmlRenderFileName, HtmlRenderImageItem, HtmlRenderImageRequest } from '../protocol/HtmlRender';
import { HtmlRenderWebView } from '../components/HtmlRenderView';
import { classifyMarkdownLink, resolveFileLinkForWorkspace, ThreadLinkTarget } from '../protocol/MarkdownLinks';
import { isHtml } from '../protocol/Files';
import { TaskSettingsPanel } from '../components/TaskSettingsPanel';
import { QueuePanel } from '../components/QueuePanel';
import { PeerLinkForm } from '../components/PeerLinkForm';
import { LinkMachine, linkReachableAddresses, linkOrigin } from '../protocol/LinkTarget';
import { LinkedEnvironmentGroup } from '../components/LinkedEnvironmentsSection';
import { takePairingLink } from '../services/PairingInbox';
import { PairingTarget, pairingFormTarget, pairingOriginOf, parsePairingLink } from '../protocol/Pairing';
import { formatWorktreeLayoutError } from '../protocol/WorktreeSettings';
import { AttachmentPicker } from '../services/AttachmentPicker';
import { ATTACHMENT_MEMORY_CAP_BYTES, client, bindClient, T3Client } from '../services/T3Client';
import { environments, EnvironmentRegistry } from '../services/EnvironmentRegistry';
import { EnvironmentEntry, environmentRoutes, DirectRoute } from '../protocol/Environment';
import { ConnectionsPanel } from '../components/ConnectionsPanel';
import { PairingScanCard } from '../components/PairingScanCard';
import { ChatAttachment, ChatMessage, configEnvironmentId, objects, optionalRecord, parseModelSelection, record, text } from '../protocol/Wire';
import { MarkdownMediaBlock, MarkdownView } from '../components/MarkdownView';
import { classifyMarkdownMediaSource, parseToolOutputImageSource, ResolvedMarkdownMedia } from '../protocol/Markdown';
import { canSaveToPhotoGallery, mediaCopyLabel, mediaCopyValue, mediaFileName } from '../protocol/MediaTransfer';
import {
  decodeDataUriBytes,
  readLocalFileUriBytes,
  saveBytesToDocumentPicker,
  saveBytesToPhotoGallery,
  saveStreamToDocumentPicker,
  shareBytesWithSystemSheet
} from '../services/MediaActions';
import { FilesPanel } from '../components/FilesPanel';
import { ReviewPanel } from '../components/ReviewPanel';
import { GitPanel } from '../components/GitPanel';
import { PullRequestRow } from '../protocol/R5';
import { PullRequestsPanel, PullRequestOpenTarget } from '../components/PullRequestsPanel';
import { IssuesPanel, IssuesPanelController, IssueOpenTarget } from '../components/IssuesPanel';
import {
  isGitHostIssueTracker,
  isIssueAuthorizationError,
  isIssueUnavailableError,
  issueSafeWebUrl,
  issueSessionIdentityKey,
  issueSessionPrincipalKey,
  IssueSummaryEntry,
  IssueSummaryRef
} from '../protocol/Issues';
import { WorkflowsPanel, WorkflowEnvironmentSnapshotEntry } from '../components/WorkflowsPanel';
import { WorkflowRunPanel } from '../components/WorkflowRunPanel';
import {
  applyWorkflowRunsUpdate,
  isWorkflowAccessDeniedOrDisabledError,
  isWorkflowDisabledError,
  parseWorkflowCounts,
  parseWorkflowRunsUpdate,
  workflowNeedsYouCount,
  WorkflowCounts,
  WorkflowRunSubject,
  WorkflowRunsSnapshot,
  workflowReferenceIssue,
  workflowReferencePullRequest,
  workflowReferenceThreadId,
  workflowSafeWebUrl
} from '../protocol/Workflows';
import { picker, fileIo, fileUri } from '@kit.CoreFileKit';
import { systemShare } from '@kit.ShareKit';
import { Attachment, Choice, ModelChoice, ActionCard, cards, LinkRequestView, linkRequests, linkAccessChoices } from '../protocol/Core';
import { MessageSource } from '../components/MessageSource';
import { HostPressurePill } from '../components/HostPressurePill';
import {
  buildStrainedMachineViews,
  hideHostPressure,
  HostPressureHide,
  HostPressureMachineInput,
  StrainedMachineView
} from '../protocol/HostPressure';
import {
  buildProjectLookupMap,
  computeNextSnoozeBoundaryMs,
  computeSearchHitsSignature,
  computeTurnableThreads,
  computeWorkspaceRebuildSignature,
  equalBooleanRecord,
  WorkspaceEnvSignatureEntry
} from '../protocol/ThreadListPerf';
import { RequestCard } from '../components/RequestCard';
import { pasteboard } from '@kit.BasicServicesKit';
import { abilityAccessCtrl, common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { cloud, CloudEnvironmentView, CloudManager, prepareCloud } from '../services/CloudManager';
import { startNetworkMonitor } from '../services/NetworkMonitor';
import { acceptPrivacyConsent, PRIVACY_POLICY_DETAIL, PRIVACY_POLICY_SUMMARY } from '../services/PrivacyConsent';
import { CloudAccountPanel } from '../components/CloudAccountPanel';
import { takeCloudCallback } from '../services/CloudCallbackInbox';
import { advanceConnectDeviceWatermark, ClerkSsoProvider, CloudDevice, CloudPairingLink, ConnectDeviceWatermark,
  connectNewDeviceAlert, DEFAULT_SSO_PROVIDERS, deviceApprovalPrompts, enqueuePendingNewDeviceAlert,
  PendingNewDeviceAlert, takePendingNewDeviceAlert, unseenConnectDevices } from '../protocol/Cloud';
import { ConnectDevicesSeenStore } from '../storage/CloudPrefsStore';
import {
  ArchiveEnvironmentEntry, ArchiveProjectGroup, HistoricalMessageJumpTarget, isProviderNativeReadOnlySubagent, PreferredProjectRefInput, ProjectFaviconRef, ProjectFolderGroup, ProjectGroup, ProjectIconView, ProjectView, ScopedProject, ScopedThread, ThreadCapabilities, groupProjectFaviconTargets,
  ThreadHandoffView, ThreadProjectRef, ThreadShelfState, ThreadView, attachPendingSubagentRequests, buildArchiveGroups, buildBoringProjectFolderScopes, buildProjectFolderSections, buildProjectGroups, buildThreadShelves,
  isListedThread, newTaskDestination, pickableProjectGroups, projectGroupRefs, projectView, resolveDraftEnvironmentSwitchTarget, samePath, scopedProjectView, scopedThreadView,
  sortProjectGroups, threadCanArchive, threadCanSnooze, threadComposerReadOnlyReason, threadHandoffClosesComposer, threadIsSettled, threadView, topOfPinnedRun
} from '../protocol/Projects';
import {
  WorktreeRepositoryChoice,
  resolveWorktreeRepositorySelection,
  worktreeRepositoryChoices
} from '../protocol/ThreadRepositories';
import {
  extractLinkedEnvironmentIdsFromThread,
  linkedManualReasonMessage,
  LinkedThreadTarget,
  ParsedThreadLink,
  parseThreadLinkHref,
  PeerLinkName,
  peerLinkRemoveMessage,
  prepareLinkedEnvironmentConnection,
  resolveLinkedThreadOpen,
  threadLinkCandidates
} from '../protocol/LinkedThread';
import {
  AgentFeedbackAnswer,
  AgentFeedbackRequestView,
  agentFeedbackErrorMessage,
  parseAgentFeedbackRequests
} from '../protocol/AgentFeedback';
import { FeedbackRequestCard } from '../components/FeedbackRequestCard';
import {
  extractMcpAppEntries,
  McpAppEntry,
  McpSignInNoticeView,
  parseMcpSignInNotices
} from '../protocol/McpApp';
import { McpSignInPanel } from '../components/McpSignInPanel';
import { McpAppView } from '../components/McpAppView';
import { LinkedThreadPanel } from '../components/LinkedThreadPanel';
import { RelayHostRequestView } from '../protocol/RelayHostRequests';
import {
  DirectEndpointCandidate,
  extractThreadMissingWorkspacePath,
  planHandoffDraftTransfer,
  ThreadHandoffProjectChoice
} from '../protocol/ThreadHandoff';
import { HandoffRequestCard, WorkspaceRecoveryBanner } from '../components/HandoffRequestCard';
import {
  detectSecretPasteKind,
  secretPasteScopeKey,
  secretPasteScopeMatches,
  SecretPasteScopeSnapshot
} from '../protocol/PastedSecrets';
import { SecretPasteSheet } from '../components/SecretPasteSheet';
import {
  parseSideThreadOpenTarget,
  popSideThreadReturn,
  pushSideThreadReturn,
  resolveSideThreadOpenTarget,
  sideChatsForThread,
  sideThreadKindOf,
  SideThreadKind,
  SideThreadOpenIntent,
  SideThreadReturnPoint,
  SideThreadTarget
} from '../protocol/SideThread';
import { SideThreadPanel } from '../components/SideThreadPanel';
import { LinkSeveralEnvironmentsPanel } from '../components/LinkSeveralEnvironmentsPanel';
import {
  FrozenProjectDeleteTarget, ProjectDeleteOutcome, WorkspaceActions, WorkspaceSearchResult, WorkspaceUndo
} from '../services/Workspace';
import {
  localModelFavorites,
  rememberThreadProject,
  saveWorkspacePreferences,
  setCollapsedProjectFolders,
  setDisplayOrientation,
  setHomeReviewSubTab,
  setLocalModelFavorite,
  setSplitSidebarCollapsed,
  setToggledThreadGroups,
  setWorkingShelfEnabled,
  localHostPressureDismissals,
  saveHostPressureDismissals,
  subscribeWorkspacePrefs,
  workspacePrefs
} from '../services/WorkspacePrefs';
import {
  applySavedDisplayOrientation,
  toggleQuickOrientation,
  updateFallbackRootArea
} from '../services/WindowLayout';
import {
  CHAT_READING_MAX_WIDTH_VP,
  resolveChatComposerPaddingBottom,
  resolveHomeBottomBarContentInset,
  resolveHomeBottomBarPaddingBottom,
  resolveRailActiveTab,
  resolveSheetHeight,
  resolveSheetKind,
  resolveSplitSidebarMode,
  resolveUndoNoticeLayout,
  UndoNoticeLayout
} from '../protocol/Layout';
import { ThreadList } from '../components/ThreadList';
import { ProjectPicker } from '../components/ProjectPicker';
import { AddProjectPanel } from '../components/AddProjectPanel';
import { ProjectOverviewPanel } from '../components/ProjectOverviewPanel';
import { ArchivePanel } from '../components/ArchivePanel';
import { SettingsPanel } from '../components/SettingsPanel';
import { UsagePanel } from '../components/UsagePanel';
import { SnoozePanel } from '../components/SnoozePanel';
import { ThreadRenamePanel } from '../components/ThreadRenamePanel';
import { ThreadGroupEditPanel } from '../components/ThreadGroupEditPanel';
import { ThreadGroupAssignPanel } from '../components/ThreadGroupAssignPanel';
import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { TopBar } from '../components/ui/TopBar';
import { GroupCard } from '../components/ui/GroupCard';
import { FormRow } from '../components/ui/FormRow';
import { IconButton } from '../components/ui/IconButton';
import { composerModelShortName, providerLogoKind } from '../protocol/ThreadRow';
import { AppButton } from '../components/ui/AppButton';
import { ProjectMonogram } from '../components/ui/ProjectMonogram';
import { ProviderLogo } from '../components/ui/ProviderLogo';
import { HomeBottomBar, HomeBottomFadeMask, HomeTab } from '../components/ui/HomeBottomBar';
import { UndoNoticeBanner } from '../components/ui/UndoNoticeBanner';
import { WorkspaceNavRail } from '../components/ui/WorkspaceNavRail';

interface PreviewViewportPayload { _tag: string; width: number; height: number; }
interface DeviceActionPayload { hostId: string; deviceId: string; type: string; value: string; }
interface DeviceOpenPayload { threadId: string; hostId: string; deviceId: string; platform: string; boot: boolean; }
interface PreviewRefPayload { threadId: string; tabId?: string; }
interface PreviewOpenPayload { threadId: string; url: string; runtime: string; viewport: PreviewViewportPayload; }
interface TerminalRefPayload { threadId: string; terminalId: string; }
interface TerminalAttachPayload { threadId: string; terminalId: string; cwd: string; cols: number; rows: number; resume: boolean; restartIfNotRunning: boolean; maxHistoryBytes: number; }
interface TerminalResizePayload { threadId: string; terminalId: string; cols: number; rows: number; }
interface MentionSearchThreadsPayload { query: string; limit: number; titlesOnly: boolean; }
interface MentionGroupsView {
  threads: MentionItem[];
  environments: MentionItem[];
  models: MentionItem[];
  files: MentionItem[];
  skills: MentionItem[];
  pullRequests: MentionItem[];
}
interface PendingSearchJumpEntry {
  threadKey: string;
  entryId: string;
  query: string;
  seq: number;
  inFlight: boolean;
  searchCompleted: boolean;
  pagedOlder: boolean;
}
interface TerminalClosePayload { threadId: string; terminalId: string; deleteHistory: boolean; }
interface GroupMemberChange { thread: ScopedThread; group: ThreadGroup | null; }
interface ProjectUpdatePatch { title?: string; pinned?: boolean; archived?: boolean; }
interface ShareUploadPlan {
  shareId: number; draftId: string; localId: string; environmentId: string; projectId: string;
  uploaded: Map<string, DraftAttachment>;
}
interface NotificationOpenTargetState {
  status: 'ready' | 'wait' | 'fatal';
  message: string;
  entry?: EnvironmentEntry;
  owner?: T3Client;
  ownerGen: number;
}
interface NotificationResolvedThread {
  thread: ScopedThread | undefined;
  isArchived: boolean;
}

interface MediaCacheEntry {
  full: string;
  mtime: number;
}

interface WorktreeDraftRecovery {
  localId: string;
  projectId: string;
  prompt: string;
  context: ComposerContextRecord[];
  settings: TaskSettings;
  workspace: DraftWorkspace;
}

interface WorkflowThreadReturnTarget {
  localId: string;
  environmentId: string;
  runId: string;
  history: string[];
  returnPage: string;
}

interface IssueThreadReturnTarget {
  returnPage: 'home-issues' | 'issues' | 'project-issues';
}

interface WorkflowBadgeCandidate {
  tier: number;
  seq: number;
  lastAt: number;
  count: number;
}

interface SecretPastePin {
  owner: T3Client;
  scope: SecretPasteScopeSnapshot;
}

@Entry
@Component
struct Index {
  private keyboard: KeyboardCommands = new KeyboardCommands();
  private lastHandledKeyStamp: string = '';
  private composerController: TextAreaController = new TextAreaController();
  private threadListScroller: Scroller = new Scroller();
  private savedThreadListScrollY: number = 0;
  private savedThreadListFirstIndex: number = 0;
  private threadSearchController: TextInputController = new TextInputController();
  private chatSearchController: TextInputController = new TextInputController();
  @State composerFocused: boolean = false;
  @State composerExpanded: boolean = false;
  @State composerRowWidth: number = 0;
  @State composerAreaHeight: number = 0;
  @State compactSlotLeft: number = 0;
  @State compactSlotWidth: number = 0;
  @State expandedModelSlotWidth: number = 0;
  @State searchFocused: boolean = false;
  @State keyboardFocusZone: KeyboardFocusZone = 'list';
  @State keyboardNavHighlight: boolean = false;
  @State listFocusedThreadKey: string = '';
  @State chatSearchOpen: boolean = false;
  @State chatSearchFocused: boolean = false;
  @State chatSearchQuery: string = '';
  @State chatSearchIndex: number = -1;
  @State chatSearchMatchCount: number = 0;
  @State chatSearchActiveMessageId: string = '';
  @State chatSearchMatchMap: Record<string, boolean> = {};
  private chatSearchMatches: ChatSearchMatch[] = [];
  private composingText: boolean = false;
  private searchComposingText: boolean = false;
  private chatSearchComposingText: boolean = false;
  private composerPreviewText: string = '';
  private lastComposerEditorHeight: number = 0;

  @StorageLink('t3PrivacyAccepted') privacyAccepted: boolean = true;
  @State privacyDetailExpanded: boolean = false;
  @StorageLink('t3ShortcutGeneration') @Watch('openShortcut') shortcutGeneration: number = 0;
  private shortcutOpening: boolean = false;
  private shortcutDraftsLoaded: boolean = false;
  @StorageLink('t3NotificationTargetRevision') @Watch('openNotificationTarget') notificationRevision: number = 0;
  private openingNotification: boolean = false;
  private notificationReconnectTriggeredRevision: number = 0;
  @State voiceSnapshot: VoiceSessionSnapshot = createInitialVoiceSessionSnapshot();
  private unsubscribeVoiceSession: (() => void) | undefined = undefined;
  private lastVoiceComposerKey: string = '';
  private voiceCursorResetPending: boolean = false;
  private pendingVoiceCaretPos: number = -1;
  private pendingVoiceCaretSeq: number = 0;
  @StorageLink('t3IncomingShareRevision') @Watch('shareChanged') shareRevision: number = 0;
  @State shareId: number = 0;
  @State shareParts: SharePart[] = [];
  @State shareAttachments: IncomingShareAttachment[] = [];
  @State shareDestination: string = '';
  @State shareError: string = '';
  @State savingShare: boolean = false;
  @State uploadingShare: boolean = false;
  @State shareUploadedCount: number = 0;
  private shareUploadPlan: ShareUploadPlan | undefined = undefined;
  private shareUploadOwner: T3Client | undefined = undefined;
  private shareUploadCancelled: boolean = false;
  private shareLocalId: string = '';
  private shareProjectId: string = '';
  private choosingShare: boolean = false;
  private startingNewTask: boolean = false;

  @StorageLink('t3CloudRevision') @Watch('cloudChanged') cloudRevision: number = 0;
  @StorageLink('t3CloudCallbackRevision') @Watch('incomingCloudCallback') cloudCallbackRevision: number = 0;
  @StorageLink('t3Foreground') @Watch('refreshLinkedOnForeground') appForeground: boolean = true;
  @State linkedGroups: LinkedEnvironmentGroup[] = [];
  private linkedSignature: string = '';
  private linkedGeneration: number = 0;
  @StorageLink('t3PairingRevision') @Watch('incomingPairing') pairingRevision: number = 0;
  private alive: boolean = false;
  @State @Watch('syncVoiceFocus') selectedLocalId: string = '';
  @State environmentFilter: string = '';
  @State threadSortOrder: string = 'updated_at';
  @State scopedThreads: ScopedThread[] = [];
  @State scopedProjects: ScopedProject[] = [];
  @State projectFilterId: string = '';
  @State projectFilterLocalId: string = '';
  @State projectFilterKey: string = '';
  @State projectFilterRefs: string[] = [];
  @State projectFilterLabel: string = '所有项目';
  @State projectGroups: ProjectGroup[] = [];
  @State shelves: ThreadShelfState = {
    pinned: [], active: [], working: [], snoozed: [], settled: [], matches: [],
    workingShelfEnabled: true, workingCount: 0, snoozedCount: 0, settledCount: 0
  };
  @State threadCapabilities: Record<string, ThreadCapabilities> = {};
  @State turnableThreads: Record<string, boolean> = {};
  @State threadQuery: string = '';
  @State threadSearchHits: Record<string, string> = {};
  @State nowMs: number = Date.now();
  @State pickerEnvironmentId: string = '';
  @State pickerQuery: string = '';
  @State addProjectEnvironmentId: string = '';
  @State addProjectReturn: string = 'choose-project';
  @State projectPickerReturn: string = 'sessions';
  @State overviewGroupKey: string = '';
  @State archiveGroups: ArchiveProjectGroup[] = [];
  @State archiveEnvironmentId: string = '';
  @State archiveQuery: string = '';
  @State archiveSort: string = 'newest';
  @State archiveLoading: boolean = false;
  @State snoozeThread: ScopedThread | undefined = undefined;
  @State renameThread: ScopedThread | undefined = undefined;
  @State undoNotice: WorkspaceUndo | undefined = undefined;
  @State settledLimit: number = 10;
  @State workingExpanded: boolean = false;
  @State snoozedExpanded: boolean = false;
  @State settledExpanded: boolean = true;
  private workspaceActions: WorkspaceActions | undefined = undefined;
  private searchGeneration: number = 0;
  private searchTimer: number = 0;
  private archiveGeneration: number = 0;
  private archiveSnapshots: Record<string, Object> = {};
  private clockTimer: number = 0;
  private snoozeTimer: number = 0;
  private undoTimer: number = 0;
  @State environmentEntries: EnvironmentEntry[] = [];
  @State environmentStatuses: Record<string, string> = {};
  @State environmentReady: Record<string, boolean> = {};
  @State environmentApprovalCodes: Record<string, string> = {};
  @State loaded: boolean = false;
  @State canResumeLatestRun: boolean = false;
  private pickers: Map<string, AttachmentPicker> = new Map();
  @State linkItems: LinkRequestView[] = [];
  @State feedbackItems: AgentFeedbackRequestView[] = [];
  @State mcpSignInNotices: McpSignInNoticeView[] = [];
  @State activeMcpSignIn: McpSignInNoticeView | undefined = undefined;
  private mcpSignedInAtByScope: Record<string, Record<string, number>> = {};
  private mcpGatewaySignedInByEnv: Record<string, string[]> = {};
  private mcpGatewayProbeKey: string = '';
  private mcpGatewaySignInServer: string = '';
  private mcpGatewaySignInProjectId: string = '';
  private secretPasteDetectedKind: string = '';
  private secretPastePin: SecretPastePin | undefined = undefined;
  @State mcpAppEntries: McpAppEntry[] = [];
  @State fullscreenMcpApp: McpAppEntry | undefined = undefined;
  @State localFavorites: ModelFavoriteEntry[] = [];
  @State gitBannerThreadKey: string = '';
  @State gitBannerText: string = '';
  @State linkMachines: LinkMachine[] = [];
  @State activeLink: LinkRequestView | undefined = undefined;
  @State peerCanAnswer: boolean = false;
  private linkOwner: T3Client | undefined = undefined;
  private linkPermissionKey: string = '';
  private linkPermissionGeneration: number = 0;
  @State deviceChoice: DevicePreviewChoice | undefined = undefined;
  private deviceOpenedAs: string = '';
  private deviceHubPath: string = '';
  private previewConnection: T3Client | undefined = undefined;
  private previewThreadId: string = '';
  private previewGeneration: number = 0;
  private previewKey: string = '';
  private previewAddress: string = '';
  private previewAutoConnect: boolean = false;
  private previewTabs: Map<string, string> = new Map();
  private browserPreviewWatchKey: string = '';
  private browserPreviewWatchGeneration: number = 0;
  private browserPreviewWatchOwner: T3Client | undefined = undefined;
  private browserPreviewWatchListener: ((value: Object) => void) | undefined = undefined;
  private browserPreviewState: ThreadPreviewTabsState = emptyThreadPreviewTabsState();
  private browserPreviewListing: boolean = false;
  private browserPreviewListAgain: boolean = false;
  private terminalConnection: T3Client | undefined = undefined;
  private terminalThreadId: string = '';
  private terminalCwd: string = '';
  @State restoringEnvironments: boolean = false;
  @State anyEnvironmentReady: boolean = false;
  @State anyEnvironmentHasShell: boolean = false;
  @State anyEnvironmentLiveSynced: boolean = false;
  @State reconnectingCount: number = 0;
  @State offlineCount: number = 0;
  @State @Watch('onSettingsSectionChanged') settingsSection: string = '';
  @StorageProp('t3WindowWidthVp') windowWidthVp: number = 0;
  @StorageProp('t3WindowHeightVp') windowHeightVp: number = 0;
  @StorageProp('t3SafeLeftVp') safeLeftVp: number = 0;
  @StorageProp('t3SafeRightVp') safeRightVp: number = 0;
  @StorageProp('t3NavIndicatorBottomVp') navIndicatorBottomVp: number = 0;
  @StorageProp('t3IsLandscape') @Watch('onLandscapeWindowChanged') isLandscapeWindow: boolean = false;
  @StorageProp('t3CompactHeight') compactHeightWindow: boolean = false;
  @StorageProp('t3UsesSplitView') splitViewWindow: boolean = false;
  @StorageProp('t3NavRailWidthVp') navRailWidthVp: number = 52;
  @StorageProp('t3SidebarWidthVp') sidebarWidthVp: number = 260;
  @StorageProp('t3DisplayOrientation') displayOrientation: string = 'auto';
  @StorageProp('t3QuickOrientationOverride') quickOrientationOverride: string = '';
  @StorageProp('t3SplitSidebarCollapsed') splitSidebarCollapsed: boolean = false;
  @State @Watch('onPageChanged') page: string = 'sessions';
  @State searchOpen: boolean = false;
  @State homeTabDetailOpen: boolean = false;
  @State workflowEntries: WorkflowEnvironmentSnapshotEntry[] = [];
  @State workflowRevision: number = 0;
  @State workflowBadgeCount: number = 0;
  @State workflowRunLocalId: string = '';
  @State workflowRunEnvironmentId: string = '';
  @State workflowRunId: string = '';
  @State workflowThreadReturnTarget: WorkflowThreadReturnTarget | undefined = undefined;
  @State prOpenTarget: PullRequestOpenTarget | undefined = undefined;
  private prOpenNonce: number = 0;
  @State issueOpenTarget: IssueOpenTarget | undefined = undefined;
  @State issueRevision: number = 0;
  private issueOpenNonce: number = 0;
  private issueNavEpoch: number = 0;
  private lastIssueSessionSig: string = '';
  private lastIssueSessionRefs: Map<string, Object | undefined> = new Map();
  private homeIssuesController: IssuesPanelController = new IssuesPanelController();
  private chatIssuesController: IssuesPanelController = new IssuesPanelController();
  private projectIssuesController: IssuesPanelController = new IssuesPanelController();
  @State issueThreadReturnTarget: IssueThreadReturnTarget | undefined = undefined;
  @State workflowReturnPage: string = 'workflows';
  private workflowRunHistory: string[] = [];
  private workflowNavEpoch: number = 0;
  private preservePageDuringEnvSelectDepth: number = 0;
  private pendingEnvSelectLocalId: string = '';
  private pendingEnvSelectThreadId: string = '';
  private threadOpenEpoch: number = 0;
  private watchEpoch: number = 0;
  private watchBusyCount: number = 0;
  private workflowPeerLinkNamesLoadedGen: Map<string, number> = new Map();
  @State linkedThreadReturnPage: string = 'chat';
  @State pullRequestsLocalId: string = '';
  @State pullRequestsProjectId: string = '';
  @State pullRequestsProjectLabel: string = '';
  @State issuesLocalId: string = '';
  @State issuesProjectId: string = '';
  @State issuesProjectLabel: string = '';
  private workflowSnapshots: Map<string, WorkflowRunsSnapshot> = new Map();
  private workflowSnapshotEpoch: Map<string, number> = new Map();
  private workflowCountUpdatedSeq: Map<string, number> = new Map();
  private workflowCountSeq: number = 0;
  private workflowErrors: Map<string, string> = new Map();
  private workflowLoading: Set<string> = new Set();
  private workflowUnsubs: Map<string, () => void> = new Map();
  private workflowSubKeys: Map<string, string> = new Map();
  private workflowFailedSubKeys: Map<string, string> = new Map();
  private workflowCountsCache: Map<string, number> = new Map();
  private workflowServerCounts: Map<string, WorkflowCounts> = new Map();
  private workflowCountsFetchedKeys: Map<string, string> = new Map();
  private workflowCountsLastAt: Map<string, number> = new Map();
  private workflowCountsInFlight: Set<string> = new Set();
  private lastWorkflowMetaSignature: string = '';
  private lastWorkflowAccessSignature: string = '';
  @State showTools: boolean = false;
  @State threadTerminalEnabled: boolean = false;
  @Provide('t3CanOpenDiff') canOpenDiff: boolean = false;
  @Provide('t3WorkMap') workMap: MessageWorkMap = emptyWorkMap();
  @Provide('t3ExpandedWork') expandedWorkGroups: Record<string, boolean> = {};
  @Provide('t3ExpandedUserMessages') expandedUserMessages: Record<string, boolean> = {};
  @Provide('t3MessageFooterMap') messageFooterMap: Record<string, MessageFooterMeta> = {};
  @Provide('t3ForkingMessageId') forkingMessageId: string = '';
  @Provide('t3CanOperateChat') canOperateChat: boolean = false;
  @State canUseSecretReferences: boolean = false;
  private lastWorkThreadKey: string = '';
  private renderedThreadKey: string = '';
  @State hasMoreHistory: boolean = false;
  @State chatAwayFromBottom: boolean = false;
  @State threadRunning: boolean = false;
  private pendingScrollBottomKey: string = '';
  private lastAutoWatchKey: string = '';
  @State cachedChatTitle: string = '';
  @State cachedChatProject: string = '';
  @State @Watch('syncVoiceFocus') panelOpen: boolean = false;
  @State panel: string = 'server';
  @State address: string = '';
  @State credential: string = '';
  @State pairingLinkInput: string = '';
  private credentialBoundOrigin: string = '';
  @State routeFor: string = '';
  @State pairingStatus: string = '填写地址与配对码后确认';
  @State pairingError: boolean = false;
  @State projectId: string = '';
  @State modelIndex: number = 0;
  @State @Watch('syncVoiceFocus') draftMode: boolean = false;
  @State taskSettings: TaskSettings = { modelSelection: { instanceId: '', model: '' }, runtimeMode: 'approval-required', interactionMode: 'default' };
  @State activeModelInstanceId: string = '';
  @State activeModelDriver: string = '';
  @State activeModelSlug: string = '';
  @State activeModelLabel: string = '';
  @State activeModelSummary: string = '';
  @State @Watch('syncVoiceFocus') activeDraftId: string = '';
  private draftModelCustomized: boolean = false;
  @State draftRecords: ComposerDraft[] = [];
  @State draftWorkspace: DraftWorkspace = emptyWorkspace();
  @State draftContext: ComposerContextRecord[] = [];
  @State branches: BranchView[] = [];
  @State branchesLoading: boolean = false;
  @State draftRepoChoices: WorktreeRepositoryChoice[] = [];
  @State draftRepoChoicesLoaded: boolean = true;
  @State draftIsGitRepo: boolean = true;
  private draftRepoRequest: number = 0;
  @State linkedThreadTarget: LinkedThreadTarget | undefined = undefined;
  @State linkedConnecting: boolean = false;
  @State linkedConnectNotice: string = '';
  @State linkedConnectError: boolean = false;
  @State linkedConnectTarget: LinkedThreadTarget | undefined = undefined;
  @State sideThreadTarget: SideThreadTarget | undefined = undefined;
  @State sideThreadReturnStack: SideThreadReturnPoint[] = [];
  @State linkBatchSourceLocalId: string = '';
  private chatScrollIndex: number = 0;
  private chatListHeightVp: number = 0;
  private pendingScrollRestore: SideThreadReturnPoint | undefined = undefined;
  @State commandPanel: string = '';
  @State commandQuery: string = '';
  @State mentionFiles: string[] = [];
  @State mentionFileEntries: MentionFileEntry[] = [];
  @State mentionExtraThreads: ScopedThread[] = [];
  @State mentionLoading: boolean = false;
  @State mentionLinkedLabels: Record<string, string> = {};
  @State inlineMentionTrigger: ComposerInlineTrigger | undefined = undefined;
  @State inlineMentionItems: MentionItem[] = [];
  @State inlineMentionLoading: boolean = false;
  private inlineMentionDismissedKey: string = '';
  private composerCursor: number = 0;
  private composerSelectionEnd: number = 0;
  private mentionSearchTimer: number = 0;
  private mentionSearchSeq: number = 0;
  private inlineMentionTimer: number = 0;
  private inlineMentionSeq: number = 0;
  private inlineMentionFileEntries: MentionFileEntry[] = [];
  private inlineMentionExtraThreads: ScopedThread[] = [];
  private inlineMentionLastQuery: string = '';
  private inlineMentionLastCwd: string = '';
  private mentionPullRequestsCache: PullRequestRow[] = [];
  private mentionPullRequestsCacheKey: string = '';
  private threadSearchTargets: Record<string, HistoricalMessageJumpTarget> = {};
  private searchJumpSeq: number = 0;
  private pendingSearchJumpEntry: PendingSearchJumpEntry | undefined = undefined;
  @State attachments: DraftAttachment[] = [];
  @State attachmentPreviewMap: Record<string, string> = {};
  @State requestAttachments: Record<string, DraftAttachment[]> = {};
  @State extraPlans: PlanView[] = [];
  @State extraSubagents: SubagentView[] = [];
  @State extraBackground: BackgroundTaskView[] = [];
  @State extraGuest: GuestShareView | undefined = undefined;
  @State extraUsage: TokenUsage | undefined = undefined;
  @StorageLink('t3SelectingMessageText') selectingMessageText: string = '';
  @State floatingCapsule: FloatingCapsuleModel = emptyFloatingCapsule();
  @State liveThinking: LiveThinkingRow = emptyLiveThinkingRow();
  @State turnSubagents: SubagentView[] = [];
  @State pendingBackgroundItems: PendingBackgroundTaskView[] = [];
  @State forceStoppingKey: string = '';
  @State backgroundStopRequest: BackgroundStopRequest | undefined = undefined;
  private backgroundStopTimer: number = 0;
  @State worktreeSetup: Record<string, Object> | undefined = undefined;
  @State selectedAttachment: DraftAttachment | undefined = undefined;
  @State attachmentPreviewUrl: string = '';
  @State attachmentStatus: string = '';
  @State htmlViewerEntry: HtmlRenderEntry | undefined = undefined;
  @State htmlViewerUri: string = '';
  @State htmlViewerError: string = '';
  @State htmlViewerAttempt: number = 0;
  @State filesOverrideCwd: string = '';
  @State filesInitialPath: string = '';
  @State filesInitialDir: string = '';
  @State filesInitialLine: number = 0;
  @State filesOpenNonce: number = 0;
  @State filesDirectFileOnly: boolean = false;
  @State markdownImageUrl: string = '';
  @State markdownImageKind: string = 'image';
  @State markdownImagePath: string = '';
  @State markdownImageAlt: string = '';
  @State markdownImageSource: string = '';
  @State markdownImageStatus: string = '';
  @State markdownImageBusy: boolean = false;
  @State markdownImageGallery: HtmlRenderImageItem[] = [];
  @State markdownImageIndex: number = 0;
  @State markdownImageScale: number = 1;
  @State markdownImageOffsetX: number = 0;
  @State markdownImageOffsetY: number = 0;
  private markdownImageBaseScale: number = 1;
  private markdownImagePanStartX: number = 0;
  private markdownImagePanStartY: number = 0;
  private markdownImageOwner: T3Client | undefined = undefined;
  private markdownImageThreadId: string = '';
  private markdownImageCwd: string = '';
  private markdownImageScopeId: string = '';
  private threadStopPending: boolean = false;
  @State taskRuntimeModeLimits: ProviderRuntimeModeLimit[] = [];
  private taskRuntimeLimitsSeq: number = 0;
  @State branchNextCursor: number | null = null;
  @State branchesLoadingMore: boolean = false;
  private branchSearchTimer: number = 0;
  private branchQuerySent: string = '';
  private connectDevicesSeenStore: ConnectDevicesSeenStore | undefined = undefined;
  private connectDevicesSeen: Record<string, number> = {};
  private connectDevicesSeenBoundary: Record<string, string[]> = {};
  private connectDevicesSeenOverflow: Record<string, boolean> = {};
  private newDeviceAlertShowing: boolean = false;
  private pendingNewDeviceAlerts: PendingNewDeviceAlert[] = [];
  private peerLinkPrewarmSignature: string = '';
  @State promptSuggestion: string = '';
  @State draftEnvironmentError: string = '';
  @State pendingDraftId: string = '';
  private draftSaveTimer: number = 0;
  @State @Watch('onComposerChromeChanged') sendMode: string = 'auto';
  @State queued: QueuedRun[] = [];
  @State @Watch('syncVoiceFocus') threadId: string = '';
  @State @Watch('onPromptStateChanged') prompt: string = '';
  @State status: string = '未连接';
  @State server: string = '';
  @State ready: boolean = false;
  private connUiState: DelayedConnectionUiState = initialDelayedConnectionUiState();
  private connUiTimer: number = 0;
  private connUiKey: string = '';
  @State suppressReconnectUi: boolean = false;
  @State showDelayedConnError: boolean = false;
  @State clientOffline: boolean = false;
  @State settingsWriteAllowed: boolean | undefined = undefined;
  @State scheduledConnectionKey: string = '';
  @State voiceEnvSignature: string = '';
  @State busy: boolean = false;
  @State messages: ChatMessage[] = [];
  @State projects: ProjectView[] = [];
  @State threads: ThreadView[] = [];
  @State models: ModelChoice[] = [];
  @State actions: ActionCard[] = [];
  @State tools: string[] = [];
  private picker: AttachmentPicker = new AttachmentPicker();
  @State attachmentName: string = '';
  @State uploadingAttachment: boolean = false;
  @State canRetryAttachment: boolean = false;
  private attachmentUploadCancelled: boolean = false;
  private source: MessageSource = new MessageSource();
  private scroller: Scroller = new Scroller();
  private lastWorkspaceSignature: string = '';
  @State unknown: boolean = false;
  @State cloudConfigured: boolean = false;
  @State cloudSignInReady: boolean = false;
  @State cloudSignedIn: boolean = false;
  @State cloudAccountId: string = '';
  @State cloudAccountEmail: string = '';
  @State cloudAccountDisplayName: string = '';
  @State cloudDeviceCode: string = '';
  @State cloudRelayUrl: string = '';
  @State cloudPublishableKey: string = '';
  @State cloudJwtTemplate: string = '';
  @State cloudCustomConfig: boolean = false;
  @State cloudShowOnboarding: boolean = false;
  @State cloudStatus: string = '';
  @State cloudError: string = '';
  @State cloudBusy: boolean = false;
  @State cloudRefreshing: boolean = false;
  @State cloudEnvironments: CloudEnvironmentView[] = [];
  @State cloudSsoProviders: ClerkSsoProvider[] = DEFAULT_SSO_PROVIDERS.slice();
  @State cloudEmailCodeEnabled: boolean = true;
  @State cloudPasswordEnabled: boolean = true;
  @State cloudPendingSsoStrategy: string = '';
  @State cloudSignInStep: string = '';
  @State cloudSignInEmail: string = '';
  @State cloudCanUseEmailCode: boolean = false;
  @State cloudCanUsePassword: boolean = false;
  @State cloudSecondFactors: string[] = [];
  @State pendingDevices: CloudPairingLink[] = [];
  @State approvedDevices: CloudDevice[] = [];
  @State deviceEnvironmentLabel: string = '';
  private deviceWatchKey: string = '';
  private deviceWatchGeneration: number = 0;
  private shownApprovalIds: string[] = [];
  private approvalShowing: boolean = false;
  private cloudReturnPanel: string = 'server';
  private textDrafts: Map<string, string> = new Map();
  private settingsDrafts: Map<string, TaskSettings> = new Map();
  private contextDrafts: Map<string, ComposerContextRecord[]> = new Map();
  private worktreeDraftRecoveries: Map<string, WorktreeDraftRecovery> = new Map<string, WorktreeDraftRecovery>();
  private editGroupTarget: ThreadGroup | undefined = undefined;
  private editGroupIcon: ThreadGroupIcon | undefined = undefined;
  private assignGroupThread: ScopedThread | undefined = undefined;
  private snoozeGroupHeading: ThreadGroupHeading | undefined = undefined;
  private showAllProjectFolders: string[] = [];
  private unsubscribeWorkspacePrefs: (() => void) | undefined = undefined;

  private projectPlatformsMap(): Record<string, string> {
    const map: Record<string, string> = {};
    const registry = typeof this.optionalRegistry === 'function' ? this.optionalRegistry() : undefined;
    if (registry && registry.clients) {
      registry.clients.forEach((conn: T3Client, localId: string) => {
        if (conn && typeof conn.platform === 'string' && conn.platform) {
          map[localId] = conn.platform;
        }
      });
    }
    return map;
  }

  private syncWorkspacePrefsFromStore(rebuild: boolean): void {
    this.environmentFilter = workspacePrefs.environmentFilter;
    this.threadSortOrder = workspacePrefs.threadSortOrder;
    this.projectFilterKey = workspacePrefs.projectFilterKey;
    this.workingExpanded = workspacePrefs.workingShelfExpanded;
    this.snoozedExpanded = workspacePrefs.snoozedShelfExpanded;
    this.settledExpanded = workspacePrefs.settledShelfExpanded;
    this.localFavorites = localModelFavorites();
    if (rebuild) {
      this.projectGroups = buildProjectGroups(
        this.scopedProjects,
        workspacePrefs.projectGroupingMode,
        typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
      );
      this.syncProjectFilter();
      this.rebuildWorkspace();
    }
  }

  aboutToAppear(): void {
    this.alive = true;
    this.picker.setOnUploaded((uploaded: Attachment, bytes: ArrayBuffer) => {
      this.cacheComposerAttachmentPreview(uploaded, bytes);
    });
    this.shareChanged();
    configureNotificationTargets((target: NotificationTarget): boolean => this.notificationValid(target));
    if (draftStore) void draftStore.load().then((rows: ComposerDraft[]) => {
      if (this.alive) { this.draftRecords = rows; this.shortcutDraftsLoaded = true; }
    }).catch(() => { this.status = '草稿记录不可读；新建草稿仍会尝试保存'; }).finally(() => {
      void this.openShortcut();
    });
    else this.shortcutDraftsLoaded = false;
    this.workspaceActions = new WorkspaceActions(this.registry());
    voiceSession.setDraftHost({
      prepareStart: (ownerKey: string): Promise<void> => this.prepareVoiceStart(ownerKey),
      readDraft: (ownerKey: string): VoiceDraftSnapshot | null => this.readVoiceDraft(ownerKey),
      commitDraft: (ownerKey: string, value: string, selection: VoiceTextSelection): VoiceDraftCommitStatus =>
        this.commitVoiceDraft(ownerKey, value, selection),
      draftExists: (ownerKey: string): boolean => this.readVoiceDraft(ownerKey) !== null
    });
    voiceSession.setPermissionRequester({
      requestMicrophone: (): Promise<VoicePermissionResult> => this.requestMicrophonePermission(),
      openMicrophoneSettings: (): Promise<boolean> => this.openMicrophonePermissionSettings()
    });
    voiceSession.setOnBeforeStartHook(() => {
      readAloudController.stopForVoiceInput();
    });
    readAloudController.setCanStartHook((): string => {
      const phase = voiceSession.getSnapshot().state.phase;
      return isVoiceMicrophoneActive(phase) ? '正在语音输入，请先结束录音后再朗读' : '';
    });
    readAloudController.setOnStartHook(undefined);
    voiceSession.setEnvironmentLookup({
      getEntry: (localId: string): VoiceSendEntrySnapshot | undefined => {
        const found = this.registry().directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
        if (!found) return undefined;
        return {
          localId: found.localId,
          environmentId: found.environmentId,
          enabled: found.enabled,
          deleting: found.deleting,
          pendingBase: found.pendingBase
        };
      },
      getClient: (localId: string) => this.registry().clients.get(localId)
    });
    this.voiceSnapshot = voiceSession.getSnapshot();
    this.unsubscribeVoiceSession = voiceSession.subscribe((next: VoiceSessionSnapshot): void => {
      if (!this.alive) return;
      const prevActive = isVoiceSessionActive(this.voiceSnapshot.state.phase);
      const nextActive = isVoiceSessionActive(next.state.phase);
      this.voiceSnapshot = next;
      if (prevActive !== nextActive) {
        this.syncComposerExpanded();
        if (!nextActive) void this.openNotificationTarget();
      }
    });
    this.syncVoiceFocus();
    this.syncWorkspacePrefsFromStore(false);
    if (this.unsubscribeWorkspacePrefs) this.unsubscribeWorkspacePrefs();
    this.unsubscribeWorkspacePrefs = subscribeWorkspacePrefs(() => {
      if (!this.alive) return;
      this.syncWorkspacePrefsFromStore(true);
    });
    try {
      const hostCtx = this.getUIContext().getHostContext() as common.UIAbilityContext;
      if (hostCtx && hostCtx.cacheDir) {
        readAloudController.setCacheDir(hostCtx.cacheDir);
        readAloudController.sweepOrphanTempFiles();
      }
      if (hostCtx && hostCtx.filesDir) {
        this.connectDevicesSeenStore = new ConnectDevicesSeenStore(hostCtx.filesDir);
        const watermarks = this.connectDevicesSeenStore.loadWatermarks();
        const seenMap: Record<string, number> = {};
        const boundaryMap: Record<string, string[]> = {};
        const overflowMap: Record<string, boolean> = {};
        for (const key of Object.keys(watermarks)) {
          seenMap[key] = watermarks[key].seenThrough;
          boundaryMap[key] = watermarks[key].boundaryThumbprints;
          if (watermarks[key].boundaryOverflowed === true) overflowMap[key] = true;
        }
        this.connectDevicesSeen = seenMap;
        this.connectDevicesSeenBoundary = boundaryMap;
        this.connectDevicesSeenOverflow = overflowMap;
      }
    } catch (_) {}
    const update = (): void => {
      if (!this.alive) return;
      this.bindEnvironment();
      voiceSession.onEnvironmentsChanged();
      this.status = client.status;
      this.server = client.server;
      this.ready = client.ready;
      if (!this.draftMode && client.thread) {
        const mustAdoptRecovery = !!client.recovery?.pendingId && client.recovery.threadId === client.thread.threadId;
        const shouldAdoptInitial = !this.threadId && (this.preservePageDuringEnvSelectDepth || 0) === 0;
        if (mustAdoptRecovery || shouldAdoptInitial) {
          if (mustAdoptRecovery && this.threadId !== client.thread.threadId) {
            this.cachedChatTitle = '';
            this.cachedChatProject = '';
            this.renderedThreadKey = '';
          }
          this.threadId = client.thread.threadId;
        }
        if (this.page === 'chat' && client.thread.threadId === this.threadId) {
          this.projectId = this.threads.find((t: Choice) => t.id === this.threadId)?.projectId || this.projectId;
        }
      }
      const activeThread = !this.draftMode && client.thread && !!this.threadId &&
        client.thread.threadId === this.threadId ? client.thread : undefined;
      this.threadTerminalEnabled = client.ready && !this.draftMode && !!activeThread && !!client.threadCwd() && client.canScope('terminal:read') !== false;
      this.settingsWriteAllowed = client.ready ? client.canScope('settings:write') : false;
      this.scheduledConnectionKey = this.selectedLocalId + ':' + client.generationValue() + ':' +
        String(client.ready) + ':' + String(client.canScope('orchestration:operate') === true) + ':' +
        String(client.canScope('providers:manage') === true);
      this.invalidateSecretPasteIfStale();
      const currentThreadKey = this.selectedLocalId + ':' + this.threadId;
      const keepRenderedOnSync = !this.draftMode && !!this.threadId && this.renderedThreadKey === currentThreadKey &&
        (!activeThread || activeThread.cursor < 0);
      if (this.draftMode) {
        this.messages = [];
        this.renderedThreadKey = '';
        this.hasMoreHistory = false;
      } else if (activeThread) {
        if (activeThread.cursor >= 0 || (activeThread.resumeCursor >= 0 && activeThread.messages.length > 0)) {
          this.messages = activeThread.messages.slice();
          this.renderedThreadKey = currentThreadKey;
          this.hasMoreHistory = activeThread.hasMoreHistory;
        } else if (!keepRenderedOnSync) {
          this.messages = [];
          this.hasMoreHistory = false;
        }
      } else if (!keepRenderedOnSync) {
        this.messages = [];
        this.hasMoreHistory = false;
      }
      this.queued = activeThread ? queuedRuns(activeThread.runs, activeThread.messageRecords) : [];
      this.threadRunning = !!activeThread?.runs.some((run: Record<string, Object>) =>
        ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
      this.threadStopPending = this.threadRunning && !!activeThread &&
        runStopRequested(activeThread.runs, activeThread.items, client.unconfirmedStopRunId());
      if (client.recoveredMessageId && this.messages.some((m: ChatMessage) =>
        m.id === client.recoveredMessageId && m.text === this.prompt)) {
        this.prompt = '';
        this.textDrafts.delete(this.draftKey());
      }
      const messageDelta = this.source.updateWithDelta(this.messages);
      if (messageDelta.kind === 'prepend' && messageDelta.prependedCount > 0 && this.page === 'chat') {
        try {
          this.scroller.scrollToIndex(Math.max(0, this.chatScrollIndex + messageDelta.prependedCount), false, ScrollAlign.START);
        } catch (_) {}
      }
      if (this.chatSearchOpen && this.chatSearchQuery && this.chatSearchQuery.trim() &&
        typeof this.recomputeChatSearchMatches === 'function') {
        this.recomputeChatSearchMatches(false);
      }
      if (this.pendingSearchJumpEntry &&
        this.pendingSearchJumpEntry.threadKey === currentThreadKey &&
        this.messages.length > 0 &&
        typeof this.applyPendingSearchJumpIfReady === 'function') {
        this.applyPendingSearchJumpIfReady(currentThreadKey);
      }
      this.attachmentName = client.attachment?.name || '';
      this.unknown = !!client.recovery?.pendingId;
      this.canOperateChat = !this.draftMode && client.ready && !!activeThread && !this.unknown && client.canScope('orchestration:operate') !== false;
      this.canUseSecretReferences = !this.draftMode && client.ready && !this.unknown && client.canScope('providers:manage') === true;
      this.canResumeLatestRun = !!activeThread && client.resumableRunId().length > 0;
      this.projects = client.shell.projects.slice();
      this.threads = client.shell.threads.slice();
      this.models = client.models.slice();
      this.actions = activeThread ? cards(activeThread.requests, activeThread.items) : [];
      this.feedbackItems = activeThread
        ? parseAgentFeedbackRequests(activeThread.items, activeThread.threadId) : [];
      this.recomputeMcpSignInNotices();
      this.mcpAppEntries = activeThread
        ? extractMcpAppEntries(activeThread.items) : [];
      if (this.fullscreenMcpApp) {
        const liveFullscreen = this.mcpAppEntries.find((e: McpAppEntry) => e.id === this.fullscreenMcpApp?.id);
        if (liveFullscreen) this.fullscreenMcpApp = liveFullscreen;
      }
      this.refreshExtras();
      this.worktreeSetup = (activeThread &&
        client.worktreeSetupThreadId === activeThread.threadId)
        ? client.worktreeSetup : undefined;
      if (activeThread && client.thread) {
        const worktreePhase = this.worktreeSetup ? this.worktreeSetup.phase : undefined;
        if (worktreePhase === 'done' || worktreePhase === 'ready' || worktreePhase === 'completed' ||
          (!this.worktreeSetup && !!client.threadWorktreePath())) {
          this.clearPersistedWorktreeRecovery(this.selectedLocalId, client.thread.threadId);
        }
      }
      if (!this.busy) this.refreshAttachments();
      try { this.linkItems = activeThread ? linkRequests(activeThread.items, activeThread.threadId) : []; }
      catch (_) { this.linkItems = []; this.status = '环境链接请求格式无效'; }
      const permissionKey = this.selectedLocalId + ':' + String(client.ready) + ':' + this.linkItems.filter((item: LinkRequestView) => item.status === 'pending' && item.visibility === 'local').map((item: LinkRequestView) => item.id).join(',');
      if (permissionKey !== this.linkPermissionKey) { this.linkPermissionKey = permissionKey; void this.refreshPeerPermission(); }
      if (this.activeLink && this.linkOwner === client && !this.busy && this.panel === 'peer-link') {
        const current = this.linkItems.find((item: LinkRequestView) => item.id === this.activeLink?.id);
        if (current && current.status !== 'pending') this.panelOpen = false;
      }
      const workKey = this.selectedLocalId + ':' + (activeThread ? activeThread.threadId : this.threadId);
      if (workKey !== this.lastWorkThreadKey) {
        this.lastWorkThreadKey = workKey;
        this.expandedWorkGroups = {};
        this.expandedUserMessages = {};
      }
      if (!keepRenderedOnSync) {
        this.workMap = activeThread
          ? groupWorkByMessage(activeThread.items, activeThread.runs, activeThread.checkpoints, this.messages)
          : emptyWorkMap();
        this.messageFooterMap = activeThread
          ? buildMessageFooterMap(
              activeThread.threadId,
              this.messages,
              activeThread.items,
              activeThread.runs,
              activeThread.providerThreads,
              activeThread.providerSessions
            )
          : {};
      }
      this.tools = activeThread && this.workMap.hasVisible
        ? visibleWorkItems(activeThread.items).map((row: Record<string, Object>) => String(row.type) + ' · ' + String(row.status))
        : [];
      this.canOpenDiff = !this.draftMode && !!this.currentWorkspace();
      if (this.page === 'chat' && !this.draftMode && this.threadId) {
        const matchedThread = this.threads.find((t: ThreadView) => t.id === this.threadId);
        const matchedScopedThread = this.scopedThreads.find((t: ScopedThread) =>
          t.localId === this.selectedLocalId && t.id === this.threadId);
        const snapshotTitle = activeThread &&
          typeof activeThread.details['title'] === 'string'
          ? (activeThread.details['title'] as string).trim() : '';
        const resolvedTitle = matchedThread?.label || matchedScopedThread?.label || snapshotTitle;
        if (resolvedTitle) this.cachedChatTitle = resolvedTitle;
        const resolvedProjId = matchedThread?.projectId || matchedScopedThread?.projectId || this.projectId;
        if (resolvedProjId) this.projectId = resolvedProjId;
        const resolvedProject = this.projects.find((p: ProjectView) => p.id === this.projectId)?.label ||
          this.scopedProjects.find((p: ScopedProject) => p.localId === this.selectedLocalId && p.id === this.projectId)?.label || '';
        if (resolvedProject) this.cachedChatProject = resolvedProject;
      }
      this.resolveActiveModel(client);
      if (this.page === 'chat' && !this.draftMode && this.threadId && client.ready && !client.submitting && !this.busy &&
        (this.preservePageDuringEnvSelectDepth || 0) === 0 &&
        client.pendingWatchThreadId !== this.threadId) {
        const watchKey = this.selectedLocalId + ':' + client.generationValue() + ':' + this.threadId;
        if (watchKey !== this.lastAutoWatchKey) {
          this.lastAutoWatchKey = watchKey;
          const watchLocalId = this.selectedLocalId;
          const watchThreadId = this.threadId;
          const watchOwner = client;
          void watchOwner.watch(watchThreadId).catch((error: Error) => {
            if (this.alive && this.selectedLocalId === watchLocalId && this.threadId === watchThreadId && client === watchOwner) {
              this.status = error.message;
            }
          });
        }
      }
      if (this.page === 'chat' && !this.draftMode && this.pendingScrollRestore &&
        this.pendingScrollRestore.localId === this.selectedLocalId &&
        this.pendingScrollRestore.threadId === this.threadId &&
        activeThread && activeThread.cursor >= 0 && this.messages.length > 0) {
        const restore = this.pendingScrollRestore;
        this.pendingScrollRestore = undefined;
        const applyRestore = (): void => {
          if (!this.alive || this.page !== 'chat' || this.draftMode || this.threadId !== restore.threadId) return;
          if (restore.scrollY > 0) {
            this.scroller.scrollTo({ xOffset: 0, yOffset: restore.scrollY });
          } else if (restore.scrollIndex > 0) {
            this.scroller.scrollToIndex(restore.scrollIndex);
          }
          this.chatAwayFromBottom = this.messages.length > 0 && !this.scroller.isAtEnd();
        };
        setTimeout(applyRestore, 80);
        setTimeout(applyRestore, 240);
      } else if (this.page === 'chat' && !this.draftMode && this.pendingScrollBottomKey === currentThreadKey &&
        activeThread && activeThread.cursor >= 0 && this.messages.length > 0) {
        const scrolledThreadId = this.threadId;
        this.pendingScrollBottomKey = '';
        setTimeout(() => {
          if (this.alive && this.page === 'chat' && !this.draftMode && this.threadId === scrolledThreadId) {
            this.scroller.scrollEdge(Edge.Bottom);
            this.chatAwayFromBottom = false;
          }
        }, 80);
        setTimeout(() => {
          if (this.alive && this.page === 'chat' && !this.draftMode && this.threadId === scrolledThreadId) {
            this.scroller.scrollEdge(Edge.Bottom);
            this.chatAwayFromBottom = false;
          }
        }, 240);
      }
      this.ensureDeviceWatch();
      this.ensureBrowserPreviewWatch();
      this.syncWorkflowsLifecycle();
      this.refreshLinkedWhenChanged();
      this.rebuildWorkspace();
      this.syncDelayedConnectionUi();
      this.refreshFloatingCapsule();
      this.updateTaskNotifications();
      void this.openNotificationTarget();
      void this.openShortcut();
    };
    this.registry().onUpdate = update;
    update();
    this.syncCloudState();
    void this.restoreAddress();
    this.incomingPairing();
    this.incomingCloudCallback();
    if (this.appForeground) this.startClockTimer();
  }

  private startClockTimer(): void {
    if (this.clockTimer || !this.alive) return;
    this.clockTimer = setInterval(() => {
      if (!this.alive || !this.appForeground) return;
      this.nowMs = Date.now();
      this.rebuildWorkspace();
      this.refreshFloatingCapsule();
    }, 30000) as number;
  }

  private stopClockTimer(): void {
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = 0;
    }
  }

  private incomingPairing(): void {
    if (!this.alive || this.busy) return;
    const target = takePairingLink();
    if (target) {
      this.routeFor = '';
      this.linkedConnectTarget = undefined;
      this.address = target.base;
      this.credential = target.code;
      this.credentialBoundOrigin = target.base;
      this.pairingLinkInput = '';
      this.pairingError = false;
      this.pairingStatus = '请确认目标后添加环境';
      this.openPanel('connection-new');
    } else {
      const error = AppStorage.get<string>('t3PairingError');
      if (error) {
        this.credential = '';
        this.credentialBoundOrigin = '';
        this.pairingError = true;
        this.pairingStatus = error;
        this.status = error;
        AppStorage.setOrCreate('t3PairingError', '');
      }
    }
  }

  private cloudManager(): CloudManager {
    const manager = cloud;
    if (!manager) throw new Error('T3 Connect 尚未初始化');
    return manager;
  }
  private cloudChanged(): void {
    if (!this.alive) return;
    this.syncCloudState();
    this.bindEnvironment();
    this.rebuildWorkspace();
    this.incomingCloudCallback();
  }
  private syncCloudState(): void {
    const manager = cloud;
    if (!manager) return;
    this.cloudConfigured = manager.configured;
    this.cloudSignInReady = manager.signInReady;
    this.cloudSignedIn = manager.signedIn;
    this.cloudAccountId = manager.session?.accountId || '';
    this.cloudAccountEmail = manager.session?.email || '';
    this.cloudAccountDisplayName = manager.session?.displayName || '';
    this.cloudDeviceCode = manager.deviceCode;
    this.cloudRelayUrl = manager.config.relay.url;
    this.cloudPublishableKey = manager.config.clerk.publishableKey;
    this.cloudJwtTemplate = manager.config.clerk.jwtTemplate;
    this.cloudCustomConfig = manager.isCustomConfig;
    this.cloudShowOnboarding = manager.showOnboarding;
    this.cloudStatus = manager.status;
    const storedError = AppStorage.get<string>('t3CloudError') || '';
    this.cloudError = manager.error || storedError;
    if (storedError) AppStorage.setOrCreate('t3CloudError', '');
    this.cloudBusy = manager.busy;
    this.cloudRefreshing = manager.refreshing;
    this.cloudEnvironments = manager.environments.slice();
    this.cloudSsoProviders = manager.environmentInfo.socialProviders.slice();
    this.cloudEmailCodeEnabled = manager.environmentInfo.emailCodeEnabled;
    this.cloudPasswordEnabled = manager.environmentInfo.passwordEnabled;
    this.cloudPendingSsoStrategy = manager.pendingSsoStrategy;
    const attempt = manager.signInAttempt;
    if (attempt) {
      this.cloudSignInStep = attempt.status === 'needs_second_factor' ? 'needs_second_factor' : 'needs_first_factor';
      this.cloudSignInEmail = attempt.identifier;
      this.cloudCanUseEmailCode = attempt.supportedFirstFactors.some((item) => item.strategy === 'email_code');
      this.cloudCanUsePassword = attempt.supportedFirstFactors.some((item) => item.strategy === 'password');
      this.cloudSecondFactors = attempt.supportedSecondFactors.map((item) => item.strategy);
    } else {
      this.cloudSignInStep = '';
      this.cloudSignInEmail = '';
      this.cloudCanUseEmailCode = false;
      this.cloudCanUsePassword = false;
      this.cloudSecondFactors = [];
    }
  }
  private cloudAccountSummary(): string {
    if (this.cloudAccountEmail) return this.cloudAccountEmail;
    if (this.cloudAccountDisplayName) return this.cloudAccountDisplayName;
    return this.cloudAccountId;
  }
  private closeCloudPanel(): void {
    if (this.cloudReturnPanel) this.panel = this.cloudReturnPanel;
    else this.panelOpen = false;
  }
  private incomingCloudCallback(): void {
    if (!this.alive || this.busy || !cloud) return;
    const uri = takeCloudCallback();
    if (!uri) return;
    this.busy = true; this.cloudBusy = true;
    void this.cloudManager().completeCallback(uri).then(() => {
      this.bindEnvironment();
      if (!this.panelOpen || this.panel !== 'cloud') {
        this.openCloudPanel(this.panelOpen ? this.panel : '');
      }
    }).catch((error: Error) => {
      this.cloudError = error.message;
      if (!this.panelOpen || this.panel !== 'cloud') {
        this.openCloudPanel(this.panelOpen ? this.panel : '');
      }
    }).finally(() => {
      this.busy = false; this.cloudBusy = cloud?.busy || false;
      this.syncCloudState();
    });
  }
  private async cloudBeginSso(strategy: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try {
      await this.cloudManager().beginSsoSignIn(strategy, this.getUIContext().getHostContext() as common.UIAbilityContext);
    } catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudStartEmail(email: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().startEmailSignIn(email); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudSendEmailCode(): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().sendEmailCode(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudVerifyEmailCode(code: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().verifyEmailCode(code); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudVerifyPassword(password: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().verifyPassword(password); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudPrepareSecondFactor(strategy: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().prepareSecondFactor(strategy); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudVerifySecondFactor(strategy: string, code: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().verifySecondFactor(strategy, code); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudCancelSignIn(): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().cancelPendingSignIn(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudResetDeviceKey(): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().resetDeviceKey(); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudSaveCustomConfig(publishableKey: string, jwtTemplate: string, relayUrl: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().saveConfigOverride(publishableKey, jwtTemplate, relayUrl); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; throw error as Error; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudResetCustomConfig(): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().resetConfigOverride(); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; throw error as Error; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudSignOut(): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().signOut(); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudRefresh(): Promise<void> {
    if (this.cloudBusy || this.cloudRefreshing) return;
    this.cloudBusy = true;
    try { await this.cloudManager().refresh(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudConnect(environmentId: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().connectEnvironment(environmentId); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudLink(localId: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().linkLocalEnvironment(localId); await this.cloudManager().refresh(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private async cloudUnlink(environmentId: string): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = true;
    try { await this.cloudManager().unlinkEnvironment(environmentId); this.bindEnvironment(); }
    catch (error) { this.cloudError = (error as Error).message; }
    finally { this.cloudBusy = false; this.syncCloudState(); }
  }
  private openCloudPanel(returnTo: string): void {
    this.cloudReturnPanel = returnTo;
    this.syncCloudState();
    this.panel = 'cloud'; this.panelOpen = true;
  }
  private async approveDevice(id: string): Promise<void> {
    this.busy = true;
    try { await client.approveDevice(id); }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.updateDevices(); }
  }
  private async denyDevice(id: string): Promise<void> {
    this.busy = true;
    try { await client.denyDevice(id); }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.updateDevices(); }
  }
  private async revokeDevice(thumbprint: string): Promise<void> {
    this.busy = true;
    try { await client.revokeDevice(thumbprint); }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.updateDevices(); }
  }
  private updateDevices(): void {
    const source = client;
    this.pendingDevices = source.authAccess.pairingLinks.slice();
    this.approvedDevices = source.authAccess.devices.slice();
    this.deviceEnvironmentLabel = source.environmentLabel || this.environmentEntries.find((entry: EnvironmentEntry) =>
      entry.localId === this.selectedLocalId)?.label || '';
    const envId = source.currentEnvironmentId();
    if (source.authAccessLoaded && source.authAccess.devicesKnown === true && envId) {
      const seenVal = this.connectDevicesSeen[envId];
      const seenThrough = typeof seenVal === 'number' && Number.isFinite(seenVal) ? seenVal : undefined;
      const seenOverflow = this.connectDevicesSeenOverflow[envId] === true;
      const seenBoundary = !seenOverflow && Array.isArray(this.connectDevicesSeenBoundary[envId])
        ? this.connectDevicesSeenBoundary[envId]
        : [];
      const diff = unseenConnectDevices(this.approvedDevices, seenThrough, seenBoundary);
      if (seenThrough === undefined || source.requireDeviceApproval) {
        if (seenThrough === undefined || diff.newest > seenThrough || diff.unseen.length > 0 ||
          (!seenOverflow && diff.newest === seenThrough && seenBoundary.length === 0 && diff.newestThumbprints.length > 0)) {
          this.persistConnectDevicesSeen(envId, diff.newest, diff.newestThumbprints);
        }
      } else if (diff.unseen.length > 0) {
        this.pendingNewDeviceAlerts = enqueuePendingNewDeviceAlert(
          this.pendingNewDeviceAlerts,
          envId,
          this.deviceEnvironmentLabel || envId,
          diff.unseen,
          diff.newest
        );
        this.drainNewConnectDeviceAlerts();
      } else if (!seenOverflow && diff.newest === seenThrough && seenBoundary.length === 0 &&
        diff.newestThumbprints.length > 0) {
        // Migrate legacy numeric-only watermark by recording observed boundary thumbprints without alerting.
        this.persistConnectDevicesSeen(envId, diff.newest, diff.newestThumbprints);
      }
    }
    if (source.requireDeviceApproval) {
      this.offerDeviceApprovals();
    }
  }
  private persistConnectDevicesSeen(envId: string, newest: number, newestThumbprints: string[]): void {
    const existingVal = this.connectDevicesSeen[envId];
    const existing: ConnectDeviceWatermark | undefined = typeof existingVal === 'number' && Number.isFinite(existingVal)
      ? {
        seenThrough: existingVal,
        boundaryThumbprints: Array.isArray(this.connectDevicesSeenBoundary[envId])
          ? this.connectDevicesSeenBoundary[envId]
          : [],
        boundaryOverflowed: this.connectDevicesSeenOverflow[envId] === true
      }
      : undefined;
    const updated = advanceConnectDeviceWatermark(existing, newest, newestThumbprints);
    this.connectDevicesSeen[envId] = updated.seenThrough;
    this.connectDevicesSeenBoundary[envId] = updated.boundaryThumbprints;
    this.connectDevicesSeenOverflow[envId] = updated.boundaryOverflowed === true;
    if (this.connectDevicesSeenStore) {
      try {
        this.connectDevicesSeenStore.setWatermark(
          envId,
          updated.seenThrough,
          updated.boundaryThumbprints,
          updated.boundaryOverflowed === true
        );
      } catch (_) {}
    }
  }
  private drainNewConnectDeviceAlerts(): void {
    if (!this.alive || !this.appForeground || this.newDeviceAlertShowing) return;
    if (this.pendingNewDeviceAlerts.length === 0) return;
    const dequeued = takePendingNewDeviceAlert(
      this.pendingNewDeviceAlerts,
      this.connectDevicesSeen,
      this.connectDevicesSeenBoundary
    );
    this.pendingNewDeviceAlerts = dequeued.remaining;
    const entry = dequeued.alert;
    if (!entry) return;
    const notice = connectNewDeviceAlert(entry.envLabel, entry.devices);
    if (!notice) {
      this.drainNewConnectDeviceAlerts();
      return;
    }
    this.persistConnectDevicesSeen(entry.envId, entry.newest, entry.newestThumbprints);
    this.newDeviceAlertShowing = true;
    const finishAlert = (openServer: boolean): void => {
      this.newDeviceAlertShowing = false;
      if (openServer) this.openPanel('server');
      setTimeout(() => { this.drainNewConnectDeviceAlerts(); }, 100);
    };
    AlertDialog.show({
      title: notice.title,
      message: notice.message,
      primaryButton: { value: '知道了', action: () => { finishAlert(false); } },
      secondaryButton: {
        value: notice.inspectLabel,
        action: () => { finishAlert(true); }
      },
      cancel: () => { finishAlert(false); }
    });
  }
  private offerDeviceApprovals(): void {
    if (this.approvalShowing || !this.alive) return;
    const prompts = deviceApprovalPrompts(this.deviceEnvironmentLabel, this.pendingDevices,
      this.shownApprovalIds, Date.now());
    const prompt = prompts[0];
    if (!prompt) return;
    this.shownApprovalIds.push(prompt.pairingLinkId);
    this.approvalShowing = true;
    AlertDialog.show({
      title: prompt.title,
      message: prompt.message,
      primaryButton: { value: '拒绝', action: () => {
        void this.denyDevice(prompt.pairingLinkId).finally(() => { this.approvalShowing = false; setTimeout(() => this.offerDeviceApprovals(), 100); });
      } },
      secondaryButton: { value: '批准', action: () => {
        void this.approveDevice(prompt.pairingLinkId).finally(() => { this.approvalShowing = false; setTimeout(() => this.offerDeviceApprovals(), 100); });
      } }
    });
  }
  private ensureDeviceWatch(): void {
    const source = client;
    const active = this.alive && this.appForeground && source.ready;
    const key = this.selectedLocalId + ':' + String(source.generationValue()) + ':' + String(source.ready);
    if (!active) {
      if (this.deviceWatchKey) { this.deviceWatchGeneration++; this.deviceWatchKey = ''; source.stopAuthAccess(); }
      if (!source.ready) {
        this.pendingDevices = []; this.approvedDevices = []; this.deviceEnvironmentLabel = '';
      }
      return;
    }
    if (key === this.deviceWatchKey) { this.updateDevices(); return; }
    source.stopAuthAccess();
    this.pendingDevices = []; this.approvedDevices = []; this.deviceEnvironmentLabel = '';
    this.deviceWatchKey = key;
    const generation = ++this.deviceWatchGeneration;
    void source.refreshPeerAccess().then(() => {
      if (generation !== this.deviceWatchGeneration || source !== client || !this.appForeground || !source.canManagePeerAccess()) return;
      source.watchAuthAccess(() => { if (generation === this.deviceWatchGeneration) this.updateDevices(); });
      this.updateDevices();
    }).catch(() => {});
  }

  private blurChatFocus(): void {
    try {
      this.getUIContext().getFocusController().clearFocus();
    } catch (_) {}
  }

  private onPageChanged(): void {
    this.workflowNavEpoch += 1;
    this.issueNavEpoch += 1;
    if (this.isChatSubpage() || this.page === 'workflow-run') {
      this.blurChatFocus();
    }
    if (this.page === 'workflows' || this.page === 'workflow-run') {
      this.workflowFailedSubKeys.clear();
    }
    this.ensureBrowserPreviewWatch();
    this.syncWorkflowsLifecycle();
    this.syncVoiceFocus();
  }

  private stopBrowserPreviewWatch(clearState: boolean = true): void {
    this.browserPreviewWatchGeneration++;
    this.browserPreviewWatchKey = '';
    this.browserPreviewListing = false;
    this.browserPreviewListAgain = false;
    if (this.browserPreviewWatchOwner && this.browserPreviewWatchListener) {
      this.browserPreviewWatchOwner.stopRpcStream(this.browserPreviewWatchListener);
    }
    this.browserPreviewWatchOwner = undefined;
    this.browserPreviewWatchListener = undefined;
    if (clearState) {
      const hadTabs = this.browserPreviewState.tabs.length > 0;
      this.browserPreviewState = emptyThreadPreviewTabsState();
      if (hadTabs) this.refreshFloatingCapsule();
    }
  }

  private ensureBrowserPreviewWatch(): void {
    const source = client;
    const active = this.alive && this.appForeground &&
      (this.page === 'chat' || this.page === 'preview') &&
      !this.draftMode && !!this.threadId &&
      source.ready && source.supports('serverBrowser') &&
      source.canScope('orchestration:read') !== false;
    if (!active) {
      if (this.browserPreviewWatchKey || this.browserPreviewState.tabs.length > 0) {
        this.stopBrowserPreviewWatch(true);
      }
      return;
    }
    const key = this.selectedLocalId + ':' + source.generationValue() + ':' + this.threadId;
    if (key === this.browserPreviewWatchKey && source === this.browserPreviewWatchOwner) return;
    this.stopBrowserPreviewWatch(true);
    this.browserPreviewWatchKey = key;
    this.browserPreviewWatchOwner = source;
    const generation = ++this.browserPreviewWatchGeneration;
    const threadId = this.threadId;
    try {
      this.browserPreviewWatchListener = source.watchRpcStream(
        'subscribePreviewEvents',
        {} as Record<string, Object>,
        (value: Object): void => {
          if (!this.alive || generation !== this.browserPreviewWatchGeneration ||
            source !== this.browserPreviewWatchOwner || source !== client || this.threadId !== threadId) return;
          const prevCount = this.browserPreviewState.tabs.length;
          const applied = applyPreviewEvent(this.browserPreviewState, value, threadId);
          this.browserPreviewState = applied.state;
          if (applied.state.tabs.length !== prevCount) {
            this.refreshFloatingCapsule();
          }
          if (applied.needsListRefresh) {
            void this.refreshBrowserPreviewTabs(source, threadId, generation);
          }
        }
      );
    } catch (_) {}
    void this.refreshBrowserPreviewTabs(source, threadId, generation);
  }

  private async refreshBrowserPreviewTabs(source: T3Client, threadId: string, generation: number): Promise<void> {
    if (this.browserPreviewListing) {
      this.browserPreviewListAgain = true;
      return;
    }
    this.browserPreviewListing = true;
    try {
      const result = record(await source.rpcRequest('preview.list', { threadId } as PreviewRefPayload, 15000, false));
      if (!this.alive || generation !== this.browserPreviewWatchGeneration ||
        source !== this.browserPreviewWatchOwner || source !== client || this.threadId !== threadId) return;
      const prevCount = this.browserPreviewState.tabs.length;
      this.browserPreviewState = applyPreviewListResult(this.browserPreviewState, result, threadId);
      if (this.browserPreviewState.tabs.length !== prevCount) {
        this.refreshFloatingCapsule();
      }
    } catch (_) {
    } finally {
      if (generation === this.browserPreviewWatchGeneration) {
        this.browserPreviewListing = false;
        if (this.browserPreviewListAgain) {
          this.browserPreviewListAgain = false;
          void this.refreshBrowserPreviewTabs(source, threadId, generation);
        }
      }
    }
  }

  private registry(): EnvironmentRegistry {
    if (!environments) throw new Error('环境目录尚未准备');
    return environments;
  }
  private bindEnvironment(): void {
    const registry = this.registry();
    this.environmentEntries = registry.directory.entries.filter((entry: EnvironmentEntry) => registry.entryVisible(entry));
    const statuses: Record<string, string> = {};
    const readyMap: Record<string, boolean> = {};
    const approvalCodes: Record<string, string> = {};
    registry.clients.forEach((value: T3Client, id: string) => {
      statuses[id] = value.status;
      readyMap[id] = Boolean(value.ready);
      if (value.approvalPendingCode) approvalCodes[id] = value.approvalPendingCode;
    });
    this.environmentStatuses = statuses;
    this.environmentReady = readyMap;
    this.environmentApprovalCodes = approvalCodes;
    const voiceSigParts: string[] = [];
    for (let i = 0; i < this.environmentEntries.length; i++) {
      const entry = this.environmentEntries[i];
      const conn = registry.clients.get(entry.localId);
      if (!conn) {
        voiceSigParts.push(entry.localId + ':' + entry.environmentId + ':' + (entry.enabled ? '1' : '0') + ':none');
      } else {
        const activeEnvId = typeof conn.activeEnvironmentId === 'function' ? conn.activeEnvironmentId() : '';
        const canWrite = typeof conn.canScope === 'function' ? String(conn.canScope('settings:write')) : '';
        const canOperate = typeof conn.canScope === 'function' ? String(conn.canScope('orchestration:operate')) : '';
        const hasLocal = typeof conn.supports === 'function' && conn.supports('voiceTranscription') ? '1' : '0';
        const hasCloud = typeof conn.supports === 'function' && conn.supports('cloudVoiceTranscription') ? '1' : '0';
        const hasTextGen = typeof conn.hasConfiguredTextGenerationModel === 'function' &&
          conn.hasConfiguredTextGenerationModel() ? '1' : '0';
        voiceSigParts.push(
          entry.localId + ':' + entry.environmentId + ':' + (entry.enabled ? '1' : '0') + ':' +
          (conn.ready ? '1' : '0') + ':' + activeEnvId + ':' + canWrite + ':' + canOperate + ':' +
          hasLocal + ':' + hasCloud + ':' + hasTextGen
        );
      }
    }
    const nextVoiceSig = voiceSigParts.join('|');
    if (nextVoiceSig !== this.voiceEnvSignature) {
      this.voiceEnvSignature = nextVoiceSig;
    }
    const threads: ScopedThread[] = [];
    const projects: ScopedProject[] = [];
    const capabilities: Record<string, ThreadCapabilities> = {};
    let anyReady = false;
    let anyHasShell = false;
    let anyLiveSynced = false;
    let reconnecting = 0;
    let offline = 0;
    registry.clients.forEach((value: T3Client, id: string) => {
      const entry = registry.directory.entries.find((e: EnvironmentEntry) => e.localId === id);
      if (!entry || entry.deleting || entry.enabled === false || !registry.entryVisible(entry)) return;
      const isReady = Boolean(value.ready);
      const liveSynced = value.shell.liveSynced === true;
      const hasShell = value.shell.hasSnapshot === true || value.shell.threads.length > 0 || value.shell.projects.length > 0;
      const isPending = Boolean(value.connectionPending) || Boolean(value.reconnectPending) ||
        (isReady && value.shell.liveSynced === false);
      if (isReady) anyReady = true;
      if (hasShell) anyHasShell = true;
      if (isReady && liveSynced) anyLiveSynced = true;
      if (isPending) reconnecting++;
      else if (!isReady) offline++;
      const caps: ThreadCapabilities = {
        settlement: value.supports('threadSettlement'), snooze: value.supports('threadSnooze'),
        pinning: value.supports('threadPinning'), pinReorder: value.supports('threadPinReorder'),
        activeReorder: value.supports('threadActiveReorder'),
        autoSettleOptOut: value.supports('threadAutoSettleOptOut'),
        titleRegeneration: value.supports('threadTitleRegeneration'),
        threadGroups: value.supports('threadGroups') && value.threadGroupsEnabled === true
      };
      capabilities[id] = caps;
      value.shell.projects.forEach((project: ProjectView) => {
        projects.push(scopedProjectView(project, id, entry.environmentId, entry.label,
          !!value.scratchWorkspaceRoot && samePath(project.workspaceRoot, value.scratchWorkspaceRoot)));
      });
      value.shell.threads.forEach((thread: ThreadView) => {
        const project = value.shell.projects.find((p: ProjectView) => p.id === thread.projectId);
        threads.push(scopedThreadView(thread, id, entry.environmentId, entry.label,
          project?.label || '项目', project?.projectIcon, project?.workspaceRoot, project?.faviconPath));
      });
    });
    this.anyEnvironmentReady = anyReady;
    this.anyEnvironmentHasShell = anyHasShell;
    this.anyEnvironmentLiveSynced = anyLiveSynced;
    this.reconnectingCount = reconnecting;
    this.offlineCount = offline;
    this.scopedThreads = attachPendingSubagentRequests(threads); this.scopedProjects = projects;
    this.threadCapabilities = capabilities;
    this.projectGroups = buildProjectGroups(
      projects,
      workspacePrefs.projectGroupingMode,
      typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
    );
    this.syncProjectFilter();
    const localId = registry.directory.selectedLocalId;
    const next = registry.clients.get(localId);
    if (localId !== this.selectedLocalId) {
      const previousKey = this.draftKey();
      if (this.draftMode) void this.persistDraft().catch(() => {});
      else if (this.threadId) {
        this.textDrafts.set(previousKey, this.prompt);
        this.contextDrafts.set(previousKey, this.draftContext.slice());
      }
      this.selectedLocalId = localId;
      this.clearInlineMention();
      this.draftMode = false;
      this.draftModelCustomized = false;
      if (next) next.draftScope = '';
      this.messages = []; this.source.update([]); this.actions = []; this.feedbackItems = [];
      this.mcpSignInNotices = []; this.mcpAppEntries = []; this.tools = [];
      if (this.fullscreenMcpApp) {
        this.fullscreenMcpApp = undefined;
        if (this.panel === 'mcp-app') this.panelOpen = false;
      }
      this.workMap = emptyWorkMap();
      this.liveThinking = emptyLiveThinkingRow();
      this.messageFooterMap = {};
      this.forkingMessageId = '';
      this.canOperateChat = false;
      this.canUseSecretReferences = false;
      this.renderedThreadKey = '';
      this.hasMoreHistory = false;
      this.chatAwayFromBottom = false;
      this.threadRunning = false;
      this.activeModelInstanceId = '';
      this.activeModelDriver = '';
      this.activeModelSlug = '';
      this.activeModelLabel = '';
      this.activeModelSummary = '';
      this.pendingScrollBottomKey = '';
      this.lastAutoWatchKey = '';
      this.cachedChatTitle = '';
      this.cachedChatProject = '';
      this.expandedWorkGroups = {};
      this.expandedUserMessages = {};
      this.canOpenDiff = false;
      this.projectId = ''; this.modelIndex = 0;
      if ((this.preservePageDuringEnvSelectDepth || 0) === 0 && (!this.savingShare || this.page !== 'share')) this.page = 'sessions';
      const pendingTargetThread = (this.preservePageDuringEnvSelectDepth || 0) > 0 &&
        this.pendingEnvSelectLocalId === localId ? (this.pendingEnvSelectThreadId || '') : '';
      this.threadId = pendingTargetThread || next?.thread?.threadId || next?.recovery?.threadId || '';
      this.prompt = this.draftMode ? '' : this.textDrafts.get(this.draftKey()) || '';
      this.draftContext = (this.contextDrafts.get(this.draftKey()) || []).slice();
      if (this.panel !== 'connection-new') this.address = registry.directory.entries.find((e: EnvironmentEntry) => e.localId === localId)?.base || '';
    }
    bindClient(next);
    if (typeof this.invalidateSecretPasteIfStale === 'function') this.invalidateSecretPasteIfStale();
    let picker = this.pickers.get(localId);
    if (!picker || !picker.belongsTo(client)) {
      picker = new AttachmentPicker(client, (uploaded: Attachment, bytes: ArrayBuffer) => {
        this.cacheComposerAttachmentPreview(uploaded, bytes);
      });
      this.pickers.set(localId, picker);
    }
    this.picker = picker;
    this.canRetryAttachment = this.picker.canRetry();
  }
  private workspace(): WorkspaceActions {
    if (!this.workspaceActions) this.workspaceActions = new WorkspaceActions(this.registry());
    return this.workspaceActions;
  }
  private setThreadSortOrder(order: string): void {
    this.threadSortOrder = order;
    workspacePrefs.threadSortOrder = order;
    saveWorkspacePreferences({ threadSortOrder: order });
    this.rebuildWorkspace();
  }

  private rebuildWorkspace(force: boolean = false): void {
    const now = Date.now();
    const reg = this.registry();
    const projectRefs = this.projectFilterKey && !this.projectFilterRefs.length ? [] : this.projectFilterRefs;
    const threads = this.projectFilterKey && !this.projectFilterRefs.length ? [] : this.scopedThreads;
    const nextSnooze = computeNextSnoozeBoundaryMs(this.scopedThreads, now);
    const envEntries: WorkspaceEnvSignatureEntry[] = [];
    const threadGroupsEnabledByLocalId: Record<string, boolean> = {};
    const tgSigParts: string[] = [];
    let hasLiveChangeTracking = false;
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      const conn = reg.clients.get(entry.localId);
      const seq = conn ? conn.shell.changeSeq : 0;
      const epoch = conn ? conn.shell.liveSyncEpoch : 0;
      if (seq > 0 || epoch > 0) hasLiveChangeTracking = true;
      const tgOn = !!conn && conn.supports('threadGroups') && conn.threadGroupsEnabled === true;
      threadGroupsEnabledByLocalId[entry.localId] = tgOn;
      tgSigParts.push(entry.localId + '=' + (tgOn ? '1' : '0'));
      envEntries.push({
        localId: entry.localId,
        shellChangeSeq: seq,
        shellLiveSyncEpoch: epoch,
        ready: conn ? conn.ready : false,
        caps: this.threadCapabilities[entry.localId],
        canTurnFromScratch: conn ? conn.supports('threadProjectFromScratch') : false
      });
    }
    const boringOn = workspacePrefs.boringSidebarEnabled === true;
    const tintOn = workspacePrefs.sidebarThreadGroupTint === true;
    const collapsedFoldersSig = Array.isArray(workspacePrefs.collapsedProjectFolders)
      ? workspacePrefs.collapsedProjectFolders.join(',')
      : '';
    const toggledGroupsSig = Array.isArray(workspacePrefs.toggledThreadGroups)
      ? workspacePrefs.toggledThreadGroups.join(',')
      : '';
    const workspaceSig = computeWorkspaceRebuildSignature({
      environments: envEntries,
      environmentFilter: this.environmentFilter,
      projectFilterKey: this.projectFilterKey,
      projectFilterRefs: projectRefs,
      query: this.threadQuery,
      searchHitsSignature: computeSearchHitsSignature(this.threadSearchHits),
      selectedKey: this.selectedLocalId + ':' + this.threadId,
      sortOrder: this.threadSortOrder,
      workingShelfEnabled: workspacePrefs.workingShelfEnabled,
      boringSidebarEnabled: boringOn,
      nowMs: now,
      nextSnoozeExpiryMs: nextSnooze
    }) + '|c=' + String(this.scopedThreads.length) + ':' + String(this.scopedProjects.length) +
      '|sb=' + (tintOn ? '1' : '0') + ':' + collapsedFoldersSig + ':' + toggledGroupsSig + ':' + tgSigParts.join(',');
    if (!force && hasLiveChangeTracking && this.lastWorkspaceSignature === workspaceSig) {
      return;
    }
    this.lastWorkspaceSignature = workspaceSig;
    this.nowMs = now;
    const projectMap = buildProjectLookupMap(this.scopedProjects);
    const turnable = computeTurnableThreads(
      this.scopedThreads,
      projectMap,
      (localId: string): boolean => {
        const connection = reg.clients.get(localId);
        return !!connection && connection.supports('threadProjectFromScratch');
      }
    );
    if (!equalBooleanRecord(this.turnableThreads, turnable)) {
      this.turnableThreads = turnable;
    }
    this.shelves = buildThreadShelves({
      threads, environmentId: this.environmentFilter,
      projectRefs: this.projectFilterRefs, query: this.threadQuery, searchHits: this.threadSearchHits,
      nowMs: this.nowMs, capabilities: this.threadCapabilities, sortOrder: this.threadSortOrder,
      selectedKey: this.selectedLocalId + ':' + this.threadId,
      workingShelfEnabled: workspacePrefs.workingShelfEnabled,
      boringSidebarEnabled: boringOn,
      threadGroupsEnabledByLocalId
    });
    if (typeof this.keepListKeyboardFocusValid === 'function') {
      this.keepListKeyboardFocusValid();
    }
    if (this.snoozeTimer) { clearTimeout(this.snoozeTimer); this.snoozeTimer = 0; }
    if (nextSnooze && this.appForeground) {
      this.snoozeTimer = setTimeout(() => {
        this.snoozeTimer = 0;
        if (!this.alive || !this.appForeground) return;
        this.rebuildWorkspace(true);
      }, Math.max(500, Math.min(nextSnooze - this.nowMs + 100, 60000))) as number;
    }
  }

  private strainedMachines(): StrainedMachineView[] {
    const reg = this.registry();
    const machines: HostPressureMachineInput[] = [];
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      if (!entry.enabled || entry.deleting) continue;
      const conn = reg.clients.get(entry.localId);
      if (!conn || !conn.ready || conn.hostPressure === undefined) continue;
      const titles: Record<string, string> = {};
      const runIds: Record<string, string> = {};
      for (let t = 0; t < conn.shell.threads.length; t += 1) {
        const row = conn.shell.threads[t];
        titles[row.id] = row.label;
        if (row.activeRunId) runIds[row.id] = row.activeRunId;
        else if (row.latestRunId && row.status !== 'queued') runIds[row.id] = row.latestRunId;
      }
      machines.push({
        localId: entry.localId,
        environmentId: conn.activeEnvironmentId() || entry.environmentId,
        label: entry.label || conn.environmentLabel || entry.environmentId,
        connected: conn.ready,
        pressure: conn.hostPressure,
        canForceStop: conn.supports('threadForceStop') && conn.canScope('orchestration:operate') !== false,
        threadTitles: titles,
        threadRunIds: runIds
      });
    }
    return buildStrainedMachineViews(machines, localHostPressureDismissals(), this.nowMs || Date.now());
  }

  private openHostPressureThread(localId: string, environmentId: string, threadId: string): void {
    const matched = this.scopedThreads.find((t: ScopedThread) =>
      t.localId === localId && t.id === threadId && (!environmentId || t.environmentId === environmentId));
    if (matched) {
      void this.openScopedThread(matched);
      return;
    }
    const conn = this.registry().clients.get(localId);
    if (!conn || !conn.ready) return;
    if (environmentId && conn.activeEnvironmentId() && conn.activeEnvironmentId() !== environmentId) return;
    const envId = environmentId || conn.activeEnvironmentId();
    if (!envId) return;
    void this.openThreadLink({ environmentId: envId, threadId, decodedThreadId: threadId });
  }

  private forceStopHostPressureAgent(localId: string, environmentId: string, threadId: string, runId: string): void {
    const conn = this.registry().clients.get(localId);
    if (!conn || !conn.ready) {
      this.status = '目标环境已断开，无法强制停止';
      return;
    }
    if (environmentId && conn.activeEnvironmentId() && conn.activeEnvironmentId() !== environmentId) {
      this.status = '目标环境身份已变化，已取消强制停止';
      return;
    }
    void conn.forceStopThread(threadId, runId).then(() => {
      this.status = '已发送强制停止请求';
    }).catch((error: Error) => {
      this.status = error.message || '强制停止失败';
    });
  }

  private dismissHostPressureNotice(choice: HostPressureHide): void {
    const current = this.strainedMachines();
    if (current.length === 0) return;
    const next = hideHostPressure(localHostPressureDismissals(), current, choice, Date.now());
    void saveHostPressureDismissals(next).then(() => {
      this.nowMs = Date.now();
    }).catch(() => {});
  }
  private readModifierKey(event: KeyEvent, name: string): boolean {
    if (!event.getModifierKeyState) return false;
    try {
      return event.getModifierKeyState([name]);
    } catch (_) {
      try {
        return event.getModifierKeyState([name.toLowerCase()]);
      } catch (_e) {
        return false;
      }
    }
  }

  private effectiveKeyboardFocusZone(): KeyboardFocusZone {
    if (this.page === 'sessions') return 'list';
    if (this.page === 'chat') {
      if (this.searchFocused) return 'list';
      if (this.composerFocused || this.chatSearchFocused) return 'chat';
      if (this.usesSplitView() && this.keyboardFocusZone === 'list' && this.splitSidebarVisible()) {
        return 'list';
      }
      return 'chat';
    }
    return 'list';
  }

  private visibleThreadEntries(): VisibleThreadListEntry[] {
    const selectedKey = (!this.usesSplitView() || this.page !== 'sessions') ? (this.selectedLocalId + ':' + this.threadId) : '';
    const projectFolders: ProjectFolderGroup[] | undefined = workspacePrefs.boringSidebarEnabled === true
      ? buildProjectFolderSections({
        scopes: this.boringProjectFolderScopes(),
        activeThreads: this.shelves.active,
        collapsedKeys: workspacePrefs.collapsedProjectFolders,
        showAllKeys: this.showAllProjectFolders,
        selectedKey,
        filterActive: !!this.projectFilterKey,
        nowMs: this.nowMs
      })
      : undefined;
    return visibleThreadListEntries(this.shelves, {
      query: this.threadQuery,
      searchOpen: this.searchOpen,
      hasFilters: !!(this.environmentFilter || this.projectFilterKey),
      loading: this.homeThreadListLoading(),
      selectedKey,
      workingShelfExpanded: this.workingExpanded,
      snoozedShelfExpanded: this.snoozedExpanded,
      settledShelfExpanded: this.settledExpanded,
      settledLimit: this.settledLimit,
      toggledThreadGroups: workspacePrefs.toggledThreadGroups,
      projectFolders
    });
  }

  private keepListKeyboardFocusValid(): void {
    const entries = this.visibleThreadEntries();
    if (entries.length === 0) {
      this.listFocusedThreadKey = '';
      return;
    }
    if (!this.listFocusedThreadKey && !this.keyboardNavHighlight && !this.searchFocused) return;
    const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
    const resolved = resolveFocusedThreadEntry(entries, this.listFocusedThreadKey, activeKey);
    this.listFocusedThreadKey = resolved ? resolved.key : '';
  }

  private scrollThreadListTo(listIndex: number, delayed: boolean = false): void {
    const run = (): void => {
      if (!this.alive) return;
      try {
        this.threadListScroller.scrollToIndex(listIndex, true, ScrollAlign.AUTO);
      } catch (_) {}
    };
    if (delayed) {
      setTimeout(run, 50);
    } else {
      run();
    }
  }

  private recordThreadListScrollPosition(yOffset: number, firstIndex: number): void {
    if (this.page !== 'sessions' && !this.splitSidebarVisible()) return;
    if (this.threadQuery.trim().length > 0) return;
    if (typeof yOffset === 'number' && Number.isFinite(yOffset) && yOffset >= 0) {
      this.savedThreadListScrollY = yOffset;
    }
    if (typeof firstIndex === 'number' && Number.isFinite(firstIndex) && firstIndex >= 0) {
      this.savedThreadListFirstIndex = firstIndex;
    }
  }

  private captureThreadListScrollPosition(): void {
    if (this.page !== 'sessions' && !this.splitSidebarVisible()) return;
    if (this.threadQuery.trim().length > 0) return;
    try {
      const offset = this.threadListScroller.currentOffset();
      if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset) && offset.yOffset >= 0) {
        this.savedThreadListScrollY = offset.yOffset;
        if (offset.yOffset < 1) {
          this.savedThreadListFirstIndex = 0;
        }
      }
    } catch (_) {}
  }

  private resetThreadListScrollPosition(): void {
    this.savedThreadListScrollY = 0;
    this.savedThreadListFirstIndex = 0;
  }

  private restoreThreadListScrollIfReset(): void {
    const targetY = this.savedThreadListScrollY;
    const targetIndex = this.savedThreadListFirstIndex;
    if (targetY <= 0 && targetIndex <= 0) return;
    const apply = (): void => {
      if (!this.alive || this.page !== 'sessions' || this.searchOpen || this.threadQuery.trim().length > 0) return;
      let currentY = 0;
      try {
        const offset = this.threadListScroller.currentOffset();
        if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset)) {
          currentY = offset.yOffset;
        }
      } catch (_) {}
      if (currentY >= 1) return;
      try {
        if (targetY > 0) {
          this.threadListScroller.scrollTo({ xOffset: 0, yOffset: targetY, animation: false });
        } else if (targetIndex > 0) {
          this.threadListScroller.scrollToIndex(targetIndex, false, ScrollAlign.START);
        }
      } catch (_) {}
    };
    setTimeout(apply, 40);
    setTimeout(apply, 160);
  }

  private focusComposerSoon(): void {
    setTimeout(() => {
      if (!this.alive || this.page !== 'chat' || this.panelOpen || this.chatSearchOpen) return;
      try {
        this.getUIContext().getFocusController().requestFocus('composer-input');
      } catch (_) {}
    }, 60);
  }

  private focusThreadListSoon(): void {
    setTimeout(() => {
      if (!this.alive || this.panelOpen || this.searchFocused || this.chatSearchFocused || this.composerFocused) return;
      const listVisible = this.page === 'sessions' || (this.usesSplitView() && this.page === 'chat' && this.splitSidebarVisible());
      if (!listVisible) return;
      try {
        this.getUIContext().getFocusController().requestFocus('thread-list-focus');
      } catch (_) {
        try { this.getUIContext().getFocusController().requestFocus('keyboard-root'); } catch (_e) {}
      }
    }, 60);
  }

  private focusListSearchSoon(): void {
    const attempt = (allowRetry: boolean): void => {
      if (!this.alive || this.panelOpen || !this.searchOpen) return;
      if (this.page !== 'sessions' && !(this.usesSplitView() && this.splitSidebarVisible())) return;
      try {
        this.getUIContext().getFocusController().requestFocus('thread-search');
      } catch (_) {
        if (allowRetry) {
          setTimeout(() => attempt(false), 80);
        }
      }
    };
    setTimeout(() => attempt(true), 60);
  }

  private focusChatSearchSoon(): void {
    setTimeout(() => {
      if (!this.alive || this.panelOpen || this.page !== 'chat' || !this.chatSearchOpen) return;
      try {
        this.getUIContext().getFocusController().requestFocus('chat-search-input');
      } catch (_) {}
    }, 60);
  }

  private openListSearchFromKeyboard(): void {
    this.keyboard.reset();
    this.closeChatSearch(false);
    try { this.composerController.stopEditing(); } catch (_) {}
    this.composerFocused = false;
    this.composingText = false;
    this.composerPreviewText = '';
    if (this.usesSplitView() && this.page === 'chat') {
      if (this.splitSidebarCollapsed) this.splitSidebarCollapsed = false;
    } else if (this.page !== 'sessions') {
      this.page = 'sessions';
    }
    this.keyboardFocusZone = 'list';
    this.keyboardNavHighlight = this.isLandscapeWindow;
    this.searchOpen = true;
    this.keepListKeyboardFocusValid();
    this.focusListSearchSoon();
  }

  private closeListSearchFromKeyboard(): void {
    this.keyboard.reset();
    try { this.threadSearchController.stopEditing(); } catch (_) {}
    try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
    this.searchFocused = false;
    this.searchComposingText = false;
    this.searchOpen = false;
    if (this.threadQuery) this.setThreadQuery('');
    this.keyboardFocusZone = 'list';
    this.keyboardNavHighlight = this.isLandscapeWindow;
    const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
    const resolved = resolveFocusedThreadEntry(this.visibleThreadEntries(), this.listFocusedThreadKey, activeKey);
    this.listFocusedThreadKey = resolved ? resolved.key : '';
    if (resolved) this.scrollThreadListTo(resolved.listIndex, true);
    this.focusThreadListSoon();
  }

  private isChatSearchMatch(messageId: string): boolean {
    return this.chatSearchOpen && this.chatSearchMatchMap[messageId] === true;
  }

  private resetChatSearch(): void {
    this.pendingSearchJumpEntry = undefined;
    this.searchJumpSeq += 1;
    this.chatSearchOpen = false;
    this.chatSearchFocused = false;
    this.chatSearchComposingText = false;
    this.chatSearchQuery = '';
    this.chatSearchMatches = [];
    this.chatSearchMatchCount = 0;
    this.chatSearchIndex = -1;
    this.chatSearchActiveMessageId = '';
    this.chatSearchMatchMap = {};
  }

  private openChatSearchFromKeyboard(): void {
    if (this.page !== 'chat') return;
    this.keyboard.reset();
    this.clearInlineMention();
    try { this.composerController.stopEditing(); } catch (_) {}
    this.composerFocused = false;
    this.composingText = false;
    this.composerPreviewText = '';
    this.keyboardFocusZone = 'chat';
    this.keyboardNavHighlight = false;
    this.chatSearchOpen = true;
    if (this.chatSearchQuery.trim()) {
      this.recomputeChatSearchMatches(true);
    }
    this.focusChatSearchSoon();
  }

  private closeChatSearch(refocusChat: boolean): void {
    this.pendingSearchJumpEntry = undefined;
    this.searchJumpSeq += 1;
    if (!this.chatSearchOpen && !this.chatSearchQuery) return;
    try { this.chatSearchController.stopEditing(); } catch (_) {}
    this.resetChatSearch();
    if (refocusChat && this.page === 'chat') {
      this.keyboardFocusZone = 'chat';
      this.focusComposerSoon();
    }
  }

  private updateChatSearch(value: string): void {
    this.pendingSearchJumpEntry = undefined;
    this.searchJumpSeq += 1;
    this.chatSearchQuery = value;
    this.recomputeChatSearchMatches(true);
    const trimmed = value.trim();
    if (
      this.chatSearchMatches.length === 0 &&
      !this.draftMode &&
      client.ready &&
      this.threadId.length > 0 &&
      trimmed.length >= 2 &&
      this.hasMoreHistory
    ) {
      void this.locateHistoricalSearchMatch(this.selectedLocalId, this.threadId, trimmed, undefined);
    }
  }

  private scrollToResolvedSearchEntry(resolvedEntryId: string): boolean {
    this.recomputeChatSearchMatches(false);
    if (resolvedEntryId) {
      const matchIdx = this.chatSearchMatches.findIndex((m: ChatSearchMatch) => m.messageId === resolvedEntryId);
      if (matchIdx >= 0) {
        this.applyChatSearchMatch(matchIdx, true);
        return true;
      }
      const msgIdx = this.messages.findIndex((m: ChatMessage) => m.id === resolvedEntryId);
      if (msgIdx >= 0) {
        this.chatSearchActiveMessageId = resolvedEntryId;
        const nextMap: Record<string, boolean> = {};
        for (const key of Object.keys(this.chatSearchMatchMap)) {
          nextMap[key] = this.chatSearchMatchMap[key];
        }
        nextMap[resolvedEntryId] = true;
        this.chatSearchMatchMap = nextMap;
        const targetIndex = chatMessageListIndex(msgIdx, !this.draftMode && this.hasMoreHistory);
        try {
          this.scroller.scrollToIndex(targetIndex, true, ScrollAlign.CENTER);
        } catch (_) {}
        return true;
      }
    }
    return false;
  }

  private async pageOlderHistoryForSearchEntry(
    owner: T3Client,
    threadId: string,
    resolvedEntryId: string,
    stillCurrent: () => boolean
  ): Promise<boolean> {
    if (!resolvedEntryId || !owner.thread || owner.thread.threadId !== threadId) return false;
    const hasResolved = (): boolean => this.messages.some((m: ChatMessage) => m.id === resolvedEntryId);
    let pages = 0;
    while (pages < 50 && stillCurrent() && owner.thread && owner.thread.threadId === threadId &&
      owner.thread.hasMoreHistory && !hasResolved()) {
      const prevCount: number = this.messages.length;
      const prevCursor: string = owner.thread.historyCursor;
      const prevEpoch: number = owner.thread.historyEpoch;
      const prevCommitSeq: number = owner.historyCommitSeq;
      pages += 1;
      try {
        const loaded = await owner.loadOlderHistory(resolvedEntryId, stillCurrent);
        if (!stillCurrent()) return false;
        if (owner.thread && owner.thread.threadId === threadId) {
          this.messages = owner.thread.messages.slice();
          this.hasMoreHistory = owner.thread.hasMoreHistory;
        }
        if (hasResolved()) return true;
        if (!loaded) {
          const historyChanged: boolean = owner.thread !== undefined && (
            owner.thread.historyCursor !== prevCursor ||
            owner.thread.historyEpoch !== prevEpoch ||
            owner.historyCommitSeq !== prevCommitSeq
          );
          if (!historyChanged) break;
          continue;
        }
        const noProgress: boolean = this.messages.length === prevCount &&
          (!owner.thread || (
            owner.thread.historyCursor === prevCursor &&
            owner.thread.historyEpoch === prevEpoch
          ));
        if (noProgress) break;
      } catch (_) {
        break;
      }
    }
    return hasResolved();
  }

  private applyPendingSearchJumpIfReady(currentThreadKey: string): void {
    const pending = this.pendingSearchJumpEntry;
    if (!pending || pending.threadKey !== currentThreadKey || this.draftMode) return;
    if (pending.inFlight) return;
    if (!this.chatSearchOpen || this.chatSearchQuery.trim() !== pending.query) {
      this.pendingSearchJumpEntry = undefined;
      return;
    }
    if (this.scrollToResolvedSearchEntry(pending.entryId)) {
      this.pendingSearchJumpEntry = undefined;
      return;
    }
    if (!pending.pagedOlder && client.ready && client.thread && client.thread.hasMoreHistory) {
      pending.pagedOlder = true;
      const localId = this.selectedLocalId;
      const threadId = this.threadId;
      if (pending.searchCompleted && pending.entryId) {
        const seq = pending.seq;
        const owner = client;
        const ownerGen = owner.generationValue();
        pending.inFlight = true;
        const stillCurrent = (): boolean => {
          if (!this.alive || this.searchJumpSeq !== seq || this.draftMode) return false;
          if (!this.chatSearchOpen || this.chatSearchQuery.trim() !== pending.query) return false;
          if (this.threadId !== threadId) return false;
          if (localId && this.selectedLocalId && this.selectedLocalId !== localId) return false;
          if (owner !== client || owner.generationValue() !== ownerGen || !owner.ready) return false;
          return true;
        };
        void this.pageOlderHistoryForSearchEntry(owner, threadId, pending.entryId, stillCurrent)
          .then(() => {
            if (!stillCurrent()) return;
            if (this.scrollToResolvedSearchEntry(pending.entryId)) {
              this.pendingSearchJumpEntry = undefined;
            } else if (this.chatSearchMatches.length > 0) {
              this.applyChatSearchMatch(0, true);
              this.pendingSearchJumpEntry = undefined;
            } else {
              this.pendingSearchJumpEntry = undefined;
              this.status = '未能在已加载的历史消息中定位到匹配项';
            }
          })
          .finally(() => {
            if (this.pendingSearchJumpEntry && this.pendingSearchJumpEntry.seq === seq) {
              this.pendingSearchJumpEntry.inFlight = false;
            }
          });
        return;
      }
      const target: HistoricalMessageJumpTarget | undefined = pending.entryId
        ? {
            threadId,
            entryId: pending.entryId,
            messageId: pending.entryId,
            occurrence: 0,
            query: pending.query,
            snippet: ''
          }
        : undefined;
      void this.locateHistoricalSearchMatch(localId, threadId, pending.query, target);
      return;
    }
    if (this.chatSearchMatches.length > 0) {
      this.applyChatSearchMatch(0, true);
      this.pendingSearchJumpEntry = undefined;
    } else if (!this.hasMoreHistory) {
      this.pendingSearchJumpEntry = undefined;
      this.status = '未能在已加载的历史消息中定位到匹配项';
    }
  }

  private async locateHistoricalSearchMatch(
    localId: string,
    threadId: string,
    query: string,
    target?: HistoricalMessageJumpTarget
  ): Promise<boolean> {
    const cleanQuery = query.trim();
    if (!threadId || !cleanQuery) return false;
    const seq = ++this.searchJumpSeq;
    const reg = this.optionalRegistry();
    const owner = (localId && reg ? reg.clients.get(localId) : undefined) || client;
    if (!owner || !owner.ready) return false;
    const ownerGen = owner.generationValue();
    const threadKey = (localId || this.selectedLocalId) + ':' + threadId;
    const stillCurrent = (): boolean => {
      if (!this.alive || this.searchJumpSeq !== seq || this.draftMode) return false;
      if (!this.chatSearchOpen || this.chatSearchQuery.trim() !== cleanQuery) return false;
      if (this.threadId !== threadId) return false;
      if (localId && this.selectedLocalId && this.selectedLocalId !== localId) return false;
      if (owner !== client || owner.generationValue() !== ownerGen || !owner.ready) return false;
      return true;
    };
    this.pendingScrollBottomKey = '';
    this.chatSearchOpen = true;
    this.chatSearchQuery = cleanQuery;

    let resolvedEntryId = target ? (target.entryId || target.messageId || '') : '';
    this.pendingSearchJumpEntry = {
      threadKey,
      entryId: resolvedEntryId,
      query: cleanQuery,
      seq,
      inFlight: true,
      searchCompleted: false,
      pagedOlder: false
    };
    try {
      try {
        const rawResult = await owner.searchThreadMessages(threadId, cleanQuery, target);
        if (!stillCurrent()) return false;
        const row = optionalRecord(rawResult);
        const matchObj = row ? optionalRecord(row.match) : undefined;
        const serverEntryId = matchObj && typeof matchObj.entryId === 'string' ? matchObj.entryId.trim() : '';
        if (serverEntryId) {
          resolvedEntryId = serverEntryId;
          if (this.pendingSearchJumpEntry && this.pendingSearchJumpEntry.seq === seq) {
            this.pendingSearchJumpEntry.entryId = serverEntryId;
          }
        }
      } catch (_) {
        // Older servers without orchestration.searchThread fall back to local message matching.
        if (!stillCurrent()) return false;
      }
      if (this.pendingSearchJumpEntry && this.pendingSearchJumpEntry.seq === seq) {
        this.pendingSearchJumpEntry.searchCompleted = true;
      }

      if (owner.thread && owner.thread.threadId === threadId && owner.thread.messages.length > 0) {
        this.messages = owner.thread.messages.slice();
        this.hasMoreHistory = owner.thread.hasMoreHistory;
      }

      if (resolvedEntryId && this.messages.length > 0 && owner.thread && owner.thread.threadId === threadId &&
        !this.messages.some((m: ChatMessage) => m.id === resolvedEntryId)) {
        if (this.pendingSearchJumpEntry && this.pendingSearchJumpEntry.seq === seq) {
          this.pendingSearchJumpEntry.pagedOlder = true;
        }
        await this.pageOlderHistoryForSearchEntry(owner, threadId, resolvedEntryId, stillCurrent);
      }

      if (!stillCurrent()) return false;
      if (this.messages.length === 0) {
        // Initial thread snapshot has not arrived yet; keep pendingSearchJumpEntry armed for sync().
        return false;
      }
      if (this.scrollToResolvedSearchEntry(resolvedEntryId)) {
        this.pendingSearchJumpEntry = undefined;
        return true;
      }
      if (this.chatSearchMatches.length > 0) {
        this.applyChatSearchMatch(0, true);
        this.pendingSearchJumpEntry = undefined;
        return true;
      }
      this.pendingSearchJumpEntry = undefined;
      this.status = '未能在已加载的历史消息中定位到匹配项';
      return false;
    } finally {
      if (this.pendingSearchJumpEntry && this.pendingSearchJumpEntry.seq === seq) {
        this.pendingSearchJumpEntry.inFlight = false;
      }
    }
  }

  private recomputeChatSearchMatches(scrollToMatch: boolean): void {
    const previousId = this.chatSearchActiveMessageId;
    const matches = findChatSearchMatches(this.messages, this.chatSearchQuery);
    this.chatSearchMatches = matches;
    this.chatSearchMatchCount = matches.length;
    const map: Record<string, boolean> = {};
    for (const match of matches) {
      map[match.messageId] = true;
    }
    this.chatSearchMatchMap = map;
    if (matches.length === 0) {
      this.chatSearchIndex = -1;
      this.chatSearchActiveMessageId = '';
      return;
    }
    const preserved = previousId ? matches.findIndex((item: ChatSearchMatch) => item.messageId === previousId) : -1;
    const nextIndex = preserved >= 0 ? preserved : 0;
    this.applyChatSearchMatch(nextIndex, scrollToMatch);
  }

  private applyChatSearchMatch(index: number, scrollToMatch: boolean): void {
    if (index < 0 || index >= this.chatSearchMatches.length) {
      this.chatSearchIndex = -1;
      this.chatSearchActiveMessageId = '';
      return;
    }
    this.chatSearchIndex = index;
    const match = this.chatSearchMatches[index];
    this.chatSearchActiveMessageId = match.messageId;
    if (scrollToMatch) {
      const targetIndex = chatMessageListIndex(match.messageIndex, !this.draftMode && this.hasMoreHistory);
      try {
        this.scroller.scrollToIndex(targetIndex, true, ScrollAlign.CENTER);
      } catch (_) {}
    }
  }

  private stepChatSearchMatch(delta: -1 | 1): void {
    if (this.chatSearchMatches.length === 0) return;
    const next = stepChatSearchIndex(this.chatSearchMatches.length, this.chatSearchIndex, delta);
    this.applyChatSearchMatch(next, true);
  }

  private focusThreadListFromChat(): void {
    this.keyboard.reset();
    this.clearInlineMention();
    this.closeChatSearch(false);
    try { this.composerController.stopEditing(); } catch (_) {}
    try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
    this.composerFocused = false;
    this.composingText = false;
    this.composerPreviewText = '';
    if (this.sideThreadReturnStack.length > 0 || this.workflowThreadReturnTarget !== undefined ||
      this.issueThreadReturnTarget !== undefined) {
      void this.leaveChatOrReturnParent();
      return;
    }
    const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
    const switchingPage = !this.usesSplitView();
    if (this.usesSplitView()) {
      if (this.splitSidebarCollapsed) {
        this.splitSidebarCollapsed = false;
      }
    } else {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.page = 'sessions';
    }
    this.keyboardFocusZone = 'list';
    this.keyboardNavHighlight = this.isLandscapeWindow;
    const resolved = resolveFocusedThreadEntry(this.visibleThreadEntries(), activeKey || this.listFocusedThreadKey, activeKey);
    this.listFocusedThreadKey = resolved ? resolved.key : '';
    if (resolved) this.scrollThreadListTo(resolved.listIndex, switchingPage);
    this.focusThreadListSoon();
  }

  private stepThreadListSelection(delta: -1 | 1): void {
    const entries = this.visibleThreadEntries();
    if (entries.length === 0) return;
    const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
    const next = stepFocusedThreadEntry(entries, this.listFocusedThreadKey, delta, activeKey);
    if (!next) return;
    this.keyboardFocusZone = 'list';
    this.keyboardNavHighlight = this.isLandscapeWindow;
    this.listFocusedThreadKey = next.key;
    this.scrollThreadListTo(next.listIndex, false);
  }

  private openThreadFromKeyboard(thread: ScopedThread): void {
    this.keyboard.reset();
    try { this.threadSearchController.stopEditing(); } catch (_) {}
    this.searchFocused = false;
    this.searchComposingText = false;
    this.closeChatSearch(false);
    this.sideThreadReturnStack = [];
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.pendingScrollRestore = undefined;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.listFocusedThreadKey = threadFocusKey(thread.localId, thread.id);
    this.keyboardFocusZone = 'chat';
    this.keyboardNavHighlight = false;
    const jumpQuery = this.threadQuery.trim();
    const jumpTarget = jumpQuery.length >= 2
      ? this.threadSearchTargets[thread.localId + ':' + thread.id]
      : undefined;
    if (this.page === 'chat' && !this.draftMode && this.selectedLocalId === thread.localId && this.threadId === thread.id) {
      if (jumpQuery.length >= 2) {
        void this.locateHistoricalSearchMatch(thread.localId, thread.id, jumpQuery, jumpTarget);
      } else {
        this.focusComposerSoon();
      }
      return;
    }
    void this.openScopedThread(thread).then((opened: boolean) => {
      if (!opened || !this.alive || this.page !== 'chat') return;
      if (jumpQuery.length >= 2) {
        void this.locateHistoricalSearchMatch(thread.localId, thread.id, jumpQuery, jumpTarget);
      } else {
        this.focusComposerSoon();
      }
    });
  }

  private openFocusedListThread(): void {
    const entries = this.visibleThreadEntries();
    if (entries.length === 0) return;
    const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
    const target = resolveFocusedThreadEntry(entries, this.listFocusedThreadKey, activeKey);
    if (!target) return;
    this.openThreadFromKeyboard(target.thread);
  }

  private jumpToVisibleThread(index: number): void {
    const entries = this.visibleThreadEntries();
    if (index < 0 || index >= entries.length) return;
    this.openThreadFromKeyboard(entries[index].thread);
  }

  private scrollChatFromKeyboard(kind: 'up' | 'down' | 'page-up' | 'page-down' | 'top' | 'bottom'): void {
    if (this.page !== 'chat' || this.draftMode || this.messages.length === 0) return;
    try {
      if (kind === 'top') {
        this.scroller.scrollEdge(Edge.Top);
        this.chatAwayFromBottom = !this.scroller.isAtEnd();
        return;
      }
      if (kind === 'bottom') {
        this.scroller.scrollEdge(Edge.Bottom);
        this.chatAwayFromBottom = false;
        return;
      }
      if (kind === 'page-up' || kind === 'page-down') {
        this.scroller.scrollPage({ next: kind === 'page-down', animation: true });
        return;
      }
      const step = chatScrollStepVp(this.chatListHeightVp > 0 ? this.chatListHeightVp : this.windowHeightVp * 0.6);
      const delta = kind === 'down' ? step : -step;
      const offset = this.scroller.currentOffset();
      if (offset && Number.isFinite(offset.yOffset)) {
        this.scroller.scrollTo({
          xOffset: 0,
          yOffset: Math.max(0, offset.yOffset + delta),
          animation: { duration: 120, curve: Curve.EaseOut }
        });
      } else {
        this.scroller.scrollBy(0, delta);
      }
    } catch (_) {}
  }

  private keyboardEvent(event: KeyEvent, beforeIme: boolean): boolean {
    const stamp = event.timestamp > 0 ? (event.timestamp + ':' + event.keyCode + ':' + event.type) : '';
    if (stamp && stamp === this.lastHandledKeyStamp) return false;
    if (!beforeIme && (this.composerFocused || this.searchFocused || this.chatSearchFocused)) return false;
    if (stamp) this.lastHandledKeyStamp = stamp;
    const input: KeyboardInput = {
      keyCode: event.keyCode,
      down: event.type === KeyType.Down,
      keyboard: event.keySource === KeySource.Keyboard || event.keySource === KeySource.Unknown,
      deviceId: event.deviceId,
      ctrl: this.readModifierKey(event, 'Ctrl'),
      alt: this.readModifierKey(event, 'Alt'),
      shift: this.readModifierKey(event, 'Shift'),
      meta: event.metaKey === 1
    };
    const listVisible = this.page === 'sessions' || (this.usesSplitView() && this.page === 'chat' && this.splitSidebarVisible());
    const context: KeyboardContext = {
      foreground: this.appForeground,
      composing: this.composingText || this.searchComposingText || this.chatSearchComposingText,
      textFocused: this.composerFocused || this.searchFocused || this.chatSearchFocused,
      composerFocused: this.composerFocused && this.page === 'chat',
      searchFocused: this.searchFocused,
      listSearchOpen: this.searchOpen || this.threadQuery.length > 0,
      chatSearchOpen: this.chatSearchOpen && this.page === 'chat',
      chatSearchFocused: this.chatSearchFocused && this.page === 'chat',
      focusZone: this.effectiveKeyboardFocusZone(),
      panelOpen: this.panelOpen,
      mentionOpen: this.inlineMentionTrigger !== undefined && this.composerFocused && this.page === 'chat',
      blocked: !this.privacyAccepted || !['sessions', 'chat'].includes(this.page),
      busy: this.busy,
      unknownSubmission: this.unknown,
      canSend: this.ready && this.actions.length === 0 &&
        (this.prompt.trim().length > 0 || this.attachments.length > 0 || this.draftContext.length > 0),
      canSearch: this.loaded && (this.ready || this.scopedThreads.length > 0),
      canSearchChat: this.page === 'chat',
      canScrollChat: this.page === 'chat' && !this.draftMode,
      canListNavigate: listVisible,
      canJumpThread: this.loaded && (this.ready || this.scopedThreads.length > 0),
      canNewTask: this.ready,
      canBack: this.page === 'chat',
      canToggleSidebar: this.usesSplitView() && this.splitSidebarMode() !== 'none' && !this.isSplitRootWithoutDetail()
    };
    const action = this.keyboard.handle(input, context);
    if (input.down && (action || input.keyCode === KEY_ESCAPE || input.meta || input.ctrl || input.alt)) {
      hilog.info(0x0000, 'T3Keyboard', 'code=%{public}d src=%{public}d meta=%{public}d ctrl=%{public}d alt=%{public}d preIme=%{public}s zone=%{public}s page=%{public}s action=%{public}s',
        input.keyCode, Number(event.keySource), input.meta ? 1 : 0, input.ctrl ? 1 : 0, input.alt ? 1 : 0,
        String(beforeIme), String(context.focusZone || ''), this.page, action || 'none');
    }
    if (!action) {
      if (input.keyCode === KEY_ESCAPE && !input.down && !context.composing && ['sessions', 'chat'].includes(this.page)) {
        event.stopPropagation();
        return true;
      }
      if (beforeIme && input.keyboard && input.down && !context.composing && !context.panelOpen &&
        this.keyboard.hasPrimaryModifier(input) && isReservedAppShortcutKey(input.keyCode)) {
        event.stopPropagation();
        return true;
      }
      return false;
    }
    event.stopPropagation();
    if (action === 'consume-escape') return true;
    const jumpIndex = parseJumpThreadAction(action);
    if (jumpIndex >= 0) {
      this.jumpToVisibleThread(jumpIndex);
      return true;
    }
    if (action === 'send') { void this.send(); }
    else if (action === 'new-task') { void this.startNewTask(); }
    else if (action === 'dismiss-panel') { this.onBackPress(); }
    else if (action === 'close-mention') { this.clearInlineMention(); }
    else if (action === 'close-chat-search') { this.closeChatSearch(true); }
    else if (action === 'close-list-search') { this.closeListSearchFromKeyboard(); }
    else if (action === 'focus-list') { this.focusThreadListFromChat(); }
    else if (action === 'back') { this.onBackPress(); }
    else if (action === 'search-list') { this.openListSearchFromKeyboard(); }
    else if (action === 'search-chat') { this.openChatSearchFromKeyboard(); }
    else if (action === 'chat-search-next') { this.stepChatSearchMatch(1); }
    else if (action === 'chat-search-prev') { this.stepChatSearchMatch(-1); }
    else if (action === 'list-down') { this.stepThreadListSelection(1); }
    else if (action === 'list-up') { this.stepThreadListSelection(-1); }
    else if (action === 'list-open') { this.openFocusedListThread(); }
    else if (action === 'toggle-sidebar') { this.toggleSplitSidebar(); }
    else if (action === 'chat-scroll-up') { this.scrollChatFromKeyboard('up'); }
    else if (action === 'chat-scroll-down') { this.scrollChatFromKeyboard('down'); }
    else if (action === 'chat-scroll-page-up') { this.scrollChatFromKeyboard('page-up'); }
    else if (action === 'chat-scroll-page-down') { this.scrollChatFromKeyboard('page-down'); }
    else if (action === 'chat-scroll-top') { this.scrollChatFromKeyboard('top'); }
    else if (action === 'chat-scroll-bottom') { this.scrollChatFromKeyboard('bottom'); }
    return true;
  }
  private notificationCandidates(): NotificationEnvironmentCandidate[] {
    const registry = this.registry();
    return registry.directory.entries.map((entry: EnvironmentEntry): NotificationEnvironmentCandidate => {
      const owner = registry.clients.get(entry.localId);
      return {
        localId: entry.localId,
        environmentId: entry.environmentId,
        kind: entry.kind,
        enabled: entry.enabled !== false,
        deleting: entry.deleting === true,
        visible: registry.entryVisible(entry),
        selected: entry.localId === registry.directory.selectedLocalId,
        ready: owner?.ready === true,
        liveSynced: owner?.shell?.liveSynced === true
      };
    });
  }
  private notificationValid(target: NotificationTarget): boolean {
    const registry = this.registry();
    const resolution = resolveNotificationEnvironment(target, this.notificationCandidates());
    if (resolution.status !== 'resolved') return false;
    const owner = registry.clients.get(resolution.localId);
    if (!owner) return false;
    return owner.shell.threads.some((thread) => thread.id === target.threadId) ||
      owner.shell.archived.some((thread) => thread.id === target.threadId);
  }
  private updateTaskNotifications(): void {
    const visible: NotificationTarget | undefined = this.page === 'chat' && !this.draftMode && this.threadId ?
      { localId: this.selectedLocalId, environmentId: this.draftEnvironment(), threadId: this.threadId } : undefined;
    setVisibleNotificationThread(visible);
    const registry = this.registry();
    for (const entry of registry.directory.entries) {
      if (entry.deleting || !entry.enabled || !registry.entryVisible(entry)) {
        pauseObservedNotificationEnvironment(entry.localId);
        continue;
      }
      const owner = registry.clients.get(entry.localId);
      if (!owner || !owner.ready || !owner.shell.liveSynced) {
        pauseObservedNotificationEnvironment(entry.localId);
        continue;
      }
      const gen = owner.generationValue();
      const epoch = owner.shell.liveSyncEpoch;
      const lastSeq = lastObservedNotificationChangeSeq(entry.localId, entry.environmentId, gen, epoch);
      if (lastSeq >= 0 && lastSeq === owner.shell.changeSeq) continue;
      const changedThreadIds = lastSeq < 0 ? null : owner.shell.changedThreadIdsSince(lastSeq);
      void observeShellNotifications({
        localId: entry.localId,
        environmentId: entry.environmentId,
        environmentLabel: entry.label || '',
        generation: gen,
        liveSynced: owner.shell.liveSynced,
        liveSyncEpoch: epoch,
        changeSeq: owner.shell.changeSeq,
        changedThreadIds,
        projects: owner.shell.projects,
        threads: owner.shell.threads
      }).catch(() => {});
    }
  }
  private async openShortcut(): Promise<void> {
    const request = peekShortcut();
    if (!request || !this.alive || !this.loaded || !this.appForeground || !this.shortcutDraftsLoaded ||
      this.shortcutOpening || this.busy || this.unknown || this.savingShare || this.shareId || this.startingNewTask ||
      this.openingNotification || peekNotificationTarget()) return;
    if (request.action === 'new-task' && !this.ready && this.environmentEntries.some((entry: EnvironmentEntry) =>
      entry.enabled && !entry.deleting)) return;
    if (this.page !== 'chat' && this.page !== 'sessions') {
      consumeShortcut(request.id); this.status = '请先返回会话，再使用快捷入口'; return;
    }
    this.shortcutOpening = true;
    const page = this.page; const localId = this.selectedLocalId;
    try {
      if (this.draftMode) await this.persistDraft();
      if (!this.alive || !this.appForeground || this.page !== page || this.selectedLocalId !== localId ||
        this.busy || this.unknown || this.shareId || !consumeShortcut(request.id)) return;
      this.panelOpen = false;
      if (request.action === 'sessions') this.page = 'sessions';
      else await this.startNewTask();
    } catch (_) {
      consumeShortcut(request.id); this.status = '快捷入口未完成，原输入已保留，请重试';
    } finally { this.shortcutOpening = false; }
  }

  private async openNotificationTarget(): Promise<void> {
    const entry0 = peekNotificationEntry();
    if (!entry0 || !this.alive || !this.loaded || this.openingNotification) return;
    const target = entry0.target;
    const targetRevision = entry0.revision;
    if (!this.appForeground) return;
    const recordingActive = this.voiceSnapshot !== undefined && isVoiceSessionActive(this.voiceSnapshot.state.phase);
    if (recordingActive) {
      this.status = '正在录音，结束后将自动打开通知会话';
      return;
    }
    if (this.unknown) {
      this.status = '存在未知提交，核对后再打开通知会话';
      return;
    }
    if (this.panelOpen) {
      this.status = '关闭当前弹窗后将打开通知会话';
      return;
    }
    if (this.busy || this.savingShare || this.shareId) return;

    const resolveTargetNow = (): NotificationOpenTargetState => {
      const registry = this.registry();
      const candidates: NotificationEnvironmentCandidate[] = registry.directory.entries.map((item: EnvironmentEntry): NotificationEnvironmentCandidate => {
        const clientOwner = registry.clients.get(item.localId);
        return {
          localId: item.localId,
          environmentId: item.environmentId,
          kind: item.kind || 'bearer',
          enabled: item.enabled !== false,
          deleting: item.deleting === true,
          visible: registry.entryVisible(item),
          selected: item.localId === registry.directory.selectedLocalId,
          ready: clientOwner?.ready === true,
          liveSynced: clientOwner?.shell?.liveSynced === true
        };
      });
      const resolution = resolveNotificationEnvironment(target, candidates);
      if (resolution.status === 'mismatch' || resolution.status === 'missing') {
        return { status: 'fatal', message: '通知所属环境已移除或账号已变化', ownerGen: -1 };
      }
      if (resolution.status === 'disabled') {
        return { status: 'fatal', message: '通知所属环境已停用，请先在连接管理中启用', ownerGen: -1 };
      }
      const envEntry = registry.directory.entries.find((item: EnvironmentEntry) => item.localId === resolution.localId);
      const clientOwner = envEntry ? registry.clients.get(envEntry.localId) : undefined;
      if (!envEntry || !clientOwner) {
        return { status: 'fatal', message: '通知所属环境尚未初始化', ownerGen: -1 };
      }
      if (!clientOwner.ready || clientOwner.shell?.liveSynced !== true) {
        return { status: 'wait', message: '', entry: envEntry, owner: clientOwner, ownerGen: -1 };
      }
      const gen = typeof clientOwner.generationValue === 'function' ? clientOwner.generationValue() : 0;
      return { status: 'ready', message: '', entry: envEntry, owner: clientOwner, ownerGen: gen };
    };

    const initial = resolveTargetNow();
    if (initial.status === 'fatal') {
      clearNotificationTarget(targetRevision); this.status = initial.message; return;
    }
    if (initial.status === 'wait') {
      const registry = this.registry();
      if (typeof registry.prioritizeNotificationTarget === 'function') {
        registry.prioritizeNotificationTarget(target);
      }
      if (initial.entry && initial.owner && !initial.owner.ready && !initial.owner.connectionPending &&
        !initial.owner.reconnectPending && this.notificationReconnectTriggeredRevision !== targetRevision &&
        typeof registry.reconnect === 'function') {
        this.notificationReconnectTriggeredRevision = targetRevision;
        void registry.reconnect(initial.entry.localId).catch(() => {});
      }
      return;
    }

    const findThreadInShell = (envEntry: EnvironmentEntry, clientOwner: T3Client): NotificationResolvedThread => {
      const activeScoped = this.scopedThreads.find((item: ScopedThread) =>
        item.localId === envEntry.localId && item.id === target.threadId);
      if (activeScoped) return { thread: activeScoped, isArchived: false };
      if (clientOwner.shell?.threads) {
        const rawActive = clientOwner.shell.threads.find((item: ThreadView) => item.id === target.threadId);
        if (rawActive) {
          const project = clientOwner.shell.projects?.find((p: ProjectView) => p.id === rawActive.projectId);
          return {
            thread: scopedThreadView(rawActive, envEntry.localId, envEntry.environmentId, envEntry.label || '',
              project?.label || '项目', project?.projectIcon, project?.workspaceRoot, project?.faviconPath),
            isArchived: false
          };
        }
      }
      if (clientOwner.shell?.archived) {
        const rawArchived = clientOwner.shell.archived.find((item: ThreadView) => item.id === target.threadId);
        if (rawArchived) {
          const project = clientOwner.shell.projects?.find((p: ProjectView) => p.id === rawArchived.projectId);
          return {
            thread: scopedThreadView(rawArchived, envEntry.localId, envEntry.environmentId, envEntry.label || '',
              project?.label || '项目', project?.projectIcon, project?.workspaceRoot, project?.faviconPath),
            isArchived: true
          };
        }
      }
      return { thread: undefined, isArchived: false };
    };

    const beforePage = this.page;
    const beforeLocalId = this.selectedLocalId;
    const expectedKey = notificationTargetKey(target);
    this.openingNotification = true;
    try {
      let envEntry = initial.entry as EnvironmentEntry;
      let owner = initial.owner as T3Client;
      let ownerGen = initial.ownerGen;
      let found = findThreadInShell(envEntry, owner);

      // P1 #11: Live shell snapshot returns archivedThreads: [], so query confirmed target env archive RPC on miss.
      if (!found.thread && typeof owner.archivedShellSnapshot === 'function') {
        try {
          const rawSnap = await owner.archivedShellSnapshot();
          const recheck = resolveTargetNow();
          const currentEntry = peekNotificationEntry();
          if (!this.alive || !this.appForeground || !currentEntry || currentEntry.revision !== targetRevision ||
            recheck.status !== 'ready' || !recheck.entry || !recheck.owner ||
            recheck.entry.localId !== envEntry.localId || recheck.ownerGen !== ownerGen) {
            return;
          }
          const snapObj = rawSnap !== null && rawSnap !== undefined && typeof rawSnap === 'object'
            ? rawSnap as Record<string, Object> : undefined;
          const snapThreads = snapObj && Array.isArray(snapObj['threads']) ? snapObj['threads'] as Object[] : [];
          const snapProjects = snapObj && Array.isArray(snapObj['projects']) ? snapObj['projects'] as Object[] : [];
          for (let i = 0; i < snapThreads.length; i += 1) {
            try {
              const parsed = threadView(snapThreads[i]);
              if (parsed.id !== target.threadId) continue;
              let projLabel = '项目';
              let projIcon: ProjectIconView | undefined = undefined;
              let projRoot = '';
              let projFavicon = '';
              for (let j = 0; j < snapProjects.length; j += 1) {
                try {
                  const p = projectView(snapProjects[j]);
                  if (p.id === parsed.projectId) {
                    projLabel = p.label;
                    projIcon = p.projectIcon;
                    projRoot = p.workspaceRoot;
                    projFavicon = p.faviconPath || '';
                    break;
                  }
                } catch (_) {}
              }
              found = {
                thread: scopedThreadView(parsed, envEntry.localId, envEntry.environmentId, envEntry.label || '', projLabel, projIcon, projRoot, projFavicon),
                isArchived: true
              };
              break;
            } catch (_) {}
          }
        } catch (_) {}
      }

      if (!found.thread) {
        clearNotificationTarget(targetRevision);
        this.status = '通知会话不可用，请在项目中查找';
        return;
      }

      if (this.draftMode) await this.persistDraft();

      // P1 #12: Re-validate revision, UI state, target environment identity, generation, liveSynced, and thread location.
      const stillPending = peekNotificationEntry();
      const stillRecording = this.voiceSnapshot !== undefined && isVoiceSessionActive(this.voiceSnapshot.state.phase);
      if (!this.alive || !this.appForeground || this.page !== beforePage ||
        this.selectedLocalId !== beforeLocalId || this.busy || this.unknown || this.savingShare ||
        this.shareId || this.panelOpen || stillRecording ||
        !stillPending || stillPending.revision !== targetRevision ||
        notificationTargetKey(stillPending.target) !== expectedKey) {
        return;
      }
      const verified = resolveTargetNow();
      if (verified.status === 'fatal') {
        clearNotificationTarget(targetRevision);
        this.status = verified.message;
        return;
      }
      if (verified.status !== 'ready' || !verified.entry || !verified.owner ||
        verified.entry.localId !== envEntry.localId || verified.ownerGen !== ownerGen) {
        return;
      }
      envEntry = verified.entry;
      owner = verified.owner;
      ownerGen = verified.ownerGen;
      if (!found.isArchived) {
        const refreshed = findThreadInShell(envEntry, owner);
        if (!refreshed.thread) {
          clearNotificationTarget(targetRevision);
          this.status = '通知会话不可用，请在项目中查找';
          return;
        }
        found = refreshed;
      }
      const navTarget = found.thread;
      if (!navTarget) {
        clearNotificationTarget(targetRevision);
        this.status = '通知会话不可用，请在项目中查找';
        return;
      }
      const navIsArchived = found.isArchived;
      const isNavStillValid = (): boolean => {
        const latest = peekNotificationEntry();
        if (latest && latest.revision !== targetRevision) return false;
        const live = resolveTargetNow();
        return this.alive && this.appForeground && live.status === 'ready' &&
          live.entry?.localId === envEntry.localId && live.owner === owner && live.ownerGen === ownerGen;
      };
      clearNotificationTarget(targetRevision);
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = undefined;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      if (navIsArchived) await this.openArchivedThread(navTarget, isNavStillValid);
      else await this.openScopedThread(navTarget, isNavStillValid);
    } catch (_) { this.status = '无法打开通知会话，请重试'; }
    finally {
      this.openingNotification = false;
      // P1 #12: If a newer tap arrived while we were saving draft / querying archive, immediately process it!
      const newer = peekNotificationEntry();
      if (newer && newer.revision !== targetRevision && this.alive) {
        void this.openNotificationTarget();
      }
    }
  }
  private currentVoiceOwnerKey(): string | null {
    if (this.page !== 'chat' || this.panelOpen) return null;
    const key = this.draftKey();
    return parseVoiceOwnerKey(key) ? key : null;
  }

  private syncVoiceFocus(): void {
    const draft = this.draftKey();
    const validDraftKey = parseVoiceOwnerKey(draft) ? draft : '';
    if (validDraftKey && validDraftKey !== this.lastVoiceComposerKey) {
      this.lastVoiceComposerKey = validDraftKey;
      this.voiceCursorResetPending = true;
      this.pendingVoiceCaretPos = -1;
      this.pendingVoiceCaretSeq = (this.pendingVoiceCaretSeq || 0) + 1;
      this.composerCursor = this.prompt.length;
      this.composerSelectionEnd = this.prompt.length;
    }
    voiceSession.setFocusedOwner(this.currentVoiceOwnerKey());
    this.syncComposerExpanded();
    if (!this.panelOpen) void this.openNotificationTarget();
  }

  private currentVoiceDraftLabel(): string {
    if (this.draftMode) {
      return this.projects.find((p: ProjectView) => p.id === this.projectId)?.label || '新任务';
    }
    return this.threads.find((t: ThreadView) => t.id === this.threadId)?.label || this.cachedChatTitle || '当前会话';
  }

  private async requestMicrophonePermission(): Promise<VoicePermissionResult> {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    const manager = abilityAccessCtrl.createAtManager();
    const result = await manager.requestPermissionsFromUser(context, ['ohos.permission.MICROPHONE']);
    const granted = result.authResults[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
    // HarmonyOS does not re-show the system dialog after denial; offer requestPermissionOnSetting directly.
    return { granted, canAskAgain: false };
  }

  private async openMicrophonePermissionSettings(): Promise<boolean> {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    const manager = abilityAccessCtrl.createAtManager();
    const grants = await manager.requestPermissionOnSetting(context, ['ohos.permission.MICROPHONE']);
    return grants[0] === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
  }

  private async prepareVoiceStart(ownerKey: string): Promise<void> {
    if (ownerKey === this.draftKey() && this.composingText) {
      this.blurChatFocus();
      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), 40);
      });
      this.composingText = false;
      this.composerPreviewText = '';
    }
  }

  private readVoiceDraft(ownerKey: string): VoiceDraftSnapshot | null {
    const parsed = parseVoiceOwnerKey(ownerKey);
    if (!parsed) return null;
    if (ownerKey === this.draftKey()) {
      const len = this.prompt.length;
      const rawStart = Math.max(0, Math.min(len, this.composerCursor));
      const rawEnd = Math.max(0, Math.min(len, this.composerSelectionEnd));
      return {
        ownerKey,
        text: this.prompt,
        selection: {
          start: Math.min(rawStart, rawEnd),
          end: Math.max(rawStart, rawEnd)
        }
      };
    }
    if (parsed.kind === 'thread') {
      const env = this.environmentEntries.find((entry: EnvironmentEntry) =>
        entry.localId === parsed.localId && !entry.deleting);
      if (!env) return null;
      const hasThread = this.scopedThreads.some((item: ScopedThread) =>
        item.localId === parsed.localId && item.id === parsed.id);
      if (!hasThread) return null;
      const existing = this.textDrafts.get(ownerKey) || '';
      return {
        ownerKey,
        text: existing,
        selection: { start: existing.length, end: existing.length }
      };
    }
    const record = this.draftRecords.find((item: ComposerDraft) =>
      item.draftId === parsed.id && item.localId === parsed.localId);
    if (!record) return null;
    return {
      ownerKey,
      text: record.text,
      selection: { start: record.text.length, end: record.text.length }
    };
  }

  private commitVoiceDraft(
    ownerKey: string,
    value: string,
    selection: VoiceTextSelection
  ): VoiceDraftCommitStatus {
    if (value.length > MAX_SHARED_TEXT_CHARS) return 'over-limit';
    const parsed = parseVoiceOwnerKey(ownerKey);
    if (!parsed) return 'draft-unavailable';
    if (ownerKey === this.draftKey()) {
      if (this.busy || this.unknown) return 'busy';
      this.prompt = value;
      const safeEnd = Math.max(0, Math.min(value.length, selection.end));
      this.composerCursor = safeEnd;
      this.composerSelectionEnd = safeEnd;
      this.pendingVoiceCaretPos = safeEnd;
      const seq = (this.pendingVoiceCaretSeq || 0) + 1;
      this.pendingVoiceCaretSeq = seq;
      try { this.composerController.caretPosition(safeEnd); } catch (_) {}
      if (this.alive) {
        setTimeout(() => {
          if (!this.alive || seq !== this.pendingVoiceCaretSeq || this.draftKey() !== ownerKey) return;
          this.pendingVoiceCaretPos = -1;
          try { this.composerController.caretPosition(safeEnd); } catch (_) {}
        }, 16);
      }
      this.scheduleDraftSave();
      return 'committed';
    }
    if (parsed.kind === 'thread') {
      const env = this.environmentEntries.find((entry: EnvironmentEntry) =>
        entry.localId === parsed.localId && !entry.deleting);
      if (!env) return 'draft-unavailable';
      const hasThread = this.scopedThreads.some((item: ScopedThread) =>
        item.localId === parsed.localId && item.id === parsed.id);
      if (!hasThread) return 'draft-unavailable';
      // Background thread drafts live strictly in textDrafts without touching contextDrafts or DraftStore.
      this.textDrafts.set(ownerKey, value);
      return 'committed';
    }
    const index = this.draftRecords.findIndex((item: ComposerDraft) =>
      item.draftId === parsed.id && item.localId === parsed.localId);
    if (index < 0) return 'draft-unavailable';
    const current = this.draftRecords[index];
    const updated: ComposerDraft = {
      version: 1,
      draftId: current.draftId,
      localId: current.localId,
      environmentId: current.environmentId,
      projectId: current.projectId,
      text: value,
      modelSelection: current.modelSelection,
      runtimeMode: current.runtimeMode,
      interactionMode: current.interactionMode,
      workspace: current.workspace,
      attachments: current.attachments.slice(),
      context: current.context.slice(),
      updatedAt: Date.now()
    };
    if (current.modelCustomized) updated.modelCustomized = true;
    if (current.worktreeRecoveryThreadId) updated.worktreeRecoveryThreadId = current.worktreeRecoveryThreadId;
    const next = this.draftRecords.slice();
    next[index] = updated;
    this.draftRecords = next;
    if (draftStore) {
      void draftStore.save(next).catch((error: Error) => { this.status = '草稿未保存：' + error.message; });
    }
    return 'committed';
  }

  private async startInlineVoiceInput(): Promise<void> {
    const ownerKey = this.currentVoiceOwnerKey();
    if (!ownerKey || this.busy || this.unknown) return;
    if (voiceSession.isActive()) {
      if (!voiceSession.isActiveForOwner(ownerKey)) {
        this.status = '已有其他会话正在语音输入，请先完成或取消';
      }
      return;
    }
    if (voiceSession.hasPreservedTranscript()) {
      this.status = '请先复制或关闭上一条待保留的语音文本';
      return;
    }
    if (voiceSession.hasRetainedRetryBuffer()) {
      this.status = '已有暂存录音，请先点击「重试转写」或关闭错误提示后再重新录音';
      return;
    }
    await voiceSession.start(ownerKey, this.currentVoiceDraftLabel());
  }

  private openVoiceSettings(): void {
    this.page = 'settings';
    this.settingsSection = 'voice';
    this.syncVoiceFocus();
  }

  private async copyVoiceTranscript(value: string): Promise<void> {
    const clean = value.trim();
    if (!clean) return;
    const ok = await this.copy(clean);
    if (ok) {
      this.status = '已复制语音文本';
      voiceSession.dismissError();
    }
  }
  private async previewShareAttachment(shareId: number, attachmentId: string, stillSelected: () => boolean): Promise<image.PixelMap> {
    const current = (): boolean => stillSelected() && this.alive && this.appForeground && !this.savingShare &&
      this.page === 'share' && this.shareId === shareId &&
      this.shareAttachments.some((item: IncomingShareAttachment) => item.id === attachmentId && item.type === 'image');
    if (!current()) throw new Error('分享图片已失效');
    const thumbnail = await loadStagedShareThumbnail(shareId, attachmentId, current);
    if (!current()) { void thumbnail.release().catch(() => {}); throw new Error('分享图片已失效'); }
    return thumbnail;
  }
  private shareChanged(): void {
    const incoming = peekIncomingShare();
    if (incoming && incoming.id !== this.shareId) {
      this.shareId = incoming.id; this.shareParts = incoming.parts;
      this.shareAttachments = incoming.attachments || [];
      this.resetShareUploads();
      this.shareDestination = ''; this.shareLocalId = ''; this.shareProjectId = ''; this.shareError = '';
    } else if (!incoming) {
      this.shareId = 0; this.shareParts = []; this.choosingShare = false;
      this.shareAttachments = []; this.resetShareUploads();
    }
    const error = AppStorage.get<string>('t3IncomingShareError');
    if (error) this.status = error;
  }
  private editSharePart(id: number, value: string): void {
    const part = this.shareParts.find((item: SharePart) => item.id === id);
    if (this.savingShare || !part || part.text === value) return;
    this.resetShareUploads();
    this.shareParts = this.shareParts.map((part: SharePart): SharePart =>
      part.id === id ? { id: part.id, kind: part.kind, text: value } : part);
  }
  private removeSharePart(id: number): void {
    if (this.savingShare || !this.shareParts.some((part: SharePart) => part.id === id)) return;
    this.resetShareUploads();
    this.shareParts = this.shareParts.filter((part: SharePart) => part.id !== id);
  }
  private removeShareAttachment(id: string): void {
    if (this.savingShare || !this.shareAttachments.some((item: IncomingShareAttachment) => item.id === id)) return;
    this.resetShareUploads();
    if (removeIncomingShareAttachment(this.shareId, id)) {
      this.shareAttachments = this.shareAttachments.filter((item: IncomingShareAttachment) => item.id !== id);
    }
  }
  private resetShareUploads(): void {
    this.shareUploadPlan = undefined;
    this.shareUploadedCount = 0;
  }
  private cancelShareUpload(): void {
    if (!this.uploadingShare) return;
    this.shareUploadCancelled = true;
    this.shareUploadOwner?.cancelUpload();
  }
  private async collectShareAttachments(plan: ShareUploadPlan, files: IncomingShareAttachment[], owner: T3Client,
    current: () => boolean): Promise<DraftAttachment[]> {
    const uploaded: DraftAttachment[] = [];
    for (const file of files) {
      if (!current()) throw new Error('分享或目标连接已变化，请重试');
      if (!plan.uploaded.has(file.id)) {
        await withStagedShareAttachment(plan.shareId, file.id, async (bytes: ArrayBuffer): Promise<void> => {
          if (!current()) throw new Error('分享或目标连接已变化，请重试');
          const item = await owner.uploadOne(file.name, bytes, file.mimeType, file.type, current);
          if (!current()) throw new Error('分享或目标连接已变化，请重试');
          try { this.cacheComposerAttachmentPreview(item, bytes); } catch (_) {}
          plan.uploaded.set(file.id, item);
          this.shareUploadedCount = plan.uploaded.size;
        });
      }
      const item = plan.uploaded.get(file.id);
      if (!item) throw new Error('附件上传结果未确认，请手动重试');
      uploaded.push(item);
    }
    return uploaded;
  }
  private async confirmShare(): Promise<void> {
    if (this.savingShare || this.busy || this.unknown) return;
    const id = this.shareId;
    const pending = peekIncomingShare();
    if (!pending || pending.id !== id || !this.shareDestination) return;
    const value = shareDraftText(this.shareParts);
    const files = this.shareAttachments.slice();
    if ((!value.trim() && !files.length) || value.length > MAX_SHARED_TEXT_CHARS || value.includes('\u0000')) return;
    const limit = attachmentLimitError(files);
    if (limit) { this.shareError = limit; return; }
    this.savingShare = true; this.shareError = '';
    this.shareUploadCancelled = false;
    try {
      if (!draftStore) throw new Error('草稿存储尚未就绪');
      const project = this.scopedProjects.find((item: ScopedProject) => item.localId === this.shareLocalId && item.id === this.shareProjectId);
      if (!project || project.archivedAt) throw new Error('目标项目已变化，请重新选择');
      await this.persistDraft();
      await this.registry().select(project.localId);
      if (this.selectedLocalId !== project.localId || this.shareId !== id) throw new Error('分享或目标环境已变化，请重新选择');
      const owner = client;
      const generation = owner.generationValue();
      let plan = this.shareUploadPlan;
      if (!plan || plan.shareId !== id || plan.localId !== project.localId || plan.environmentId !== project.environmentId ||
        plan.projectId !== project.id) {
        plan = { shareId: id, draftId: util.generateRandomUUID(), localId: project.localId, environmentId: project.environmentId,
          projectId: project.id, uploaded: new Map<string, DraftAttachment>() };
        this.shareUploadPlan = plan;
        this.shareUploadedCount = 0;
      }
      const current = (): boolean => this.savingShare && !this.shareUploadCancelled && this.appForeground && this.page === 'share' &&
        this.shareId === id && this.shareUploadPlan === plan && this.shareLocalId === project.localId && this.shareProjectId === project.id &&
        this.selectedLocalId === project.localId && client === owner && owner.ready && owner.generationValue() === generation;
      const defaults = await this.newDraftDefaults(project.id);
      if (!current()) throw new Error('分享或目标连接已变化，请重试');
      this.shareUploadOwner = owner;
      this.uploadingShare = files.length > 0;
      const attachments = await this.collectShareAttachments(plan, files, owner, current);
      if (!current()) throw new Error('分享或目标连接已变化，请重试');
      this.uploadingShare = false;
      const model = owner.models.find((item: ModelChoice) => item.hidden !== true && item.legacy !== true) ||
        owner.models.find((item: ModelChoice) => item.hidden !== true) || owner.models[0];
      const preferredModel = defaults.modelSelection;
      const modelSelection: ModelSelection = preferredModel && preferredModel.instanceId && preferredModel.model
        ? (preferredModel.options && preferredModel.options.length > 0
          ? { instanceId: preferredModel.instanceId, model: preferredModel.model, options: preferredModel.options.slice() }
          : { instanceId: preferredModel.instanceId, model: preferredModel.model })
        : { instanceId: model?.instanceId || '', model: model?.model || '' };
      const draft: ComposerDraft = { version: 1, draftId: plan.draftId, localId: project.localId,
        environmentId: project.environmentId, projectId: project.id, text: value,
        modelSelection,
        runtimeMode: defaults.runtimeMode, interactionMode: 'default', workspace: defaults.workspace,
        attachments, context: [], updatedAt: Date.now() };
      const next = [draft].concat(this.draftRecords.filter((item: ComposerDraft) => item.draftId !== draft.draftId));
      this.draftRecords = next;
      try {
        await draftStore.save(next);
      } catch (error) {
        this.draftRecords = this.draftRecords.filter((item: ComposerDraft) => item.draftId !== draft.draftId);
        throw error as Error;
      }
      removeIncomingShare(id);
      await this.beginDraft(project.id, draft.draftId);
      this.status = '分享已保存为新草稿，尚未发送';
    } catch (error) { this.shareError = this.shareUploadCancelled ? '已取消上传，可按当前目标手动重试。' : (error as Error).message; }
    finally { this.uploadingShare = false; this.shareUploadOwner = undefined; this.savingShare = false; }
  }
  private async startNewTask(): Promise<void> {
    if (this.startingNewTask || this.shareId || this.choosingShare) return;
    if (this.page === 'sessions' && typeof this.captureThreadListScrollPosition === 'function') {
      this.captureThreadListScrollPosition();
    }
    this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
    this.watchEpoch = (this.watchEpoch || 0) + 1;
    if (this.busy || this.unknown) { this.openProjectPicker(); return; }
    const registry = this.registry();
    const sourcePage = this.page;
    const sourceLocalId = this.selectedLocalId;
    const current: ThreadProjectRef | undefined = sourcePage === 'chat' && this.projectId
      ? { environmentId: this.draftEnvironment(), projectId: this.projectId } : undefined;
    const ready = this.environmentEntries.filter((entry: EnvironmentEntry) =>
      entry.enabled && !entry.deleting && !!registry.clients.get(entry.localId)?.ready &&
      (!this.environmentFilter || entry.localId === this.environmentFilter));
    const group = this.selectedProjectFilter();
    const projects = this.projectFilterKey ? group?.projects || [] : this.scopedProjects;
    const project = newTaskDestination(projects, ready.map((entry: EnvironmentEntry) => entry.localId),
      workspacePrefs.useLastProjectForNewThreads, current, group, this.environmentFilter || sourceLocalId,
      workspacePrefs.lastThreadProject);
    if (!project) { this.openProjectPicker(); return; }
    this.startingNewTask = true;
    this.keyboard.reset();
    try {
      if (this.draftMode) await this.persistDraft();
      if (!this.alive || this.shareId || this.page !== sourcePage || this.selectedLocalId !== sourceLocalId) return;
      await registry.select(project.localId);
      const expectedPage = sourceLocalId === project.localId ? sourcePage : 'sessions';
      if (!this.alive || this.shareId || this.page !== expectedPage) return;
      if (!registry.clients.get(project.localId)?.ready || this.selectedLocalId !== project.localId ||
        this.draftEnvironment() !== project.environmentId) {
        this.openProjectPicker();
        return;
      }
      this.pendingDraftId = '';
      const oldDraft = this.activeDraftId;
      await this.beginDraft(project.id);
      if (this.alive && !this.shareId && this.page === expectedPage && this.activeDraftId === oldDraft) {
        this.openProjectPicker();
      }
    } catch (error) {
      this.status = (error as Error).message;
      if (this.alive && !this.shareId && this.page === sourcePage) this.openProjectPicker();
    } finally { this.startingNewTask = false; }
  }

  private rememberProject(projectId: string): void {
    const project = this.scopedProjects.find((item: ScopedProject) =>
      item.localId === this.selectedLocalId && item.id === projectId && !item.isScratch && !item.archivedAt);
    if (project) rememberThreadProject({ environmentId: project.environmentId, projectId: project.id });
  }

  private openProjectPicker(forShare: boolean = false, fromDraft: boolean = false): void {
    this.keyboard.reset();
    if (this.page === 'sessions') this.captureThreadListScrollPosition();
    if (this.busy || this.unknown) { this.status = '请先等待提交完成或核对上次结果'; return; }
    if (!forShare && !this.ready && !this.environmentEntries.some((entry: EnvironmentEntry) =>
      entry.enabled && !entry.deleting && !!this.registry().clients.get(entry.localId)?.ready)) {
      this.openPanel('server');
      return;
    }
    this.panelOpen = false;
    this.threadQuery = ''; this.threadSearchHits = {};
    this.pickerQuery = '';
    this.pickerEnvironmentId = '';
    if (fromDraft && this.draftMode && this.activeDraftId) {
      if (this.draftSaveTimer) { clearTimeout(this.draftSaveTimer); this.draftSaveTimer = 0; }
      const current = this.draftRecord();
      if (current) {
        this.draftRecords = [current].concat(this.draftRecords.filter((item: ComposerDraft) => item.draftId !== current.draftId));
      }
      void this.persistDraft().catch(() => {});
      this.pendingDraftId = this.activeDraftId;
      this.projectPickerReturn = 'chat';
    } else {
      this.pendingDraftId = '';
      this.projectPickerReturn = forShare ? 'share' : 'sessions';
    }
    this.choosingShare = forShare; this.page = 'choose-project';
  }
  private pickerGroups(): ProjectGroup[] {
    const projects = this.scopedProjects.filter((project: ScopedProject) => !project.archivedAt &&
      (!this.pickerEnvironmentId || project.environmentId === this.pickerEnvironmentId));
    return pickableProjectGroups(sortProjectGroups(buildProjectGroups(
      projects,
      workspacePrefs.projectGroupingMode,
      typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
    ),
      this.scopedThreads));
  }
  private pickerEnvironments() {
    return this.workspace().addEnvironments().filter((environment) =>
      !!environment.scratchWorkspaceRoot || this.scopedProjects.some((project: ScopedProject) =>
        project.environmentId === environment.environmentId && !project.isScratch));
  }
  private pickerPreferredEnvironmentId(): string {
    if (this.projectPickerReturn === 'chat') {
      return this.draftEnvironment();
    }
    if (this.environmentFilter) {
      const filtered = this.environmentEntries.find((entry: EnvironmentEntry) =>
        entry.localId === this.environmentFilter && !entry.deleting);
      if (filtered?.environmentId) return filtered.environmentId;
    }
    return this.draftEnvironment();
  }
  private closeProjectPicker(): void {
    const next = this.choosingShare ? 'share' : (this.projectPickerReturn === 'chat' && this.draftMode ? 'chat' : 'sessions');
    this.choosingShare = false;
    this.pendingDraftId = '';
    this.projectPickerReturn = 'sessions';
    this.page = next;
    if (next === 'sessions') this.restoreThreadListScrollIfReset();
  }
  private async chooseProject(project: ScopedProject): Promise<void> {
    if (this.choosingShare) {
      if (this.shareLocalId !== project.localId || this.shareProjectId !== project.id) this.resetShareUploads();
      this.shareLocalId = project.localId; this.shareProjectId = project.id;
      this.shareDestination = project.environmentLabel + ' · ' + project.label; this.shareError = '';
      this.choosingShare = false; this.projectPickerReturn = 'sessions'; this.page = 'share'; return;
    }
    const pending = this.pendingDraftId;
    try {
      this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
      try {
        await this.registry().select(project.localId);
        this.bindEnvironment();
      } finally {
        this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
      }
      this.pendingDraftId = '';
      if (pending && await this.retargetDraft(project, pending)) {
        this.projectPickerReturn = 'sessions';
        return;
      }
      this.projectPickerReturn = 'sessions';
      await this.beginDraft(project.id);
    }
    catch (error) {
      if (pending && this.page === 'choose-project') this.pendingDraftId = pending;
      this.status = (error as Error).message;
    }
  }
  private async startScratch(environmentId: string): Promise<void> {
    if (this.busy) return;
    const environment = this.workspace().addEnvironments().find((entry) =>
      entry.environmentId === environmentId && !!entry.scratchWorkspaceRoot && entry.ready);
    if (!environment) { this.status = '此环境未启用 No project'; return; }
    this.busy = true;
    const pending = this.pendingDraftId;
    try {
      const projectId = await this.workspace().ensureScratch(environment);
      if (!projectId) throw new Error('无法获取该环境的无项目工作区');
      this.registry().clients.get(environment.localId)?.refreshShell();
      const found = await this.workspace().waitForProject(environment, projectId, 3000);
      this.bindEnvironment();
      this.rebuildWorkspace(true);
      const project = this.scopedProjects.find((entry: ScopedProject) => entry.localId === environment.localId && entry.id === projectId);
      this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
      try {
        await this.registry().select(environment.localId);
        this.bindEnvironment();
      } finally {
        this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
      }
      this.busy = false;
      this.pendingDraftId = '';
      this.projectPickerReturn = 'sessions';
      if (pending && project && await this.retargetDraft(project, pending)) {
        if (!found) this.rebuildWorkspace();
        return;
      }
      if (pending) {
        const oldDraft = this.draftRecords.find((item: ComposerDraft) => item.draftId === pending);
        if (oldDraft && !oldDraft.text.trim() && oldDraft.attachments.length === 0 && oldDraft.context.length === 0) {
          await this.deleteDraft(pending);
        }
      }
      await this.beginDraft(projectId);
      if (!found || !project) this.rebuildWorkspace();
    } catch (error) {
      if (pending && this.page === 'choose-project') this.pendingDraftId = pending;
      this.status = (error as Error).message;
    }
    finally { this.busy = false; this.rebuildWorkspace(); }
  }
  private openAddProject(returnTo: string): void {
    void this.refreshSessions();
    const environments = this.workspace().addEnvironments();
    const selected = this.environmentEntries.find((entry: EnvironmentEntry) =>
      entry.localId === this.registry().directory.selectedLocalId);
    this.addProjectEnvironmentId = environments.find((environment) =>
      environment.environmentId === selected?.environmentId)?.environmentId || environments[0]?.environmentId || '';
    this.addProjectReturn = returnTo;
    this.page = 'add-project';
  }
  private async openProjectAfterCreate(project: ScopedProject): Promise<void> {
    await this.chooseProject(project);
    this.status = '项目已添加：' + project.label;
  }
  private openSettings(): void {
    if (this.page === 'sessions') this.captureThreadListScrollPosition();
    void this.refreshSessions();
    this.page = 'settings';
  }
  private selectedGroup(): ProjectGroup | undefined {
    return this.projectGroups.find((group: ProjectGroup) => group.key === this.overviewGroupKey);
  }
  private archivedThreadCount(): number {
    let count = 0;
    this.registry().clients.forEach((value: T3Client) => { count += value.shell.archived.length; });
    return count;
  }
  private openProjectOverview(): void {
    void this.refreshSessions();
    if (!this.projectGroups.some((group: ProjectGroup) => group.key === this.overviewGroupKey)) {
      this.overviewGroupKey = this.projectGroups[0]?.key || '';
    }
    if (this.usesSplitView()) this.settingsSection = '';
    this.page = 'project-overview';
  }
  private openArchive(): void {
    if (this.archiveEnvironmentId && !this.environmentEntries.some((entry: EnvironmentEntry) =>
      entry.environmentId === this.archiveEnvironmentId && !entry.deleting)) {
      this.archiveEnvironmentId = '';
    }
    if (this.usesSplitView()) this.settingsSection = '';
    this.page = 'archive';
    void this.loadArchive();
  }
  private archiveScratchRoots(): Record<string, string> {
    const roots: Record<string, string> = {};
    this.registry().clients.forEach((value: T3Client, localId: string) => {
      if (value.scratchWorkspaceRoot) roots[localId] = value.scratchWorkspaceRoot;
    });
    return roots;
  }
  private rebuildArchiveGroups(): void {
    this.archiveGroups = buildArchiveGroups({
      snapshots: this.archiveSnapshots, entries: this.environmentEntries.map((entry: EnvironmentEntry): ArchiveEnvironmentEntry => {
        return { localId: entry.localId, environmentId: entry.environmentId, label: entry.label };
      }), environmentId: this.archiveEnvironmentId, query: this.archiveQuery,
      sortOrder: this.archiveSort, scratchRoots: this.archiveScratchRoots()
    });
  }
  private async loadArchive(): Promise<void> {
    const generation = ++this.archiveGeneration;
    this.archiveLoading = true;
    try {
      void this.refreshSessions();
      const snapshots = await this.workspace().archiveSnapshot(this.environmentEntries.filter((entry: EnvironmentEntry) =>
        !entry.deleting && entry.enabled && this.registry().entryVisible(entry)));
      if (generation !== this.archiveGeneration || !this.alive) return;
      this.archiveSnapshots = snapshots;
      this.rebuildArchiveGroups();
    } catch (error) { this.status = (error as Error).message; }
    finally { if (generation === this.archiveGeneration) this.archiveLoading = false; }
  }
  private async refreshSessions(): Promise<void> {
    await Promise.all(this.environmentEntries.filter((entry: EnvironmentEntry) =>
      !entry.deleting && entry.enabled && this.registry().entryVisible(entry)).map(async (entry: EnvironmentEntry) => {
      const connection = this.registry().clients.get(entry.localId);
      if (connection?.ready) {
        try { await connection.refreshSessionAccess(); } catch (_) {}
      }
    }));
  }
  private async openArchivedThread(thread: ScopedThread, isStillValid?: () => boolean): Promise<void> {
    const openEpoch = (this.threadOpenEpoch || 0) + 1;
    this.threadOpenEpoch = openEpoch;
    const stillLatestOpen = (): boolean => this.threadOpenEpoch === openEpoch && (!isStillValid || isStillValid());
    try {
      if (!stillLatestOpen()) return;
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = undefined;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
      this.pendingEnvSelectLocalId = thread.localId;
      this.pendingEnvSelectThreadId = thread.id;
      try {
        await this.registry().select(thread.localId);
        if (!stillLatestOpen()) return;
        if (this.selectedLocalId !== thread.localId && typeof this.bindEnvironment === 'function') {
          this.bindEnvironment();
        }
      } finally {
        this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
        if (this.preservePageDuringEnvSelectDepth === 0) {
          this.pendingEnvSelectLocalId = '';
          this.pendingEnvSelectThreadId = '';
        }
      }
      if (!stillLatestOpen()) return;
      this.projectId = thread.projectId;
      await this.workspace().visit(thread, true, '');
      if (!stillLatestOpen()) return;
      await this.watch(thread.id, false, stillLatestOpen);
    } catch (error) { if (stillLatestOpen()) this.status = (error as Error).message; }
  }
  private showUndo(undo: WorkspaceUndo): void {
    this.undoNotice = undo;
    if (this.undoTimer) clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => { this.undoNotice = undefined; this.undoTimer = 0; }, 5000) as number;
  }
  private dismissUndo(): void {
    this.undoNotice = undefined;
    if (this.undoTimer) { clearTimeout(this.undoTimer); this.undoTimer = 0; }
  }
  private async executeUndo(): Promise<void> {
    const undo = this.undoNotice;
    if (!undo) return;
    this.undoNotice = undefined;
    if (this.undoTimer) { clearTimeout(this.undoTimer); this.undoTimer = 0; }
    this.busy = true;
    try { await this.workspace().executeUndo(undo); this.status = '已撤销'; }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.rebuildWorkspace(); }
  }
  private confirmDeleteThread(thread: ScopedThread): void {
    AlertDialog.show({
      title: '删除会话？', message: '“' + thread.label + '”将被永久删除，包括终端记录。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '删除', action: () => { void this.threadAction(thread, 'delete-confirmed'); } }
    });
  }
  private async threadAction(thread: ScopedThread, action: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (action === 'settle') this.showUndo(await this.workspace().settle(thread));
      else if (action === 'unsettle') await this.workspace().unsettle(thread);
      else if (action === 'unsnooze') await this.workspace().unsnooze(thread);
      else if (action === 'pin') await this.workspace().pin(thread, topOfPinnedRun(this.shelves.pinned));
      else if (action === 'unpin') { await this.workspace().unpin(thread); this.showUndo(this.workspace().undoPlan('unpin', thread)); }
      else if (action === 'archive') await this.workspace().archive(thread);
      else if (action === 'delete') this.confirmDeleteThread(thread);
      else if (action === 'delete-confirmed') await this.workspace().deleteThread(thread);
      else if (action === 'rename') { this.renameThread = thread; this.openPanel('rename'); }
      else if (action === 'regenerate') await this.workspace().regenerateTitle(thread);
      else if (action === 'unread') await this.workspace().markUnread(thread);
      else if (action === 'auto-settle-on') await this.workspace().setAutoSettle(thread, true);
      else if (action === 'auto-settle-off') await this.workspace().setAutoSettle(thread, false);
      else if (action === 'turn-into-project') await this.workspace().turnIntoProject(thread);
      if (action !== 'delete' && action !== 'rename') this.status = '操作已提交';
    } catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.rebuildWorkspace(); }
  }
  private async snoozeSelected(thread: ScopedThread, value: string): Promise<void> {
    await this.workspace().snooze(thread, value);
    this.showUndo(this.workspace().undoPlan('snooze', thread));
    this.panelOpen = false; this.snoozeThread = undefined; this.rebuildWorkspace();
  }

  private promptSuggestionsEnabled(): boolean {
    const settings = optionalRecord(client.config.settings);
    return settings === undefined || settings.promptSuggestionsEnabled !== false;
  }

  private promptSuggestionRunEligibility(): PromptSuggestionRunEligibility {
    const activeThread = !this.draftMode && client.thread && !!this.threadId &&
      client.thread.threadId === this.threadId ? client.thread : undefined;
    const shellThread = this.threads.find((t: ThreadView) => t.id === this.threadId);
    const shellLatestRunId = shellThread ? shellThread.latestRunId : '';
    const shellStatus = shellThread ? (shellThread.activityRunStatus || shellThread.status) : '';
    const hasLoadedRuns = activeThread !== undefined && activeThread.cursor >= 0;
    return resolvePromptSuggestionRunEligibility(
      activeThread ? activeThread.runs : undefined,
      shellLatestRunId,
      shellStatus,
      hasLoadedRuns
    );
  }

  private isPromptSuggestionSuppressed(): boolean {
    return this.prompt.trim().length > 0 ||
      this.threadRunning ||
      this.busy ||
      this.unknown ||
      this.queued.length > 0 ||
      this.actions.length > 0 ||
      this.attachments.length > 0 ||
      this.draftContext.length > 0 ||
      this.isVoiceActiveForCurrentDraft();
  }

  private threadGroupsEnabled(): boolean {
    const reg = this.optionalRegistry();
    if (reg && reg.clients.size > 0) {
      for (let i = 0; i < this.environmentEntries.length; i += 1) {
        const entry = this.environmentEntries[i];
        if (!entry.enabled || entry.deleting) continue;
        const conn = reg.clients.get(entry.localId);
        if (conn && conn.supports('threadGroups') && conn.threadGroupsEnabled === true) {
          return true;
        }
      }
      return false;
    }
    return client.supports('threadGroups') && client.threadGroupsEnabled === true;
  }

  private threadGroupEnabledByLocalIdMap(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    const reg = this.optionalRegistry();
    if (!reg) return out;
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      if (!entry.enabled || entry.deleting) continue;
      const conn = reg.clients.get(entry.localId);
      out[entry.localId] = !!conn && conn.supports('threadGroups') && conn.threadGroupsEnabled === true;
    }
    return out;
  }

  private canOperateByLocalIdMap(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    const reg = this.optionalRegistry();
    if (!reg) return out;
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      if (!entry.enabled || entry.deleting) continue;
      const conn = reg.clients.get(entry.localId);
      out[entry.localId] = !!conn && conn.ready && conn.canScope('orchestration:operate') !== false;
    }
    return out;
  }

  private canTriageByLocalIdMap(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    const reg = this.optionalRegistry();
    if (!reg) return out;
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      if (!entry.enabled || entry.deleting) continue;
      const conn = reg.clients.get(entry.localId);
      out[entry.localId] = !!conn && conn.ready &&
        (conn.canScope('orchestration:triage') === true || conn.canScope('orchestration:operate') !== false);
    }
    return out;
  }

  private boringProjectFolderScopes(): ProjectGroup[] {
    const sourceGroups = this.environmentFilter
      ? buildProjectGroups(
        this.scopedProjects.filter((p: ScopedProject) => p.localId === this.environmentFilter),
        workspacePrefs.projectGroupingMode,
        typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
      )
      : this.projectGroups;
    const sourceThreads = this.environmentFilter
      ? this.scopedThreads.filter((t: ScopedThread) => t.localId === this.environmentFilter)
      : this.scopedThreads;
    return buildBoringProjectFolderScopes({
      projectGroups: sourceGroups,
      threads: sourceThreads,
      filterGroup: this.selectedProjectFilter()
    });
  }

  private filterableProjectGroups(): ProjectGroup[] {
    return pickableProjectGroups(sortProjectGroups(this.projectGroups, this.scopedThreads));
  }

  private preferredNewThreadProjectRef(): PreferredProjectRefInput | undefined {
    if (!this.selectedLocalId || !this.projectId) return undefined;
    return { localId: this.selectedLocalId, projectId: this.projectId };
  }

  private toggleThreadGroup(section: ThreadListSectionKind, groupId: string): void {
    void setToggledThreadGroups((current: string[]): string[] =>
      toggleThreadGroupCollapse(current, section, groupId)
    ).catch(() => {});
  }

  private toggleProjectFolder(folderKey: string): void {
    void setCollapsedProjectFolders((current: string[]): string[] => {
      const next: string[] = [];
      let removed = false;
      for (let i = 0; i < current.length; i += 1) {
        if (current[i] === folderKey) removed = true;
        else next.push(current[i]);
      }
      if (!removed) next.push(folderKey);
      return next;
    }).catch(() => {});
  }

  private toggleProjectFolderShowAll(folderKey: string): void {
    const next: string[] = [];
    let removed = false;
    for (let i = 0; i < this.showAllProjectFolders.length; i += 1) {
      if (this.showAllProjectFolders[i] === folderKey) removed = true;
      else next.push(this.showAllProjectFolders[i]);
    }
    if (!removed) next.push(folderKey);
    this.showAllProjectFolders = next;
    this.nowMs = Date.now();
    this.keepListKeyboardFocusValid();
  }

  private resolveThreadsByKeys(keys: string[]): ScopedThread[] {
    const byKey: Map<string, ScopedThread> = new Map();
    for (let i = 0; i < this.scopedThreads.length; i += 1) {
      const row = this.scopedThreads[i];
      byKey.set(row.localId + ':' + row.id, row);
    }
    const out: ScopedThread[] = [];
    for (let i = 0; i < keys.length; i += 1) {
      const hit = byKey.get(keys[i]);
      if (hit !== undefined) out.push(hit);
    }
    return out;
  }

  private liveGroupOfThread(thread: ScopedThread): ThreadGroup | null {
    const reg = this.optionalRegistry();
    const owner = reg ? reg.clients.get(thread.localId) : undefined;
    if (owner && owner.shell && typeof owner.shell.rawThread === 'function') {
      const raw = owner.shell.rawThread(thread.id);
      if (raw !== undefined) {
        return raw.group !== undefined && raw.group !== null ? parseThreadGroup(raw.group) : null;
      }
    }
    return thread.group !== undefined ? thread.group : null;
  }

  // Return a skip reason for a former member. An unavailable owner, on the
  // other hand, must block the whole operation before the first write.
  private groupWriteTarget(thread: ScopedThread): T3Client | string {
    const owner = this.optionalRegistry()?.clients.get(thread.localId);
    const env = thread.environmentLabel ? '「' + thread.environmentLabel + '」' : '目标环境';
    if (!owner || !owner.ready) throw new Error(env + '未连接');
    if (!owner.shell.liveSynced || owner.shell.cursor < 0) throw new Error(env + '正在同步，请稍后重试');
    const liveEnv = owner.activeEnvironmentId();
    if (thread.environmentId && liveEnv && thread.environmentId !== liveEnv) {
      throw new Error(env + '连接的环境已切换，请刷新后重试');
    }
    const raw = owner.shell.rawThread(thread.id);
    if (!raw) return '会话已移除或不存在';
    if (typeof raw.archivedAt === 'string' && raw.archivedAt.trim().length > 0) return '会话已归档';
    const live = raw.group ? parseThreadGroup(raw.group) : null;
    if (!live || live.id !== thread.group?.id) return '会话已变更分组';

    if (!owner.supports('threadGroups')) throw new Error(env + '不支持会话分组');
    if (!owner.threadGroupsEnabled) throw new Error(env + '未启用会话分组');
    const scope = owner.canScope('orchestration:operate');
    if (scope !== true) {
      throw new Error(env + (scope === false ? '没有修改分组的权限' : '权限状态未确认'));
    }
    return owner;
  }

  private showGroupFailure(title: string, message: string): void {
    this.status = message;
    AlertDialog.show({ title: title, message: message, confirm: { value: '知道了', action: () => {} } });
  }

  private resolveGroupMembersForHeading(heading: ThreadGroupHeading): ScopedThread[] {
    const candidates = this.resolveThreadsByKeys(heading.threadKeys);
    const out: ScopedThread[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const row = candidates[i];
      if (row.archivedAt) continue;
      const liveGroup = this.liveGroupOfThread(row);
      if (liveGroup !== null && liveGroup.id === heading.group.id) {
        out.push(row);
      }
    }
    return out;
  }

  private async handleGroupAction(heading: ThreadGroupHeading, action: string): Promise<void> {
    if (this.busy) return;
    if (action === 'edit' || action === 'ungroup') {
      // The heading may only contain a filtered subset of the group.
      const targets = threadGroupEditTargets<ScopedThread>(this.scopedThreads, heading.group.id);
      try {
        let hasVisibleMember = false;
        for (const thread of targets) {
          if (typeof this.groupWriteTarget(thread) === 'string') continue;
          if (heading.threadKeys.includes(thread.localId + ':' + thread.id)) hasVisibleMember = true;
        }
        if (!hasVisibleMember) {
          this.status = '分组成员已变化，请刷新后重试';
          return;
        }
      } catch (error) {
        this.showGroupFailure(action === 'edit' ? '无法编辑分组' : '无法解散分组', (error as Error).message);
        return;
      }
    }
    if (action === 'edit') {
      const iconMap = threadGroupIcons<ScopedThread>(this.scopedThreads);
      this.editGroupTarget = heading.group;
      this.editGroupIcon = iconMap.get(heading.group.id) || heading.group.icon;
      this.openPanel('group-edit');
      return;
    }
    if (action === 'ungroup') {
      AlertDialog.show({
        title: '解散分组？',
        message: '将把「' + heading.group.name + '」内的全部未归档会话移出分组，会话本身不会被删除。',
        primaryButton: { value: '取消', action: () => {} },
        secondaryButton: {
          value: '解散',
          action: () => { void this.ungroupAllMembers(heading.group.id, heading.group.name); }
        }
      });
      return;
    }
    const members = this.resolveGroupMembersForHeading(heading);
    if (action === 'snooze') {
      if (members.length === 0) return;
      const now = Date.now();
      const blocked = members.filter((m: ScopedThread) => !threadCanSnooze(m, now));
      if (blocked.length > 0) {
        const sample = blocked.slice(0, 3).map((m: ScopedThread) => '「' + m.label + '」').join('、');
        const more = blocked.length > 3 ? ' 等 ' + String(blocked.length) + ' 个会话' : '';
        AlertDialog.show({
          title: '无法暂缓整组',
          message: sample + more + '当前无法暂缓（可能存在待处理的审批请求、来宾消息或正在启动的运行）。请先处理后再试。',
          confirm: { value: '知道了', action: () => {} }
        });
        return;
      }
      this.snoozeGroupHeading = heading;
      this.openPanel('group-snooze');
      return;
    }
    this.busy = true;
    try {
      if (action === 'pin' || action === 'unpin') {
        const liveGroupAll = this.scopedThreads.filter((row: ScopedThread) => {
          if (row.archivedAt) return false;
          const g = this.liveGroupOfThread(row);
          return g !== null && g.id === heading.group.id;
        });
        const targets = threadGroupPinTargets(heading.section, heading.group.id, members, liveGroupAll);
        if (targets.length === 0) return;
        if (action === 'pin') {
          const topKey = topOfPinnedRun(this.shelves.pinned);
          for (let i = 0; i < targets.length; i += 1) {
            await this.workspace().pin(targets[i], topKey);
          }
          this.status = '已固定分组「' + heading.group.name + '」';
        } else {
          for (let i = 0; i < targets.length; i += 1) {
            await this.workspace().unpin(targets[i]);
          }
          this.status = '已取消固定分组「' + heading.group.name + '」';
        }
      } else if (action === 'settle' || action === 'unsettle') {
        if (members.length === 0) return;
        for (let i = 0; i < members.length; i += 1) {
          if (action === 'settle') await this.workspace().settle(members[i]);
          else await this.workspace().unsettle(members[i]);
        }
        this.status = action === 'settle'
          ? ('已将分组「' + heading.group.name + '」标记为已完成')
          : ('已重新打开分组「' + heading.group.name + '」');
      } else if (action === 'wake') {
        if (members.length === 0) return;
        for (let i = 0; i < members.length; i += 1) {
          await this.workspace().unsnooze(members[i]);
        }
        this.status = '已唤醒分组「' + heading.group.name + '」';
      }
    } catch (error) {
      this.status = (error as Error).message || '分组操作失败';
    } finally {
      this.busy = false;
      this.rebuildWorkspace(true);
    }
  }

  private async snoozeGroupMembers(snoozedUntil: string): Promise<void> {
    const heading = this.snoozeGroupHeading;
    if (!heading) return;
    const members = this.resolveGroupMembersForHeading(heading);
    if (members.length === 0) {
      this.panelOpen = false;
      this.snoozeGroupHeading = undefined;
      return;
    }
    const now = Date.now();
    const blocked = members.filter((m: ScopedThread) => !threadCanSnooze(m, now));
    if (blocked.length > 0) {
      throw new Error('「' + blocked[0].label + '」当前无法暂缓，已取消整组暂缓');
    }
    this.busy = true;
    try {
      for (let i = 0; i < members.length; i += 1) {
        await this.workspace().snooze(members[i], snoozedUntil);
      }
      this.panelOpen = false;
      this.snoozeGroupHeading = undefined;
      this.status = '已暂缓分组「' + heading.group.name + '」';
    } finally {
      this.busy = false;
      this.rebuildWorkspace(true);
    }
  }

  private async applyGroupChanges(changes: GroupMemberChange[], verb: string): Promise<number> {
    // Preflight the entire write set before touching any machine. Once an RPC
    // yields, recheck the remaining members without advancing expectedGroup.
    const pending: GroupMemberChange[] = [];
    for (const change of changes) {
      if (typeof this.groupWriteTarget(change.thread) !== 'string') pending.push(change);
    }
    let succeeded = 0;
    let skipped = 0;
    let failed = 0;
    let firstReason = '';
    for (const change of pending) {
      const thread = change.thread;
      try {
        const owner = this.groupWriteTarget(thread);
        if (typeof owner === 'string') {
          skipped++;
          if (!firstReason) firstReason = owner;
          continue;
        }
        await owner.setThreadGroup(buildThreadGroupSetCommand(thread.id, change.group, thread.group));
        succeeded++;
      } catch (error) {
        failed++;
        if (!firstReason) firstReason = (error as Error).message || '请求失败';
      }
    }
    if (failed > 0 || skipped > 0) {
      const details: string[] = ['已' + verb + ' ' + String(succeeded) + ' 个会话'];
      if (failed > 0) details.push(String(failed) + ' 个失败');
      if (skipped > 0) details.push(String(skipped) + ' 个已跳过');
      throw new Error(details.join('，') + '（' + firstReason + '）');
    }
    return succeeded;
  }

  private async saveEditedThreadGroup(draft: ThreadGroupDraft): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const changes: GroupMemberChange[] = [];
      for (const edit of planThreadGroupEdits<ScopedThread>(draft, this.scopedThreads)) {
        changes.push({ thread: edit.thread, group: edit.group });
      }
      const updated = await this.applyGroupChanges(changes, '更新');
      this.panelOpen = false;
      this.editGroupTarget = undefined;
      this.editGroupIcon = undefined;
      this.status = updated > 0 ? '分组已更新' : '没有可更新的分组会话';
    } finally {
      this.busy = false;
      this.rebuildWorkspace(true);
    }
  }

  private async ungroupAllMembers(groupId: string, groupName: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const changes: GroupMemberChange[] = [];
      for (const thread of threadGroupEditTargets<ScopedThread>(this.scopedThreads, groupId)) {
        changes.push({ thread: thread, group: null });
      }
      const cleared = await this.applyGroupChanges(changes, '解散');
      this.status = cleared > 0 ? ('已解散分组「' + groupName + '」') : '没有可解散的分组会话';
    } catch (error) {
      this.showGroupFailure('分组未完全解散', (error as Error).message || '解散分组失败');
    } finally {
      this.busy = false;
      this.rebuildWorkspace(true);
    }
  }

  private async handleThreadGroupMenu(thread: ScopedThread, action: string): Promise<void> {
    if (action === 'assign') {
      this.assignGroupThread = thread;
      this.openPanel('group-assign');
      return;
    }
    if (action === 'remove') {
      try {
        await this.setSingleThreadGroup(thread, null);
      } catch (error) {
        this.status = (error as Error).message || '移出分组失败';
      }
    }
  }

  private async setSingleThreadGroup(thread: ScopedThread, nextGroup: ThreadGroup | null): Promise<void> {
    const reg = this.optionalRegistry();
    const owner = reg ? reg.clients.get(thread.localId) : undefined;
    if (!owner || !owner.ready) {
      throw new Error('目标环境未连接');
    }
    if (!owner.supports('threadGroups') || owner.threadGroupsEnabled !== true) {
      throw new Error('该环境未启用会话分组');
    }
    if (owner.canScope('orchestration:operate') === false) {
      throw new Error('当前无权修改该环境的会话分组');
    }
    const priorGroup = thread.group !== undefined && thread.group !== null
      ? thread.group
      : (this.activeThreadGroupsMap()[thread.localId + ':' + thread.id] || null);
    const liveGroup = this.liveGroupOfThread(thread);
    if (nextGroup === null) {
      if (priorGroup !== null && (liveGroup === null || liveGroup.id !== priorGroup.id)) {
        throw new Error('该会话已变更分组，请刷新后重试');
      }
    }
    const expectedGroup = priorGroup !== null ? priorGroup : liveGroup;
    this.busy = true;
    try {
      const cmd = buildThreadGroupSetCommand(thread.id, nextGroup, expectedGroup);
      await owner.setThreadGroup(cmd);
      if (this.panel === 'group-assign') {
        this.panelOpen = false;
        this.assignGroupThread = undefined;
      }
      this.status = nextGroup === null ? '已将会话移出分组' : ('已加入分组「' + nextGroup.name + '」');
    } finally {
      this.busy = false;
      this.rebuildWorkspace(true);
    }
  }

  private async createAndJoinThreadGroup(thread: ScopedThread, name: string): Promise<void> {
    const existing = listedThreadGroups<ScopedThread>(this.scopedThreads);
    const needle = name.trim().toLowerCase();
    const matched = existing.find((item: ThreadGroup) => item.name.toLowerCase() === needle);
    const target: ThreadGroup = matched !== undefined
      ? matched
      : { id: util.generateRandomUUID(), name: name.trim() };
    await this.setSingleThreadGroup(thread, target);
  }

  private currentSidebarRowLayout(): SidebarRowLayout | undefined {
    const settingsList: Array<Record<string, Object> | undefined> = [];
    const reg = this.optionalRegistry();
    if (reg && reg.clients.size > 0) {
      reg.clients.forEach((conn: T3Client) => {
        if (conn.ready) {
          const s = optionalRecord(conn.config.settings);
          if (s !== undefined) settingsList.push(s);
        }
      });
    }
    const activeSettings = optionalRecord(client.config.settings);
    if (activeSettings !== undefined && !settingsList.includes(activeSettings)) {
      settingsList.push(activeSettings);
    }
    const resolved = newestAgentSidebarRowLayout(settingsList, '');
    return resolved !== null ? resolved.layout : undefined;
  }

  private activeThreadGroupsMap(): Record<string, ThreadGroup> {
    const out: Record<string, ThreadGroup> = {};
    const reg = this.optionalRegistry();
    if (!reg) return out;
    const allLists: ScopedThread[][] = [
      this.shelves.pinned,
      this.shelves.active,
      this.shelves.working,
      this.shelves.snoozed,
      this.shelves.settled,
      this.shelves.matches
    ];
    for (let i = 0; i < allLists.length; i++) {
      const list = allLists[i];
      for (let j = 0; j < list.length; j++) {
        const item = list[j];
        const owner = reg.clients.get(item.localId);
        if (!owner) continue;
        if (!owner.supports('threadGroups') || owner.threadGroupsEnabled !== true) continue;
        if (item.group !== undefined && item.group !== null) {
          out[item.localId + ':' + item.id] = item.group;
          continue;
        }
        const raw = owner.shell.rawThread(item.id);
        if (!raw || raw.group === undefined || raw.group === null) continue;
        const parsed = parseThreadGroup(raw.group);
        if (parsed !== null) {
          out[item.localId + ':' + item.id] = parsed;
        }
      }
    }
    return out;
  }

  private currentRawSubagents(): Record<string, Object>[] {
    if (!client.thread) return [];
    const primary = Array.isArray(client.thread.subagents) ? client.thread.subagents : [];
    const source: Object[] = primary.length > 0
      ? primary
      : (optionalRecord(client.thread.details)?.subagents !== undefined
        ? objects(optionalRecord(client.thread.details)?.subagents)
        : []);
    const out: Record<string, Object>[] = [];
    for (let i = 0; i < source.length; i++) {
      const row = optionalRecord(source[i]);
      if (row) out.push(row);
    }
    return out;
  }

  private applyPromptSuggestion(suggestionText: string): void {
    const trimmed = suggestionText.trim();
    if (!trimmed) return;
    if (this.prompt.trim().length === 0) {
      this.prompt = trimmed;
    } else {
      const separator = /\s$/.test(this.prompt) ? '' : ' ';
      this.prompt = this.prompt + separator + trimmed;
    }
    this.scheduleDraftSave();
    this.syncComposerExpanded();
  }

  private async fetchIssuesPanelSummaries(
    pinnedLocalId: string,
    refs: IssueSummaryRef[]
  ): Promise<IssueSummaryEntry[]> {
    if (!Array.isArray(refs) || refs.length === 0) return [];
    const reg = this.optionalRegistry();
    if (!reg) return [];
    const byLocalId = new Map<string, IssueSummaryRef[]>();
    for (let i = 0; i < refs.length; i++) {
      const ref = refs[i];
      const explicitLocalId = typeof ref.localId === 'string' ? ref.localId.trim() : '';
      const explicitEnvId = typeof ref.environmentId === 'string' ? ref.environmentId.trim() : '';
      let ownerLocalId = explicitLocalId || pinnedLocalId.trim();
      if (!ownerLocalId) {
        const matches = this.scopedProjects.filter((p: ScopedProject): boolean =>
          p.id === ref.projectId && (!explicitEnvId || p.environmentId === explicitEnvId));
        if (matches.length === 1) {
          ownerLocalId = matches[0].localId;
        }
      }
      if (!ownerLocalId) continue;
      const owner = reg.clients.get(ownerLocalId);
      if (!owner || !owner.ready) continue;
      const activeEnvId = owner.activeEnvironmentId();
      if (explicitEnvId && activeEnvId && activeEnvId !== explicitEnvId) continue;
      const bucket = byLocalId.get(ownerLocalId);
      if (bucket) bucket.push(ref);
      else byLocalId.set(ownerLocalId, [ref]);
    }
    const merged: IssueSummaryEntry[] = [];
    const localIds = Array.from(byLocalId.keys());
    for (let i = 0; i < localIds.length; i++) {
      const localId = localIds[i];
      const owner = reg.clients.get(localId);
      const bucket = byLocalId.get(localId);
      if (!owner || !owner.ready || !bucket || bucket.length === 0) continue;
      try {
        const rows = await owner.fetchIssueSummaries(bucket);
        for (let j = 0; j < rows.length; j++) merged.push(rows[j]);
      } catch (_) {}
    }
    return merged;
  }

  private resolveLatestScopedThread(item: ScopedThread): ScopedThread | undefined {
    const reg = this.optionalRegistry();
    if (!reg) return undefined;
    const owner = reg.clients.get(item.localId);
    if (!owner || !owner.ready || !owner.shell.liveSynced || owner.shell.cursor < 0) {
      return undefined;
    }
    const liveEnvId = owner.activeEnvironmentId();
    if (item.environmentId && liveEnvId && liveEnvId !== item.environmentId) {
      return undefined;
    }
    if (!owner.shell.threads.some((t: ThreadView): boolean => t.id === item.id)) {
      return undefined;
    }
    const livePool: ScopedThread[] = [];
    reg.clients.forEach((conn: T3Client, connLocalId: string) => {
      if (!conn.ready || !conn.shell.liveSynced || conn.shell.cursor < 0) return;
      const connEnvId = conn.activeEnvironmentId();
      const rows = conn.shell.threads;
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const isTarget = connLocalId === item.localId && row.id === item.id;
        livePool.push(scopedThreadView(
          row,
          connLocalId,
          connEnvId || (isTarget ? item.environmentId : ''),
          isTarget ? item.environmentLabel : '',
          isTarget ? item.projectLabel : '',
          isTarget ? item.projectIcon : undefined,
          isTarget ? item.projectWorkspaceRoot : undefined,
          isTarget ? item.projectFaviconPath : undefined
        ));
      }
    });
    const aggregated = attachPendingSubagentRequests(livePool);
    return aggregated.find((t: ScopedThread): boolean => t.localId === item.localId && t.id === item.id);
  }

  private async batchTriageThreads(
    threads: ScopedThread[],
    action: 'settle' | 'archive' | 'snooze' | 'group'
  ): Promise<BatchTriageOutcome> {
    const emptyOutcome: BatchTriageOutcome = {
      attempted: false,
      succeededKeys: [],
      failedKeys: [],
      skippedKeys: []
    };
    if (this.busy || !Array.isArray(threads) || threads.length === 0) return emptyOutcome;
    this.busy = true;
    const succeededKeys: string[] = [];
    const failedKeys: string[] = [];
    const skippedKeys: string[] = [];
    try {
      const reg = this.optionalRegistry();
      if (!reg) {
        return { attempted: false, succeededKeys, failedKeys, skippedKeys };
      }
      if (action === 'group') {
        const currentGroups = this.activeThreadGroupsMap();
        let allInSameGroup = true;
        let sharedGroup: ThreadGroup | null = null;
        let existingGroupToJoin: ThreadGroup | null = null;
        for (let i = 0; i < threads.length; i++) {
          const g = currentGroups[threads[i].localId + ':' + threads[i].id] || null;
          if (g !== null && existingGroupToJoin === null) existingGroupToJoin = g;
          if (i === 0) sharedGroup = g;
          else if (!sameThreadGroup(sharedGroup, g)) allInSameGroup = false;
        }
        const targetGroup: ThreadGroup | null = (allInSameGroup && sharedGroup !== null)
          ? null
          : (existingGroupToJoin !== null
            ? existingGroupToJoin
            : { id: 'grp-' + String(Date.now()), name: '分组' });
        for (let i = 0; i < threads.length; i++) {
          const item = threads[i];
          const key = item.localId + ':' + item.id;
          const owner = reg.clients.get(item.localId);
          const latest = this.resolveLatestScopedThread(item);
          if (!owner || !owner.ready || !latest || latest.archivedAt ||
            !owner.supports('threadGroups') || owner.threadGroupsEnabled !== true ||
            owner.canScope('orchestration:operate') === false) {
            skippedKeys.push(key);
            continue;
          }
          try {
            const rawLive = owner.shell.rawThread(latest.id);
            const expectedGroup = rawLive && rawLive.group !== undefined && rawLive.group !== null
              ? parseThreadGroup(rawLive.group)
              : null;
            const cmd = buildThreadGroupSetCommand(latest.id, targetGroup, expectedGroup);
            await owner.setThreadGroup(cmd);
            succeededKeys.push(key);
          } catch (_) {
            failedKeys.push(key);
          }
        }
        this.status = (failedKeys.length > 0 || skippedKeys.length > 0)
          ? ('批量分组完成：成功 ' + String(succeededKeys.length) +
            (skippedKeys.length > 0 ? '，跳过 ' + String(skippedKeys.length) : '') +
            (failedKeys.length > 0 ? '，失败 ' + String(failedKeys.length) : ''))
          : (targetGroup === null
            ? ('已取消 ' + String(succeededKeys.length) + ' 个会话的分组')
            : ('已将 ' + String(succeededKeys.length) + ' 个会话加入分组'));
        return { attempted: true, succeededKeys, failedKeys, skippedKeys };
      }
      const snoozeUntil = new Date(Date.now() + 3600000).toISOString();
      for (let i = 0; i < threads.length; i++) {
        const item = threads[i];
        const key = item.localId + ':' + item.id;
        const owner = reg.clients.get(item.localId);
        const latest = this.resolveLatestScopedThread(item);
        if (!owner || !owner.ready || !latest || latest.archivedAt) {
          skippedKeys.push(key);
          continue;
        }
        if (action === 'archive' && !threadCanArchive(latest)) {
          skippedKeys.push(key);
          continue;
        }
        if (action === 'settle') {
          const itemCaps = this.threadCapabilities[item.localId];
          if (!owner.supports('threadSettlement') || (itemCaps !== undefined && threadIsSettled(latest, itemCaps))) {
            skippedKeys.push(key);
            continue;
          }
        }
        if (action === 'snooze' && (!owner.supports('threadSnooze') || !threadCanSnooze(latest, Date.now()))) {
          skippedKeys.push(key);
          continue;
        }
        try {
          if (action === 'settle') await this.workspace().settle(latest);
          else if (action === 'archive') await this.workspace().archive(latest);
          else await this.workspace().snooze(latest, snoozeUntil);
          succeededKeys.push(key);
        } catch (_) {
          failedKeys.push(key);
        }
      }
      const label = action === 'settle' ? '已处理' : (action === 'archive' ? '归档' : '延后 1 小时');
      this.status = (failedKeys.length > 0 || skippedKeys.length > 0)
        ? ('批量' + label + '：成功 ' + String(succeededKeys.length) +
          (skippedKeys.length > 0 ? '，跳过 ' + String(skippedKeys.length) : '') +
          (failedKeys.length > 0 ? '，失败 ' + String(failedKeys.length) : ''))
        : ('已批量' + label + ' ' + String(succeededKeys.length) + ' 个会话');
      return { attempted: true, succeededKeys, failedKeys, skippedKeys };
    } finally {
      this.busy = false;
      this.rebuildWorkspace();
    }
  }
  private async renameSelected(thread: ScopedThread, title: string): Promise<void> {
    await this.workspace().rename(thread, title);
    this.panelOpen = false; this.renameThread = undefined; this.rebuildWorkspace();
  }
  private canOrganize(group: ProjectGroup | undefined): boolean {
    if (!group) return false;
    return group.projects.every((project: ScopedProject) => {
      const connection = this.registry().clients.get(project.localId);
      return !!connection?.ready && connection.supports('projectOrganization') &&
        connection.canScope('orchestration:operate') !== false;
    });
  }
  private async updateGroup(group: ProjectGroup, patch: ProjectUpdatePatch): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { await this.workspace().updateProjects(group.projects, patch); }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.rebuildWorkspace(); }
  }
  private renameGroup(group: ProjectGroup, title: string): void {
    const patch: ProjectUpdatePatch = { title };
    void this.updateGroup(group, patch);
  }
  private pinGroup(group: ProjectGroup, pinned: boolean): void {
    const patch: ProjectUpdatePatch = { pinned };
    void this.updateGroup(group, patch);
  }
  private archiveGroup(group: ProjectGroup, archived: boolean): void {
    const patch: ProjectUpdatePatch = { archived };
    void this.updateGroup(group, patch);
  }
  private freezeProjectDeleteTarget(project: ScopedProject): FrozenProjectDeleteTarget {
    const owner = this.optionalRegistry()?.clients.get(project.localId);
    const liveSynced = !!(owner && owner.ready && owner.shell.liveSynced && owner.shell.cursor >= 0);
    const activeThreads = owner
      ? owner.shell.threads.filter((item: ThreadView) => item.projectId === project.id)
      : [];
    const archivedThreads = owner
      ? owner.shell.archived.filter((item: ThreadView) => item.projectId === project.id)
      : [];
    const activeCount = activeThreads.filter((item: ThreadView) => isListedThread(item)).length;
    const archivedCount = archivedThreads.filter((item: ThreadView) => isListedThread(item)).length;
    const expectedThreadIds = activeThreads.map((item: ThreadView) => item.id);
    const snapshotSequence = liveSynced && owner ? owner.shell.cursor : -1;
    const machineLabel = project.environmentLabel || project.environmentId || project.localId;
    return {
      project,
      expectedThreadIds,
      snapshotSequence,
      activeCount,
      archivedCount,
      machineLabel,
      liveSynced,
      ownerClient: owner,
      environmentId: owner ? owner.currentEnvironmentId() : project.environmentId,
      generation: owner ? owner.generationValue() : -1
    };
  }
  private formatProjectDeleteConfirmMessage(targets: FrozenProjectDeleteTarget[], wholeProject: boolean): string {
    let totalActive = 0;
    let totalArchived = 0;
    const machines: string[] = [];
    for (const target of targets) {
      totalActive += target.activeCount;
      totalArchived += target.archivedCount;
      if (target.machineLabel && !machines.includes(target.machineLabel)) {
        machines.push(target.machineLabel);
      }
    }
    const lines: string[] = [];
    lines.push(wholeProject && targets.length > 1
      ? '将移除 ' + targets.length + ' 个 checkout 记录。'
      : '将移除此项目记录，不删除磁盘文件。');
    lines.push('涉及会话：' + totalActive + ' 个有效会话，' + totalArchived + ' 个已归档会话。');
    if (machines.length > 0) {
      lines.push('涉及机器：' + machines.join('、'));
    }
    lines.push('确认期间如产生新会话，服务端将拒绝删除并提示重新确认。');
    return lines.join('\n');
  }
  private confirmRemoveCheckout(project: ScopedProject): void {
    const frozen = this.freezeProjectDeleteTarget(project);
    if (!frozen.liveSynced || frozen.snapshotSequence < 0) {
      this.status = '环境 ' + frozen.machineLabel + ' 尚未完成实时同步，请等待同步完成后再移除 checkout';
      return;
    }
    AlertDialog.show({
      title: '移除 checkout？',
      message: this.formatProjectDeleteConfirmMessage([frozen], false),
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '移除', action: () => { void this.removeCheckout(frozen); } }
    });
  }
  private async removeCheckout(target: FrozenProjectDeleteTarget): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const outcomes = await this.workspace().deleteProjectsBatch([target]);
      const outcome = outcomes[0];
      if (outcome && outcome.ok) {
        this.status = 'checkout 已移除';
      } else {
        this.status = '移除失败（' + target.machineLabel + '）：' + (outcome ? outcome.error : '未知错误');
      }
    } catch (error) {
      this.status = (error as Error).message;
    } finally {
      this.busy = false;
      this.rebuildWorkspace();
    }
  }
  private confirmRemoveProject(group: ProjectGroup): void {
    const targets = group.projects.map((project: ScopedProject) => this.freezeProjectDeleteTarget(project));
    const unsynced = targets.filter((target: FrozenProjectDeleteTarget) => !target.liveSynced || target.snapshotSequence < 0);
    if (unsynced.length > 0) {
      const names = unsynced.map((target: FrozenProjectDeleteTarget) => target.machineLabel).join('、');
      this.status = '环境（' + names + '）尚未完成实时同步，请等待同步完成后再删除项目';
      return;
    }
    AlertDialog.show({
      title: targets.length > 1 ? '删除所有 checkout？' : '删除项目？',
      message: this.formatProjectDeleteConfirmMessage(targets, true),
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: { value: '删除', action: () => { void this.removeProject(group.key, targets); } }
    });
  }
  private async removeProject(groupKey: string, targets: FrozenProjectDeleteTarget[]): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const outcomes = await this.workspace().deleteProjectsBatch(targets);
      const succeeded = outcomes.filter((item: ProjectDeleteOutcome) => item.ok);
      const failed = outcomes.filter((item: ProjectDeleteOutcome) => !item.ok);
      if (failed.length === 0) {
        this.status = targets.length > 1
          ? '已删除全部 ' + succeeded.length + ' 个 checkout'
          : '项目已删除';
        this.overviewGroupKey = this.projectGroups.find((item: ProjectGroup) => item.key !== groupKey)?.key || '';
      } else if (succeeded.length === 0) {
        this.status = '删除失败：' + failed.map((item: ProjectDeleteOutcome) =>
          item.machineLabel + '（' + item.error + '）').join('；');
      } else {
        this.status = '已删除 ' + succeeded.length + '/' + outcomes.length + ' 个 checkout；失败：' +
          failed.map((item: ProjectDeleteOutcome) => item.machineLabel + '（' + item.error + '）').join('；');
      }
    } catch (error) {
      this.status = (error as Error).message;
    } finally {
      this.busy = false;
      this.rebuildWorkspace();
    }
  }
  private chooseGrouping(mode: string): void {
    workspacePrefs.projectGroupingMode = mode;
    saveWorkspacePreferences({ projectGroupingMode: mode });
    this.projectGroups = buildProjectGroups(
      this.scopedProjects,
      mode,
      typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
    );
    this.syncProjectFilter();
    this.rebuildWorkspace();
  }
  private selectedProjectFilter(): ProjectGroup | undefined {
    if (!this.projectFilterKey) return undefined;
    const mode = workspacePrefs.projectFilterGroupingMode || workspacePrefs.projectGroupingMode;
    const groups = mode === workspacePrefs.projectGroupingMode
      ? this.projectGroups
      : buildProjectGroups(
        this.scopedProjects,
        mode,
        typeof this.projectPlatformsMap === 'function' ? this.projectPlatformsMap() : undefined
      );
    return groups.find((group: ProjectGroup) => group.key === this.projectFilterKey);
  }
  private syncProjectFilter(): void {
    const selected = this.selectedProjectFilter();
    this.projectFilterRefs = projectGroupRefs(selected);
    this.projectFilterLabel = selected?.label || (this.projectFilterKey ? '已选项目暂不可用' : '所有项目');
  }
  private setThreadQuery(value: string): void {
    const previousQuery = this.threadQuery.trim();
    const query = value.trim();
    if (!previousQuery && query.length > 0 && typeof this.captureThreadListScrollPosition === 'function') {
      this.captureThreadListScrollPosition();
    }
    this.threadQuery = value;
    this.threadSearchHits = {};
    this.threadSearchTargets = {};
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const generation = ++this.searchGeneration;
    if (query.length > 0 && this.threadListScroller) {
      try { this.threadListScroller.scrollTo({ xOffset: 0, yOffset: 0, animation: false }); } catch (_) {}
    }
    if (query.length < 2) { this.rebuildWorkspace(); return; }
    this.searchTimer = setTimeout(() => {
      if (!this.alive || generation !== this.searchGeneration) return;
      const group = this.selectedProjectFilter();
      if (this.projectFilterKey && !group) return;
      const projectIds = group ? group.projectRefs.map((ref) => ref.projectId) : [];
      void this.workspace().searchDetailed(this.environmentEntries.filter((entry: EnvironmentEntry) =>
        !entry.deleting && entry.enabled && this.registry().entryVisible(entry) &&
        (!this.environmentFilter || entry.localId === this.environmentFilter)), query, projectIds)
        .then((res: WorkspaceSearchResult) => {
          if (!this.alive || generation !== this.searchGeneration) return;
          this.threadSearchHits = res.hits;
          this.threadSearchTargets = res.targets;
          this.bindEnvironment(); this.rebuildWorkspace();
        }).catch(() => {});
    }, 300) as number;
    this.rebuildWorkspace();
  }
  private filterProjectKey(key: string): void {
    const group = this.projectGroups.find((entry: ProjectGroup) => entry.key === key);
    this.projectFilterKey = group?.key || '';
    const filterGroupingMode = group ? workspacePrefs.projectGroupingMode : undefined;
    workspacePrefs.projectFilterKey = this.projectFilterKey;
    workspacePrefs.projectFilterGroupingMode = filterGroupingMode;
    this.syncProjectFilter();
    saveWorkspacePreferences({
      projectFilterKey: this.projectFilterKey,
      projectFilterGroupingMode: filterGroupingMode,
      hasProjectFilterGroupingMode: true
    });
    if (typeof this.resetThreadListScrollPosition === 'function') this.resetThreadListScrollPosition();
    this.rebuildWorkspace();
  }
  private acceptPrivacy(): void {
    acceptPrivacyConsent();
    this.privacyAccepted = true;
    onPrivacyConsentAcceptedForPush();
    startNetworkMonitor({
      onOffline: () => { environments?.handleNetworkStatus(true); },
      onOnline: () => { environments?.handleNetworkStatus(false); },
      onPathChanged: () => { environments?.handleNetworkPathChange(); }
    });
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      void prepareCloud(context, context.filesDir).catch((error: Error) => {
        AppStorage.setOrCreate('t3CloudError', error.message || 'T3 Connect 初始化失败');
      });
    } catch (_) {}
    void this.restoreAddress();
  }
  private declinePrivacy(): void {
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      void context.terminateSelf();
    } catch (_) {}
  }
  private async restoreAddress(): Promise<void> {
    if (this.privacyAccepted === false || this.restoringEnvironments || !this.alive) return;
    this.restoringEnvironments = true;
    try {
      const registry = this.registry();
      if (!registry.initialized) await registry.initialize();
      if (!this.alive) return;
      this.loaded = true; registry.onUpdate();
      const priorityId = registry.resolvePriorityWakeLocalId();
      const enabledEntries = registry.directory.entries
        .filter((e: EnvironmentEntry) => e.enabled && !e.deleting && registry.entryVisible(e))
        .slice()
        .sort((a: EnvironmentEntry, b: EnvironmentEntry) => {
          if (priorityId && a.localId === priorityId) return -1;
          if (priorityId && b.localId === priorityId) return 1;
          return 0;
        });
      await Promise.all(enabledEntries
        .map(async (e: EnvironmentEntry) => {
          const existing = registry.clients?.get(e.localId);
          if (existing && (existing.ready || existing.connectionPending)) return;
          try { await registry.reconnect(e.localId); }
          catch (_) {}
        }));
    } catch (error) { if (this.alive) this.status = (error as Error).message; }
    finally { this.restoringEnvironments = false; }
  }
  aboutToDisappear(): void {
    this.keyboard.reset();
    this.alive = false; this.linkPermissionGeneration++; this.linkOwner = undefined; this.linkedGeneration++;
    this.deviceWatchGeneration++; this.deviceWatchKey = ''; client.stopAuthAccess();
    this.stopBrowserPreviewWatch(false);
    this.stopAllWorkflowSubscriptions();
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.snoozeTimer) clearTimeout(this.snoozeTimer);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    if (this.branchSearchTimer) clearTimeout(this.branchSearchTimer);
    if (this.undoTimer) clearTimeout(this.undoTimer);
    if (this.backgroundStopTimer) clearTimeout(this.backgroundStopTimer);
    if (this.connUiTimer) clearTimeout(this.connUiTimer);
    this.clockTimer = 0; this.snoozeTimer = 0; this.searchTimer = 0; this.branchSearchTimer = 0; this.undoTimer = 0;
    this.backgroundStopTimer = 0; this.connUiTimer = 0;
    if (this.unsubscribeWorkspacePrefs) {
      this.unsubscribeWorkspacePrefs();
      this.unsubscribeWorkspacePrefs = undefined;
    }
    if (this.unsubscribeVoiceSession) {
      this.unsubscribeVoiceSession();
      this.unsubscribeVoiceSession = undefined;
    }
    voiceSession.setDraftHost(undefined);
    voiceSession.setPermissionRequester(undefined);
    voiceSession.setEnvironmentLookup(undefined);
    voiceSession.setOnBeforeStartHook(undefined);
    voiceSession.setFocusedOwner(null);
    readAloudController.setCanStartHook(undefined);
    readAloudController.setOnStartHook(undefined);
    readAloudController.stop();
    this.registry().onUpdate = () => {};
  }

  private async connect(): Promise<void> {
    if (!this.loaded || this.busy) return;
    this.busy = true;
    this.pairingError = false;
    this.pairingStatus = '正在连接与校验环境';
    try {
      const target = pairingFormTarget(this.address, this.credential);
      const linkedTarget = this.linkedConnectTarget;
      let addedLocalId = '';
      if (this.routeFor) await this.registry().addRoute(this.routeFor, target.base, target.code);
      else if (linkedTarget) addedLocalId = await this.registry().add(target.base, target.code, linkedTarget.environmentId);
      else await this.registry().add(target.base, target.code);
      this.credential = '';
      this.credentialBoundOrigin = '';
      this.pairingLinkInput = '';
      this.address = target.base; this.routeFor = '';
      if (linkedTarget) {
        this.linkedConnectTarget = undefined;
        this.linkedThreadTarget = undefined;
        this.linkedConnectNotice = '';
        this.linkedConnectError = false;
        this.panelOpen = false;
        this.page = 'chat';
        if (addedLocalId && addedLocalId !== this.selectedLocalId) {
          await this.registry().select(addedLocalId);
        }
        this.bindEnvironment();
        void this.loadLinkedEnvironments();
        await this.watch(linkedTarget.threadId);
      } else {
        this.openPanel('server'); void this.loadLinkedEnvironments();
      }
    } catch (error) {
      const message = (error as Error).message;
      if (message.includes('服务器身份')) {
        this.credential = '';
        this.credentialBoundOrigin = '';
      }
      this.pairingError = true;
      this.pairingStatus = message;
    }
    finally { this.busy = false; this.incomingPairing(); }
  }
  private applyImportedPairingTarget(target: PairingTarget, statusText: string): void {
    this.address = target.base;
    this.credential = target.code;
    this.credentialBoundOrigin = target.base;
    this.pairingLinkInput = '';
    this.pairingError = false;
    this.pairingStatus = statusText;
  }
  private importPairingLink(raw: string): boolean {
    try {
      const target = parsePairingLink(raw);
      this.applyImportedPairingTarget(
        target,
        this.routeFor ? '已解析链接，请确认地址后添加连接路径' : '已解析链接，请确认地址后添加环境'
      );
      return true;
    } catch (error) {
      this.credential = '';
      this.credentialBoundOrigin = '';
      this.pairingError = true;
      this.pairingStatus = (error as Error).message;
      return false;
    } finally {
      this.pairingLinkInput = '';
    }
  }
  private onPairingAddressChange(value: string): void {
    this.address = value;
    if (this.credentialBoundOrigin && pairingOriginOf(value) !== this.credentialBoundOrigin) {
      this.credential = '';
      this.credentialBoundOrigin = '';
      this.linkedConnectTarget = undefined;
    }
  }
  private threadDraftKey(localId: string, threadId: string): string {
    return localId + '\nT:' + threadId;
  }
  private draftKey(): string {
    return this.selectedLocalId + '\n' + (this.draftMode ? 'D:' + this.activeDraftId : 'T:' + this.threadId);
  }

  private draftEnvironment(): string {
    return this.environmentEntries.find((entry: EnvironmentEntry) =>
      entry.localId === this.selectedLocalId)?.environmentId || '';
  }

  private draftRecord(): ComposerDraft | undefined {
    if (!this.draftMode || !this.activeDraftId) return undefined;
    const draft: ComposerDraft = { version: 1, draftId: this.activeDraftId, localId: this.selectedLocalId,
      environmentId: this.draftEnvironment(), projectId: this.projectId, text: this.prompt,
      modelSelection: this.taskSettings.modelSelection, runtimeMode: this.taskSettings.runtimeMode,
      interactionMode: this.taskSettings.interactionMode, workspace: this.draftWorkspace,
      attachments: client.attachments.slice(), context: this.draftContext.slice(), updatedAt: Date.now() };
    if (this.draftModelCustomized) draft.modelCustomized = true;
    return draft;
  }

  private scheduleDraftSave(): void {
    if (!this.draftMode) {
      if (this.threadId) {
        this.textDrafts.set(this.draftKey(), this.prompt);
        this.contextDrafts.set(this.draftKey(), this.draftContext.slice());
      }
      return;
    }
    if (this.draftSaveTimer) clearTimeout(this.draftSaveTimer);
    this.draftSaveTimer = setTimeout(() => {
      this.draftSaveTimer = 0;
      void this.persistDraft().catch((error: Error) => { this.status = '草稿未保存：' + error.message; });
    }, 250) as number;
  }

  private async persistDraft(): Promise<void> {
    const value = this.draftRecord();
    if (!value || !draftStore) return;
    const others = this.draftRecords.filter((item: ComposerDraft) => item.draftId !== value.draftId);
    const next = [value].concat(others);
    this.draftRecords = next;
    await draftStore.save(next);
  }

  private async deleteDraft(id: string): Promise<void> {
    if (!id) return;
    const next = this.draftRecords.filter((item: ComposerDraft) => item.draftId !== id);
    this.draftRecords = next;
    if (draftStore) await draftStore.save(next);
  }

  private projectForDraft(draft: ComposerDraft): ScopedProject | undefined {
    return this.scopedProjects.find((project: ScopedProject) =>
      project.localId === draft.localId && project.id === draft.projectId);
  }

  private async resumeDraft(draft: ComposerDraft): Promise<void> {
    if (this.busy || this.unknown) { this.status = '请先等待提交完成或核对上次结果'; return; }
    const entry = this.environmentEntries.find((item: EnvironmentEntry) => item.localId === draft.localId);
    if (!entry || (draft.environmentId && entry.environmentId && entry.environmentId !== draft.environmentId)) {
      this.status = '草稿所属环境已变化，不能恢复';
      return;
    }
    const project = this.projectForDraft(draft);
    if (!project) {
      this.pendingDraftId = draft.draftId;
      this.projectPickerReturn = 'sessions';
      this.status = '原项目已移除，请为草稿重新选择项目';
      this.page = 'choose-project';
      return;
    }
    if (this.pendingDraftId && this.pendingDraftId !== draft.draftId) {
      const oldDraft = this.draftRecords.find((item: ComposerDraft) => item.draftId === this.pendingDraftId);
      if (oldDraft && !oldDraft.text.trim() && oldDraft.attachments.length === 0 && oldDraft.context.length === 0) {
        await this.deleteDraft(this.pendingDraftId);
      }
    }
    this.pendingDraftId = '';
    this.projectPickerReturn = 'sessions';
    await this.registry().select(draft.localId);
    await this.beginDraft(project.id, draft.draftId);
  }

  private resolveDraftModelChoice(preferred: ModelSelection | undefined, fallback: ModelChoice | undefined): ModelSelection {
    if (preferred && preferred.instanceId && preferred.model) {
      return preferred.options && preferred.options.length > 0
        ? { instanceId: preferred.instanceId, model: preferred.model, options: preferred.options.slice() }
        : { instanceId: preferred.instanceId, model: preferred.model };
    }
    return { instanceId: fallback?.instanceId || '', model: fallback?.model || '' };
  }

  private isDraftModelSelectableForProject(selection: ModelSelection, projectId: string): boolean {
    if (!selection.instanceId || !selection.model) return false;
    const matchedModel = this.models.find((item: ModelChoice) => item.instanceId === selection.instanceId && item.model === selection.model);
    if (!matchedModel || matchedModel.hidden === true) {
      return false;
    }
    const rawConfig = client ? (client as Object as Record<string, Object>).config : undefined;
    if (rawConfig !== undefined && rawConfig !== null && typeof rawConfig === 'object' && !Array.isArray(rawConfig)) {
      const root = rawConfig as Record<string, Object>;
      const settings = root.settings !== undefined && root.settings !== null && typeof root.settings === 'object' && !Array.isArray(root.settings)
        ? root.settings as Record<string, Object> : undefined;
      const overridesMap = settings && settings.projectSettingsOverrides !== undefined && settings.projectSettingsOverrides !== null &&
        typeof settings.projectSettingsOverrides === 'object' && !Array.isArray(settings.projectSettingsOverrides)
        ? settings.projectSettingsOverrides as Record<string, Object> : undefined;
      const projectOverride = overridesMap && overridesMap[projectId] !== undefined && overridesMap[projectId] !== null &&
        typeof overridesMap[projectId] === 'object' && !Array.isArray(overridesMap[projectId])
        ? overridesMap[projectId] as Record<string, Object> : undefined;
      const projectProviders = projectOverride && projectOverride.providerInstances !== undefined && projectOverride.providerInstances !== null &&
        typeof projectOverride.providerInstances === 'object' && !Array.isArray(projectOverride.providerInstances)
        ? projectOverride.providerInstances as Record<string, Object> : undefined;
      const providerOverride = projectProviders && projectProviders[selection.instanceId] !== undefined && projectProviders[selection.instanceId] !== null &&
        typeof projectProviders[selection.instanceId] === 'object' && !Array.isArray(projectProviders[selection.instanceId])
        ? projectProviders[selection.instanceId] as Record<string, Object> : undefined;
      if (providerOverride && providerOverride.enabled === false) return false;
      const policy = root.managedPolicy !== undefined && root.managedPolicy !== null && typeof root.managedPolicy === 'object' && !Array.isArray(root.managedPolicy)
        ? root.managedPolicy as Record<string, Object> : undefined;
      const limits = policy && policy.limits !== undefined && policy.limits !== null && typeof policy.limits === 'object' && !Array.isArray(policy.limits)
        ? policy.limits as Record<string, Object> : undefined;
      const providerLimits = limits && limits.providers !== undefined && limits.providers !== null && typeof limits.providers === 'object' && !Array.isArray(limits.providers)
        ? limits.providers as Record<string, Object> : undefined;
      if (providerLimits && Array.isArray(providerLimits.allowedDrivers) && Array.isArray(root.providers)) {
        const providerRow = (root.providers as Object[]).find((entry: Object) =>
          entry !== null && typeof entry === 'object' && !Array.isArray(entry) &&
          (entry as Record<string, Object>).instanceId === selection.instanceId) as Record<string, Object> | undefined;
        const driver = providerRow && typeof providerRow.driver === 'string' ? providerRow.driver as string : '';
        if (!driver || !(providerLimits.allowedDrivers as Object[]).includes(driver)) return false;
      }
    }
    return true;
  }

  private async newDraftDefaults(projectId: string): Promise<DraftDefaults> {
    const owner = client;
    const localId = this.selectedLocalId;
    const page = this.page;
    const generation = owner.generationValue();
    const project = this.scopedProjects.find((item: ScopedProject) => item.localId === localId && item.id === projectId);
    if (!project || project.archivedAt) throw new Error('目标项目不可用，请重新选择');
    const environmentId = project.environmentId;
    const workspaceRoot = project.workspaceRoot;
    const defaults = await readDraftDefaults(owner, environmentId, {
      id: project.id, workspaceRoot: project.workspaceRoot, isScratch: project.isScratch,
      hasThreads: this.scopedThreads.some((item: ScopedThread) =>
        item.localId === localId && item.projectId === projectId && isListedThread(item)),
      defaultThreadEnvMode: project.defaultThreadEnvMode,
      defaultModelSelection: project.defaultModelSelection
    });
    const current = this.scopedProjects.find((item: ScopedProject) => item.localId === localId && item.id === projectId);
    if (client !== owner || !owner.ready || owner.generationValue() !== generation || this.selectedLocalId !== localId ||
      this.page !== page || !current || current.archivedAt || current.environmentId !== environmentId ||
      current.workspaceRoot !== workspaceRoot) throw new Error('环境或项目已变化，请重新选择');
    return defaults;
  }

  private async beginDraft(
    projectId: string,
    draftId: string = '',
    initialPrompt?: string,
    canCommit?: () => boolean,
    navigateToChat: boolean = true
  ): Promise<boolean> {
    if (this.busy || this.unknown) { this.status = '请先等待提交完成或核对上次结果'; return false; }
    const existing = draftId ? this.draftRecords.find((item: ComposerDraft) => item.draftId === draftId) : undefined;
    if (draftId && !existing) { this.status = '草稿不存在或已删除'; return false; }
    if (existing && (existing.localId !== this.selectedLocalId || existing.projectId !== projectId)) {
      this.status = '草稿所属环境或项目已变化，不能恢复';
      return false;
    }
    const owner = client;
    const ownerLocalId = this.selectedLocalId;
    const hasGenFn = typeof owner.generationValue === 'function';
    const ownerGen = hasGenFn ? owner.generationValue() : -1;
    const isDisconnected = (target: T3Client): boolean => target.ready === false;
    let defaults: DraftDefaults | undefined = undefined;
    if (!existing) {
      if (isDisconnected(owner)) {
        this.status = '当前环境未连接，无法创建草稿';
        return false;
      }
      this.busy = true;
      try { defaults = await this.newDraftDefaults(projectId); }
      catch (error) { this.status = (error as Error).message; return false; }
      finally { this.busy = false; }
      if (
        this.alive === false ||
        client !== owner ||
        isDisconnected(owner) ||
        (hasGenFn && owner.generationValue() !== ownerGen) ||
        this.selectedLocalId !== ownerLocalId
      ) {
        return false;
      }
    }
    if (this.alive === false) return false;
    if (canCommit && !canCommit()) return false;
    this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
    this.watchEpoch = (this.watchEpoch || 0) + 1;
    if (this.draftMode && this.activeDraftId && this.activeDraftId !== draftId) void this.persistDraft().catch(() => {});
    else if (this.threadId) {
      this.textDrafts.set(this.draftKey(), this.prompt);
      this.contextDrafts.set(this.draftKey(), this.draftContext.slice());
    }
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.activeDraftId = existing?.draftId || util.generateRandomUUID();
    this.draftMode = true; this.projectId = projectId; this.threadId = ''; this.modelIndex = 0;
    if (typeof this.invalidateSecretPasteIfStale === 'function') this.invalidateSecretPasteIfStale();
    this.draftModelCustomized = existing?.modelCustomized === true;
    client.draftScope = 'draft:' + this.activeDraftId;
    this.picker.clear(); this.canRetryAttachment = false; this.attachmentName = ''; client.attachments = []; client.attachment = undefined;
    if (typeof client.clearWorktreeSetup === 'function') client.clearWorktreeSetup(); else client.worktreeSetup = undefined;
    this.worktreeSetup = undefined;
    const model = this.models.find((item: ModelChoice) => item.hidden !== true && item.legacy !== true) ||
      this.models.find((item: ModelChoice) => item.hidden !== true) || this.models[0];
    this.taskSettings = existing ? draftSettings(existing) : {
      modelSelection: this.resolveDraftModelChoice(defaults?.modelSelection, model),
      runtimeMode: defaults!.runtimeMode, interactionMode: 'default' };
    this.prompt = initialPrompt !== undefined ? initialPrompt : (existing?.text || '');
    this.draftWorkspace = existing?.workspace || defaults!.workspace;
    this.draftContext = existing?.context ? existing.context.slice() : [];
    this.attachments = existing?.attachments ? existing.attachments.slice() : [];
    client.attachments = this.attachments.slice();
    client.bindDraftAttachments(client.draftScope);
    this.branches = []; this.branchesLoading = false; this.commandPanel = '';
    this.messages = []; this.source.update([]); this.actions = []; this.feedbackItems = [];
    if (typeof this.resetChatSearch === 'function') this.resetChatSearch();
    this.keyboardFocusZone = 'chat';
    this.keyboardNavHighlight = false;
    this.mcpSignInNotices = []; this.mcpAppEntries = []; this.tools = []; this.linkItems = [];
    if (this.fullscreenMcpApp) {
      this.fullscreenMcpApp = undefined;
      if (this.panel === 'mcp-app') this.panelOpen = false;
    }
    this.workMap = emptyWorkMap();
    this.messageFooterMap = {};
    this.forkingMessageId = '';
    this.canOperateChat = false;
    this.canUseSecretReferences = false;
    this.renderedThreadKey = '';
    this.hasMoreHistory = false;
    this.chatAwayFromBottom = false;
    this.threadRunning = false;
    this.pendingScrollBottomKey = '';
    this.lastAutoWatchKey = '';
    this.cachedChatTitle = '';
    this.cachedChatProject = '';
    this.expandedWorkGroups = {}; this.expandedUserMessages = {}; this.canOpenDiff = false;
    this.queued = []; this.extraPlans = []; this.extraSubagents = []; this.extraBackground = [];
    this.extraGuest = undefined; this.extraUsage = undefined;
    this.stopBrowserPreviewWatch(false);
    this.floatingCapsule = emptyFloatingCapsule();
    this.liveThinking = emptyLiveThinkingRow();
    this.turnSubagents = [];
    this.pendingBackgroundItems = [];
    this.panelOpen = false; this.sendMode = 'auto';
    if (navigateToChat) {
      this.page = 'chat';
    }
    this.activeModelInstanceId = this.taskSettings.modelSelection.instanceId;
    this.activeModelDriver = '';
    this.activeModelSlug = this.taskSettings.modelSelection.model;
    this.activeModelLabel = '';
    this.activeModelSummary = '';
    this.rememberProject(projectId);
    this.status = existing ? '已恢复本地草稿' : '新任务草稿已保存';
    if (!existing) { this.draftRecords = [this.draftRecord()!].concat(this.draftRecords); void this.persistDraft().catch(() => {}); }
    if (navigateToChat) {
      void this.loadBranches();
    }
    void this.loadDraftRepositories();
    return true;
  }

  private refreshAttachments(): void {
    this.attachments = client.attachments.slice();
    this.attachmentName = this.attachments.map((item: DraftAttachment) => item.name).join('、');
    this.canRetryAttachment = this.picker.canRetry();
  }

  private draftCwd(): string {
    if (this.draftWorkspace.worktreePath) return this.draftWorkspace.worktreePath;
    return this.scopedProjects.find((project: ScopedProject) =>
      project.localId === this.selectedLocalId && project.id === this.projectId)?.workspaceRoot || '';
  }

  private branchRequest: number = 0;

  private draftBranchContext(owner: T3Client, generation: number, draft: string, projectId: string, cwd: string): boolean {
    return this.alive && this.appForeground && this.page === 'chat' && this.draftMode && client === owner && owner.ready &&
      owner.generationValue() === generation && this.draftKey() === draft && this.projectId === projectId && this.draftCwd() === cwd;
  }

  private async loadBranches(query: string = '', cursor?: number): Promise<void> {
    const owner = client;
    const cwd = this.draftCwd();
    const trimmedQuery = query.trim();
    const isLoadMore = cursor !== undefined && cursor !== null;
    const request = ++this.branchRequest;
    if (!cwd || !owner.ready || !this.draftMode || !this.appForeground || this.page !== 'chat') {
      this.branches = []; this.branchNextCursor = null; this.branchesLoading = false; this.branchesLoadingMore = false; return;
    }
    const generation = owner.generationValue();
    const draft = this.draftKey();
    const projectId = this.projectId;
    const currentRequest = (): boolean => request === this.branchRequest &&
      this.draftBranchContext(owner, generation, draft, projectId, cwd);
    this.branchQuerySent = trimmedQuery;
    if (isLoadMore) {
      this.branchesLoadingMore = true;
    } else {
      this.branchesLoading = true;
      this.branchNextCursor = null;
    }
    try {
      const page = await owner.listBranchesPage(cwd, trimmedQuery, isLoadMore ? cursor : undefined, 'local', 100);
      if (!currentRequest()) return;
      const merged = isLoadMore ? mergeBranchPages(this.branches, page.branches) : page.branches;
      this.branches = merged;
      this.branchNextCursor = page.nextCursor;
      if (merged.length > 0 || page.isRepo) this.draftIsGitRepo = true;
      if (!trimmedQuery && !isLoadMore) {
        const current = merged.find((ref: BranchView) => ref.current);
        if (this.draftWorkspace.mode === 'local' && !this.draftWorkspace.branch && current) {
          this.draftWorkspace.branch = current.name;
        }
        if (this.draftWorkspace.mode === 'worktree' && !this.draftWorkspace.branch) {
          this.draftWorkspace.branch = merged.find((ref: BranchView) => ref.isDefault)?.name || current?.name || '';
        }
      }
    } catch (error) {
      if (currentRequest()) {
        if (!isLoadMore) {
          this.branches = [];
          this.branchNextCursor = null;
        }
        const trackedCount = this.draftProject()?.trackedFolders?.length || 0;
        if (trackedCount === 0) this.status = (error as Error).message;
      }
    } finally {
      if (request === this.branchRequest) {
        this.branchesLoading = false;
        this.branchesLoadingMore = false;
      }
    }
  }

  private scheduleDraftBranchSearch(value: string): void {
    this.commandQuery = value;
    if (this.branchSearchTimer) { clearTimeout(this.branchSearchTimer); this.branchSearchTimer = 0; }
    const trimmed = value.trim();
    if (trimmed === this.branchQuerySent) return;
    this.branchSearchTimer = setTimeout(() => {
      this.branchSearchTimer = 0;
      if (!this.alive || !this.panelOpen || this.panel !== 'composer-command' || this.commandPanel !== 'branch') return;
      void this.loadBranches(this.commandQuery);
    }, 200) as number;
  }

  private async loadDraftRepositories(): Promise<void> {
    const owner = client;
    const request = ++this.draftRepoRequest;
    if (!owner.ready || !this.draftMode || !owner.canReadFiles()) {
      this.draftRepoChoices = [];
      this.draftRepoChoicesLoaded = true;
      this.draftIsGitRepo = true;
      return;
    }
    const project = this.draftProject();
    if (!project) {
      this.draftRepoChoices = [];
      this.draftRepoChoicesLoaded = true;
      this.draftIsGitRepo = true;
      return;
    }
    const trackedCount = project.trackedFolders?.length || 0;
    if (trackedCount === 0) {
      this.draftRepoChoices = [];
      this.draftRepoChoicesLoaded = true;
      this.draftIsGitRepo = true;
      return;
    }
    const generation = owner.generationValue();
    const projectId = project.id;
    const workspaceRoot = project.workspaceRoot;
    const currentRequest = (): boolean => request === this.draftRepoRequest && this.alive &&
      this.draftMode && client === owner && owner.ready && owner.generationValue() === generation &&
      this.projectId === projectId;
    this.draftRepoChoicesLoaded = false;
    try {
      const folders = await owner.listWorkspaceFolders(projectId);
      if (!currentRequest()) return;
      this.draftRepoChoices = worktreeRepositoryChoices(folders, workspaceRoot);
      this.draftRepoChoicesLoaded = true;
      if (workspaceRoot) {
        try {
          const scanned = await owner.scanWorkspaceFolders(workspaceRoot);
          if (currentRequest()) this.draftIsGitRepo = scanned.isGitRepository;
        } catch (_) {}
      }
    } catch (_) {
      if (currentRequest()) {
        this.draftRepoChoices = [];
        this.draftRepoChoicesLoaded = true;
      }
    }
  }

  private updateDraftRepositories(paths: string[]): void {
    if (!this.draftMode || this.busy || this.unknown) return;
    this.draftWorkspace = {
      mode: this.draftWorkspace.mode,
      branch: this.draftWorkspace.branch,
      worktreePath: this.draftWorkspace.worktreePath,
      startFromOrigin: this.draftWorkspace.startFromOrigin,
      repositories: paths.slice()
    };
    this.scheduleDraftSave();
  }

  private setWorkspaceMode(mode: string): void {
    if (!this.draftMode || this.busy || this.unknown || mode === this.draftWorkspace.mode) return;
    this.draftWorkspace = switchDraftWorkspaceMode(this.draftWorkspace, mode, this.branches);
    this.scheduleDraftSave();
  }

  private async selectBranch(ref: BranchView): Promise<void> {
    const owner = client;
    const cwd = this.draftCwd();
    const generation = owner.generationValue();
    const draft = this.draftKey();
    const projectId = this.projectId;
    const current = (): boolean => this.draftBranchContext(owner, generation, draft, projectId, cwd);
    if (this.busy || this.unknown || !current()) return;
    if (this.draftWorkspace.mode === 'local' && !ref.isRemote && !ref.current && !ref.worktreePath) {
      if (!owner.canWriteSourceControl()) throw new Error('此连接不能切换 checkout 分支');
      if (!cwd) throw new Error('项目没有工作目录');
      this.busy = true;
      try { await owner.switchBranch(cwd, ref.name); }
      catch (error) { if (current()) throw error as Error; else return; }
      finally { this.busy = false; }
    }
    if (!current()) return;
    this.draftWorkspace = draftWorkspaceForBranch(this.draftWorkspace, ref);
    this.panelOpen = false; this.scheduleDraftSave();
    await this.loadBranches();
  }

  private async applyCurrentCheckoutBranch(): Promise<void> {
    if (this.draftWorkspace.mode !== 'local' || !this.draftWorkspace.branch) return;
    const cwd = this.draftCwd();
    if (!cwd) throw new Error('项目没有工作目录');
    this.busy = true;
    try {
      await client.switchBranch(cwd, this.draftWorkspace.branch);
      await this.loadBranches();
      this.status = '当前 checkout 已切换分支';
    } finally { this.busy = false; }
  }

  private async retargetDraft(project: ScopedProject, draftId: string): Promise<boolean> {
    const found = draftId ? this.draftRecords.find((draft: ComposerDraft) => draft.draftId === draftId) : undefined;
    if (!found) return false;
    const sameTarget = found.localId === project.localId && found.projectId === project.id;
    const envChanged = found.localId !== project.localId ||
      (!!found.environmentId && !!project.environmentId && found.environmentId !== project.environmentId);
    if (!sameTarget) {
      let defaults: DraftDefaults;
      this.busy = true;
      try { defaults = await this.newDraftDefaults(project.id); }
      finally { this.busy = false; }
      const droppedAttachments = envChanged && found.attachments.length > 0;
      const fallbackModel = this.models.find((item: ModelChoice) => item.hidden !== true && item.legacy !== true) ||
        this.models.find((item: ModelChoice) => item.hidden !== true) || this.models[0];
      const explicitKeep = found.modelCustomized === true && this.isDraftModelSelectableForProject(found.modelSelection, project.id);
      found.localId = project.localId;
      found.environmentId = project.environmentId;
      found.projectId = project.id;
      found.workspace = defaults.workspace;
      if (envChanged || found.modelCustomized !== true) {
        found.runtimeMode = defaults.runtimeMode;
      }
      if (envChanged) found.attachments = [];
      if (!explicitKeep) {
        if (defaults.modelSelection && defaults.modelSelection.instanceId && defaults.modelSelection.model) {
          found.modelSelection = this.resolveDraftModelChoice(defaults.modelSelection, fallbackModel);
          found.modelCustomized = undefined;
        } else if (envChanged && !this.models.some((item: ModelChoice) =>
          item.instanceId === found.modelSelection.instanceId && item.model === found.modelSelection.model)) {
          found.modelSelection = { instanceId: fallbackModel?.instanceId || '', model: fallbackModel?.model || '' };
          found.modelCustomized = undefined;
        }
      }
      found.context = found.context.filter((item: ComposerContextRecord) => item.kind !== 'mention');
      found.updatedAt = Date.now();
      if (draftStore) await draftStore.save(this.draftRecords);
      await this.beginDraft(project.id, draftId);
      const projectLabel = project.isScratch ? 'No project' : project.label;
      this.status = droppedAttachments ? '已切换项目与环境；原环境附件未带入' : '已切换项目：' + projectLabel;
      return true;
    }
    await this.beginDraft(project.id, draftId);
    return true;
  }

  private async switchDraftEnvironment(environmentId: string): Promise<void> {
    if (this.busy) return;
    const target = this.environmentEntries.find((entry: EnvironmentEntry) =>
      entry.environmentId === environmentId && !entry.deleting);
    if (!target) throw new Error('环境不可用');
    if (target.localId === this.selectedLocalId) {
      this.panelOpen = false;
      return;
    }
    const currentProject = this.scopedProjects.find((item: ScopedProject) =>
      item.localId === this.selectedLocalId && item.id === this.projectId);
    const targetAddEnv = this.workspace().addEnvironments().find((entry) =>
      entry.localId === target.localId);
    const targetScratchReady = !!targetAddEnv && !!targetAddEnv.scratchWorkspaceRoot && targetAddEnv.ready;
    const decision = resolveDraftEnvironmentSwitchTarget(
      this.scopedProjects,
      target.localId,
      currentProject,
      this.projectId,
      targetScratchReady
    );
    let project: ScopedProject | undefined = decision.project;
    if (decision.kind === 'scratch' && targetAddEnv) {
      this.busy = true;
      try {
        const scratchId = await this.workspace().ensureScratch(targetAddEnv);
        if (!scratchId) throw new Error('无法获取该环境的无项目工作区');
        this.registry().clients.get(targetAddEnv.localId)?.refreshShell();
        await this.workspace().waitForProject(targetAddEnv, scratchId, 3000);
        this.bindEnvironment();
        this.rebuildWorkspace(true);
        project = this.scopedProjects.find((item: ScopedProject) =>
          item.localId === target.localId && item.id === scratchId);
      } finally {
        this.busy = false;
      }
      if (!project) throw new Error('该环境尚未同步无项目工作区，请稍后重试');
    }
    if (!project) throw new Error('该环境没有可用项目');
    await this.persistDraft();
    this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
    try {
      await this.registry().select(target.localId);
      this.bindEnvironment();
      this.draftMode = true;
      this.threadId = '';
      this.projectId = project.id;
    } finally {
      this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
    }
    this.panelOpen = false;
    if (this.activeDraftId && await this.retargetDraft(project, this.activeDraftId)) return;
    await this.beginDraft(project.id);
  }

  private upsertDraftContext(item: ComposerContextRecord, message: string): boolean {
    const existingIdx = this.draftContext.findIndex((current: ComposerContextRecord) =>
      current.contextId === item.contextId);
    if (existingIdx >= 0) {
      const next = this.draftContext.slice();
      next[existingIdx] = item;
      this.draftContext = next;
      if (message) this.status = message;
      this.scheduleDraftSave();
      return true;
    }
    if (this.draftContext.length >= R4_MAX_CONTEXT_RECORDS) {
      this.status = '上下文数量已达上限（最多 ' + R4_MAX_CONTEXT_RECORDS + ' 条）';
      return false;
    }
    this.draftContext = this.draftContext.concat([item]);
    if (message) this.status = message;
    this.scheduleDraftSave();
    return true;
  }

  private addFileContext(path: string): void {
    try {
      this.upsertDraftContext(deterministicFileContext(path), '已引用文件：' + path);
    } catch (error) {
      this.status = (error as Error).message;
    }
  }

  private addSkillContext(name: string): void {
    try {
      const contextId = 'skill-' + util.generateRandomUUID();
      this.upsertDraftContext(skillContext(name, contextId), '已附加 Skill：' + name);
    } catch (error) {
      this.status = (error as Error).message;
    }
  }

  private addTerminalContext(line: ActivityLine): void {
    try {
      const rows = line.text.split('\n');
      const context = terminalContext(line.itemId, '终端 · ' + line.label, 0,
        Math.max(0, rows.length - 1), line.text.slice(0, 64000),
        'terminal-' + util.generateRandomUUID());
      this.upsertDraftContext(context, '已引用终端输出；发送时作为结构化上下文');
    } catch (error) { this.status = (error as Error).message; }
  }

  private removeContext(id: string): void {
    this.draftContext = this.draftContext.filter((item: ComposerContextRecord) => item.contextId !== id);
    this.scheduleDraftSave();
  }

  private async pasteContext(): Promise<void> {
    try {
      const board = pasteboard.getSystemPasteboard();
      const data = await board.getData();
      const plain = await data.getPrimaryText();
      if (!plain || plain.length > 2000000) throw new Error('剪贴板没有可用上下文');
      const value = record(JSON.parse(plain) as Object);
      if (value.version !== 1 || !Array.isArray(value.records)) throw new Error('剪贴板不是受支持的结构化上下文片段');
      const rows: ComposerContextRecord[] = [];
      for (const item of value.records as Object[]) {
        const parsed = contextRecord(item);
        if (!this.draftContext.some((current: ComposerContextRecord) => current.contextId === parsed.contextId) &&
          !rows.some((current: ComposerContextRecord) => current.contextId === parsed.contextId)) rows.push(parsed);
      }
      if (!rows.length) throw new Error('没有新的上下文记录');
      this.draftContext = this.draftContext.concat(rows);
      this.scheduleDraftSave();
      this.status = '已粘贴 ' + rows.length + ' 条结构化上下文';
    } catch (error) { this.status = (error as Error).message; }
  }

  private currentMentionEnvironmentId(): string {
    return this.draftEnvironment() || client.currentEnvironmentId();
  }

  private currentMentionLinkedLabels(): Record<string, string> {
    const map: Record<string, string> = {};
    if (!client.linkedEnvironmentsEnabled()) return map;
    for (const key of Object.keys(this.mentionLinkedLabels)) {
      if (this.mentionLinkedLabels[key]) map[key] = this.mentionLinkedLabels[key];
    }
    for (const item of client.peerLinkNamesSnapshot()) {
      if (item.environmentId && !map[item.environmentId]) {
        map[item.environmentId] = item.label || item.environmentId;
      }
    }
    return map;
  }

  private async refreshMentionLinkedLabels(): Promise<void> {
    if (!client.ready || !client.linkedEnvironmentsEnabled()) {
      this.mentionLinkedLabels = {};
      return;
    }
    const owner = client;
    const initial: Record<string, string> = {};
    for (const item of owner.peerLinkNamesSnapshot()) {
      if (item.environmentId) initial[item.environmentId] = item.label || item.environmentId;
    }
    this.mentionLinkedLabels = initial;
    try {
      const names = await owner.peerLinkNames();
      if (owner !== client || !this.alive) return;
      const fresh: Record<string, string> = {};
      for (const item of names) {
        if (item.environmentId) fresh[item.environmentId] = item.label || item.environmentId;
      }
      this.mentionLinkedLabels = fresh;
      if (this.inlineMentionTrigger) this.refreshInlineMentionItems();
    } catch (_) {}
  }

  private mentionEnvironmentCandidates(): MentionEnvironmentCandidate[] {
    return this.environmentEntries
      .filter((entry: EnvironmentEntry) => !entry.deleting && entry.enabled && !!entry.environmentId)
      .map((entry: EnvironmentEntry): MentionEnvironmentCandidate => ({
        environmentId: entry.environmentId,
        label: entry.label
      }));
  }

  private currentMentionProjectId(): string {
    if (this.draftMode) {
      const draftProj = this.draftProject();
      if (draftProj && draftProj.id) return draftProj.id;
    }
    return this.projectId || '';
  }

  private mentionPullRequestCacheKeyFor(owner: T3Client, projectId: string): string {
    return this.selectedLocalId + ':' + String(owner.generationValue()) + ':' + projectId;
  }

  private mentionPullRequestCandidates(): MentionPullRequestCandidate[] {
    const activeProjectId = this.currentMentionProjectId();
    const out: MentionPullRequestCandidate[] = [];
    const seen: Set<string> = new Set();
    if (!this.draftMode && client.thread) {
      const linked = client.linkedPullRequests();
      for (let i = 0; i < linked.length; i += 1) {
        const pr = linked[i];
        if (!Number.isSafeInteger(pr.number) || pr.number <= 0) continue;
        const repo = (pr.repository || '').trim();
        const dedupeKey = repo.toLowerCase() + '#' + String(pr.number);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        out.push({
          number: pr.number,
          title: pr.title || '',
          repository: repo,
          url: pr.url || '',
          state: pr.state || '',
          projectId: activeProjectId
        });
      }
    }
    const expectedKey = this.mentionPullRequestCacheKeyFor(client, activeProjectId);
    if (this.mentionPullRequestsCacheKey === expectedKey) {
      for (let i = 0; i < this.mentionPullRequestsCache.length; i += 1) {
        const row = this.mentionPullRequestsCache[i];
        if (!Number.isSafeInteger(row.number) || row.number <= 0) continue;
        const repo = (row.repository || '').trim();
        const dedupeKey = repo.toLowerCase() + '#' + String(row.number);
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        out.push({
          number: row.number,
          title: row.title || '',
          repository: repo,
          url: row.url || '',
          state: row.state || '',
          branch: row.headBranch || '',
          projectId: row.projectId || activeProjectId
        });
      }
    }
    return out;
  }

  private async fetchMentionPullRequests(
    owner: T3Client,
    projectId: string,
    rawQuery: string
  ): Promise<PullRequestRow[]> {
    if (!owner.ready || !owner.supports('pullRequests')) return [];
    try {
      const parsed = parseMentionQuery(rawQuery);
      const page = await owner.listPullRequests('open', parsed.query, '', projectId);
      return Array.isArray(page.rows) ? page.rows : [];
    } catch (_) {
      return [];
    }
  }

  private computeMentionGroups(
    query: string,
    fileEntries: MentionFileEntry[],
    extraThreads: ScopedThread[],
    forSheet: boolean
  ): MentionGroupsView {
    const currentEnvironmentId = this.currentMentionEnvironmentId();
    const currentProjectId = this.currentMentionProjectId();
    const currentWorkspaceRoot = this.currentWorkspace();
    const linkedLabels = this.currentMentionLinkedLabels();
    const offersLinked = client.linkedEnvironmentsEnabled();
    const excludeThreadId = this.draftMode ? '' : this.threadId;
    const pool = extraThreads.length ? this.scopedThreads.concat(extraThreads) : this.scopedThreads;
    const parsedQuery = parseMentionQuery(query);
    const hasQuery = parsedQuery.query.trim().length > 0;
    const includeGeneral = parsedQuery.category === 'all';
    const threads = currentEnvironmentId && (includeGeneral || parsedQuery.category === 'thread')
      ? matchMentionThreads({
          threads: pool,
          currentEnvironmentId,
          currentProjectId,
          linkedEnvironmentLabels: linkedLabels,
          excludeThreadId,
          query: parsedQuery.query,
          limit: forSheet ? (hasQuery ? 12 : 6) : (hasQuery ? 5 : 4),
          allowEmptyQuery: true
        })
      : [];
    const environments = currentEnvironmentId && (includeGeneral || parsedQuery.category === 'environment')
      ? matchMentionEnvironments({
          environments: this.mentionEnvironmentCandidates(),
          linkedEnvironmentLabels: linkedLabels,
          currentEnvironmentId,
          offersLinkedEnvironments: offersLinked,
          query: parsedQuery.query,
          limit: 5,
          allowEmptyQuery: forSheet
        })
      : [];
    const models = (includeGeneral || parsedQuery.category === 'model')
      ? matchMentionModels(
          extractMentionModelCandidates(client.config, this.models),
          parsedQuery.query,
          8,
          true
        )
      : [];
    const files = (includeGeneral || parsedQuery.category === 'file')
      ? mentionFileItems(
          fileEntries,
          forSheet ? 30 : 12,
          currentProjectId || currentWorkspaceRoot
            ? { currentProjectId, currentProjectPath: currentWorkspaceRoot, query: parsedQuery.query }
            : undefined
        )
      : [];
    const skills = matchMentionSkillNames(
      client.providerSkills(),
      query,
      forSheet ? 20 : 6,
      forSheet || parsedQuery.category === 'skill'
    );
    const pullRequests = matchMentionPullRequests({
      pullRequests: this.mentionPullRequestCandidates(),
      currentProjectId,
      query,
      limit: forSheet ? 12 : 5,
      allowEmptyQuery: forSheet || parsedQuery.category === 'pr'
    });
    return { threads, environments, models, files, skills, pullRequests };
  }

  private async searchOlderThreadsForMention(query: string): Promise<ScopedThread[]> {
    const trimmed = query.trim().slice(0, 200);
    if (trimmed.length < 2) return [];
    const currentEnvId = this.currentMentionEnvironmentId();
    const linkedLabels = this.currentMentionLinkedLabels();
    const registry = this.registry();
    const targets: EnvironmentEntry[] = this.environmentEntries.filter((entry: EnvironmentEntry) =>
      !entry.deleting && entry.enabled && !!entry.environmentId &&
      (entry.environmentId === currentEnvId || !!linkedLabels[entry.environmentId])
    );
    const collected: ScopedThread[] = [];
    await Promise.all(targets.map(async (entry: EnvironmentEntry) => {
      const conn = registry.clients.get(entry.localId);
      if (!conn || !conn.ready) return;
      try {
        const payload: MentionSearchThreadsPayload = { query: trimmed, limit: 20, titlesOnly: true };
        const value = record(await conn.searchThreads(payload));
        if (!Array.isArray(value.threads)) return;
        for (const raw of value.threads as Object[]) {
          try {
            const parsed = threadView(raw);
            const project = this.scopedProjects.find((p: ScopedProject) =>
              p.localId === entry.localId && p.id === parsed.projectId);
            collected.push(scopedThreadView(
              parsed,
              entry.localId,
              entry.environmentId,
              entry.label,
              project ? project.label : '',
              project?.projectIcon,
              project?.workspaceRoot,
              project?.faviconPath
            ));
          } catch (_) {}
        }
      } catch (_) {}
    }));
    return collected;
  }

  private sheetMentionGroups(): MentionGroupsView {
    return this.computeMentionGroups(
      this.commandQuery,
      this.mentionFileEntries,
      this.mentionExtraThreads,
      true
    );
  }

  private async openFileMention(): Promise<void> {
    this.openComposerCommand('mention');
  }

  private openComposerCommand(mode: string): void {
    this.commandPanel = mode; this.commandQuery = ''; this.mentionFiles = [];
    this.mentionFileEntries = []; this.mentionExtraThreads = []; this.mentionLoading = false;
    if (mode === 'branch' && !this.branches.length) void this.loadBranches();
    if ((mode === 'branch' || mode === 'repositories') && !this.draftRepoChoices.length &&
      (this.draftProject()?.trackedFolders?.length || 0) > 0) {
      void this.loadDraftRepositories();
    }
    this.openPanel('composer-command');
    if (mode === 'mention') {
      void this.refreshMentionLinkedLabels();
      this.triggerSheetMentionSearch('', true);
    }
  }

  private triggerSheetMentionSearch(query: string, immediate: boolean = false): void {
    this.commandQuery = query;
    if (this.mentionSearchTimer) {
      clearTimeout(this.mentionSearchTimer);
      this.mentionSearchTimer = 0;
    }
    const seq = ++this.mentionSearchSeq;
    const cwd = this.currentWorkspace();
    const owner = client;
    const activeProjectId = this.currentMentionProjectId();
    const parsedQuery = parseMentionQuery(query);
    const canSearchFiles = owner.ready && !!cwd && (parsedQuery.category === 'all' || parsedQuery.category === 'file');
    const canSearchThreads = owner.ready && parsedQuery.query.trim().length >= 2 &&
      (parsedQuery.category === 'all' || parsedQuery.category === 'thread');
    const canSearchPullRequests = owner.ready && owner.supports('pullRequests') &&
      (parsedQuery.category === 'all' || parsedQuery.category === 'pr');
    if (!canSearchFiles && !canSearchThreads && !canSearchPullRequests) {
      this.mentionFileEntries = [];
      this.mentionFiles = [];
      this.mentionExtraThreads = [];
      this.mentionLoading = false;
      return;
    }
    this.mentionLoading = true;
    const execute = async (): Promise<void> => {
      try {
        const filesPromise: Promise<MentionFileEntry[]> = canSearchFiles
          ? owner.searchEntries(cwd, parsedQuery.query, 30).catch(() => [])
          : Promise.resolve([]);
        const threadsPromise: Promise<ScopedThread[]> = canSearchThreads
          ? this.searchOlderThreadsForMention(parsedQuery.query).catch(() => [])
          : Promise.resolve([]);
        const prsPromise: Promise<PullRequestRow[]> = canSearchPullRequests
          ? this.fetchMentionPullRequests(owner, activeProjectId, query)
          : Promise.resolve([]);
        const results = await Promise.all([filesPromise, threadsPromise, prsPromise]);
        if (seq !== this.mentionSearchSeq || owner !== client || !this.alive ||
          !this.panelOpen || this.panel !== 'composer-command' || this.commandPanel !== 'mention') {
          return;
        }
        this.mentionFileEntries = results[0];
        this.mentionFiles = results[0].map((entry: MentionFileEntry) => entry.path);
        this.mentionExtraThreads = results[1];
        if (canSearchPullRequests) {
          this.mentionPullRequestsCache = results[2];
          this.mentionPullRequestsCacheKey = this.mentionPullRequestCacheKeyFor(owner, activeProjectId);
        }
      } finally {
        if (seq === this.mentionSearchSeq) {
          this.mentionLoading = false;
        }
      }
    };
    if (immediate) {
      void execute();
    } else {
      this.mentionSearchTimer = setTimeout(() => {
        this.mentionSearchTimer = 0;
        void execute();
      }, 180) as number;
    }
  }

  private clearInlineMention(resetDismissed: boolean = true): void {
    if (this.inlineMentionTimer) {
      clearTimeout(this.inlineMentionTimer);
      this.inlineMentionTimer = 0;
    }
    this.inlineMentionSeq += 1;
    this.inlineMentionTrigger = undefined;
    this.inlineMentionItems = [];
    this.inlineMentionLoading = false;
    if (resetDismissed) this.inlineMentionDismissedKey = '';
  }

  private dismissInlineMention(): void {
    if (this.inlineMentionTrigger) {
      this.inlineMentionDismissedKey = this.inlineMentionTrigger.rangeStart + ':' + this.inlineMentionTrigger.query;
    }
    this.clearInlineMention(false);
  }

  private refreshInlineMentionItems(): void {
    const trigger = this.inlineMentionTrigger;
    if (!trigger) {
      this.inlineMentionItems = [];
      return;
    }
    const groups = this.computeMentionGroups(
      trigger.query,
      this.inlineMentionFileEntries,
      this.inlineMentionExtraThreads,
      false
    );
    const parsed = parseMentionQuery(trigger.query);
    if (parsed.category === 'skill') {
      this.inlineMentionItems = groups.skills;
      return;
    }
    if (parsed.category === 'pr') {
      this.inlineMentionItems = groups.pullRequests;
      return;
    }
    this.inlineMentionItems = groups.skills
      .concat(groups.pullRequests)
      .concat(groups.threads)
      .concat(groups.environments)
      .concat(groups.models)
      .concat(groups.files);
  }

  private syncInlineMention(value: string, cursorStart: number, cursorEnd: number): void {
    if (this.busy || this.unknown || this.panelOpen || cursorStart !== cursorEnd) {
      this.clearInlineMention();
      return;
    }
    const trigger = detectInlineMentionTrigger(value, cursorEnd);
    if (!trigger) {
      this.clearInlineMention();
      return;
    }
    const triggerKey = trigger.rangeStart + ':' + trigger.query;
    if (this.inlineMentionDismissedKey === triggerKey) {
      this.inlineMentionTrigger = undefined;
      this.inlineMentionItems = [];
      this.inlineMentionLoading = false;
      return;
    }
    if (this.inlineMentionDismissedKey && this.inlineMentionDismissedKey !== triggerKey) {
      this.inlineMentionDismissedKey = '';
    }
    const cwd = this.currentWorkspace();
    const queryChanged = trigger.query !== this.inlineMentionLastQuery || cwd !== this.inlineMentionLastCwd;
    const wasOpen = this.inlineMentionTrigger !== undefined;
    this.inlineMentionTrigger = trigger;
    if (queryChanged) {
      this.inlineMentionLastQuery = trigger.query;
      this.inlineMentionLastCwd = cwd;
      this.inlineMentionFileEntries = [];
      this.inlineMentionExtraThreads = [];
    }
    this.refreshInlineMentionItems();
    if (!wasOpen) {
      void this.refreshMentionLinkedLabels();
    }
    if (!queryChanged && wasOpen) return;
    if (this.inlineMentionTimer) {
      clearTimeout(this.inlineMentionTimer);
      this.inlineMentionTimer = 0;
    }
    const owner = client;
    const activeProjectId = this.currentMentionProjectId();
    const parsedTrigger = parseMentionQuery(trigger.query);
    const canSearchFiles = owner.ready && !!cwd &&
      (parsedTrigger.category === 'all' || parsedTrigger.category === 'file');
    const canSearchThreads = owner.ready && parsedTrigger.query.trim().length >= 2 &&
      (parsedTrigger.category === 'all' || parsedTrigger.category === 'thread');
    const canSearchPullRequests = owner.ready && owner.supports('pullRequests') &&
      (parsedTrigger.category === 'pr' || (parsedTrigger.category === 'all' && parsedTrigger.query.trim().length >= 1));
    if (!canSearchFiles && !canSearchThreads && !canSearchPullRequests) {
      this.inlineMentionLoading = false;
      return;
    }
    const seq = ++this.inlineMentionSeq;
    this.inlineMentionLoading = true;
    this.inlineMentionTimer = setTimeout(() => {
      this.inlineMentionTimer = 0;
      void (async (): Promise<void> => {
        try {
          const filesPromise: Promise<MentionFileEntry[]> = canSearchFiles
            ? owner.searchEntries(cwd, parsedTrigger.query, 15).catch(() => [])
            : Promise.resolve([]);
          const threadsPromise: Promise<ScopedThread[]> = canSearchThreads
            ? this.searchOlderThreadsForMention(parsedTrigger.query).catch(() => [])
            : Promise.resolve([]);
          const prsPromise: Promise<PullRequestRow[]> = canSearchPullRequests
            ? this.fetchMentionPullRequests(owner, activeProjectId, trigger.query)
            : Promise.resolve([]);
          const results = await Promise.all([filesPromise, threadsPromise, prsPromise]);
          if (seq !== this.inlineMentionSeq || owner !== client || !this.alive || !this.inlineMentionTrigger) {
            return;
          }
          this.inlineMentionFileEntries = results[0];
          this.inlineMentionExtraThreads = results[1];
          if (canSearchPullRequests) {
            this.mentionPullRequestsCache = results[2];
            this.mentionPullRequestsCacheKey = this.mentionPullRequestCacheKeyFor(owner, activeProjectId);
          }
          this.refreshInlineMentionItems();
        } finally {
          if (seq === this.inlineMentionSeq) {
            this.inlineMentionLoading = false;
          }
        }
      })();
    }, 160) as number;
  }

  private applyMentionItem(item: MentionItem, trigger?: ComposerInlineTrigger): void {
    const activeTrigger = trigger;
    if (item.kind === 'model') {
      const token = formatComposerModelMention(item.instanceId, item.model) + ' ';
      if (activeTrigger) {
        const replaced = replaceTextRange(this.prompt, activeTrigger.rangeStart, activeTrigger.rangeEnd, token);
        this.prompt = replaced.text;
        this.composerCursor = replaced.cursor;
        this.composerSelectionEnd = replaced.cursor;
        this.clearInlineMention();
        this.syncComposerExpanded(replaced.text, '');
        setTimeout(() => {
          try { this.composerController.caretPosition(replaced.cursor); } catch (_) {}
        }, 16);
      } else {
        const prefix = this.prompt && !/\s$/.test(this.prompt) ? this.prompt + ' ' : this.prompt;
        this.prompt = prefix + token;
        this.panelOpen = false;
        this.syncComposerExpanded(this.prompt, '');
      }
      this.status = '已插入模型引用：' + item.label;
      this.scheduleDraftSave();
      return;
    }

    let ok = false;
    try {
      if (item.kind === 'thread') {
        ok = this.upsertDraftContext(
          deterministicThreadContext(item.environmentId, item.threadId, item.label),
          '已引用会话：' + item.label
        );
      } else if (item.kind === 'environment') {
        ok = this.upsertDraftContext(
          deterministicEnvironmentContext(item.environmentId, item.label),
          '已引用环境：' + item.label
        );
      } else if (item.kind === 'file') {
        ok = this.upsertDraftContext(
          deterministicFileContext(item.path),
          '已引用文件：' + item.path
        );
      } else if (item.kind === 'skill') {
        const skillName = (item.skillName || item.label || '').trim();
        if (skillName) {
          ok = this.upsertDraftContext(
            deterministicSkillContext(skillName),
            '已附加 Skill：' + skillName
          );
        }
      } else if (item.kind === 'pr' && item.prNumber !== undefined && item.prNumber > 0) {
        const numberPrefix = '#' + String(item.prNumber);
        const rawLabel = (item.label || '').trim();
        const cleanTitle = rawLabel.startsWith(numberPrefix)
          ? rawLabel.slice(numberPrefix.length).trim()
          : rawLabel;
        const prCandidate: MentionPullRequestCandidate = {
          number: item.prNumber,
          title: cleanTitle,
          repository: item.prRepository || '',
          url: item.prUrl || '',
          state: item.prState || '',
          projectId: item.projectId || this.currentMentionProjectId()
        };
        ok = this.upsertDraftContext(
          deterministicPullRequestContext(prCandidate),
          '已引用 PR：' + item.label
        );
      }
    } catch (error) {
      this.status = (error as Error).message;
      return;
    }
    if (!ok) return;

    if (activeTrigger) {
      const replaced = replaceTextRange(this.prompt, activeTrigger.rangeStart, activeTrigger.rangeEnd, '');
      this.prompt = replaced.text;
      this.composerCursor = replaced.cursor;
      this.composerSelectionEnd = replaced.cursor;
      this.clearInlineMention();
      this.syncComposerExpanded(replaced.text, '');
      setTimeout(() => {
        try { this.composerController.caretPosition(replaced.cursor); } catch (_) {}
      }, 16);
    } else {
      this.panelOpen = false;
    }
  }

  private environmentLabels(): string[] {
    return this.environmentEntries.filter((entry: EnvironmentEntry) => !entry.deleting &&
      entry.enabled).map((entry: EnvironmentEntry) => entry.label);
  }

  private environmentIdForLabel(label: string): string {
    return this.environmentEntries.find((entry: EnvironmentEntry) => entry.label === label)?.environmentId || '';
  }

  private insertCommand(value: string): void {
    if (value === 'model') { this.openTaskSettings(); return; }
    if (value === 'skill') { this.commandPanel = 'skill'; this.commandQuery = ''; return; }
    this.prompt = (this.prompt.length ? this.prompt + '\n' : '') + '/' + value + ' ';
    this.panelOpen = false; this.scheduleDraftSave();
  }

  private openThreadExtras(): void {
    this.refreshExtras();
    this.openPanel('extras');
  }

  private async copyGuestLink(): Promise<void> {
    try {
      const url = await client.createGuestShare();
      await this.copy(url);
      this.status = '访客链接已复制';
    } catch (error) { this.status = (error as Error).message; }
  }

  private async runFork(sideChat: boolean): Promise<void> {
    if (!client.thread || this.busy || this.unknown || client.mutationPending) return;
    const latestRun = client.thread.runs.length ? client.thread.runs[client.thread.runs.length - 1] : undefined;
    const runId = latestRun && typeof latestRun.id === 'string' ? latestRun.id : '';
    const owner = client;
    const originThreadId = this.threadId;
    this.busy = true;
    try {
      const id = await owner.forkThread(runId, sideChat);
      if (!this.alive || owner !== client || this.threadId !== originThreadId) return;
      this.panelOpen = false;
      if (sideChat) {
        this.busy = false;
        await this.openSideThread('side-chat', id, '', '');
      } else {
        await this.watch(id);
      }
    } catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }

  private currentChatTitle(): string {
    const matched = this.threads.find((t: ThreadView) => t.id === this.threadId);
    if (matched?.label) return matched.label.trim();
    if (this.cachedChatTitle) return this.cachedChatTitle.trim();
    if (client.thread && (!this.threadId || client.thread.threadId === this.threadId) &&
      typeof client.thread.details.title === 'string') {
      return client.thread.details.title.trim();
    }
    return '';
  }

  private async forkFromMessage(messageId: string, runId: string, sourceThreadId: string): Promise<void> {
    if (!client.thread || this.busy || this.unknown || this.forkingMessageId !== '' || !runId) return;
    if (!this.ready || client.canScope('orchestration:operate') === false) return;
    const owner = client;
    const localId = this.selectedLocalId;
    const originThreadId = this.threadId;
    const sourceTitle = this.currentChatTitle();
    const forkTitle = sourceTitle ? sourceTitle + ' fork' : '';
    this.busy = true;
    this.forkingMessageId = messageId;
    try {
      const id = await owner.forkThread(runId, false, sourceThreadId, forkTitle);
      if (!this.alive || client !== owner || this.selectedLocalId !== localId || this.threadId !== originThreadId) {
        return;
      }
      this.panelOpen = false;
      await this.watch(id);
    } catch (error) {
      if (this.alive && client === owner && this.selectedLocalId === localId) {
        this.status = (error as Error).message;
      }
    } finally {
      if (this.forkingMessageId === messageId) this.forkingMessageId = '';
      this.busy = false;
    }
  }

  private mcpSignInScopeKey(threadId: string): string {
    return this.selectedLocalId + '\0' + threadId;
  }

  private recordMcpServerSignedIn(threadId: string, server: string, signedInAtRaw: string): void {
    const cleanServer = server.trim().toLowerCase();
    if (!threadId || !cleanServer) return;
    const scopeKey = this.mcpSignInScopeKey(threadId);
    const parsed = signedInAtRaw ? Date.parse(signedInAtRaw) : NaN;
    const stamp = Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now();
    const prevMap = this.mcpSignedInAtByScope[scopeKey];
    const nextMap: Record<string, number> = {};
    if (prevMap) {
      for (const k of Object.keys(prevMap)) nextMap[k] = prevMap[k];
    }
    const existing = nextMap[cleanServer] || 0;
    nextMap[cleanServer] = Math.max(existing, stamp);
    this.mcpSignedInAtByScope[scopeKey] = nextMap;
  }

  private recomputeMcpSignInNotices(): void {
    if (this.draftMode || !client.thread || !this.threadId || client.thread.threadId !== this.threadId) {
      this.mcpSignInNotices = [];
      return;
    }
    const thread = client.thread;
    const scopeKey = this.mcpSignInScopeKey(thread.threadId);
    const signedInMap = this.mcpSignedInAtByScope[scopeKey] || {};
    const gatewaySignedIn = this.mcpGatewaySignedInByEnv[this.selectedLocalId] || [];
    const dismissedSet = new Set<string>(
      client.dismissedMcpSignInServers().map((s: string) => s.toLowerCase())
    );
    const notices = parseMcpSignInNotices(
      thread.items,
      thread.threadId,
      thread.details,
      thread.providerThreads,
      signedInMap,
      gatewaySignedIn
    ).filter((notice: McpSignInNoticeView) => !dismissedSet.has(notice.server.trim().toLowerCase()));
    this.mcpSignInNotices = notices;
    if (notices.length > 0 && client.ready) {
      const probeKey = this.selectedLocalId + ':' + String(client.generationValue()) + ':' +
        notices.map((n: McpSignInNoticeView) => n.id + ':' + n.server).join(',');
      if (probeKey !== this.mcpGatewayProbeKey) {
        this.mcpGatewayProbeKey = probeKey;
        const targetEnvId = this.selectedLocalId;
        const targetClient = client;
        const targetGen = client.generationValue();
        void targetClient.mcpGatewaySignedInServers().then((servers: string[]) => {
          if (targetClient !== client || targetEnvId !== this.selectedLocalId || targetGen !== client.generationValue()) {
            return;
          }
          if (servers.length > 0) {
            this.mcpGatewaySignedInByEnv[targetEnvId] = servers;
            this.recomputeMcpSignInNotices();
          }
        }).catch(() => {});
      }
    }
  }

  private refreshExtras(): void {
    if (this.draftMode || !client.thread || !this.threadId || client.thread.threadId !== this.threadId) {
      this.extraPlans = []; this.extraSubagents = []; this.extraBackground = [];
      this.extraGuest = undefined; this.extraUsage = undefined; return;
    }
    this.extraPlans = proposedPlans(client.thread.plans);
    this.extraSubagents = client.threadSubagents();
    this.extraBackground = client.threadBackgroundTasks();
    this.extraGuest = client.threadGuestShare();
    this.extraUsage = client.currentUsage();
    if (client.ready && !this.draftMode) {
      const wanted = extractLinkedEnvironmentIdsFromThread(
        client.thread.messageRecords,
        client.thread.items,
        client.thread.subagents
      );
      if (wanted.length > 0) {
        const sig = this.selectedLocalId + ':' + client.generationValue() + ':' + client.thread.threadId + ':' + wanted.join(',');
        if (sig !== this.peerLinkPrewarmSignature) {
          this.peerLinkPrewarmSignature = sig;
          void client.refreshPeerLinkNamesLacking(wanted).catch(() => {});
        }
      }
    }
  }

  private syncDelayedConnectionUi(): void {
    if (this.selectedLocalId !== this.connUiKey) {
      this.connUiKey = this.selectedLocalId;
      this.connUiState = initialDelayedConnectionUiState();
    }
    const result = stepDelayedConnectionUi(this.connUiState, {
      ready: this.ready,
      connecting: client.reconnectPending,
      offline: client.networkOffline,
      error: client.lastConnectionError,
      nowMs: Date.now()
    });
    this.connUiState = result.state;
    this.suppressReconnectUi = result.suppressConnecting;
    this.showDelayedConnError = result.showError;
    this.clientOffline = client.networkOffline;
    if (this.connUiTimer) {
      clearTimeout(this.connUiTimer);
      this.connUiTimer = 0;
    }
    if (result.nextTickMs > 0 && this.alive) {
      this.connUiTimer = setTimeout(() => {
        this.connUiTimer = 0;
        if (!this.alive) return;
        this.syncDelayedConnectionUi();
        this.refreshFloatingCapsule();
      }, Math.max(50, result.nextTickMs)) as number;
    }
  }

  private refreshFloatingCapsule(): void {
    if (this.draftMode || !this.threadId) {
      this.turnSubagents = [];
      this.pendingBackgroundItems = [];
      this.floatingCapsule = emptyFloatingCapsule();
      this.liveThinking = emptyLiveThinkingRow();
      return;
    }
    const thread = client.thread && client.thread.threadId === this.threadId ? client.thread : undefined;
    const synced = !!thread && thread.cursor >= 0;
    const shellThread = this.threads.find((row: ThreadView) => row.id === this.threadId);
    const entry = this.environmentEntries.find((candidate: EnvironmentEntry) => candidate.localId === this.selectedLocalId);
    const threadKey = this.selectedLocalId + ':' + this.threadId;
    const turn = thread ? client.threadTurnSubagents() : undefined;
    const bgTasks = thread ? client.threadPendingBackgroundTasks() : [];
    this.turnSubagents = turn ? turn.subagents : [];
    this.pendingBackgroundItems = bgTasks;
    const stopPending = isBackgroundWorkStopPending(this.backgroundStopRequest, threadKey, bgTasks, this.nowMs);
    if (!stopPending && this.backgroundStopRequest && this.backgroundStopRequest.threadKey === threadKey &&
      this.backgroundStopRequest.retryAt > 0) {
      this.backgroundStopRequest = undefined;
    }
    const caps = this.threadCapabilities[this.selectedLocalId];
    const effectiveReady = this.ready || this.suppressReconnectUi;
    const connectionError = !effectiveReady && this.showDelayedConnError
      ? (client.lastConnectionError || (client.status && client.status !== '未连接' ? client.status : ''))
      : '';
    this.floatingCapsule = deriveFloatingCapsuleModel({
      draftMode: false,
      ready: effectiveReady,
      connecting: client.reconnectPending,
      offline: this.clientOffline,
      environmentLabel: entry?.label || client.environmentLabel || '',
      connectionError,
      unknown: this.unknown,
      pendingActionCount: this.actions.length,
      canOperateThread: this.ready && client.canScope('orchestration:operate') !== false,
      canForceStop: this.ready && client.supports('threadForceStop') && client.canScope('orchestration:operate') !== false,
      forceStopping: this.forceStoppingKey === threadKey,
      backgroundStopPending: stopPending,
      nowMs: this.nowMs,
      threadSynced: synced,
      runs: thread ? thread.runs : [],
      turnItems: thread ? thread.items : [],
      messages: this.messages,
      subagents: thread ? thread.subagents : [],
      providerThreads: thread ? thread.providerThreads : [],
      nodes: thread ? thread.nodes : [],
      details: thread ? thread.details : {},
      shellThread,
      allThreads: this.threads,
      selectedLocalId: this.selectedLocalId,
      queuedCount: this.queued.length,
      browserPreviewCount: this.browserPreviewState.tabs.length,
      hasWorktreeSetupCard: this.worktreeSetup !== undefined,
      supportsSnooze: caps === undefined || caps.snooze,
      supportsSettlement: caps === undefined || caps.settlement
    });
    const pendingLocalLinks = this.linkItems.filter((item: LinkRequestView) =>
      item.status === 'pending' && item.visibility === 'local').length;
    const rawConfigProviders = client.config ? client.config.providers : undefined;
    const configProviders = Array.isArray(rawConfigProviders) ? rawConfigProviders as Object[] : undefined;
    this.liveThinking = deriveLiveThinkingRow({
      draftMode: false,
      threadSynced: synced,
      threadId: this.threadId,
      runs: thread ? thread.runs : [],
      items: thread ? thread.items : [],
      messages: this.messages,
      providerTurns: thread ? thread.providerTurns : [],
      providerSessions: thread ? thread.providerSessions : [],
      providerThreads: thread ? thread.providerThreads : [],
      nodes: thread ? thread.nodes : [],
      details: thread ? thread.details : {},
      tailGroup: this.workMap.tail,
      pendingActionCount: this.actions.length + pendingLocalLinks,
      hasPendingBackgroundWork: bgTasks.length > 0,
      hasWorktreeSetupCard: this.worktreeSetup !== undefined,
      isCompacting: this.floatingCapsule.status?.kind === 'compacting',
      isStopping: this.floatingCapsule.status?.kind === 'stop',
      fallbackProviderDriver: this.activeModelDriver,
      configProviders
    });
  }

  private openCapsuleStatus(): void {
    const status = this.floatingCapsule.status;
    if (!status) return;
    if (status.kind === 'connection') {
      const entry = this.environmentEntries.find((candidate: EnvironmentEntry) => candidate.localId === this.selectedLocalId);
      if (entry && entry.enabled && !client.connectionPending) {
        void this.registry().reconnect(entry.localId).catch((error: Error) => {
          this.status = error.message;
          this.openPanel('server');
        });
      } else {
        this.openPanel('server');
      }
      return;
    }
    if (status.kind === 'action-needed') {
      this.scroller.scrollEdge(Edge.Bottom);
      this.chatAwayFromBottom = false;
      return;
    }
    if (status.kind === 'child-input' && status.targetThreadId) {
      void this.watch(status.targetThreadId);
      return;
    }
    if (status.kind === 'background') {
      this.refreshFloatingCapsule();
      this.openPanel('background-work');
    }
  }

  private triggerCapsuleAction(): void {
    const status = this.floatingCapsule.status;
    if (!status || status.actionDisabled || !status.actionKind) return;
    if (status.actionKind === 'stop-background') {
      this.stopBackgroundWork();
      return;
    }
    if (status.actionKind === 'force-stop') {
      const runId = status.targetRunId;
      const threadKey = this.selectedLocalId + ':' + this.threadId;
      AlertDialog.show({
        title: '强制停止任务？',
        message: '任务未响应停止请求。强制停止会立即终止当前运行并结束相关进程（若其他会话未共用）。',
        primaryButton: { value: '取消', action: () => {} },
        secondaryButton: {
          value: '强制停止',
          fontColor: $r('app.color.danger'),
          action: () => {
            this.forceStoppingKey = threadKey;
            this.refreshFloatingCapsule();
            void client.forceStop(runId)
              .catch((error: Error) => { this.status = error.message; })
              .finally(() => {
                if (this.forceStoppingKey === threadKey) {
                  this.forceStoppingKey = '';
                  this.refreshFloatingCapsule();
                }
              });
          }
        }
      });
      return;
    }
    const scoped = this.scopedThreads.find((row: ScopedThread) =>
      row.localId === this.selectedLocalId && row.id === this.threadId);
    if (!scoped) return;
    if (status.actionKind === 'wake') {
      const details = client.thread?.details;
      const recovery = details && details.limitRecovery !== undefined && details.limitRecovery !== null
        ? record(details.limitRecovery) : undefined;
      const recoveryOwns = !!recovery && recovery.snooze === true &&
        typeof details?.latestRunId === 'string' && recovery.runId === details.latestRunId &&
        typeof details?.usageLimitResetAt === 'string' && recovery.resetAt === details.usageLimitResetAt &&
        Date.parse(scoped.snoozedUntil) === Date.parse(String(recovery.resetAt));
      this.busy = true;
      const work = recoveryOwns
        ? client.setLimitRecovery(undefined, false)
        : this.workspace().unsnooze(scoped);
      void work.catch((error: Error) => { this.status = error.message; })
        .finally(() => { this.busy = false; this.rebuildWorkspace(); this.refreshFloatingCapsule(); });
      return;
    }
    if (status.actionKind === 'unsettle') {
      this.busy = true;
      void this.workspace().unsettle(scoped)
        .catch((error: Error) => { this.status = error.message; })
        .finally(() => { this.busy = false; this.rebuildWorkspace(); this.refreshFloatingCapsule(); });
      return;
    }
    if (status.actionKind === 'dismiss-woke') {
      this.busy = true;
      void this.workspace().visit(scoped, false, '')
        .catch((error: Error) => { this.status = error.message; })
        .finally(() => { this.busy = false; this.rebuildWorkspace(); this.refreshFloatingCapsule(); });
    }
  }

  private stopBackgroundWork(): void {
    if (!this.threadId || !client.thread) return;
    const threadKey = this.selectedLocalId + ':' + this.threadId;
    const taskIds = this.pendingBackgroundItems.map((task: PendingBackgroundTaskView) => task.taskId);
    if (this.backgroundStopTimer) {
      clearTimeout(this.backgroundStopTimer);
      this.backgroundStopTimer = 0;
    }
    const req: BackgroundStopRequest = { threadKey, taskIds, retryAt: 0 };
    this.backgroundStopRequest = req;
    this.nowMs = Date.now();
    this.refreshFloatingCapsule();
    void client.stop().then(() => {
      if (!this.alive || this.backgroundStopRequest !== req) return;
      const withRetry: BackgroundStopRequest = {
        threadKey: req.threadKey,
        taskIds: req.taskIds,
        retryAt: Date.now() + BACKGROUND_WORK_STOP_RETRY_AFTER_MS
      };
      this.backgroundStopRequest = withRetry;
      this.nowMs = Date.now();
      this.refreshFloatingCapsule();
      this.backgroundStopTimer = setTimeout(() => {
        this.backgroundStopTimer = 0;
        if (!this.alive) return;
        if (this.backgroundStopRequest === withRetry) {
          this.backgroundStopRequest = undefined;
          this.nowMs = Date.now();
          this.refreshFloatingCapsule();
        }
      }, BACKGROUND_WORK_STOP_RETRY_AFTER_MS + 50) as number;
    }).catch((error: Error) => {
      if (this.backgroundStopRequest === req) {
        this.backgroundStopRequest = undefined;
      }
      this.status = error.message;
      this.nowMs = Date.now();
      this.refreshFloatingCapsule();
    });
  }

  private threadAttachments(): DraftAttachment[] {
    if (!client.thread) return [];
    const rows: DraftAttachment[] = [];
    const add = (value: Object): void => {
      try {
        const item = record(value);
        const rawFull = typeof item.fullSizeBytes === 'number' && Number.isFinite(item.fullSizeBytes) && item.fullSizeBytes > 0
          ? item.fullSizeBytes : undefined;
        const rawSize = typeof item.sizeBytes === 'number' && Number.isFinite(item.sizeBytes) ? item.sizeBytes : 0;
        const effectiveSize = rawFull !== undefined ? rawFull : rawSize;
        const attachment: DraftAttachment = { type: text(item.type || 'file'), id: text(item.id),
          name: text(item.name), mimeType: text(item.mimeType), sizeBytes: effectiveSize };
        if (attachment.id && attachment.name && attachment.sizeBytes > 0 &&
          !rows.some((row: DraftAttachment) => row.id === attachment.id)) rows.push(attachment);
      } catch (_) {}
    };
    for (const message of client.thread.messageRecords) {
      if (message.attachments !== undefined) for (const item of message.attachments as Object[]) add(item);
    }
    for (const item of client.thread.items) {
      if (item.attachments !== undefined) {
        try { for (const value of item.attachments as Object[]) add(value); } catch (_) {}
      }
    }
    return rows;
  }

  private findAttachment(name: string): DraftAttachment | undefined {
    return this.attachments.find((item: DraftAttachment) => item.name === name) ||
      this.threadAttachments().find((item: DraftAttachment) => item.name === name);
  }

  private async openAttachmentItem(item: DraftAttachment): Promise<void> {
    const cached = this.lookupLocalAttachmentPreview ? this.lookupLocalAttachmentPreview(item) : '';
    this.selectedAttachment = item;
    this.attachmentPreviewUrl = cached;
    this.attachmentStatus = '';
    this.openPanel('attachment');
    if (cached && this.attachmentMediaKind(item) === 'image') return;
    try {
      const url = await client.attachmentUrl(item.id, item.name, item.mimeType, true);
      if (this.selectedAttachment && this.selectedAttachment.id === item.id) {
        this.attachmentPreviewUrl = url;
      }
    } catch (error) {
      if (!cached && this.selectedAttachment && this.selectedAttachment.id === item.id) {
        this.attachmentStatus = (error as Error).message;
      }
    }
  }

  private async openAttachment(name: string): Promise<void> {
    const item = this.findAttachment(name);
    if (!item) { this.status = '附件已不在当前快照中'; return; }
    await this.openAttachmentItem(item);
  }

  private async saveAttachment(): Promise<void> {
    const item = this.selectedAttachment;
    if (!item || this.busy) return;
    this.busy = true;
    this.attachmentStatus = item.sizeBytes > ATTACHMENT_MEMORY_CAP_BYTES ? '正在流式下载大附件…' : '正在下载…';
    try {
      let outcome: 'saved' | 'cancelled';
      if (item.sizeBytes > ATTACHMENT_MEMORY_CAP_BYTES) {
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        outcome = await saveStreamToDocumentPicker(context, item.name, async (writeChunk: (chunk: ArrayBuffer) => void) => {
          await client.downloadAttachmentToStream(
            item.id,
            item.name,
            item.mimeType,
            writeChunk,
            undefined,
            item.sizeBytes
          );
        });
      } else {
        const bytes = await client.downloadAttachment(item.id, item.name, item.mimeType, item.sizeBytes);
        outcome = await saveBytesToDocumentPicker(bytes, item.name);
      }
      this.attachmentStatus = outcome === 'saved' ? '已保存到所选位置' : '已取消保存';
    } catch (error) { this.attachmentStatus = '保存失败：' + (error as Error).message; }
    finally { this.busy = false; }
  }

  private async saveAttachmentToGallery(viaSaveButton: boolean): Promise<void> {
    const item = this.selectedAttachment;
    if (!item || this.busy) return;
    const kind = this.attachmentMediaKind(item);
    if (!canSaveToPhotoGallery(item.name, item.mimeType, kind)) {
      await this.saveAttachment();
      return;
    }
    if (item.sizeBytes > ATTACHMENT_MEMORY_CAP_BYTES) {
      this.busy = true; this.attachmentStatus = '附件超过 50 MiB，正在打开系统浏览器下载…';
      try {
        const url = await client.attachmentUrl(item.id, item.name, item.mimeType, false);
        await this.openExternalUrl(url);
        this.attachmentStatus = '附件超过 50 MiB 内存安全上限，已交由系统浏览器下载（也可改用“保存到文件”流式保存）';
      } catch (error) { this.attachmentStatus = '打开下载链接失败：' + (error as Error).message; }
      finally { this.busy = false; }
      return;
    }
    this.busy = true; this.attachmentStatus = '正在保存到相册…';
    try {
      const bytes = await client.downloadAttachment(item.id, item.name, item.mimeType, item.sizeBytes);
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const outcome = await saveBytesToPhotoGallery(context, bytes, item.name, item.mimeType, kind, viaSaveButton);
      this.attachmentStatus = outcome === 'saved' ? '已保存到相册' : '已取消保存';
    } catch (error) { this.attachmentStatus = '保存失败：' + (error as Error).message; }
    finally { this.busy = false; }
  }

  private async shareAttachment(): Promise<void> {
    const item = this.selectedAttachment;
    if (!item || this.busy) return;
    const owner = client; const scope = this.selectedLocalId; const threadId = this.threadId;
    if (item.sizeBytes > ATTACHMENT_MEMORY_CAP_BYTES) {
      this.busy = true; this.attachmentStatus = '附件超过 50 MiB，正在打开系统浏览器下载…';
      try {
        const url = await owner.attachmentUrl(item.id, item.name, item.mimeType, false);
        if (owner !== client || scope !== this.selectedLocalId || threadId !== this.threadId) throw new Error('分享目标已变化');
        await this.openExternalUrl(url);
        this.attachmentStatus = '附件超过 50 MiB 内存安全上限，已交由系统浏览器下载（也可改用“保存到文件”流式保存）';
      } catch (error) { this.attachmentStatus = '打开下载链接失败：' + (error as Error).message; }
      finally { this.busy = false; }
      return;
    }
    this.busy = true; this.attachmentStatus = '正在准备分享…';
    try {
      const bytes = await owner.downloadAttachment(item.id, item.name, item.mimeType, item.sizeBytes);
      if (owner !== client || scope !== this.selectedLocalId || threadId !== this.threadId) throw new Error('分享目标已变化');
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const kind = this.attachmentMediaKind(item);
      await shareBytesWithSystemSheet(context, bytes, item.name, scope, item.mimeType, kind);
      this.attachmentStatus = '已打开系统分享';
    } catch (error) { this.attachmentStatus = '分享失败：' + (error as Error).message; }
    finally { this.busy = false; }
  }

  private async shareMessage(value: string): Promise<void> {
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const data = new systemShare.SharedData({ utd: 'general.plain-text', content: value });
      await new systemShare.ShareController(data).show(context, {});
    } catch (_) { this.status = '无法打开系统分享，请重试'; }
  }
  private async refreshTaskRuntimeModeLimits(instanceId: string): Promise<void> {
    const seq = ++this.taskRuntimeLimitsSeq;
    const owner = client;
    const cwd = this.currentWorkspace();
    const id = (instanceId || '').trim();
    if (!owner.ready || !id || !cwd) {
      this.taskRuntimeModeLimits = [];
      return;
    }
    const limits = await owner.providerRuntimeModeLimits(id, cwd);
    if (this.alive && seq === this.taskRuntimeLimitsSeq && owner === client) {
      this.taskRuntimeModeLimits = limits;
    }
  }

  private openTaskSettings(): void {
    if (!this.draftMode && client.thread) {
      const details = client.thread.details;
      if (details.modelSelection) this.taskSettings = { modelSelection: record(details.modelSelection) as Object as ModelSelection,
        runtimeMode: typeof details.runtimeMode === 'string' ? details.runtimeMode : 'approval-required',
        interactionMode: typeof details.interactionMode === 'string' ? details.interactionMode : 'default' };
    }
    this.taskRuntimeModeLimits = [];
    this.openPanel('task-settings');
    void this.refreshTaskRuntimeModeLimits(this.taskSettings.modelSelection.instanceId);
  }

  private async saveTaskSettings(settings: TaskSettings): Promise<void> {
    if (this.busy || this.unknown) return;
    const owner = client; this.busy = true;
    let applied = this.taskSettings;
    const previousRuntimeMode = this.taskSettings.runtimeMode;
    let failure = '';
    try {
      validateTaskSettings(owner.config, this.projectId, settings, this.taskRuntimeModeLimits, previousRuntimeMode);
      if (!this.draftMode) {
        if (JSON.stringify(applied.modelSelection) !== JSON.stringify(settings.modelSelection)) {
          await owner.configureThread(settings);
          applied = { modelSelection: settings.modelSelection, runtimeMode: applied.runtimeMode,
            interactionMode: applied.interactionMode };
        }
        if (applied.runtimeMode !== settings.runtimeMode) {
          await owner.changeThreadMode(settings.runtimeMode, false);
          applied = { modelSelection: applied.modelSelection, runtimeMode: settings.runtimeMode,
            interactionMode: applied.interactionMode };
        }
        if (applied.interactionMode !== settings.interactionMode) {
          await owner.changeThreadMode(settings.interactionMode, true);
          applied = { modelSelection: applied.modelSelection, runtimeMode: applied.runtimeMode,
            interactionMode: settings.interactionMode };
        }
      }
      if (this.draftMode) applied = settings;
    } catch (error) { failure = (error as Error).message; }
    if (owner === client) {
      const partial = JSON.stringify(applied) !== JSON.stringify(this.taskSettings);
      if (this.draftMode && !failure && JSON.stringify(applied.modelSelection) !== JSON.stringify(this.taskSettings.modelSelection)) {
        this.draftModelCustomized = true;
      }
      this.taskSettings = applied;
      this.activeModelInstanceId = applied.modelSelection.instanceId;
      this.activeModelDriver = '';
      this.activeModelSlug = applied.modelSelection.model;
      this.activeModelLabel = '';
      this.activeModelSummary = '';
      if (this.draftMode) this.scheduleDraftSave();
      if (failure) this.status = (partial ? '部分设置已生效：' : '设置保存失败：') + failure;
      else { this.status = '设置已保存'; this.panelOpen = false; }
    }
    this.busy = false;
  }

  private async installProvider(instanceId: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const state = await client.installProvider(instanceId);
      this.status = 'Provider 安装：' + String(state.phase || '已开始');
      await client.refreshProviders(instanceId);
    } catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }
  private async startProviderAuth(instanceId: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const state = await client.startProviderAuth(instanceId);
      const url = typeof state.authorizationUrl === 'string' ? state.authorizationUrl : '';
      this.status = String(state.message || state.phase || 'Provider 登录已开始');
      if (url) {
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        await context.openLink(url);
      }
    } catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }
  private async refreshProvider(instanceId: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { await client.refreshProviders(instanceId); this.status = 'Provider 状态已刷新'; }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }

  private currentThreadView(): ThreadView | undefined {
    if (this.draftMode || !this.threadId) return undefined;
    if (client.thread && client.thread.threadId === this.threadId && Object.keys(client.thread.details).length > 0) {
      try { return threadView(client.thread.details); } catch (_) {}
    }
    const fromShell = this.threads.find((item: ThreadView) => item.id === this.threadId);
    if (fromShell) return fromShell;
    const archivedList = client.shell ? client.shell.archived : [];
    return archivedList.find((item: ThreadView) => item.id === this.threadId);
  }

  private currentThreadReadOnlyReason(): string {
    if (this.draftMode || !this.threadId) return '';
    if (typeof client.threadReadOnlyReason === 'function') {
      const clientReason = client.threadReadOnlyReason(this.threadId);
      if (clientReason) return clientReason;
    }
    const fromShell = this.threads.find((item: ThreadView) => item.id === this.threadId);
    if (fromShell) {
      const shellReason = threadComposerReadOnlyReason(fromShell);
      if (shellReason) return shellReason;
    }
    const archivedList = client.shell ? client.shell.archived : [];
    const fromArchived = archivedList.find((item: ThreadView) => item.id === this.threadId);
    if (fromArchived) {
      const archivedReason = threadComposerReadOnlyReason(fromArchived);
      if (archivedReason) return archivedReason;
    }
    if (client.thread && client.thread.threadId === this.threadId && Object.keys(client.thread.details).length > 0) {
      try {
        const detailReason = threadComposerReadOnlyReason(threadView(client.thread.details));
        if (detailReason) return detailReason;
      } catch (_) {}
    }
    return '';
  }

  private currentThreadHandoff(): ThreadHandoffView | undefined {
    return this.currentThreadView()?.handoff;
  }

  private currentSecretPasteScope(): SecretPasteScopeSnapshot {
    // Touch existing reactive @State fields so ArkUI recomputes scopeKey on env/conn/permission/thread changes.
    const _connKey = this.scheduledConnectionKey;
    const _ready = this.ready;
    if (!_ready || _connKey.length < 0 || this.draftMode || !client.ready || !this.threadId) {
      return { localId: '', environmentId: '', generation: -1, threadId: '' };
    }
    return {
      localId: this.selectedLocalId,
      environmentId: client.currentEnvironmentId(),
      generation: client.generationValue(),
      threadId: this.threadId
    };
  }

  private isSecretPastePinValid(pin: SecretPastePin | undefined, requestedThreadId?: string): boolean {
    if (pin === undefined) return false;
    if (pin.owner !== client || !client.ready || this.draftMode) return false;
    const currentScope = this.currentSecretPasteScope();
    if (!secretPasteScopeMatches(pin.scope, currentScope)) return false;
    if (requestedThreadId !== undefined && requestedThreadId.trim() !== pin.scope.threadId) return false;
    return true;
  }

  private clearSecretPasteState(): void {
    this.secretPastePin = undefined;
    this.secretPasteDetectedKind = '';
    if (this.panel === 'secret-paste') {
      this.panelOpen = false;
    }
  }

  private invalidateSecretPasteIfStale(): void {
    if (this.panel === 'secret-paste' && this.panelOpen && !this.isSecretPastePinValid(this.secretPastePin)) {
      this.clearSecretPasteState();
    }
  }

  private openSecretPasteSheet(detectedKind: string): void {
    if (this.draftMode || !this.ready || !this.threadId || !client.canStorePastedSecrets()) {
      this.status = '当前连接未就绪或缺少保存密钥的操作权限';
      return;
    }
    const scope = this.currentSecretPasteScope();
    if (!scope.localId || !scope.environmentId || !scope.threadId) {
      this.status = '当前会话身份未就绪，无法打开安全密钥存储';
      return;
    }
    this.secretPastePin = { owner: client, scope };
    this.secretPasteDetectedKind = detectedKind;
    this.openPanel('secret-paste');
  }

  private activeSettingsProjectId(): string {
    if (!this.draftMode && this.threadId) {
      if (client.thread && client.thread.threadId === this.threadId &&
        typeof client.thread.details.projectId === 'string' &&
        (client.thread.details.projectId as string).trim().length > 0) {
        return (client.thread.details.projectId as string).trim();
      }
      const view = this.currentThreadView();
      if (view && view.projectId.trim().length > 0) return view.projectId.trim();
    }
    return this.projectId.trim();
  }

  private activeSettingsProjectLabel(): string {
    const pid = this.activeSettingsProjectId();
    if (!pid) return '';
    const direct = this.projects.find((p: ProjectView) => p.id === pid);
    if (direct && direct.label) return direct.label;
    const scoped = this.scopedProjects.find((p: ScopedProject) => p.localId === this.selectedLocalId && p.id === pid);
    return scoped ? scoped.label : '';
  }

  private openHandoffTarget(handoff: ThreadHandoffView): void {
    if (!handoff.targetThreadId) return;
    const transferPlan = planHandoffDraftTransfer(handoff.status, this.prompt, this.attachments.length);
    const currentEnvId = client.currentEnvironmentId();
    const targetEnvId = handoff.targetEnvironmentId;
    const targetLocalEntry = targetEnvId && targetEnvId !== currentEnvId
      ? this.registry().directory.entries.find((e: EnvironmentEntry) =>
        !e.deleting && e.enabled && e.environmentId === targetEnvId && this.registry().entryVisible(e))
      : undefined;
    const targetLocalId = !targetEnvId || targetEnvId === currentEnvId
      ? this.selectedLocalId
      : (targetLocalEntry ? targetLocalEntry.localId : '');
    if (transferPlan.preserveDraftText && targetLocalId) {
      const targetDraftKey = this.threadDraftKey(targetLocalId, handoff.targetThreadId);
      const existingTargetDraft = this.textDrafts.get(targetDraftKey) || '';
      if (!existingTargetDraft.trim()) {
        this.textDrafts.set(targetDraftKey, transferPlan.keepText);
      }
    }
    if (transferPlan.needsTargetReupload) {
      this.status = transferPlan.preserveDraftText
        ? ('已保留未发送草稿文本；原会话的 ' + String(transferPlan.attachmentCount) + ' 个附件不会随迁移传输，请在目标会话重新上传')
        : ('原会话的 ' + String(transferPlan.attachmentCount) + ' 个未发送附件不会随迁移传输，请在目标会话重新上传');
    } else if (transferPlan.preserveDraftText) {
      this.status = '已保留未发送草稿文本';
    }
    if (!targetEnvId || targetEnvId === currentEnvId) {
      void this.watch(handoff.targetThreadId);
    } else if (targetLocalEntry && this.registry().clients.get(targetLocalEntry.localId)?.ready) {
      void this.registry().select(targetLocalEntry.localId).then(() => {
        this.bindEnvironment();
        void this.watch(handoff.targetThreadId);
      }).catch(() => {
        void this.openSideThread('linked', handoff.targetThreadId, handoff.targetEnvironmentId, handoff.targetEnvironmentLabel);
      });
    } else {
      void this.openSideThread('linked', handoff.targetThreadId, handoff.targetEnvironmentId, handoff.targetEnvironmentLabel);
    }
  }

  private async cancelActiveThreadHandoff(handoff: ThreadHandoffView): Promise<void> {
    if (this.draftMode || !this.threadId || this.busy) return;
    const owner = client;
    const ownerGen = owner.generationValue();
    const pinnedLocalId = this.selectedLocalId;
    const pinnedThreadId = this.threadId;
    const handoffId = handoff.handoffId.trim();
    const wasFailed = handoff.status === 'failed';
    this.busy = true;
    try {
      await owner.threadHandoffCancel(pinnedThreadId, undefined, handoffId || undefined);
      if (owner === client && ownerGen === client.generationValue() &&
        this.selectedLocalId === pinnedLocalId && this.threadId === pinnedThreadId) {
        this.status = wasFailed ? '已清除会话迁移失败状态' : '已取消会话迁移，保留在当前环境';
      }
    } catch (error) {
      this.status = (error as Error).message || '取消会话迁移失败';
    } finally {
      this.busy = false;
    }
  }

  private currentPendingHandoffRequests(): HandoffRequestView[] {
    // Touch existing reactive @State fields so ArkUI tracks thread/connection updates without extra root @State.
    if (this.actions.length < 0 || this.threads.length < 0 || this.scheduledConnectionKey.length < 0 ||
      this.draftMode || !client.thread || client.thread.threadId !== this.threadId) {
      return [];
    }
    return extractHandoffRequests(client.thread.items).filter(
      (item: HandoffRequestView) => item.status === 'pending' || item.failed
    );
  }

  private currentMissingWorkspacePath(): string {
    if (this.actions.length < 0 || this.threads.length < 0 || this.scheduledConnectionKey.length < 0 ||
      this.draftMode || !client.thread || client.thread.threadId !== this.threadId) {
      return '';
    }
    return extractThreadMissingWorkspacePath(client.thread, client.threadCwd());
  }

  private currentWorkspaceProjectChoices(): ThreadHandoffProjectChoice[] {
    const out: ThreadHandoffProjectChoice[] = [];
    for (let i = 0; i < this.projects.length; i += 1) {
      const p = this.projects[i];
      if (!p.id || p.id.startsWith('scratch')) continue;
      out.push({ projectId: p.id, label: p.label, cwd: p.workspaceRoot });
    }
    return out;
  }

  private canAdoptCurrentThread(): boolean {
    if (this.actions.length < 0 || this.draftMode || !this.threadId) return false;
    const view = this.currentThreadView();
    return view !== undefined && view.linkOrigin !== undefined && view.linkOrigin.adopted === false;
  }

  private currentThreadOriginLabel(): string {
    const view = this.currentThreadView();
    return view?.linkOrigin?.label || '';
  }

  private directEndpointsMap(): Record<string, DirectEndpointCandidate[]> {
    const _statuses = this.environmentStatuses;
    const _ready = this.environmentReady;
    const map: Record<string, DirectEndpointCandidate[]> = {};
    if (!_statuses || !_ready) return map;
    for (let i = 0; i < this.environmentEntries.length; i += 1) {
      const entry = this.environmentEntries[i];
      if (entry.kind !== 'cloud' || entry.deleting) continue;
      const conn = this.registry().clients.get(entry.localId);
      if (conn && conn.canDirectPairFromConnect()) {
        map[entry.localId] = conn.directEndpointCandidates.slice();
      }
    }
    return map;
  }

  private async pairDirectFromConnect(cloudLocalId: string, endpointUrl: string): Promise<void> {
    const addedLocalId = await this.registry().pairDirectFromConnect(cloudLocalId, endpointUrl);
    this.bindEnvironment();
    this.status = '已完成安全直连配对（DPoP 密钥绑定）';
    if (addedLocalId) {
      this.syncCloudState();
    }
  }

  private async queueAction(
    action: string,
    id: string,
    before: string | null,
    prompt: string,
    modelSelection?: ModelSelection
  ): Promise<void> {
    if (this.busy || this.unknown) throw new Error('当前有未完成或待核对的操作，请稍后重试');
    if (!this.draftMode && typeof this.currentThreadReadOnlyReason === 'function') {
      const readOnlyReason = this.currentThreadReadOnlyReason();
      if (readOnlyReason) {
        this.status = readOnlyReason;
        throw new Error(readOnlyReason);
      }
    }
    const owner = client; this.busy = true;
    try {
      if (action === 'promote') await owner.promoteQueued(id);
      else await owner.queue(action, id, before, prompt, modelSelection);
      if (owner === client) this.status = '队列操作已确认';
    } catch (error) {
      this.status = (error as Error).message;
      throw error as Error;
    } finally { this.busy = false; }
  }

  private async watch(
    id: string,
    preserveScroll: boolean = false,
    isStillValid?: () => boolean,
    onBeforeCommit?: () => void
  ): Promise<boolean> {
    const watchEpoch = (this.watchEpoch || 0) + 1;
    this.watchEpoch = watchEpoch;
    const stillValid = (): boolean => this.watchEpoch === watchEpoch && (!isStillValid || isStillValid());
    if (!stillValid()) return false;
    this.clearInlineMention();
    const previousKey = this.draftKey();
    if (this.draftMode) {
      await this.persistDraft();
      if (!stillValid()) return false;
    } else if (this.threadId) {
      this.textDrafts.set(previousKey, this.prompt);
      this.contextDrafts.set(previousKey, this.draftContext.slice());
    }
    if (onBeforeCommit) onBeforeCommit();
    const liveSelectedClient = typeof this.optionalRegistry === 'function'
      ? this.optionalRegistry()?.clients.get(this.selectedLocalId)
      : undefined;
    if (liveSelectedClient && liveSelectedClient !== client) {
      bindClient(liveSelectedClient);
    }
    const watchOwner = client;
    const watchLocalId = this.selectedLocalId;
    this.draftMode = false; watchOwner.draftScope = '';
    this.canRetryAttachment = this.picker.canRetry();
    const targetKey = watchLocalId + ':' + id;
    if (targetKey !== this.renderedThreadKey) {
      this.pendingSearchJumpEntry = undefined;
      this.searchJumpSeq += 1;
      if (typeof this.resetChatSearch === 'function') this.resetChatSearch();
      this.messages = [];
      this.source.update([]);
      this.actions = [];
      this.feedbackItems = [];
      this.mcpSignInNotices = [];
      this.mcpAppEntries = [];
      this.queued = [];
      this.tools = [];
      this.linkItems = [];
      this.extraPlans = [];
      this.extraSubagents = [];
      this.extraBackground = [];
      this.extraGuest = undefined;
      this.extraUsage = undefined;
      this.workMap = emptyWorkMap();
      this.messageFooterMap = {};
      this.forkingMessageId = '';
      this.renderedThreadKey = '';
      this.hasMoreHistory = false;
      this.cachedChatTitle = '';
      this.cachedChatProject = '';
      const matched = this.scopedThreads.find((item: ScopedThread) => item.localId === watchLocalId && item.id === id);
      if (matched?.label) this.cachedChatTitle = matched.label;
      if (matched?.projectLabel) this.cachedChatProject = matched.projectLabel;
      this.activeModelInstanceId = matched?.providerInstanceId || '';
      this.activeModelDriver = '';
      this.activeModelSlug = matched?.model || '';
      this.activeModelLabel = '';
      this.activeModelSummary = '';
      this.turnSubagents = [];
      this.pendingBackgroundItems = [];
      this.floatingCapsule = emptyFloatingCapsule();
      this.liveThinking = emptyLiveThinkingRow();
    }
    this.chatAwayFromBottom = false;
    this.threadRunning = false;
    this.pendingScrollBottomKey = preserveScroll ? '' : targetKey;
    if (!preserveScroll) this.pendingScrollRestore = undefined;
    this.lastAutoWatchKey = watchLocalId + ':' + watchOwner.generationValue() + ':' + id;
    if (this.fullscreenMcpApp && id !== this.threadId) {
      this.fullscreenMcpApp = undefined;
      if (this.panel === 'mcp-app') this.panelOpen = false;
    }
    this.threadId = id;
    if (typeof this.invalidateSecretPasteIfStale === 'function') this.invalidateSecretPasteIfStale();
    this.prompt = this.textDrafts.get(this.draftKey()) || '';
    this.draftContext = (this.contextDrafts.get(this.draftKey()) || []).slice();
    this.page = 'chat'; this.showTools = false; this.panelOpen = false;
    this.keyboardFocusZone = 'chat';
    this.keyboardNavHighlight = false;
    this.listFocusedThreadKey = targetKey;
    this.ensureBrowserPreviewWatch();
    this.refreshFloatingCapsule();
    this.watchBusyCount = (this.watchBusyCount || 0) + 1;
    this.busy = true;
    try {
      await watchOwner.watch(id);
      if (!stillValid() || this.selectedLocalId !== watchLocalId || this.threadId !== id || this.draftMode || client !== watchOwner) {
        return false;
      }
      this.resolveActiveModel(watchOwner);
      this.expandedWorkGroups = {};
      this.expandedUserMessages = {};
      this.lastWorkThreadKey = watchLocalId + ':' + id;
      this.canOpenDiff = !this.draftMode && !!this.currentWorkspace();
      this.threadTerminalEnabled = this.ready && !this.draftMode && !!this.currentWorkspace() && watchOwner.canScope('terminal:read') !== false;
      const thread = this.scopedThreads.find((item: ScopedThread) => item.localId === watchLocalId && item.id === id);
      if (thread) {
        if (thread.label) this.cachedChatTitle = thread.label;
        const proj = this.scopedProjects.find((p: ScopedProject) => p.localId === watchLocalId && p.id === thread.projectId);
        if (proj?.label) this.cachedChatProject = proj.label;
        if (!thread.archivedAt) this.rememberProject(thread.projectId);
      }
    }
    catch (error) {
      if (stillValid() && this.selectedLocalId === watchLocalId && this.threadId === id && client === watchOwner) {
        this.status = (error as Error).message;
      }
    }
    finally {
      this.watchBusyCount = Math.max(0, (this.watchBusyCount || 1) - 1);
      if (this.watchBusyCount === 0) this.busy = false;
      this.incomingPairing();
    }
    return true;
  }

  private async send(): Promise<void> {
    if (voiceSession.blocksSubmission(this.draftKey())) return;
    if (this.busy) return;
    if (!this.draftMode && typeof this.currentThreadReadOnlyReason === 'function') {
      const readOnlyReason = this.currentThreadReadOnlyReason();
      if (readOnlyReason) {
        this.status = readOnlyReason;
        return;
      }
    }
    this.busy = true;
    this.inlineMentionTrigger = undefined;
    this.inlineMentionItems = [];
    this.inlineMentionLoading = false;
    const submitted = this.prompt;
    const submittedContext = Array.isArray(this.draftContext) ? this.draftContext.slice() : [];
    const owner = client;
    const key = this.draftKey();
    const draftId = this.activeDraftId;
    const localId = this.selectedLocalId;
    try {
      if (this.draftMode) {
        await this.persistDraft();
        const isRootGit = this.draftIsGitRepo !== false || !Array.isArray(this.draftRepoChoices) || this.draftRepoChoices.length === 0;
        const launchedProjectId = this.projectId;
        const launchedSettings = this.taskSettings;
        const launchedWorkspace: DraftWorkspace = {
          mode: this.draftWorkspace.mode,
          branch: this.draftWorkspace.branch,
          worktreePath: this.draftWorkspace.worktreePath,
          startFromOrigin: this.draftWorkspace.startFromOrigin,
          repositories: this.draftWorkspace.repositories ? this.draftWorkspace.repositories.slice() : undefined
        };
        const launchedAttachments = owner.attachments.slice();
        const id = await owner.launch(launchedProjectId, submitted, launchedSettings, this.draftWorkspace, submittedContext, isRootGit);
        if (owner !== client || localId !== this.selectedLocalId) return;
        const preserveWorktreeDraft = launchedWorkspace.mode === 'worktree';
        if (preserveWorktreeDraft) {
          const recoveryDraftId = draftId || util.generateRandomUUID();
          const recoveryDraft: ComposerDraft = {
            version: 1,
            draftId: recoveryDraftId,
            localId,
            environmentId: this.draftEnvironment() || configEnvironmentId(owner.config),
            projectId: launchedProjectId,
            text: submitted,
            modelSelection: launchedSettings.modelSelection,
            runtimeMode: launchedSettings.runtimeMode,
            interactionMode: launchedSettings.interactionMode,
            workspace: launchedWorkspace,
            attachments: launchedAttachments,
            context: submittedContext.slice(),
            updatedAt: Date.now(),
            worktreeRecoveryThreadId: id
          };
          if (this.draftModelCustomized) recoveryDraft.modelCustomized = true;
          const others = Array.isArray(this.draftRecords)
            ? this.draftRecords.filter((item: ComposerDraft) =>
              item.draftId !== recoveryDraftId &&
              !(item.localId === localId && item.worktreeRecoveryThreadId === id))
            : [];
          const nextRecords = [recoveryDraft].concat(others);
          this.draftRecords = nextRecords;
          if (draftStore) {
            try { await draftStore.save(nextRecords); } catch (_) {}
          }
          if (!this.worktreeDraftRecoveries) {
            this.worktreeDraftRecoveries = new Map<string, WorktreeDraftRecovery>();
          }
          const recoveryKey = localId + ':' + id;
          const recovery: WorktreeDraftRecovery = {
            localId,
            projectId: launchedProjectId,
            prompt: submitted,
            context: submittedContext.slice(),
            settings: launchedSettings,
            workspace: launchedWorkspace
          };
          this.worktreeDraftRecoveries.delete(recoveryKey);
          this.worktreeDraftRecoveries.set(recoveryKey, recovery);
          while (this.worktreeDraftRecoveries.size > 20) {
            const oldest = this.worktreeDraftRecoveries.keys().next();
            if (oldest.done) break;
            this.worktreeDraftRecoveries.delete(oldest.value);
          }
        }
        this.draftMode = false; this.threadId = id; this.activeDraftId = '';
        this.pendingScrollBottomKey = localId + ':' + id;
        if (this.prompt === submitted) this.prompt = '';
        else this.textDrafts.set(this.draftKey(), this.prompt);
        this.draftContext = []; this.attachments = [];
        this.contextDrafts.delete(key);
        if (!preserveWorktreeDraft) {
          try { await this.deleteDraft(draftId); }
          catch (error) { this.status = '会话已创建，但草稿清理失败：' + (error as Error).message; }
        }
        await owner.watch(id);
      } else {
        if (this.threadId && owner.thread && owner.thread.threadId !== this.threadId) {
          throw new Error('会话仍在同步中，请稍候再发送');
        }
        const runs = owner.thread ? owner.thread.runs : [];
        const items = owner.thread ? owner.thread.items : [];
        const running = runs.some((run: Record<string, Object>) => ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
        const stopPending = runStopRequested(runs, items, owner.unconfirmedStopRunId());
        await owner.send(
          submitted,
          followUpDelivery(this.sendMode || 'auto', running, workspacePrefs.followUpBehavior, stopPending),
          submittedContext
        );
        if (owner === client) {
          this.pendingScrollBottomKey = localId + ':' + this.threadId;
          if (this.prompt === submitted) {
            this.prompt = ''; this.textDrafts.delete(key); this.draftContext = [];
            this.contextDrafts.delete(key);
          }
        }
      }
    } catch (error) {
      if (owner !== client || localId !== this.selectedLocalId) return;
      if (owner.recovery?.pendingId && this.draftMode) {
        this.textDrafts.set(localId + '\nT:' + owner.recovery.threadId, submitted);
        this.contextDrafts.set(localId + '\nT:' + owner.recovery.threadId, submittedContext.slice());
        await this.deleteDraft(draftId);
        this.draftMode = false; this.activeDraftId = ''; owner.draftScope = ''; this.threadId = owner.recovery.threadId;
        this.status = '任务提交结果未知，请同步原会话核对，不会再次创建';
      } else {
        const rawMessage = (error as Error).message;
        const mapped = formatWorktreeLayoutError(rawMessage, owner.config);
        this.status = mapped || rawMessage;
      }
    }
    finally { this.busy = false; this.incomingPairing(); }
  }

  private async stop(): Promise<void> {
    this.busy = true;
    try { await client.stop(); this.status = '停止请求已确认'; }
    catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; this.incomingPairing(); }
  }

  private resetChatForPendingThread(
    threadId: string,
    projectId: string,
    label: string,
    projectLabel: string,
    providerInstanceId: string,
    model: string,
    owner: T3Client | undefined
  ): void {
    if (owner && owner !== client) {
      bindClient(owner);
    }
    this.draftMode = false;
    if (owner) owner.draftScope = '';
    if (this.picker && typeof this.picker.canRetry === 'function') {
      this.canRetryAttachment = this.picker.canRetry();
    }
    const targetKey = this.selectedLocalId + ':' + threadId;
    if (targetKey !== this.renderedThreadKey) {
      if (typeof this.resetChatSearch === 'function') this.resetChatSearch();
      this.messages = [];
      if (this.source && typeof this.source.update === 'function') this.source.update([]);
      this.actions = [];
      this.feedbackItems = [];
      this.mcpSignInNotices = [];
      this.mcpAppEntries = [];
      this.queued = [];
      this.tools = [];
      this.linkItems = [];
      this.extraPlans = [];
      this.extraSubagents = [];
      this.extraBackground = [];
      this.extraGuest = undefined;
      this.extraUsage = undefined;
      this.workMap = emptyWorkMap();
      this.messageFooterMap = {};
      this.forkingMessageId = '';
      this.renderedThreadKey = '';
      this.hasMoreHistory = false;
      this.activeModelInstanceId = providerInstanceId;
      this.activeModelDriver = '';
      this.activeModelSlug = model;
      this.activeModelLabel = '';
      this.activeModelSummary = '';
      this.turnSubagents = [];
      this.pendingBackgroundItems = [];
      this.floatingCapsule = emptyFloatingCapsule();
      this.liveThinking = emptyLiveThinkingRow();
      this.expandedWorkGroups = {};
      this.expandedUserMessages = {};
      this.lastWorkThreadKey = targetKey;
      this.canOperateChat = false;
      this.canOpenDiff = false;
      this.threadTerminalEnabled = false;
      this.worktreeSetup = undefined;
    }
    if (this.fullscreenMcpApp && threadId !== this.threadId) {
      this.fullscreenMcpApp = undefined;
      if (this.panel === 'mcp-app') this.panelOpen = false;
    }
    if (projectId) this.projectId = projectId;
    this.threadId = threadId;
    this.cachedChatTitle = label;
    this.cachedChatProject = projectLabel;
    this.chatAwayFromBottom = false;
    this.threadRunning = false;
    this.pendingScrollBottomKey = targetKey;
    this.pendingScrollRestore = undefined;
    this.lastAutoWatchKey = '';
    const nextKey = typeof this.draftKey === 'function' ? this.draftKey() : '';
    if (this.textDrafts && nextKey) this.prompt = this.textDrafts.get(nextKey) || '';
    if (this.contextDrafts && nextKey) this.draftContext = (this.contextDrafts.get(nextKey) || []).slice();
    this.page = 'chat';
    this.showTools = false;
    this.panelOpen = false;
    this.keyboardFocusZone = 'chat';
    this.keyboardNavHighlight = false;
    this.listFocusedThreadKey = targetKey;
    if (owner && typeof this.resolveActiveModel === 'function') this.resolveActiveModel(owner);
    if (typeof this.ensureBrowserPreviewWatch === 'function') this.ensureBrowserPreviewWatch();
    if (typeof this.refreshFloatingCapsule === 'function') this.refreshFloatingCapsule();
  }

  private worktreeRecoveryDraftFor(localId: string, threadId: string): ComposerDraft | undefined {
    if (!localId || !threadId || !Array.isArray(this.draftRecords)) return undefined;
    return this.draftRecords.find((item: ComposerDraft) =>
      item.localId === localId && item.worktreeRecoveryThreadId === threadId);
  }

  private hasRestorableFailedWorktreeDraft(): boolean {
    if (this.draftMode || !this.threadId) return false;
    if (!this.worktreeRecoveryDraftFor(this.selectedLocalId, this.threadId)) return false;
    if (client.threadWorktreePath()) return false;
    if (this.worktreeSetup && client.worktreeSetupThreadId === this.threadId) {
      return this.worktreeSetup.phase === 'failed';
    }
    const runs = client.thread?.threadId === this.threadId ? client.thread.runs : [];
    return runs.some((run: Record<string, Object>) =>
      ['failed', 'cancelled', 'interrupted'].includes(String(run.status)));
  }

  private clearPersistedWorktreeRecovery(localId: string, threadId: string): void {
    const key = localId + ':' + threadId;
    if (this.worktreeDraftRecoveries) this.worktreeDraftRecoveries.delete(key);
    if (!Array.isArray(this.draftRecords)) return;
    const match = this.draftRecords.find((item: ComposerDraft) =>
      item.localId === localId && item.worktreeRecoveryThreadId === threadId);
    if (!match) return;
    const kept = this.draftRecords.filter((item: ComposerDraft) => item.draftId !== match.draftId);
    this.draftRecords = kept;
    if (draftStore) void draftStore.save(kept).catch(() => {});
  }

  private async restoreWorktreeDraft(switchToRoot: boolean = false): Promise<void> {
    if (this.busy || this.unknown) return;
    const key = this.selectedLocalId + ':' + this.threadId;
    const persisted = this.worktreeRecoveryDraftFor(this.selectedLocalId, this.threadId);
    if (persisted) {
      const restoredWorkspace: DraftWorkspace = switchToRoot
        ? emptyWorkspace()
        : {
          mode: persisted.workspace.mode,
          branch: persisted.workspace.branch,
          worktreePath: persisted.workspace.worktreePath,
          startFromOrigin: persisted.workspace.startFromOrigin,
          repositories: persisted.workspace.repositories ? persisted.workspace.repositories.slice() : undefined
        };
      const updated: ComposerDraft = {
        version: 1,
        draftId: persisted.draftId,
        localId: persisted.localId,
        environmentId: persisted.environmentId,
        projectId: persisted.projectId,
        text: persisted.text,
        modelSelection: persisted.modelSelection,
        runtimeMode: persisted.runtimeMode,
        interactionMode: persisted.interactionMode,
        workspace: restoredWorkspace,
        attachments: persisted.attachments.slice(),
        context: persisted.context.slice(),
        updatedAt: Date.now()
      };
      if (persisted.modelCustomized === true) updated.modelCustomized = true;
      const nextRecords = [updated].concat(
        this.draftRecords.filter((item: ComposerDraft) => item.draftId !== persisted.draftId)
      );
      this.draftRecords = nextRecords;
      try {
        if (draftStore) await draftStore.save(nextRecords);
      } catch (error) {
        this.status = '草稿恢复保存失败：' + (error as Error).message;
        return;
      }
      if (this.worktreeDraftRecoveries) this.worktreeDraftRecoveries.delete(key);
      await this.beginDraft(updated.projectId, updated.draftId);
      if (!this.draftMode || this.projectId !== updated.projectId) return;
      this.status = switchToRoot
        ? '已恢复原草稿与附件并切换为当前工作区，确认后可重新发送'
        : '已恢复原草稿、附件与工作区选择，修改后可重新发送';
      return;
    }
    if (!this.worktreeDraftRecoveries) return;
    const snap = this.worktreeDraftRecoveries.get(key);
    if (!snap) return;
    await this.beginDraft(snap.projectId);
    if (!this.draftMode || this.projectId !== snap.projectId) return;
    this.prompt = snap.prompt;
    this.draftContext = snap.context.slice();
    this.taskSettings = snap.settings;
    if (snap.settings.modelSelection) {
      this.activeModelInstanceId = snap.settings.modelSelection.instanceId;
      this.activeModelSlug = snap.settings.modelSelection.model;
    }
    this.draftWorkspace = switchToRoot
      ? emptyWorkspace()
      : {
        mode: snap.workspace.mode,
        branch: snap.workspace.branch,
        worktreePath: snap.workspace.worktreePath,
        startFromOrigin: snap.workspace.startFromOrigin,
        repositories: snap.workspace.repositories ? snap.workspace.repositories.slice() : undefined
      };
    try {
      await this.persistDraft();
    } catch (error) {
      this.status = '已恢复原草稿，但本地保存失败：' + (error as Error).message;
      return;
    }
    this.worktreeDraftRecoveries.delete(key);
    this.status = switchToRoot
      ? '已恢复原草稿并切换为当前工作区，确认后可重新发送'
      : '已恢复原草稿与工作区选择，修改后可重新发送';
  }

  private async forget(localId: string): Promise<void> {
    await this.registry().remove(localId);
    this.pickers.get(localId)?.clear(); this.pickers.delete(localId);
    if (localId === this.selectedLocalId) this.canRetryAttachment = false;
    const prefix = localId + '\n';
    this.textDrafts.forEach((value: string, key: string) => { if (key.startsWith(prefix)) this.textDrafts.delete(key); });
    this.settingsDrafts.forEach((value: TaskSettings, key: string) => { if (key.startsWith(prefix)) this.settingsDrafts.delete(key); });
    this.contextDrafts.forEach((value: ComposerContextRecord[], key: string) => { if (key.startsWith(prefix)) this.contextDrafts.delete(key); });
    const recoveryPrefix = localId + ':';
    this.worktreeDraftRecoveries.forEach((_value: WorktreeDraftRecovery, key: string) => {
      if (key.startsWith(recoveryPrefix)) this.worktreeDraftRecoveries.delete(key);
    });
    const kept = this.draftRecords.filter((item: ComposerDraft) => item.localId !== localId);
    this.draftRecords = kept;
    if (draftStore) await draftStore.save(kept);
  }

  private async attach(mode: 'file' | 'photo' | 'retry'): Promise<void> {
    if (!this.ready || this.busy || this.unknown) return;
    this.busy = true;
    this.uploadingAttachment = true;
    this.attachmentUploadCancelled = false;
    try {
      const uploaded = mode === 'retry' ? await this.picker.retry() :
        mode === 'photo' ? await this.picker.choosePhotos() : await this.picker.choose();
      this.refreshAttachments();
      if (uploaded) {
        this.scheduleDraftSave();
        this.status = '附件已上传，发送指令时附带';
      }
    } catch (error) {
      this.refreshAttachments();
      if (this.attachmentUploadCancelled) this.status = '附件上传已取消';
      else this.status = (error as Error).message || '附件选择失败，请重试';
    }
    finally {
      this.uploadingAttachment = false;
      this.busy = false;
      this.canRetryAttachment = this.picker.canRetry();
      this.incomingPairing();
    }
  }

  private cancelAttachmentUpload(): void {
    this.attachmentUploadCancelled = true;
    this.picker.cancel();
    this.canRetryAttachment = false;
    this.status = '附件上传已取消';
  }

  private clearAttachments(): void {
    if (this.busy || this.unknown) return;
    client.attachments = [];
    client.attachment = undefined;
    this.picker.clear();
    this.refreshAttachments();
    this.scheduleDraftSave();
  }

  private currentThreadStopPending(): boolean {
    if (this.draftMode || !client.thread) return false;
    return runStopRequested(client.thread.runs, client.thread.items, client.unconfirmedStopRunId());
  }

  private composerSendModeMenu(): MenuElement[] {
    const stopPending = this.currentThreadStopPending();
    const items: MenuElement[] = [
      { value: this.sendMode === 'auto' ? '✓ 自动发送' : '自动发送', action: () => { this.sendMode = 'auto'; } },
      { value: this.sendMode === 'queue' ? '✓ 排队发送' : '排队发送', action: () => { this.sendMode = 'queue'; } }
    ];
    if (!stopPending) {
      items.push({ value: this.sendMode === 'steer' ? '✓ 引导运行' : '引导运行', action: () => { this.sendMode = 'steer'; } });
    }
    return items;
  }

  private composerAttachmentMenu(uploading: boolean, canRetry: boolean, hasAttachments: boolean,
    draftMode: boolean = false, sendMode: string = 'auto', queuedCount: number = 0,
    threadRunning: boolean = false): MenuElement[] {
    if (uploading) {
      return [
        { value: '取消上传', action: () => { this.cancelAttachmentUpload(); } },
        { value: '粘贴结构化上下文', action: () => { this.openPanel('paste-context'); } }
      ];
    }
    const items: MenuElement[] = [
      { value: '从图库选择', action: () => { void this.attach('photo'); } },
      { value: '选择文件', action: () => { void this.attach('file'); } }
    ];
    if (canRetry) {
      items.push({ value: '重试上传', action: () => { void this.attach('retry'); } });
    }
    items.push({ value: '文件与提及 @', action: () => { this.openComposerCommand('mention'); } });
    items.push({ value: '命令 /', action: () => { this.openComposerCommand('commands'); } });
    items.push({ value: '技能', action: () => { this.openComposerCommand('skill'); } });
    items.push({ value: '语音输入', action: () => { void this.startInlineVoiceInput(); } });
    items.push({ value: '粘贴结构化上下文', action: () => { this.openPanel('paste-context'); } });
    if (!draftMode && this.ready && client.canStorePastedSecrets()) {
      items.push({ value: '安全粘贴密钥', action: () => {
        this.openSecretPasteSheet('');
      } });
    }
    if (!draftMode && this.ready && this.threadId) {
      items.push({ value: '会话工具与 MCP', action: () => {
        this.settingsSection = 'tools';
        this.page = 'settings';
      } });
    }
    if (!draftMode) {
      items.push({ value: queuedCount > 0 ? '队列 (' + queuedCount + ')' : '队列', action: () => { this.openPanel('queue'); } });
      if (sendMode !== 'auto') {
        items.push({ value: '恢复自动发送', action: () => { this.sendMode = 'auto'; } });
      } else if (threadRunning) {
        items.push({ value: '排队发送', action: () => { this.sendMode = 'queue'; } });
        if (!this.threadStopPending) {
          items.push({ value: '引导运行', action: () => { this.sendMode = 'steer'; } });
        }
      }
    }
    if (hasAttachments) {
      items.push({ value: '清空附件', action: () => { this.clearAttachments(); } });
    }
    return items;
  }

  private async acknowledge(): Promise<void> {
    try { await client.acknowledgeUnknown(); }
    catch (error) { this.status = (error as Error).message; }
  }

  private async copy(value: string): Promise<boolean> {
    try {
      await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, value));
      return true;
    } catch (_) {
      this.status = '复制失败';
      return false;
    }
  }
  private async openExternalUrl(url: string): Promise<void> {
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(url)) { this.status = '不支持打开此链接'; return; }
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await context.startAbility({ action: 'ohos.want.action.viewData', uri: url });
    } catch (error) { this.status = '无法打开链接：' + (error as Error).message; }
  }
  private captureCurrentChatPosition(): SideThreadReturnPoint | undefined {
    if (this.page !== 'chat' || this.draftMode || !this.selectedLocalId || !this.threadId) return undefined;
    let scrollY = 0;
    try {
      const offset = this.scroller.currentOffset();
      if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset) && offset.yOffset > 0) {
        scrollY = offset.yOffset;
      }
    } catch (_) {}
    return {
      localId: this.selectedLocalId,
      threadId: this.threadId,
      scrollY,
      scrollIndex: this.chatScrollIndex > 0 ? this.chatScrollIndex : 0
    };
  }
  private async returnToParentThread(): Promise<boolean> {
    const popped = popSideThreadReturn(this.sideThreadReturnStack);
    if (!popped.point) return false;
    const openEpoch = (this.threadOpenEpoch || 0) + 1;
    this.threadOpenEpoch = openEpoch;
    this.sideThreadReturnStack = popped.rest;
    const point = popped.point;
    this.panelOpen = false;
    this.linkedThreadTarget = undefined;
    this.sideThreadTarget = undefined;
    this.pendingScrollRestore = point;
    this.page = 'chat';
    if (point.localId !== this.selectedLocalId) {
      this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
      this.pendingEnvSelectLocalId = point.localId;
      this.pendingEnvSelectThreadId = point.threadId;
      try {
        await this.registry().select(point.localId);
        if (this.threadOpenEpoch !== openEpoch) return false;
        this.bindEnvironment();
      } finally {
        this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
        if (this.preservePageDuringEnvSelectDepth === 0) {
          this.pendingEnvSelectLocalId = '';
          this.pendingEnvSelectThreadId = '';
        }
      }
      this.page = 'chat';
    }
    if (this.threadOpenEpoch !== openEpoch) return false;
    if (this.threadId === point.threadId && client.thread && client.thread.threadId === point.threadId && this.messages.length > 0) {
      const restore = this.pendingScrollRestore;
      this.pendingScrollRestore = undefined;
      if (restore && this.needsChatScrollFallback(restore)) {
        const applySameThreadRestore = (): void => {
          if (!this.alive || this.page !== 'chat' || this.threadId !== restore.threadId) return;
          if (!this.needsChatScrollFallback(restore)) return;
          if (restore.scrollY > 0) this.scroller.scrollTo({ xOffset: 0, yOffset: restore.scrollY });
          else if (restore.scrollIndex > 0) this.scroller.scrollToIndex(restore.scrollIndex);
        };
        setTimeout(applySameThreadRestore, 60);
        setTimeout(applySameThreadRestore, 220);
      }
      return true;
    }
    await this.watch(point.threadId, true);
    return true;
  }
  private returnToWorkflowFromChat(): boolean {
    const target = this.workflowThreadReturnTarget;
    if (!target) return false;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.sideThreadReturnStack = [];
    this.pendingScrollRestore = undefined;
    this.panelOpen = false;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.workflowRunLocalId = target.localId;
    this.workflowRunEnvironmentId = target.environmentId;
    this.workflowRunId = target.runId;
    this.workflowRunHistory = target.history ? target.history.slice() : [];
    this.workflowReturnPage = target.returnPage || 'workflows';
    this.page = 'workflow-run';
    return true;
  }
  private returnToIssueFromChat(): boolean {
    const target = this.issueThreadReturnTarget;
    if (!target) return false;
    this.issueThreadReturnTarget = undefined;
    this.sideThreadReturnStack = [];
    this.pendingScrollRestore = undefined;
    this.panelOpen = false;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.workflowReturnPage = 'workflows';
    this.page = target.returnPage;
    return true;
  }
  private async leaveChatOrReturnParent(): Promise<void> {
    if (this.sideThreadReturnStack.length > 0) {
      const returned = await this.returnToParentThread();
      if (returned) return;
    }
    if (this.returnToWorkflowFromChat()) return;
    if (this.returnToIssueFromChat()) return;
    this.sideThreadReturnStack = [];
    this.pendingScrollRestore = undefined;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
    this.watchEpoch = (this.watchEpoch || 0) + 1;
    this.workflowReturnPage = 'workflows';
    this.keyboardNavHighlight = false;
    this.page = 'sessions';
    this.restoreThreadListScrollIfReset();
  }
  private async leaveLinkedThreadPage(): Promise<void> {
    this.linkedThreadTarget = undefined;
    this.linkedConnectNotice = '';
    this.linkedConnectError = false;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    if (this.sideThreadReturnStack.length > 0) {
      const returned = await this.returnToParentThread();
      if (returned) return;
    }
    const returnPage = this.linkedThreadReturnPage || 'chat';
    this.linkedThreadReturnPage = 'chat';
    this.page = returnPage;
  }
  private async openSideThread(
    requestedKind: SideThreadKind,
    threadId: string,
    remoteEnvironmentId: string,
    remoteLabel: string = '',
    intent: SideThreadOpenIntent = 'primary'
  ): Promise<void> {
    if (this.busy) return;
    const tid = threadId.trim();
    const envId = remoteEnvironmentId.trim();
    if (!tid) return;
    const currentEntry = this.environmentEntries.find((candidate: EnvironmentEntry) =>
      !candidate.deleting && candidate.localId === this.selectedLocalId);
    const viaEnvId = currentEntry?.environmentId || client.currentEnvironmentId();
    const targetMode = resolveSideThreadOpenTarget(
      parseSideThreadOpenTarget(workspacePrefs.sideThreadOpenTarget),
      intent,
      true
    );

    const openConnectedInTarget = async (entry: EnvironmentEntry | undefined, targetThreadId: string): Promise<void> => {
      const targetLocalId = entry ? entry.localId : this.selectedLocalId;
      const targetEnvId = entry ? entry.environmentId : viaEnvId;
      const targetEnvLabel = entry ? entry.label : (currentEntry?.label || this.server || '当前环境');
      const matched = this.scopedThreads.find((t: ScopedThread) => t.localId === targetLocalId && t.id === targetThreadId);
      const inferredKind = sideThreadKindOf(matched);
      const effectiveKind: 'side-chat' | 'subagent' | 'provider-subagent' =
        inferredKind || (requestedKind === 'side-chat' ? 'side-chat' : requestedKind === 'provider-subagent' ? 'provider-subagent' : 'subagent');
      if (targetMode === 'panel') {
        this.sideThreadTarget = {
          kind: effectiveKind,
          localId: targetLocalId,
          environmentId: targetEnvId,
          environmentLabel: targetEnvLabel,
          threadId: targetThreadId,
          title: matched?.label || ''
        };
        this.panel = 'side-thread';
        this.panelOpen = true;
        return;
      }
      const parentPos = this.captureCurrentChatPosition();
      if (parentPos && (parentPos.localId !== targetLocalId || parentPos.threadId !== targetThreadId)) {
        this.sideThreadReturnStack = pushSideThreadReturn(this.sideThreadReturnStack, parentPos);
      }
      const openEpoch = (this.threadOpenEpoch || 0) + 1;
      this.threadOpenEpoch = openEpoch;
      this.sideThreadTarget = undefined;
      this.panelOpen = false;
      this.page = 'chat';
      if (targetLocalId !== this.selectedLocalId) {
        this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
        this.pendingEnvSelectLocalId = targetLocalId;
        this.pendingEnvSelectThreadId = targetThreadId;
        try {
          await this.registry().select(targetLocalId);
          if (this.threadOpenEpoch !== openEpoch) return;
          this.bindEnvironment();
        } finally {
          this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
          if (this.preservePageDuringEnvSelectDepth === 0) {
            this.pendingEnvSelectLocalId = '';
            this.pendingEnvSelectThreadId = '';
          }
        }
        this.page = 'chat';
      }
      if (this.threadOpenEpoch !== openEpoch) return;
      await this.watch(targetThreadId, false, () => this.threadOpenEpoch === openEpoch);
    };

    if (!envId || envId === viaEnvId) {
      await openConnectedInTarget(currentEntry, tid);
      return;
    }
    const ownEntry = this.environmentEntries.find((candidate: EnvironmentEntry) =>
      !candidate.deleting && candidate.enabled && candidate.environmentId === envId);
    const ownClient = ownEntry ? this.registry().clients.get(ownEntry.localId) : undefined;
    const ownConnected = ownEntry !== undefined && (ownClient === undefined || ownClient.ready || !client.linkedEnvironmentsEnabled());
    let resolution = resolveLinkedThreadOpen({
      ownConnected,
      targetEnvironmentId: envId,
      viaEnvironmentId: viaEnvId,
      linkedEnvironmentsEnabled: client.ready && client.linkedEnvironmentsEnabled()
    });
    if (resolution === 'unavailable' && client.ready) {
      try {
        await client.refreshPeerLinkNamesLacking([envId]);
      } catch (_) {}
      resolution = resolveLinkedThreadOpen({
        ownConnected,
        targetEnvironmentId: envId,
        viaEnvironmentId: viaEnvId,
        linkedEnvironmentsEnabled: client.ready && client.linkedEnvironmentsEnabled()
      });
    }
    if (resolution === 'direct' && ownEntry) {
      await openConnectedInTarget(ownEntry, tid);
      return;
    }
    if (resolution === 'linked') {
      let label = remoteLabel.trim() || client.peerLinkLabel(envId);
      if (!client.peerLinkLabel(envId)) {
        try {
          const names = await client.refreshPeerLinkNamesLacking([envId]);
          const matched = names.find((item) => item.environmentId === envId);
          if (matched && matched.label) label = matched.label;
        } catch (_) {}
      }
      this.linkedThreadTarget = {
        viaLocalId: this.selectedLocalId,
        viaEnvironmentId: viaEnvId,
        viaLabel: currentEntry?.label || this.server || '当前环境',
        environmentId: envId,
        threadId: tid,
        label: label || envId
      };
      this.linkedConnecting = false;
      this.linkedConnectNotice = '';
      this.linkedConnectError = false;
      this.linkedThreadReturnPage = 'chat';
      if (targetMode === 'main') {
        const parentPos = this.captureCurrentChatPosition();
        if (parentPos) {
          this.sideThreadReturnStack = pushSideThreadReturn(this.sideThreadReturnStack, parentPos);
        }
        this.panelOpen = false;
        this.page = 'linked-thread';
      } else {
        this.panel = 'linked-thread';
        this.panelOpen = true;
      }
      return;
    }
    this.status = '目标会话所在环境未连接，且当前环境未开启链接环境';
  }
  private async openRemoteOrLocalThread(threadId: string, remoteEnvironmentId: string, remoteLabel: string = ''): Promise<void> {
    await this.openSideThread('subagent', threadId, remoteEnvironmentId, remoteLabel);
  }
  private async connectLinkedThreadEnvironment(target: LinkedThreadTarget): Promise<void> {
    if (this.linkedConnecting || this.busy) return;
    const existing = this.environmentEntries.find((candidate: EnvironmentEntry) =>
      !candidate.deleting && candidate.enabled && candidate.environmentId === target.environmentId);
    const viaOwner = this.registry().clients.get(target.viaLocalId) || client;
    this.linkedConnecting = true;
    this.linkedConnectError = false;
    this.linkedConnectNotice = '正在获取「' + (target.label || target.environmentId) + '」的连接信息…';
    try {
      const outcome = await prepareLinkedEnvironmentConnection({
        environmentId: target.environmentId,
        label: target.label || target.environmentId,
        alreadyConnectedLocalId: existing ? existing.localId : '',
        requestPairing: () => viaOwner.requestPeerClientPairing(target.environmentId),
        reaches: async (url: string): Promise<boolean> => {
          const probe = await viaOwner.probeRoute(url, target.environmentId, 3000);
          return probe.ok;
        }
      });
      if (outcome.type === 'already_connected') {
        const openEpoch = (this.threadOpenEpoch || 0) + 1;
        this.threadOpenEpoch = openEpoch;
        this.linkedConnectNotice = '';
        this.linkedConnectError = false;
        this.linkedThreadTarget = undefined;
        this.linkedConnectTarget = undefined;
        this.panelOpen = false;
        this.page = 'chat';
        if (outcome.localId !== this.selectedLocalId) {
          this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
          this.pendingEnvSelectLocalId = outcome.localId;
          this.pendingEnvSelectThreadId = target.threadId;
          try {
            await this.registry().select(outcome.localId);
            if (this.threadOpenEpoch !== openEpoch) return;
            this.bindEnvironment();
          } finally {
            this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
            if (this.preservePageDuringEnvSelectDepth === 0) {
              this.pendingEnvSelectLocalId = '';
              this.pendingEnvSelectThreadId = '';
            }
          }
        }
        if (this.threadOpenEpoch !== openEpoch) return;
        await this.watch(target.threadId, false, () => this.threadOpenEpoch === openEpoch);
        return;
      }
      if (outcome.type === 'unreachable') {
        this.linkedConnectError = true;
        this.linkedConnectNotice = '当前设备无法直接访问「' + outcome.label + '」，请加入同一局域网或 Tailscale 后重试；你仍可继续只读查看。';
        return;
      }
      if (outcome.prefill) {
        this.linkedConnectNotice = '';
        this.linkedConnectError = false;
        this.routeFor = '';
        const prefillOrigin = pairingOriginOf(outcome.prefill.host);
        this.address = prefillOrigin || outcome.prefill.host;
        this.credential = outcome.prefill.credential;
        this.credentialBoundOrigin = outcome.prefill.credential ? prefillOrigin : '';
        this.pairingLinkInput = '';
        this.pairingError = false;
        this.pairingStatus = outcome.prefill.credential
          ? '已获取「' + outcome.prefill.label + '」的一次性配对材料，请确认目标地址后点击确认连接'
          : linkedManualReasonMessage(outcome.prefill.label, outcome.prefill.manualReason);
        this.linkedConnectTarget = target;
        this.panel = 'connection-new';
        this.panelOpen = true;
      }
    } catch (error) {
      this.linkedConnectError = true;
      this.linkedConnectNotice = '连接准备失败：' + (error as Error).message;
    } finally {
      this.linkedConnecting = false;
    }
  }
  private async openParsedThreadLink(parsed: ParsedThreadLink): Promise<void> {
    if (this.busy) return;
    const candidates = threadLinkCandidates(parsed.threadId, parsed.decodedThreadId);
    const pickThreadId = (pool: ThreadView[]): string => {
      for (const id of candidates) {
        if (pool.some((t: ThreadView) => t.id === id)) return id;
      }
      return parsed.threadId || parsed.decodedThreadId;
    };
    if (parsed.environmentId) {
      const ownEntry = this.environmentEntries.find((candidate: EnvironmentEntry) =>
        !candidate.deleting && candidate.enabled && candidate.environmentId === parsed.environmentId);
      if (ownEntry) {
        const pool = this.scopedThreads.filter((t: ScopedThread) => t.localId === ownEntry.localId);
        const ownerConn = this.optionalRegistry()?.clients.get(ownEntry.localId);
        const archivedPool = ownerConn && ownerConn.shell ? ownerConn.shell.archived : [];
        let matched = '';
        for (const id of candidates) {
          if (pool.some((t: ThreadView) => t.id === id) || archivedPool.some((t: ThreadView) => t.id === id)) {
            matched = id;
            break;
          }
        }
        await this.openSideThread('linked', matched || (parsed.threadId || parsed.decodedThreadId), parsed.environmentId, ownEntry.label);
        return;
      }
      await this.openSideThread('linked', parsed.threadId || parsed.decodedThreadId, parsed.environmentId, '');
      return;
    }
    for (const id of candidates) {
      if (this.threads.some((t: ThreadView) => t.id === id)) {
        await this.openSideThread('linked', id, '', '');
        return;
      }
    }
    const crossMatches = this.scopedThreads.filter((t: ScopedThread) =>
      candidates.includes(t.id));
    if (crossMatches.length === 1) {
      const match = crossMatches[0];
      await this.openSideThread('linked', match.id, match.environmentId, match.environmentLabel);
      return;
    }
    await this.openSideThread('linked', parsed.threadId || parsed.decodedThreadId, '', '');
  }
  private async openThreadLink(target: ThreadLinkTarget): Promise<void> {
    await this.openParsedThreadLink({
      environmentId: target.environmentId,
      threadId: target.threadId,
      decodedThreadId: target.decodedThreadId
    });
  }
  private findContextRecordById(contextId: string): Record<string, Object> | undefined {
    const records = client.thread?.messageRecords || [];
    for (let i = records.length - 1; i >= 0; i -= 1) {
      const msgCtx = optionalRecord(records[i].context);
      if (!msgCtx || !Array.isArray(msgCtx.records)) continue;
      for (const entry of msgCtx.records as Object[]) {
        const row = optionalRecord(entry);
        if (row && row.contextId === contextId) return row;
      }
    }
    for (const draftItem of this.draftContext) {
      if (draftItem.contextId === contextId) {
        const merged: Record<string, Object> = {};
        merged['version'] = 1;
        merged['kind'] = draftItem.kind;
        merged['contextId'] = draftItem.contextId;
        merged['label'] = draftItem.label;
        for (const key of Object.keys(draftItem.payload)) merged[key] = draftItem.payload[key];
        return merged;
      }
    }
    return undefined;
  }

  private async openLink(url: string, baseCwd?: string): Promise<void> {
    const contextRef = parseComposerContextHref(url);
    if (contextRef) {
      const row = this.findContextRecordById(contextRef.contextId);
      if (contextRef.kind === 'thread' && row && typeof row.threadId === 'string' && row.threadId.trim()) {
        const envId = typeof row.environmentId === 'string' ? row.environmentId.trim() : '';
        await this.openSideThread('linked', row.threadId.trim(), envId, '');
        return;
      }
      if (contextRef.kind === 'mention' && row && typeof row.path === 'string' && row.path.length > 0) {
        await this.openMentionFilePath(row.path);
        return;
      }
      if (contextRef.kind === 'environment' && row && typeof row.label === 'string' && row.label.trim()) {
        this.status = '已提及环境：' + row.label.trim();
        return;
      }
      this.status = '上下文记录不可用';
      return;
    }
    const classified = classifyMarkdownLink(url);
    if (classified.kind === 'external' || classified.kind === 'mailto') {
      await this.openExternalUrl(classified.href);
      return;
    }
    if (classified.kind === 'thread' && classified.thread) {
      try {
        await this.openThreadLink(classified.thread);
      } catch (error) {
        this.status = '无法打开会话链接：' + (error as Error).message;
      }
      return;
    }
    if (classified.kind === 'file' && classified.file) {
      const threadCwd = this.currentWorkspace();
      const effectiveCwd = (baseCwd !== undefined && baseCwd.trim().length > 0) ? baseCwd : threadCwd;
      const keepOverride = effectiveCwd !== threadCwd ? effectiveCwd : '';
      const resolved = resolveFileLinkForWorkspace(effectiveCwd, classified.file);
      if (!resolved) {
        this.status = '缺少工作目录，无法解析相对路径';
        return;
      }
      let metaKind = '';
      if (client.ready && resolved.absolutePath) {
        metaKind = await client.fileMetadataKind(resolved.absolutePath);
      }
      if (this.page === 'chat' && !this.draftMode && this.threadId) {
        this.pendingScrollRestore = this.captureCurrentChatPosition();
      }
      this.panelOpen = false;
      if (metaKind === 'directory' || resolved.isDirectoryHint) {
        this.filesInitialPath = '';
        this.filesInitialLine = 0;
        this.filesDirectFileOnly = false;
        if (resolved.isOutsideWorkspace) {
          this.filesOverrideCwd = resolved.absolutePath;
          this.filesInitialDir = '';
        } else {
          this.filesOverrideCwd = keepOverride;
          this.filesInitialDir = resolved.path;
        }
        this.filesOpenNonce++;
        this.page = 'files';
        return;
      }
      this.filesOverrideCwd = resolved.isOutsideWorkspace ? '' : keepOverride;
      this.filesInitialDir = '';
      this.filesInitialPath = resolved.path;
      this.filesInitialLine = resolved.line;
      this.filesDirectFileOnly = true;
      this.filesOpenNonce++;
      this.page = 'files';
      return;
    }
    this.status = '暂不支持打开此链接';
  }
  private async openMentionFilePath(rawPath: string): Promise<void> {
    if (!rawPath || /[\x00-\x1f]/.test(rawPath)) {
      this.status = '上下文文件路径无效';
      return;
    }
    const cwd = this.currentWorkspace();
    const resolved = resolveFileLinkForWorkspace(cwd, {
      path: rawPath,
      line: 0,
      column: 0,
      isAbsolute: rawPath.startsWith('/') || /^[A-Za-z]:[\\/]/.test(rawPath),
      isHomeRelative: rawPath.startsWith('~/') || rawPath.startsWith('~\\'),
      isDirectoryHint: rawPath.endsWith('/') || rawPath.endsWith('\\')
    });
    const targetPath = resolved ? (resolved.isOutsideWorkspace ? resolved.absolutePath : resolved.path) : rawPath;
    const absPath = resolved ? resolved.absolutePath : (rawPath.startsWith('/') ? rawPath : (cwd ? cwd.replace(/[\\/]+$/, '') + '/' + rawPath : rawPath));
    let metaKind = '';
    if (client.ready && absPath) {
      metaKind = await client.fileMetadataKind(absPath);
    }
    if (this.page === 'chat' && !this.draftMode && this.threadId) {
      this.pendingScrollRestore = this.captureCurrentChatPosition();
    }
    this.panelOpen = false;
    if (metaKind === 'directory' || (resolved && resolved.isDirectoryHint)) {
      this.filesInitialPath = '';
      this.filesInitialLine = 0;
      this.filesDirectFileOnly = false;
      if (resolved && resolved.isOutsideWorkspace) {
        this.filesOverrideCwd = resolved.absolutePath;
        this.filesInitialDir = '';
      } else {
        this.filesOverrideCwd = '';
        this.filesInitialDir = targetPath;
      }
      this.filesOpenNonce++;
      this.page = 'files';
      return;
    }
    this.filesOverrideCwd = '';
    this.filesInitialDir = '';
    this.filesInitialPath = targetPath;
    this.filesInitialLine = 0;
    this.filesDirectFileOnly = true;
    this.filesOpenNonce++;
    this.page = 'files';
  }
  private needsChatScrollFallback(restore: SideThreadReturnPoint): boolean {
    if (restore.scrollY <= 0 && restore.scrollIndex <= 0) return false;
    let currentY = 0;
    let atEnd = false;
    try {
      const offset = this.scroller.currentOffset();
      if (offset && typeof offset.yOffset === 'number' && Number.isFinite(offset.yOffset)) {
        currentY = offset.yOffset;
      }
      atEnd = this.scroller.isAtEnd();
    } catch (_) {}
    return currentY < 1 && !atEnd;
  }

  private returnToChatWithScrollRestore(): void {
    const restore = this.pendingScrollRestore;
    this.pendingScrollRestore = undefined;
    this.page = 'chat';
    if (restore && restore.localId === this.selectedLocalId && restore.threadId === this.threadId &&
      !this.draftMode && this.messages.length > 0 && this.needsChatScrollFallback(restore)) {
      const apply = (): void => {
        if (!this.alive || this.page !== 'chat' || this.draftMode || this.threadId !== restore.threadId) return;
        if (!this.needsChatScrollFallback(restore)) return;
        if (restore.scrollY > 0) this.scroller.scrollTo({ xOffset: 0, yOffset: restore.scrollY });
        else if (restore.scrollIndex > 0) this.scroller.scrollToIndex(restore.scrollIndex);
      };
      setTimeout(apply, 60);
      setTimeout(apply, 220);
    }
  }
  private openHtmlFullscreen(entry: HtmlRenderEntry, uri: string): void {
    if (this.page === 'chat' && !this.draftMode && this.threadId) {
      this.pendingScrollRestore = this.captureCurrentChatPosition();
    }
    this.htmlViewerEntry = entry;
    this.htmlViewerUri = uri;
    this.htmlViewerError = '';
    this.htmlViewerAttempt = 0;
    this.panelOpen = false;
    this.page = 'html-viewer';
    if (!uri) {
      void this.reloadHtmlFullscreen();
    }
  }
  private async reloadHtmlFullscreen(): Promise<void> {
    const entry = this.htmlViewerEntry;
    if (!entry) return;
    this.htmlViewerError = '';
    try {
      const next = await client.htmlRenderUrl(entry.render.attachmentId, entry.render.title);
      if (this.htmlViewerEntry?.id !== entry.id) return;
      this.htmlViewerUri = next;
      this.htmlViewerAttempt += 1;
    } catch (error) {
      if (this.htmlViewerEntry?.id === entry.id) {
        this.htmlViewerError = (error as Error).message || 'HTML 页面加载失败';
      }
    }
  }
  private async saveHtmlRender(): Promise<void> {
    const entry = this.htmlViewerEntry;
    if (!entry || this.busy) return;
    const fileName = htmlRenderFileName(entry.render.title);
    this.busy = true;
    try {
      const bytes = await client.downloadAttachment(entry.render.attachmentId, fileName, 'text/html');
      const options = new picker.DocumentSaveOptions();
      options.newFileNames = [fileName];
      const target = await new picker.DocumentViewPicker().save(options);
      if (!target.length) { this.status = '已取消保存'; return; }
      const file = fileIo.openSync(target[0], fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      try { fileIo.writeSync(file.fd, bytes); fileIo.fsyncSync(file.fd); } finally { fileIo.closeSync(file); }
      this.status = '已保存：' + fileName;
    } catch (error) {
      this.status = '保存失败：' + (error as Error).message;
    } finally {
      this.busy = false;
    }
  }
  private async shareHtmlRender(): Promise<void> {
    const entry = this.htmlViewerEntry;
    if (!entry || this.busy) return;
    const owner = client; const scope = this.selectedLocalId; const threadId = this.threadId;
    const fileName = htmlRenderFileName(entry.render.title);
    this.busy = true;
    try {
      const bytes = await owner.downloadAttachment(entry.render.attachmentId, fileName, 'text/html');
      if (owner !== client || scope !== this.selectedLocalId || threadId !== this.threadId) throw new Error('分享目标已变化');
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const safeName = fileName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-180) || 'page.html';
      const path = context.cacheDir + '/share-' + Date.now() + '-' + safeName;
      const file = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      try { fileIo.writeSync(file.fd, bytes); fileIo.fsyncSync(file.fd); } finally { fileIo.closeSync(file); }
      registerSharedFile(context.cacheDir, path.substring(context.cacheDir.length + 1), scope);
      const shared = new systemShare.SharedData({ utd: 'general.html',
        uri: fileUri.getUriFromPath(path), title: entry.render.title || fileName });
      await new systemShare.ShareController(shared).show(context, {});
      this.status = '已打开系统分享';
    } catch (error) {
      this.status = '分享失败：' + (error as Error).message;
    } finally {
      this.busy = false;
    }
  }
  private markdownMediaScopeKey(): string {
    return this.selectedLocalId + ':' + this.threadId + ':' + client.generationValue() + ':' + (this.ready ? '1' : '0');
  }
  private attachmentMediaKind(att: ChatAttachment): string {
    const mime = (att.mimeType || '').toLowerCase();
    const name = att.name || '';
    if (mime.startsWith('video/') || /\.(?:mp4|webm|mov|m4v|ogv|mkv|avi|3gp)$/i.test(name)) return 'video';
    if (att.type === 'image' || mime.startsWith('image/') || /\.(?:png|jpe?g|gif|webp|bmp|svg|avif|heic)$/i.test(name)) return 'image';
    return '';
  }
  private resolveAttachmentById(attachmentId: string): ChatAttachment | undefined {
    const draftAtt = this.attachments.find((item: DraftAttachment) => item.id === attachmentId);
    if (draftAtt) {
      return { id: draftAtt.id, type: draftAtt.type, name: draftAtt.name, mimeType: draftAtt.mimeType, sizeBytes: draftAtt.sizeBytes };
    }
    for (const msg of this.messages) {
      if (!msg.attachments) continue;
      const found = msg.attachments.find((item: ChatAttachment) => item.id === attachmentId);
      if (found) return found;
    }
    const threadAtt = this.threadAttachments().find((item: DraftAttachment) => item.id === attachmentId);
    if (threadAtt) {
      return { id: threadAtt.id, type: threadAtt.type, name: threadAtt.name, mimeType: threadAtt.mimeType, sizeBytes: threadAtt.sizeBytes };
    }
    return undefined;
  }
  private async resolveMarkdownMedia(source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> {
    if (source.startsWith('t3-attachment://')) {
      const id = source.slice('t3-attachment://'.length);
      const att = this.resolveAttachmentById(id);
      if (!att) throw new Error('附件已不在当前快照中');
      const url = await client.attachmentUrl(att.id, att.name, att.mimeType || 'application/octet-stream', true);
      return {
        url,
        kind: this.attachmentMediaKind(att) || 'image',
        displayPath: att.name,
        expiresAt: 0,
        width: 0,
        height: 0
      };
    }
    return client.markdownMediaUrl(source, this.currentWorkspace(), refresh);
  }
  private mediaFileExtension(hint: string, url: string, kind: string): string {
    const combined = (hint || '') + ' ' + (url || '');
    const match = /\.(mp4|webm|mov|m4v|ogv|mkv|avi|3gp|png|jpe?g|gif|webp|bmp|svg|avif|heic)(?:[?#\s]|$)/i.exec(combined);
    if (match) return '.' + match[1].toLowerCase();
    return kind === 'video' ? '.mp4' : '.png';
  }
  private async downloadMediaToLocalCache(
    owner: T3Client,
    url: string,
    kind: string,
    displayPath: string,
    source: string = ''
  ): Promise<string> {
    if (source && this.resolveLargeAttachmentForSource(source)) {
      throw new Error('附件超过 50 MiB 内存安全上限，不支持本地缓存预览，请改用“保存到文件”流式下载');
    }
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    const dir = context.cacheDir + '/t3-media-cache';
    try { fileIo.mkdirSync(dir); } catch (_) {}
    let hash = 2166136261;
    for (let i = 0; i < url.length; i += 1) {
      hash ^= url.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    const ext = this.mediaFileExtension(displayPath, url, kind);
    const filePath = dir + '/m-' + hash.toString(16) + '-' + url.length + ext;
    try {
      const stat = fileIo.statSync(filePath);
      if (stat.size > 0) return fileUri.getUriFromPath(filePath);
    } catch (_) {}
    const bytes = await owner.downloadUrlBytes(url, ATTACHMENT_MEMORY_CAP_BYTES);
    const tmpPath = filePath + '.tmp-' + Date.now();
    const file = fileIo.openSync(tmpPath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try {
      fileIo.writeSync(file.fd, bytes);
      fileIo.fsyncSync(file.fd);
    } finally {
      fileIo.closeSync(file);
    }
    try { fileIo.renameSync(tmpPath, filePath); }
    catch (_) {
      try { fileIo.unlinkSync(tmpPath); } catch (_) {}
      const direct = fileIo.openSync(filePath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      try { fileIo.writeSync(direct.fd, bytes); fileIo.fsyncSync(direct.fd); } finally { fileIo.closeSync(direct); }
    }
    try {
      const entries = fileIo.listFileSync(dir);
      if (entries.length > 24) {
        const dated: MediaCacheEntry[] = entries.map((name: string): MediaCacheEntry => {
          const full = dir + '/' + name;
          let mtime = 0;
          try { mtime = fileIo.statSync(full).mtime; } catch (_) {}
          return { full, mtime };
        }).sort((a: MediaCacheEntry, b: MediaCacheEntry): number => a.mtime - b.mtime);
        for (let i = 0; i < dated.length - 24; i += 1) {
          if (dated[i].full !== filePath) {
            try { fileIo.unlinkSync(dated[i].full); } catch (_) {}
          }
        }
      }
    } catch (_) {}
    return fileUri.getUriFromPath(filePath);
  }
  private setAttachmentPreviewUri(attachmentId: string, uri: string): void {
    if (!attachmentId || !uri || this.attachmentPreviewMap[attachmentId] === uri) return;
    const next: Record<string, string> = {};
    for (const key of Object.keys(this.attachmentPreviewMap)) {
      next[key] = this.attachmentPreviewMap[key];
    }
    next[attachmentId] = uri;
    this.attachmentPreviewMap = next;
  }
  private attachmentPreviewCachePath(item: DraftAttachment): string {
    const safeId = (item.id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (!safeId) return '';
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const dir = context.cacheDir + '/t3-media-cache';
      try { fileIo.mkdirSync(dir); } catch (_) {}
      const ext = this.mediaFileExtension(item.name, '', 'image');
      return dir + '/att-' + safeId + ext;
    } catch (_) {
      return '';
    }
  }
  private lookupLocalAttachmentPreview(item: DraftAttachment): string {
    const existing = this.attachmentPreviewMap[item.id];
    if (existing) return existing;
    if (composerAttachmentKind(item.type, item.name, item.mimeType) !== 'image') return '';
    const filePath = this.attachmentPreviewCachePath(item);
    if (!filePath) return '';
    try {
      const stat = fileIo.statSync(filePath);
      if (stat.size > 0) {
        const uri = fileUri.getUriFromPath(filePath);
        this.setAttachmentPreviewUri(item.id, uri);
        return uri;
      }
    } catch (_) {}
    return '';
  }
  private cacheComposerAttachmentPreview(item: DraftAttachment, bytes: ArrayBuffer): string {
    if (composerAttachmentKind(item.type, item.name, item.mimeType) !== 'image' || bytes.byteLength <= 0) return '';
    const filePath = this.attachmentPreviewCachePath(item);
    if (!filePath) return '';
    try {
      const tmpPath = filePath + '.tmp-' + Date.now();
      const file = fileIo.openSync(tmpPath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      try {
        fileIo.writeSync(file.fd, bytes);
        fileIo.fsyncSync(file.fd);
      } finally {
        fileIo.closeSync(file);
      }
      try { fileIo.renameSync(tmpPath, filePath); }
      catch (_) {
        try { fileIo.unlinkSync(tmpPath); } catch (_) {}
        const direct = fileIo.openSync(filePath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
        try { fileIo.writeSync(direct.fd, bytes); fileIo.fsyncSync(direct.fd); } finally { fileIo.closeSync(direct); }
      }
      const uri = fileUri.getUriFromPath(filePath);
      this.setAttachmentPreviewUri(item.id, uri);
      return uri;
    } catch (_) {
      return '';
    }
  }
  private async resolveComposerAttachmentPreview(item: DraftAttachment): Promise<string> {
    const local = this.lookupLocalAttachmentPreview(item);
    if (local) return local;
    return client.attachmentUrl(item.id, item.name, item.mimeType || 'application/octet-stream', true);
  }
  private async downloadComposerAttachmentPreview(url: string, item: DraftAttachment): Promise<string> {
    const localUri = await this.downloadMediaToLocalCache(client, url, 'image', item.name, 't3-attachment://' + item.id);
    if (localUri) this.setAttachmentPreviewUri(item.id, localUri);
    return localUri;
  }
  private async loadMediaBytesFor(
    owner: T3Client,
    threadId: string,
    cwd: string,
    source: string,
    currentUrl: string
  ): Promise<ArrayBuffer> {
    if (source.startsWith('t3-attachment://')) {
      const id = source.slice('t3-attachment://'.length);
      const att = this.resolveAttachmentById(id);
      if (!att) throw new Error('附件已不在当前快照中');
      const expectedBytes = att.fullSizeBytes !== undefined && att.fullSizeBytes > 0 ? att.fullSizeBytes : att.sizeBytes;
      return owner.downloadAttachment(att.id, att.name, att.mimeType || 'application/octet-stream', expectedBytes);
    }
    if (currentUrl && currentUrl.startsWith('file://')) {
      try {
        return readLocalFileUriBytes(currentUrl);
      } catch (_) {}
    }
    if (currentUrl && /^data:/i.test(currentUrl)) {
      const decoded = decodeDataUriBytes(currentUrl);
      if (decoded) return decoded;
    }
    if (source && /^data:/i.test(source)) {
      const decoded = decodeDataUriBytes(source);
      if (decoded) return decoded;
    }
    if (currentUrl && /^https?:\/\//i.test(currentUrl)) {
      try {
        return await owner.downloadUrlBytes(currentUrl);
      } catch (firstError) {
        if (source) {
          const classified = classifyMarkdownMediaSource(source, cwd);
          if (classified.access === 'environment' || parseToolOutputImageSource(source) !== undefined) {
            const refreshed = await owner.markdownMediaUrlForThread(threadId, source, cwd, true);
            if (refreshed.url) return owner.downloadUrlBytes(refreshed.url);
          }
        }
        throw firstError as Error;
      }
    }
    if (source) {
      const resolved = await owner.markdownMediaUrlForThread(threadId, source, cwd, false);
      if (resolved.url) {
        if (/^data:/i.test(resolved.url)) {
          const decoded = decodeDataUriBytes(resolved.url);
          if (decoded) return decoded;
        }
        return owner.downloadUrlBytes(resolved.url);
      }
    }
    throw new Error('没有可下载的媒体资源');
  }

  private markdownPreviewFileName(): string {
    return mediaFileName(this.markdownImagePath, this.markdownImageAlt, this.markdownImageUrl, '', this.markdownImageKind);
  }

  private markdownPreviewCanSaveGallery(): boolean {
    return !!this.markdownImageUrl && canSaveToPhotoGallery(this.markdownPreviewFileName(), '', this.markdownImageKind);
  }

  private resolveLargeAttachmentForSource(source: string): ChatAttachment | undefined {
    if (!source || !source.startsWith('t3-attachment://')) return undefined;
    const att = this.resolveAttachmentById(source.slice('t3-attachment://'.length));
    if (!att) return undefined;
    const expectedBytes = att.fullSizeBytes !== undefined && att.fullSizeBytes > 0 ? att.fullSizeBytes : att.sizeBytes;
    return expectedBytes > ATTACHMENT_MEMORY_CAP_BYTES ? att : undefined;
  }

  private async saveMarkdownMediaToGallery(viaSaveButton: boolean): Promise<void> {
    if (this.markdownImageBusy || (!this.markdownImageUrl && !this.markdownImageSource)) return;
    const owner = this.markdownImageOwner || client;
    const fileName = this.markdownPreviewFileName();
    if (!canSaveToPhotoGallery(fileName, '', this.markdownImageKind)) {
      await this.saveMarkdownMediaToFile();
      return;
    }
    if (this.resolveLargeAttachmentForSource(this.markdownImageSource)) {
      this.markdownImageStatus = '附件超过 50 MiB 内存安全上限，不支持直接存入相册，请改用“保存到文件”流式保存';
      return;
    }
    this.markdownImageBusy = true;
    this.markdownImageStatus = '正在保存到相册…';
    try {
      const bytes = await this.loadMediaBytesFor(
        owner,
        this.markdownImageThreadId,
        this.markdownImageCwd,
        this.markdownImageSource,
        this.markdownImageUrl
      );
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const outcome = await saveBytesToPhotoGallery(context, bytes, fileName, '', this.markdownImageKind, viaSaveButton);
      this.markdownImageStatus = outcome === 'saved' ? '已保存到相册' : '已取消保存';
    } catch (error) {
      this.markdownImageStatus = '保存失败：' + (error as Error).message;
    } finally {
      this.markdownImageBusy = false;
    }
  }

  private async saveMarkdownMediaToFile(): Promise<void> {
    if (this.markdownImageBusy || (!this.markdownImageUrl && !this.markdownImageSource)) return;
    const owner = this.markdownImageOwner || client;
    const fileName = this.markdownPreviewFileName();
    const largeAtt = this.resolveLargeAttachmentForSource(this.markdownImageSource);
    this.markdownImageBusy = true;
    this.markdownImageStatus = largeAtt ? '正在流式下载大附件…' : '正在下载…';
    try {
      let outcome: 'saved' | 'cancelled';
      if (largeAtt) {
        const expectedBytes = largeAtt.fullSizeBytes !== undefined && largeAtt.fullSizeBytes > 0
          ? largeAtt.fullSizeBytes
          : largeAtt.sizeBytes;
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        outcome = await saveStreamToDocumentPicker(context, largeAtt.name || fileName, async (writeChunk: (chunk: ArrayBuffer) => void) => {
          await owner.downloadAttachmentToStream(
            largeAtt.id,
            largeAtt.name || fileName,
            largeAtt.mimeType || 'application/octet-stream',
            writeChunk,
            undefined,
            expectedBytes
          );
        });
      } else {
        const bytes = await this.loadMediaBytesFor(
          owner,
          this.markdownImageThreadId,
          this.markdownImageCwd,
          this.markdownImageSource,
          this.markdownImageUrl
        );
        outcome = await saveBytesToDocumentPicker(bytes, fileName);
      }
      this.markdownImageStatus = outcome === 'saved' ? '已保存到所选位置' : '已取消保存';
    } catch (error) {
      this.markdownImageStatus = '保存失败：' + (error as Error).message;
    } finally {
      this.markdownImageBusy = false;
    }
  }

  private async shareMarkdownMedia(): Promise<void> {
    if (this.markdownImageBusy || (!this.markdownImageUrl && !this.markdownImageSource)) return;
    const owner = this.markdownImageOwner || client;
    const scope = this.markdownImageScopeId || this.selectedLocalId || 'media';
    const expectedUrl = this.markdownImageUrl;
    const expectedSource = this.markdownImageSource;
    const fileName = this.markdownPreviewFileName();
    if (this.resolveLargeAttachmentForSource(expectedSource)) {
      this.markdownImageStatus = '附件超过 50 MiB 内存安全上限，不支持直接系统分享，请改用“保存到文件”流式保存';
      return;
    }
    this.markdownImageBusy = true;
    this.markdownImageStatus = '正在准备分享…';
    try {
      const bytes = await this.loadMediaBytesFor(
        owner,
        this.markdownImageThreadId,
        this.markdownImageCwd,
        expectedSource,
        expectedUrl
      );
      if (this.panel !== 'markdown-image' || this.markdownImageSource !== expectedSource) {
        throw new Error('分享目标已变化');
      }
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await shareBytesWithSystemSheet(context, bytes, fileName, scope, '', this.markdownImageKind);
      this.markdownImageStatus = '已打开系统分享';
    } catch (error) {
      this.markdownImageStatus = '分享失败：' + (error as Error).message;
    } finally {
      this.markdownImageBusy = false;
    }
  }

  private async saveInlineMediaToGalleryFor(
    owner: T3Client,
    threadId: string,
    cwd: string,
    source: string,
    alt: string,
    kind: string,
    resolvedUrl: string,
    displayPath: string
  ): Promise<void> {
    if (this.busy) return;
    const att = source.startsWith('t3-attachment://') ? this.resolveAttachmentById(source.slice('t3-attachment://'.length)) : undefined;
    const mime = att ? att.mimeType : '';
    const fileName = att ? att.name : mediaFileName(displayPath || source, alt, resolvedUrl, mime, kind);
    if (!canSaveToPhotoGallery(fileName, mime, kind)) {
      await this.saveInlineMediaToFileFor(owner, threadId, cwd, source, alt, kind, resolvedUrl, displayPath);
      return;
    }
    if (this.resolveLargeAttachmentForSource(source)) {
      this.status = '附件超过 50 MiB 内存安全上限，不支持直接存入相册，请改用“保存到文件”流式保存';
      return;
    }
    this.busy = true;
    this.status = '正在保存到相册…';
    try {
      const bytes = await this.loadMediaBytesFor(owner, threadId, cwd, source, resolvedUrl);
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const outcome = await saveBytesToPhotoGallery(context, bytes, fileName, mime, kind, false);
      this.status = outcome === 'saved' ? '已保存到相册' : '已取消保存';
    } catch (error) {
      this.status = '保存失败：' + (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private async saveInlineMediaToFileFor(
    owner: T3Client,
    threadId: string,
    cwd: string,
    source: string,
    alt: string,
    kind: string,
    resolvedUrl: string,
    displayPath: string
  ): Promise<void> {
    if (this.busy) return;
    const att = source.startsWith('t3-attachment://') ? this.resolveAttachmentById(source.slice('t3-attachment://'.length)) : undefined;
    const largeAtt = this.resolveLargeAttachmentForSource(source);
    const mime = att ? att.mimeType : '';
    const fileName = att ? att.name : mediaFileName(displayPath || source, alt, resolvedUrl, mime, kind);
    this.busy = true;
    this.status = largeAtt ? '正在流式下载大附件…' : '正在下载…';
    try {
      let outcome: 'saved' | 'cancelled';
      if (largeAtt) {
        const expectedBytes = largeAtt.fullSizeBytes !== undefined && largeAtt.fullSizeBytes > 0
          ? largeAtt.fullSizeBytes
          : largeAtt.sizeBytes;
        const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
        outcome = await saveStreamToDocumentPicker(context, largeAtt.name || fileName, async (writeChunk: (chunk: ArrayBuffer) => void) => {
          await owner.downloadAttachmentToStream(
            largeAtt.id,
            largeAtt.name || fileName,
            largeAtt.mimeType || 'application/octet-stream',
            writeChunk,
            undefined,
            expectedBytes
          );
        });
      } else {
        const bytes = await this.loadMediaBytesFor(owner, threadId, cwd, source, resolvedUrl);
        outcome = await saveBytesToDocumentPicker(bytes, fileName);
      }
      this.status = outcome === 'saved' ? '已保存到所选位置' : '已取消保存';
    } catch (error) {
      this.status = '保存失败：' + (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private async shareInlineMediaFor(
    owner: T3Client,
    scopeId: string,
    threadId: string,
    cwd: string,
    source: string,
    alt: string,
    kind: string,
    resolvedUrl: string,
    displayPath: string
  ): Promise<void> {
    if (this.busy) return;
    const att = source.startsWith('t3-attachment://') ? this.resolveAttachmentById(source.slice('t3-attachment://'.length)) : undefined;
    const mime = att ? att.mimeType : '';
    const fileName = att ? att.name : mediaFileName(displayPath || source, alt, resolvedUrl, mime, kind);
    if (this.resolveLargeAttachmentForSource(source)) {
      this.status = '附件超过 50 MiB 内存安全上限，不支持直接系统分享，请改用“保存到文件”流式保存';
      return;
    }
    this.busy = true;
    this.status = '正在准备分享…';
    try {
      const bytes = await this.loadMediaBytesFor(owner, threadId, cwd, source, resolvedUrl);
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await shareBytesWithSystemSheet(context, bytes, fileName, scopeId || this.selectedLocalId || 'media', mime, kind);
      this.status = '已打开系统分享';
    } catch (error) {
      this.status = '分享失败：' + (error as Error).message;
    } finally {
      this.busy = false;
    }
  }

  private resetMarkdownImageZoom(): void {
    this.markdownImageScale = 1;
    this.markdownImageBaseScale = 1;
    this.markdownImageOffsetX = 0;
    this.markdownImageOffsetY = 0;
    this.markdownImagePanStartX = 0;
    this.markdownImagePanStartY = 0;
  }

  private selectGalleryImage(nextIndex: number): void {
    if (!this.markdownImageGallery.length) return;
    const clamped = Math.max(0, Math.min(nextIndex, this.markdownImageGallery.length - 1));
    const item = this.markdownImageGallery[clamped];
    this.markdownImageIndex = clamped;
    this.markdownImageUrl = item.src;
    this.markdownImageAlt = item.name;
    this.markdownImageKind = 'image';
    this.markdownImagePath = /^https?:\/\//i.test(item.src) ? item.src : '';
    this.markdownImageSource = item.src;
    this.markdownImageStatus = '';
    this.markdownImageBusy = false;
    this.resetMarkdownImageZoom();
  }

  private openHtmlRenderImage(request: HtmlRenderImageRequest): void {
    if (!request || !request.images || request.images.length === 0) return;
    const clamped = Math.max(0, Math.min(request.index, request.images.length - 1));
    const current = request.images[clamped];
    this.markdownImageOwner = client;
    this.markdownImageScopeId = this.selectedLocalId;
    this.markdownImageThreadId = !this.draftMode && client.thread ? client.thread.threadId : '';
    this.markdownImageCwd = this.currentWorkspace();
    this.markdownImageGallery = request.images.slice();
    this.markdownImageIndex = clamped;
    this.markdownImageUrl = current.src;
    this.markdownImageAlt = current.name;
    this.markdownImageKind = 'image';
    this.markdownImagePath = /^https?:\/\//i.test(current.src) ? current.src : '';
    this.markdownImageSource = current.src;
    this.markdownImageStatus = '';
    this.markdownImageBusy = false;
    this.resetMarkdownImageZoom();
    this.openPanel('markdown-image');
  }

  private async openMarkdownImageFor(
    owner: T3Client,
    threadId: string,
    cwd: string,
    value: string,
    scopeId: string = '',
    alt: string = ''
  ): Promise<void> {
    if (value.startsWith('t3-attachment://')) {
      const id = value.slice('t3-attachment://'.length);
      const att = this.resolveAttachmentById(id);
      if (att) {
        await this.openAttachment(att.name);
        return;
      }
    }
    const isToolOutputImage = parseToolOutputImageSource(value) !== undefined;
    if (!isToolOutputImage) {
      const classified = classifyMarkdownMediaSource(value, cwd);
      if (classified.access === 'direct') {
        this.markdownImageOwner = owner;
        this.markdownImageScopeId = scopeId || this.selectedLocalId;
        this.markdownImageThreadId = threadId;
        this.markdownImageCwd = cwd;
        this.markdownImageGallery = [];
        this.markdownImageIndex = 0;
        this.resetMarkdownImageZoom();
        this.markdownImageSource = value;
        this.markdownImageAlt = alt;
        this.markdownImageUrl = classified.uri;
        this.markdownImageKind = classified.kind;
        this.markdownImagePath = /^https?:\/\//i.test(classified.uri) ? classified.uri : '';
        this.markdownImageStatus = '';
        this.markdownImageBusy = false;
        this.openPanel('markdown-image');
        return;
      }
      if (classified.access === 'blocked') {
        this.status = '不支持打开此媒体路径';
        return;
      }
    }
    try {
      const resolved = await owner.markdownMediaUrlForThread(threadId, value, cwd, true);
      this.markdownImageOwner = owner;
      this.markdownImageScopeId = scopeId || this.selectedLocalId;
      this.markdownImageThreadId = threadId;
      this.markdownImageCwd = cwd;
      this.markdownImageGallery = [];
      this.markdownImageIndex = 0;
      this.resetMarkdownImageZoom();
      this.markdownImageSource = value;
      this.markdownImageAlt = alt;
      this.markdownImageUrl = resolved.url;
      this.markdownImageKind = resolved.kind;
      this.markdownImagePath = resolved.displayPath;
      this.markdownImageStatus = '';
      this.markdownImageBusy = false;
      this.openPanel('markdown-image');
    } catch (error) { this.status = (error as Error).message; }
  }
  private async openMarkdownImage(value: string): Promise<void> {
    const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
    await this.openMarkdownImageFor(client, tid, this.currentWorkspace(), value, this.selectedLocalId);
  }
  private async addExternalContext(value: Object, label: string): Promise<boolean> {
    const targetKey = this.draftKey();
    const targetDraftMode = this.draftMode;
    const targetDraftId = this.activeDraftId;
    let mutated = false;
    let targetContextId = '';
    let hadExisting = false;
    let previousItem: ComposerContextRecord | undefined = undefined;
    try {
      const item = contextRecord(value);
      targetContextId = item.contextId;
      const existingIdx = this.draftContext.findIndex((c: ComposerContextRecord) =>
        c.contextId === targetContextId);
      hadExisting = existingIdx >= 0;
      previousItem = hadExisting ? this.draftContext[existingIdx] : undefined;
      let next: ComposerContextRecord[];
      if (existingIdx >= 0) {
        next = this.draftContext.slice();
        next[existingIdx] = item;
      } else {
        if (this.draftContext.length >= R4_MAX_CONTEXT_RECORDS) {
          this.status = '上下文数量已达上限（最多 ' + R4_MAX_CONTEXT_RECORDS + ' 条）';
          return false;
        }
        next = this.draftContext.concat([item]);
      }
      this.draftContext = next;
      this.contextDrafts.set(targetKey, next.slice());
      mutated = true;
      if (targetDraftMode) {
        await this.persistDraft();
      }
      this.status = '已加入上下文：' + label;
      return true;
    } catch (error) {
      if (mutated) {
        const rollbackTarget = (list: ComposerContextRecord[]): ComposerContextRecord[] => {
          if (hadExisting && previousItem) {
            const idx = list.findIndex((c: ComposerContextRecord) => c.contextId === targetContextId);
            if (idx >= 0) {
              const restored = list.slice();
              restored[idx] = previousItem;
              return restored;
            }
            return list.slice();
          }
          return list.filter((c: ComposerContextRecord) => c.contextId !== targetContextId);
        };
        this.contextDrafts.set(targetKey, rollbackTarget(this.contextDrafts.get(targetKey) || []));
        if (this.draftKey() === targetKey && this.activeDraftId === targetDraftId) {
          this.draftContext = rollbackTarget(this.draftContext);
        }
      }
      this.status = (error as Error).message;
      return false;
    }
  }
  private currentWorkspace(): string {
    if (this.draftMode) return this.draftCwd();
    if (!this.threadId || !client.thread || client.thread.threadId !== this.threadId) return '';
    return client.threadCwd();
  }
  private async openLocalPreviewUrl(targetUrl: string): Promise<void> {
    if (this.busy || this.draftMode || !this.ready || !targetUrl.trim()) return;
    if (!client.previewTunnelEnabled()) {
      this.status = '此环境已禁用本地预览隧道';
      return;
    }
    this.busy = true;
    this.previewConnection = client;
    this.previewThreadId = this.threadId;
    this.previewGeneration = client.generationValue();
    this.previewKey = this.selectedLocalId + ':' + this.threadId;
    try {
      const tabId = await this.createPreviewTab(targetUrl.trim());
      if (!this.previewCurrent()) throw new Error('预览环境已变化');
      this.previewTabs.set(this.previewKey, tabId);
      this.previewAddress = targetUrl.trim();
      this.previewAutoConnect = true;
      this.panelOpen = false;
      this.fullscreenMcpApp = undefined;
      this.page = 'preview';
    } catch (error) {
      this.status = (error as Error).message;
    } finally {
      this.busy = false;
    }
  }
  private async openPreview(): Promise<void> {
    if (this.busy || this.draftMode || !this.ready) return;
    this.busy = true;
    this.previewConnection = client; this.previewThreadId = this.threadId;
    this.previewGeneration = client.generationValue(); this.previewKey = this.selectedLocalId + ':' + this.threadId;
    try {
      const result = record(await client.rpcRequest('preview.list', { threadId: this.previewThreadId } as PreviewRefPayload, 15000, false));
      if (!this.previewCurrent()) throw new Error('预览环境已变化');
      const existing = previewTabs(result, this.previewThreadId);
      const known = this.previewTabs.get(this.previewKey);
      let latest: PreviewTab | undefined = undefined;
      for (const item of existing) {
        if (!latest || (item.updatedAt || '') > (latest.updatedAt || '')) latest = item;
      }
      const selected = existing.find((item: PreviewTab): boolean => item.tabId === known) || latest || existing[0];
      this.previewTabs.set(this.previewKey, selected ? selected.tabId : '');
      this.previewAddress = selected ? selected.url : '';
      this.previewAutoConnect = !!selected;
      this.panelOpen = false; this.page = 'preview';
    } catch (error) { this.status = (error as Error).message; }
    finally { this.busy = false; }
  }
  private async openDevice(device: DevicePreviewChoice, hubPath: string, hostKind: string): Promise<void> {
    if (this.busy || !this.previewCurrent() || !['ios', 'android'].includes(device.platform) || device.physical ||
      (hostKind !== 'local' && hostKind !== 'ssh')) return;
    this.busy = true;
    try {
      const path = safeDeviceHubBase(hubPath);
      const opened = record(await client.rpcRequest('device.open', { threadId: this.previewThreadId, hostId: device.hostId,
        deviceId: device.id, platform: device.platform, boot: true } as DeviceOpenPayload, 60000, false));
      if (opened.threadId !== this.previewThreadId || opened.hostId !== device.hostId || opened.platform !== device.platform) throw new Error('设备打开结果身份不匹配');
      const openedId = text(opened.deviceId);
      if (!openedId || openedId.length > 256) throw new Error('设备打开结果标识无效');
      let openedAs = '';
      try {
        openedAs = parseDeviceSession(opened).openedAs || '';
      } catch (_) {
        openedAs = typeof opened.openedAs === 'string' ? opened.openedAs.trim() : '';
      }
      device.id = openedId;
      if (!this.previewCurrent()) throw new Error('设备环境已变化');
      this.deviceOpenedAs = openedAs;
      this.deviceChoice = device; this.deviceHubPath = path; this.page = device.platform === 'android' ? 'android-device' : 'device-preview';
    } catch (error) { this.status = (error as Error).message; throw error as Error; }
    finally { this.busy = false; }
  }
  private rebindPreviewConnection(): void {
    if (!this.previewConnection || this.previewConnection !== client || this.previewThreadId !== this.threadId || !client.ready) {
      throw new Error('请先恢复原环境连接，或返回会话重新打开预览');
    }
    this.previewGeneration = client.generationValue();
  }
  private previewCurrent(): boolean {
    return !!this.previewConnection && this.previewConnection === client &&
      this.previewThreadId === this.threadId && this.previewGeneration === client.generationValue();
  }
  private async createPreviewTab(address: string): Promise<string> {
    if (!this.previewCurrent() || client.canScope('preview:operate') === false) throw new Error('预览环境或权限已变化');
    const result = record(await client.rpcRequest('preview.open', { threadId: this.previewThreadId,
      url: address, runtime: 'server', viewport: { _tag: 'freeform', width: 390, height: 740 } } as PreviewOpenPayload, 30000, false));
    if (!this.previewCurrent() || result.threadId !== this.previewThreadId) throw new Error('预览结果所属会话不匹配');
    return text(result.tabId);
  }
  private previewZoomRepairRequired(): boolean {
    const env = this.previewConnection ? optionalRecord(this.previewConnection.config.environment) : undefined;
    return this.previewCurrent() && !!this.previewConnection?.ready &&
      previewNeedsZoomRepair(env ? env.serverVersion : undefined);
  }
  private async adjustPreviewZoom(tabId: string, zoomFactor: number, viewport?: PreviewViewport,
    stillControlled?: () => boolean): Promise<PreviewZoomResult> {
    const owner = this.previewConnection;
    const threadId = this.previewThreadId;
    const key = this.previewKey;
    const generation = this.previewGeneration;
    const current = (): boolean => !!owner && this.page === 'preview' && this.appForeground && this.previewCurrent() &&
      owner === this.previewConnection && owner.ready && owner.generationValue() === generation &&
      owner.supports('serverBrowser') && owner.canScope('preview:operate') === true &&
      this.previewThreadId === threadId && this.previewKey === key && this.previewTabs.get(key) === tabId;
    if (!owner || !current()) throw new Error('预览环境、页面或权限已变化');
    const input = previewZoomInput(threadId, tabId, zoomFactor);
    const listed = await owner.rpcRequest('preview.list', { threadId } as PreviewRefPayload, 15000, false);
    if (!current()) throw new Error('预览环境、页面或权限已变化');
    const tab = previewTabs(listed, threadId).find((item: PreviewTab) => item.tabId === tabId);
    if (!tab) throw new Error('远端预览页面已关闭');
    if (zoomFactor === 1 && this.previewZoomRepairRequired()) {
      if (!stillControlled) throw new Error('此服务恢复 100% 需要显式确认');
      const canRepair = (): boolean => current() && this.previewZoomRepairRequired() && stillControlled();
      return repairPreviewZoom100(threadId, tab,
        (method: string, payload: Object): Promise<Object> => owner.rpcRequest(method, payload, 15000, false), canRepair);
    }
    const expected = previewZoomTarget(tab, zoomFactor, viewport);
    if (tab.zoomFactor === zoomFactor) return expected;
    const changed = await owner.rpcRequest('preview.adjust', input, 15000, false);
    if (!current()) throw new Error('预览环境、页面或权限已变化');
    return verifyPreviewZoom(changed, threadId, tab, expected);
  }

  private terminalOwner(): T3Client {
    if (!this.terminalConnection || this.terminalConnection !== client || this.terminalThreadId !== this.threadId) {
      throw new Error('终端所属环境或会话已变化，请重新打开终端');
    }
    return this.terminalConnection;
  }
  private openFiles(): void {
    if (!this.currentWorkspace()) { this.status = '当前会话没有工作目录'; return; }
    this.filesOverrideCwd = '';
    this.filesInitialPath = '';
    this.filesInitialDir = '';
    this.filesInitialLine = 0;
    this.filesDirectFileOnly = false;
    this.panelOpen = false; this.page = 'files';
  }
  private openReview(): void {
    if (!this.currentWorkspace()) { this.status = '当前会话没有工作目录'; return; }
    this.panelOpen = false; this.page = 'review';
  }
  private openGit(): void {
    if (!this.currentWorkspace()) { this.status = '当前会话没有工作目录'; return; }
    this.panelOpen = false; this.page = 'git';
  }
  private openPullRequests(): void {
    this.pullRequestsLocalId = this.selectedLocalId;
    this.pullRequestsProjectId = this.projectId;
    this.pullRequestsProjectLabel = this.projects.find((project: ProjectView) => project.id === this.projectId)?.label || '';
    this.panelOpen = false; this.page = 'pull-requests';
  }
  private openIssues(): void {
    this.issuesLocalId = this.selectedLocalId;
    this.issuesProjectId = this.projectId;
    this.issuesProjectLabel = this.projects.find((project: ProjectView) => project.id === this.projectId)?.label || '';
    this.issueOpenTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.panelOpen = false;
    this.page = 'issues';
  }
  private openIssuesFromProjectOverview(localId: string, projectId: string, projectLabel: string): void {
    this.issuesLocalId = localId;
    this.issuesProjectId = projectId;
    this.issuesProjectLabel = projectLabel;
    this.issueOpenTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.page = 'project-issues';
  }
  private messageTime(value: string | undefined): string {
    return formatMessageTimestamp(value);
  }

  onBackPress(): boolean {
    this.keyboard.reset();
    if (this.savingShare) return true;
    if (this.choosingShare) { this.choosingShare = false; this.page = 'share'; return true; }
    if (this.page === 'share') { this.page = 'sessions'; return true; }
    if (this.page === 'settings' && this.settingsSection) {
      this.settingsSection = this.settingsSection === 'worktree-project' ? 'worktrees' : '';
      return true;
    }
    if (this.panelOpen && ['peer-link', 'task-settings', 'queue'].includes(this.panel) && this.busy) return true;
    if (this.panelOpen) {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      if (this.panel === 'cloud') { this.closeCloudPanel(); return true; }
      if (this.panel === 'connection-new') {
        const backToLinked = this.linkedConnectTarget !== undefined && this.linkedThreadTarget !== undefined;
        this.panel = backToLinked ? 'linked-thread' : 'server';
        this.credential = '';
        this.credentialBoundOrigin = '';
        this.pairingLinkInput = '';
        this.routeFor = '';
        this.linkedConnectTarget = undefined;
        this.pairingError = false;
      }
      else {
        if (this.panel === 'snooze') this.snoozeThread = undefined;
        if (this.panel === 'group-snooze') this.snoozeGroupHeading = undefined;
        if (this.panel === 'group-edit') { this.editGroupTarget = undefined; this.editGroupIcon = undefined; }
        if (this.panel === 'group-assign') this.assignGroupThread = undefined;
        if (this.panel === 'rename') this.renameThread = undefined;
        if (this.panel === 'mcp-app') this.fullscreenMcpApp = undefined;
        if (this.panel === 'secret-paste') {
          this.secretPastePin = undefined;
          this.secretPasteDetectedKind = '';
        }
        if (this.panel === 'mcp-sign-in') {
          this.activeMcpSignIn = undefined;
          this.mcpGatewaySignInServer = '';
          this.mcpGatewaySignInProjectId = '';
        }
        this.panelOpen = false;
      }
      return true;
    }
    if (this.page === 'sessions' && (this.searchOpen || this.threadQuery)) {
      const hadQuery = this.threadQuery.trim().length > 0;
      try { this.threadSearchController.stopEditing(); } catch (_) {}
      this.searchOpen = false;
      this.searchFocused = false;
      this.searchComposingText = false;
      if (this.threadQuery) this.setThreadQuery('');
      if (hadQuery && typeof this.restoreThreadListScrollIfReset === 'function') {
        this.restoreThreadListScrollIfReset();
      }
      return true;
    }
    if (this.page === 'workflow-run') {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      if (this.workflowRunHistory && this.workflowRunHistory.length > 0) {
        const previousRunId = this.workflowRunHistory.pop();
        if (previousRunId) {
          this.workflowRunId = previousRunId;
          return true;
        }
      }
      this.workflowRunId = '';
      const targetReturnPage = this.workflowReturnPage || 'workflows';
      this.workflowReturnPage = 'workflows';
      this.page = targetReturnPage;
      return true;
    }
    if (this.page === 'workflows') {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.page = 'sessions';
      if (typeof this.restoreThreadListScrollIfReset === 'function') this.restoreThreadListScrollIfReset();
      return true;
    }
    if (this.page === 'home-pulls' || this.page === 'home-issues' || this.page === 'usage') {
      if (this.page === 'home-issues' && this.homeIssuesController && this.homeIssuesController.handleBack()) {
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        return true;
      }
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.homeTabDetailOpen = false;
      this.prOpenTarget = undefined;
      this.issueOpenTarget = undefined;
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = undefined;
      this.workflowReturnPage = 'workflows';
      this.page = 'sessions';
      if (typeof this.restoreThreadListScrollIfReset === 'function') this.restoreThreadListScrollIfReset();
      return true;
    }
    if (this.page === 'linked-thread') {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      void this.leaveLinkedThreadPage();
      return true;
    }
    if (this.selectingMessageText && this.selectingMessageText.length > 0) {
      this.selectingMessageText = '';
      return true;
    }
    if (this.page === 'chat' && this.chatSearchOpen) {
      this.chatSearchOpen = false;
      this.chatSearchFocused = false;
      this.chatSearchComposingText = false;
      this.chatSearchQuery = '';
      this.chatSearchMatches = [];
      this.chatSearchMatchCount = 0;
      this.chatSearchIndex = -1;
      this.chatSearchActiveMessageId = '';
      this.chatSearchMatchMap = {};
      return true;
    }
    if (this.page === 'chat') {
      if (this.sideThreadReturnStack && this.sideThreadReturnStack.length > 0) {
        void this.returnToParentThread();
        return true;
      }
      if (this.workflowThreadReturnTarget) {
        const target = this.workflowThreadReturnTarget;
        this.workflowThreadReturnTarget = undefined;
        this.issueThreadReturnTarget = undefined;
        this.pendingScrollRestore = undefined;
        this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        this.workflowRunLocalId = target.localId;
        this.workflowRunEnvironmentId = target.environmentId;
        this.workflowRunId = target.runId;
        this.workflowRunHistory = target.history ? target.history.slice() : [];
        this.workflowReturnPage = target.returnPage || 'workflows';
        this.page = 'workflow-run';
        return true;
      }
      if (this.issueThreadReturnTarget) {
        const target = this.issueThreadReturnTarget;
        this.issueThreadReturnTarget = undefined;
        this.pendingScrollRestore = undefined;
        this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        this.workflowReturnPage = 'workflows';
        this.page = target.returnPage;
        return true;
      }
      if (this.isLandscapeWindow === true && typeof this.usesSplitView === 'function' && this.usesSplitView() &&
        typeof this.focusThreadListFromChat === 'function') {
        if (this.composerFocused || this.keyboardFocusZone !== 'list') {
          this.focusThreadListFromChat();
          return true;
        }
      }
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
      this.watchEpoch = (this.watchEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.page = 'sessions';
      if (this.isLandscapeWindow !== true) {
        this.keyboardNavHighlight = false;
      }
      if (typeof this.restoreThreadListScrollIfReset === 'function') {
        this.restoreThreadListScrollIfReset();
      }
      if (typeof this.focusThreadListFromChat === 'function' && (!this.usesSplitView || !this.usesSplitView())) {
        try { this.composerController.stopEditing(); } catch (_) {}
        this.composerFocused = false;
        this.composingText = false;
        this.composerPreviewText = '';
        this.keyboardFocusZone = 'list';
        this.keyboardNavHighlight = this.isLandscapeWindow === true;
        if (this.isLandscapeWindow === true) {
          const activeKey = this.selectedLocalId && this.threadId ? threadFocusKey(this.selectedLocalId, this.threadId) : '';
          const resolved = resolveFocusedThreadEntry(this.visibleThreadEntries(), activeKey || this.listFocusedThreadKey, activeKey);
          this.listFocusedThreadKey = resolved ? resolved.key : '';
          if (resolved) this.scrollThreadListTo(resolved.listIndex, true);
        }
        this.focusThreadListSoon();
      }
      return true;
    }
    if (this.page === 'settings') {
      this.page = 'sessions';
      if (typeof this.restoreThreadListScrollIfReset === 'function') this.restoreThreadListScrollIfReset();
      return true;
    }
    if (this.page === 'choose-project') {
      const next = this.choosingShare ? 'share' : (this.projectPickerReturn === 'chat' && this.draftMode ? 'chat' : 'sessions');
      this.choosingShare = false; this.pendingDraftId = ''; this.projectPickerReturn = 'sessions';
      this.page = next;
      if (next === 'sessions' && typeof this.restoreThreadListScrollIfReset === 'function') {
        this.restoreThreadListScrollIfReset();
      }
      return true;
    }
    if (this.page === 'add-project') { this.page = this.addProjectReturn; return true; }
    if (this.page === 'project-overview' || this.page === 'archive') { this.page = 'settings'; return true; }
    if (this.page === 'android-device') { this.page = 'device-picker'; return true; }
    if (this.page === 'device-preview') { this.page = 'device-picker'; return true; }
    if (this.page === 'device-picker') { this.page = 'chat'; return true; }
    if (this.page === 'preview') { this.page = 'chat'; return true; }
    if (this.page === 'terminal') { this.page = 'chat'; return true; }
    if (this.page === 'files' || this.page === 'html-viewer') { this.returnToChatWithScrollRestore(); return true; }
    if (this.page === 'review') { this.page = 'chat'; return true; }
    if (this.page === 'git') { this.page = 'chat'; return true; }
    if (this.page === 'pull-requests') { this.workflowReturnPage = 'workflows'; this.page = 'chat'; return true; }
    if (this.page === 'issues') {
      if (this.chatIssuesController && this.chatIssuesController.handleBack()) {
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        return true;
      }
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.page = 'chat';
      return true;
    }
    if (this.page === 'project-issues') {
      if (this.projectIssuesController && this.projectIssuesController.handleBack()) {
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        return true;
      }
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowReturnPage = 'workflows';
      this.page = 'project-overview';
      return true;
    }
    return false;
  }

  private async refreshPeerPermission(): Promise<void> {
    const generation = ++this.linkPermissionGeneration; const source = client; this.peerCanAnswer = false;
    if (!source.ready || !this.linkItems.some((item: LinkRequestView) => item.status === 'pending' && item.visibility === 'local')) return;
    try {
      await source.refreshPeerAccess();
      if (source === client && generation === this.linkPermissionGeneration) this.peerCanAnswer = source.canManagePeerAccess();
    } catch (_) {}
  }
  private async openPeerLink(item: LinkRequestView): Promise<void> {
    this.activeLink = item; this.linkOwner = client; this.linkMachines = []; this.openPanel('peer-link');
    const source = this.linkOwner;
    let linkedIds: string[] = [];
    try { linkedIds = (await source.linkedEnvironments()).filter((link) => link.status !== 'expired' && link.expiresAt > Date.now()).map((link) => link.environmentId); }
    catch (_) {}
    if (this.linkOwner !== source || this.activeLink?.id !== item.id) return;
    this.linkMachines = this.registry().directory.entries.filter((entry: EnvironmentEntry) => !entry.deleting && entry.localId !== this.selectedLocalId).map((entry: EnvironmentEntry): LinkMachine => {
      const connection = this.registry().clients.get(entry.localId);
      return { localId: entry.localId, environmentId: entry.environmentId, label: entry.label, connected: !!connection?.ready,
        linked: linkedIds.includes(entry.environmentId), urls: linkReachableAddresses(environmentRoutes(entry).map((route: DirectRoute) => route.base).concat(connection?.directAddresses || [])) };
    });
  }
  private async declinePeerLink(item: LinkRequestView): Promise<void> {
    if (this.busy) return; const source = client; this.busy = true;
    try { await source.answerLinkRequest(item.id, { type: 'decline' }); }
    catch (_) { this.status = '无法答复链接请求，请同步原会话核对结果'; }
    finally { this.busy = false; this.peerCanAnswer = source === client && source.canManagePeerAccess(); this.incomingPairing(); }
  }
  private peerOutcome(item: LinkRequestView): string {
    if (item.status === 'pending') return '等待在原会话中答复';
    if (item.status === 'linked') return '已链接 ' + (item.linkedLabel || linkOrigin(item.url) || '环境') +
      (item.linkedAccess ? ' · ' + (linkAccessChoices.find((choice) => choice.value === item.linkedAccess)?.label || item.linkedAccess) : '');
    if (item.status === 'declined') return '已拒绝';
    if (item.status === 'failed') return '无法链接：' + (item.failure || '目标环境拒绝');
    return '请求已结束';
  }

  private async filterEnvironment(index: number): Promise<void> {
    const entries = this.environmentEntries.filter((e: EnvironmentEntry) => !e.deleting);
    this.environmentFilter = index === 0 ? '' : entries[index - 1].localId;
    this.projectFilterId = ''; this.projectFilterLocalId = '';
    this.projectFilterKey = ''; this.projectFilterRefs = []; this.projectFilterLabel = '所有项目';
    workspacePrefs.environmentFilter = this.environmentFilter;
    workspacePrefs.projectFilterKey = '';
    workspacePrefs.projectFilterGroupingMode = undefined;
    saveWorkspacePreferences({
      environmentFilter: this.environmentFilter,
      projectFilterKey: '',
      projectFilterGroupingMode: undefined,
      hasProjectFilterGroupingMode: true
    });
    if (typeof this.resetThreadListScrollPosition === 'function') this.resetThreadListScrollPosition();
    this.rebuildWorkspace();
  }
  private async openScopedThread(
    thread: ScopedThread,
    isStillValid?: () => boolean,
    onBeforeCommit?: () => void
  ): Promise<boolean> {
    const openEpoch = (this.threadOpenEpoch || 0) + 1;
    this.threadOpenEpoch = openEpoch;
    const stillLatestOpen = (): boolean => this.threadOpenEpoch === openEpoch && (!isStillValid || isStillValid());
    try {
      if (!stillLatestOpen()) return false;
      const registry = this.registry();
      const initialOwner = registry.clients.get(thread.localId);
      if (!isStillValid && initialOwner && !initialOwner.ready &&
        typeof initialOwner.selectPendingThread === 'function') {
        initialOwner.selectPendingThread(thread.id);
      }
      this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
      this.pendingEnvSelectLocalId = thread.localId;
      this.pendingEnvSelectThreadId = thread.id;
      try {
        await registry.select(thread.localId);
        if (!stillLatestOpen()) return false;
        if (this.selectedLocalId !== thread.localId && typeof this.bindEnvironment === 'function') {
          this.bindEnvironment();
        }
      } finally {
        this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
        if (this.preservePageDuringEnvSelectDepth === 0) {
          this.pendingEnvSelectLocalId = '';
          this.pendingEnvSelectThreadId = '';
        }
      }
      if (!stillLatestOpen()) return false;
      const owner = registry.clients.get(thread.localId);
      const ownerGen = owner ? owner.generationValue() : -1;
      const targetStillValid = (): boolean => {
        if (!stillLatestOpen()) return false;
        if (this.selectedLocalId !== thread.localId) return false;
        const live = registry.clients.get(thread.localId);
        if (live !== owner || (owner && live && live.generationValue() !== ownerGen)) return false;
        return true;
      };
      if (!targetStillValid()) return false;
      if (owner?.ready) {
        await this.workspace().visit(thread, true, this.threadQuery);
        if (!targetStillValid()) return false;
        const committed = await this.watch(thread.id, false, targetStillValid, () => {
          if (onBeforeCommit) onBeforeCommit();
          this.projectId = thread.projectId;
        });
        if (committed !== false && targetStillValid() && this.threadId === thread.id) {
          if (!this.cachedChatTitle && thread.label) this.cachedChatTitle = thread.label;
          if (!this.cachedChatProject && thread.projectLabel) this.cachedChatProject = thread.projectLabel;
        }
        return committed !== false;
      } else {
        if (typeof this.clearInlineMention === 'function') this.clearInlineMention();
        const previousKey = typeof this.draftKey === 'function' ? this.draftKey() : '';
        if (this.draftMode) {
          if (typeof this.persistDraft === 'function') await this.persistDraft();
        } else if (this.threadId && this.textDrafts && this.contextDrafts && previousKey) {
          this.textDrafts.set(previousKey, this.prompt || '');
          this.contextDrafts.set(previousKey, Array.isArray(this.draftContext) ? this.draftContext.slice() : []);
        }
        const offlineStillValid = (): boolean => {
          if (!stillLatestOpen()) return false;
          if (this.selectedLocalId !== thread.localId) return false;
          const live = registry.clients.get(thread.localId);
          if (live !== owner) return false;
          return true;
        };
        if (!offlineStillValid()) return false;
        if (owner && typeof owner.selectPendingThread === 'function') {
          owner.selectPendingThread(thread.id);
        }
        if (onBeforeCommit) onBeforeCommit();
        if (typeof this.resetChatForPendingThread === 'function') {
          this.resetChatForPendingThread(
            thread.id,
            thread.projectId,
            thread.label,
            thread.projectLabel,
            thread.providerInstanceId || '',
            thread.model || '',
            owner
          );
        } else {
          const targetKey = this.selectedLocalId + ':' + thread.id;
          if (targetKey !== this.renderedThreadKey) {
            this.messages = [];
            if (this.source && typeof this.source.update === 'function') this.source.update([]);
            this.actions = [];
            this.feedbackItems = [];
            this.mcpSignInNotices = [];
            this.mcpAppEntries = [];
            this.queued = [];
            this.tools = [];
            this.linkItems = [];
            this.renderedThreadKey = '';
            this.hasMoreHistory = false;
          }
          this.projectId = thread.projectId;
          this.draftMode = false;
          this.threadId = thread.id;
          this.cachedChatTitle = thread.label;
          this.cachedChatProject = thread.projectLabel;
          this.chatAwayFromBottom = false;
          this.threadRunning = false;
          this.pendingScrollBottomKey = targetKey;
          this.pendingScrollRestore = undefined;
          this.lastAutoWatchKey = '';
          const nextKey = typeof this.draftKey === 'function' ? this.draftKey() : '';
          if (this.textDrafts && nextKey) this.prompt = this.textDrafts.get(nextKey) || '';
          if (this.contextDrafts && nextKey) this.draftContext = (this.contextDrafts.get(nextKey) || []).slice();
          this.page = 'chat';
        }
        if (owner?.ready) {
          const committed = await this.watch(thread.id, false, offlineStillValid);
          return committed !== false;
        }
        if (owner && !owner.connectionPending) {
          void registry.reconnect(thread.localId).catch(() => {});
        }
        return true;
      }
    } catch (error) {
      if (stillLatestOpen()) {
        this.status = (error as Error).message;
      }
      return false;
    }
  }

  private environmentOptions(): SelectOption[] {
    const all: SelectOption = { value: '所有环境' };
    return [all].concat(this.environmentEntries.filter((e: EnvironmentEntry) => !e.deleting)
      .map((e: EnvironmentEntry): SelectOption => { return { value: e.label }; }));
  }

  private visibleThreads(): ScopedThread[] {
    return this.scopedThreads.filter((t: ScopedThread) => (!this.environmentFilter || t.localId === this.environmentFilter) &&
      (!this.projectFilterId || (t.localId === this.projectFilterLocalId && t.projectId === this.projectFilterId)));
  }
  private projectChoices(): ScopedProject[] {
    return this.scopedProjects.filter((p: ScopedProject) => !this.environmentFilter || p.localId === this.environmentFilter);
  }
  private projectOptions(): SelectOption[] {
    const all: SelectOption = { value: '所有项目' };
    return [all].concat(this.projectChoices().map((p: ScopedProject): SelectOption => { return { value: p.label }; }));
  }
  private filterProject(index: number): void {
    const project = index > 0 ? this.projectChoices()[index - 1] : undefined;
    this.projectFilterId = project?.id || ''; this.projectFilterLocalId = project?.localId || '';
  }

  private openPanel(name: string): void {
    this.clearInlineMention();
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.panel = name; this.panelOpen = true;
    this.linkedSignature = ''; this.linkedGeneration++;
    this.refreshLinkedWhenChanged();
  }
  private resolveReadAloudClient(preferredEnvironmentId: string | null): T3Client | undefined {
    if (preferredEnvironmentId) {
      const entries = this.registry().directory.entries;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.enabled || entry.deleting || entry.pendingBase) continue;
        if (entry.environmentId !== preferredEnvironmentId) continue;
        const conn = this.registry().clients.get(entry.localId);
        if (conn && conn.ready && conn.activeEnvironmentId() === preferredEnvironmentId) {
          return conn;
        }
      }
      // Strict environment binding: never silently fall back to another environment when the bound environment is offline.
      return undefined;
    }
    return this.ready ? client : undefined;
  }

  private readMessageAloud(messageId: string, markdown: string): void {
    const trimmed = markdown.trim();
    if (!trimmed) {
      this.status = '该消息没有可朗读的文本';
      return;
    }
    if (isVoiceMicrophoneActive(voiceSession.getSnapshot().state.phase)) {
      this.status = '正在语音输入，请先结束录音后再朗读';
      return;
    }
    const current = readAloudController.getSettings();
    if (current.provider === 'off') {
      const nextSettings: ReadAloudSettings = {
        provider: 'system',
        environmentId: current.environmentId,
        model: current.model,
        voice: current.voice,
        speed: current.speed,
        language: current.language,
        skipCodeBlocks: current.skipCodeBlocks,
        backgroundPlayback: current.backgroundPlayback
      };
      readAloudController.setSettings(nextSettings);
    }
    const active = readAloudController.getSettings();
    const targetClient = active.provider === 'system'
      ? undefined
      : this.resolveReadAloudClient(active.environmentId);
    if (active.provider !== 'system' && active.environmentId !== null && targetClient === undefined) {
      this.status = '所选朗读环境未连接，未向其他环境发送文本';
    }
    const speakOptions: ReadAloudSpeakOptions = {
      client: targetClient
    };
    void readAloudController.speak(messageId, trimmed, speakOptions);
  }

  private async attachPreviewCapture(capture: PreviewCaptureAttachment): Promise<boolean> {
    if (!this.previewCurrent() || !this.previewConnection || !this.previewConnection.ready) {
      this.status = '预览环境已变化，无法附加截图';
      return false;
    }
    const bytes = decodeDataUriBytes(capture.dataUri);
    if (!bytes || bytes.byteLength === 0) {
      this.status = '预览截图数据无效';
      return false;
    }
    const targetOwner = this.previewConnection;
    try {
      await targetOwner.upload(
        capture.name,
        bytes,
        capture.mimeType,
        'image',
        (): boolean => this.previewCurrent() && targetOwner === this.previewConnection
      );
      if (!this.previewCurrent() || targetOwner !== this.previewConnection) return false;
      this.refreshAttachments();
      this.scheduleDraftSave();
      this.status = '已将预览截图附加到当前会话草稿';
      return true;
    } catch (error) {
      this.status = error instanceof Error ? error.message : '预览截图附加失败';
      return false;
    }
  }

  private refreshLinkedOnForeground(): void {
    readAloudController.setForeground(this.appForeground);
    if (!this.appForeground) {
      this.keyboard.reset();
      this.composingText = false;
      this.searchComposingText = false;
      this.chatSearchComposingText = false;
      this.stopClockTimer();
      if (this.snoozeTimer) { clearTimeout(this.snoozeTimer); this.snoozeTimer = 0; }
      this.ensureDeviceWatch();
      this.ensureBrowserPreviewWatch();
      this.stopAllWorkflowSubscriptions();
      return;
    }
    this.nowMs = Date.now();
    this.startClockTimer();
    this.rebuildWorkspace();
    this.refreshFloatingCapsule();
    if (this.alive && !this.loaded) void this.restoreAddress();
    void this.openNotificationTarget();
    void this.openShortcut();
    this.linkedSignature = ''; this.linkedGeneration++;
    this.refreshLinkedWhenChanged();
    this.ensureDeviceWatch();
    this.drainNewConnectDeviceAlerts();
    this.ensureBrowserPreviewWatch();
    this.workflowFailedSubKeys.clear();
    this.syncWorkflowsLifecycle();
    if (this.page === 'settings') void this.refreshSessions();
  }
  private refreshLinkedWhenChanged(): void {
    if (!this.appForeground || !this.panelOpen || this.panel !== 'server') return;
    const registry = this.registry();
    const signature = registry.directory.entries.map((entry: EnvironmentEntry) =>
      entry.localId + ':' + entry.label + ':' + String(entry.enabled) + ':' + String(entry.deleting) + ':' + String(registry.clients.get(entry.localId)?.ready)).join('\n');
    if (signature === this.linkedSignature) return;
    this.linkedSignature = signature; void this.loadLinkedEnvironments();
  }
  private canLinkBatchMap(): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    for (const entry of this.environmentEntries) {
      if (entry.deleting || !entry.enabled) continue;
      const conn = this.registry().clients.get(entry.localId);
      if (conn && conn.ready && conn.linkedEnvironmentsEnabled()) {
        result[entry.localId] = true;
      }
    }
    return result;
  }
  private async loadLinkedEnvironments(): Promise<void> {
    const generation = ++this.linkedGeneration;
    const registry = this.registry();
    const groups = await Promise.all(registry.directory.entries.filter((entry: EnvironmentEntry) => entry.enabled && !entry.deleting && !entry.pendingBase)
      .map(async (entry: EnvironmentEntry): Promise<LinkedEnvironmentGroup | undefined> => {
        try {
          const connection = registry.clients.get(entry.localId);
          if (!connection?.ready) return undefined;
          await connection.refreshPeerAccess();
          if (!connection.canListPeerLinks()) return undefined;
          return { localId: entry.localId, label: entry.label, links: await connection.linkedEnvironments() };
        } catch (_) { return undefined; }
      }));
    if (generation !== this.linkedGeneration || !this.appForeground || !this.panelOpen || this.panel !== 'server') return;
    const visible: LinkedEnvironmentGroup[] = [];
    for (const group of groups) if (group) visible.push(group);
    if (visible.length >= 0) this.linkedGroups = visible;
  }

  private async removePeerLinkFromConnections(
    sourceLocalId: string,
    targetEnvironmentId: string,
    targetLabel: string
  ): Promise<void> {
    const owner = this.registry().clients.get(sourceLocalId);
    if (!owner || !owner.ready) throw new Error('源环境未连接，无法解除互链');
    const result = await owner.removePeerLink(targetEnvironmentId);
    this.status = peerLinkRemoveMessage(targetLabel, result);
    await this.loadLinkedEnvironments();
  }

  private async answerAgentFeedbackItem(
    turnItemId: string,
    answer: AgentFeedbackAnswer,
    includeConversation: boolean
  ): Promise<void> {
    if (this.draftMode || !this.threadId) throw new Error('当前会话不可答复反馈');
    try {
      await client.answerAgentFeedback(this.threadId, turnItemId, answer, includeConversation);
      this.status = answer === 'send' ? '反馈报告已发送' : '已拒绝发送该反馈报告';
    } catch (reason) {
      const msg = agentFeedbackErrorMessage(reason as Object);
      this.status = msg;
      throw new Error(msg);
    }
  }

  private async toggleModelFavorite(provider: string, model: string, favorite: boolean): Promise<void> {
    const previousLocal = this.localFavorites.slice();
    const updatedLocal = await setLocalModelFavorite(provider, model, favorite);
    this.localFavorites = updatedLocal;
    if (client.ready && client.canScope('settings:write') !== false) {
      try {
        await client.setModelFavorite(provider, model, favorite, previousLocal);
      } catch (reason) {
        this.status = (reason as Error).message || '模型收藏同步失败（已保存在本机）';
      }
    }
  }

  private reportScopedGitStatus(originLocalId: string, originThreadId: string, message: string): void {
    const key = originLocalId + ':' + originThreadId;
    if (this.selectedLocalId + ':' + this.threadId !== key) return;
    this.gitBannerThreadKey = key;
    this.gitBannerText = message;
    this.status = message;
  }

  private async sendMcpAppMessage(body: string, pinnedThreadId?: string): Promise<void> {
    const trimmed = body.trim();
    if (!trimmed) return;
    if (this.draftMode || !client.ready || this.busy || this.unknown) {
      throw new Error('当前无法发送消息');
    }
    const targetThreadId = (pinnedThreadId || this.threadId).trim();
    if (!targetThreadId || targetThreadId !== this.threadId || client.thread?.threadId !== targetThreadId) {
      throw new Error('目标会话已变化，未发送应用消息');
    }
    if (typeof this.currentThreadReadOnlyReason === 'function') {
      const readOnlyReason = this.currentThreadReadOnlyReason();
      if (readOnlyReason) {
        this.status = readOnlyReason;
        throw new Error(readOnlyReason);
      }
    }
    const runs = client.thread ? client.thread.runs : [];
    const items = client.thread ? client.thread.items : [];
    const running = runs.some((run: Record<string, Object>) =>
      ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
    const stopPending = runStopRequested(runs, items, client.unconfirmedStopRunId());
    const delivery = followUpDelivery('auto', running, workspacePrefs.followUpBehavior, stopPending);
    await client.sendMcpAppMessage(targetThreadId, trimmed, delivery);
  }

  private async startPrAgentTask(localId: string, projectId: string, prompt: string): Promise<void> {
    if (this.busy || this.unknown) {
      this.status = '请先等待当前操作完成';
      return;
    }
    const registry = this.registry();
    const targetLocal = localId || this.selectedLocalId;
    try {
      if (targetLocal && targetLocal !== this.selectedLocalId && registry.clients.has(targetLocal)) {
        await registry.select(targetLocal);
      }
      const targetProject = projectId || this.projectId || (this.projects.length > 0 ? this.projects[0].id : '');
      if (!targetProject) {
        this.status = '未找到关联项目，请先选择一个项目';
        this.openProjectPicker();
        return;
      }
      this.homeTabDetailOpen = false;
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = undefined;
      this.workflowReturnPage = 'workflows';
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      await this.beginDraft(targetProject);
      this.prompt = prompt;
      this.page = 'chat';
    } catch (reason) {
      this.status = (reason as Error).message || '无法发起 PR Agent 任务';
    }
  }

  private async startIssueAgentTask(
    localId: string,
    projectId: string,
    prompt: string,
    expectedEnvironmentId?: string
  ): Promise<void> {
    if (this.busy || this.unknown) {
      this.status = '请先等待当前操作完成';
      return;
    }
    const registry = this.registry();
    const startPage = this.page;
    const startDetailOpen = this.homeTabDetailOpen;
    const navEpoch = (this.issueNavEpoch || 0) + 1;
    this.issueNavEpoch = navEpoch;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    const stillCurrent = (): boolean =>
      this.alive &&
      (this.issueNavEpoch || 0) === navEpoch &&
      this.page === startPage &&
      (!startDetailOpen || this.homeTabDetailOpen === true);

    const requestedLocal = (localId || '').trim();
    if (requestedLocal !== '' && !registry.clients.has(requestedLocal)) {
      this.status = '目标环境不可用，无法发起任务';
      return;
    }
    const targetLocal = requestedLocal || this.selectedLocalId;
    const targetConn = targetLocal ? registry.clients.get(targetLocal) : undefined;
    if (!targetConn || !targetConn.ready) {
      this.status = '目标环境未连接，无法发起任务';
      return;
    }
    const cleanExpectedEnvId = (expectedEnvironmentId || '').trim();
    const targetEnvId = (targetConn.currentEnvironmentId() || '').trim();
    if (cleanExpectedEnvId !== '' && targetEnvId !== cleanExpectedEnvId) {
      this.status = '目标环境身份已变更，无法发起任务';
      return;
    }
    if (
      targetConn.canScope('orchestration:read') !== true ||
      targetConn.canScope('orchestration:operate') !== true
    ) {
      this.status = '当前连接缺少读取议题或发起任务的权限';
      return;
    }
    const requestedProject = (projectId || '').trim();
    if (requestedProject !== '') {
      const scopedList = this.scopedProjects || [];
      const scopedMatch = scopedList.find(
        (p: ScopedProject) => p.localId === targetLocal && p.id === requestedProject
      );
      const shellProjects: ProjectView[] =
        targetConn.shell && Array.isArray(targetConn.shell.projects)
          ? targetConn.shell.projects
          : [];
      const shellMatch = shellProjects.find((p: ProjectView) => p.id === requestedProject);
      if (scopedMatch === undefined && shellMatch === undefined) {
        if (targetLocal !== this.selectedLocalId) {
          this.status = '目标环境项目列表尚未就绪或未找到该项目，无法发起任务';
          return;
        }
        this.status = '未找到目标项目，无法发起任务';
        return;
      }
      if (
        (scopedMatch !== undefined && Boolean(scopedMatch.archivedAt)) ||
        (shellMatch !== undefined && Boolean(shellMatch.archivedAt))
      ) {
        this.status = '目标项目已归档，无法发起任务';
        return;
      }
    }
    const targetGen = targetConn.generationValue();
    const targetSessionRef: Object | undefined = targetConn.sessionAccess;
    const targetSessionSig =
      typeof issueSessionIdentityKey === 'function' ? issueSessionIdentityKey(targetSessionRef) : '';
    const targetPrincipal =
      typeof issueSessionPrincipalKey === 'function' ? issueSessionPrincipalKey(targetSessionRef) : '';
    const sessionMatchesTarget = (): boolean => {
      if (targetSessionSig.length > 0) {
        const liveSig =
          typeof issueSessionIdentityKey === 'function' ? issueSessionIdentityKey(targetConn.sessionAccess) : '';
        if (!liveSig || liveSig !== targetSessionSig) return false;
        if (targetPrincipal.length > 0) {
          const livePrincipal =
            typeof issueSessionPrincipalKey === 'function' ? issueSessionPrincipalKey(targetConn.sessionAccess) : '';
          return livePrincipal === targetPrincipal;
        }
        return targetConn.sessionAccess === targetSessionRef;
      }
      return targetConn.sessionAccess === targetSessionRef;
    };
    const targetStillValid = (): boolean => {
      if (!stillCurrent()) return false;
      if (this.selectedLocalId !== targetLocal) return false;
      if (registry.clients.get(targetLocal) !== targetConn) return false;
      if (!targetConn.ready || targetConn.generationValue() !== targetGen) return false;
      if ((targetConn.currentEnvironmentId() || '').trim() !== targetEnvId) return false;
      if (
        targetConn.canScope('orchestration:read') !== true ||
        targetConn.canScope('orchestration:operate') !== true
      ) {
        return false;
      }
      if (!sessionMatchesTarget()) return false;
      return true;
    };

    try {
      if (targetLocal !== this.selectedLocalId) {
        this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
        try {
          await registry.select(targetLocal);
          if (!stillCurrent()) return;
          this.bindEnvironment();
        } finally {
          this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
        }
      }
      if (!targetStillValid()) return;

      const cleanProjectId = (projectId || '').trim();
      let targetProject = '';
      if (cleanProjectId !== '') {
        const matched = this.scopedProjects.find((p: ScopedProject) =>
          p.localId === targetLocal && p.id === cleanProjectId && !p.archivedAt);
        if (!matched) {
          this.status = '未找到目标项目或项目已归档，无法发起任务';
          return;
        }
        targetProject = matched.id;
      } else {
        const activeProject = this.projectId
          ? this.scopedProjects.find((p: ScopedProject) =>
              p.localId === targetLocal && p.id === this.projectId && !p.archivedAt)
          : undefined;
        const firstProject = this.scopedProjects.find((p: ScopedProject) =>
          p.localId === targetLocal && !p.archivedAt && !p.isScratch) ||
          this.scopedProjects.find((p: ScopedProject) =>
            p.localId === targetLocal && !p.archivedAt);
        targetProject = activeProject ? activeProject.id : (firstProject ? firstProject.id : '');
        if (!targetProject) {
          this.status = '未找到关联项目，请先选择一个项目';
          this.openProjectPicker();
          return;
        }
      }

      const created = await this.beginDraft(targetProject, '', prompt, targetStillValid, false);
      if (
        created === true &&
        targetStillValid() &&
        this.draftMode &&
        this.projectId === targetProject
      ) {
        this.homeTabDetailOpen = false;
        this.workflowThreadReturnTarget = undefined;
        this.issueThreadReturnTarget = undefined;
        this.workflowReturnPage = 'workflows';
        this.page = 'chat';
        void this.loadBranches();
      }
    } catch (reason) {
      if (stillCurrent()) {
        this.status = (reason as Error).message || '无法发起议题 Agent 任务';
      }
    }
  }

  private optionalRegistry(): EnvironmentRegistry | undefined {
    try { return this.registry(); } catch (_) { return undefined; }
  }

  private isWorkflowPageActive(): boolean {
    return this.alive && this.appForeground && (this.page === 'workflows' || this.page === 'workflow-run');
  }

  private workflowsNeedsYouCount(): number {
    return this.workflowBadgeCount;
  }

  private bumpWorkflowSnapshotEpoch(localId: string): void {
    if (!this.workflowSnapshotEpoch) {
      this.workflowSnapshotEpoch = new Map<string, number>();
    }
    this.workflowSnapshotEpoch.set(localId, (this.workflowSnapshotEpoch.get(localId) || 0) + 1);
  }

  private markWorkflowCountUpdated(localId: string): void {
    if (!this.workflowCountUpdatedSeq) {
      this.workflowCountUpdatedSeq = new Map<string, number>();
    }
    this.workflowCountSeq = (this.workflowCountSeq || 0) + 1;
    this.workflowCountUpdatedSeq.set(localId, this.workflowCountSeq);
  }

  private isWorkflowsOffError(error: Object | undefined): boolean {
    return isWorkflowDisabledError(error);
  }

  private isWorkflowAccessOrOffError(error: Object | undefined): boolean {
    return isWorkflowAccessDeniedOrDisabledError(error);
  }

  private updateWorkflowBadgeCount(): void {
    const registry = this.optionalRegistry();
    if (!registry) return;
    const byEnv = new Map<string, WorkflowBadgeCandidate>();
    for (const entry of this.environmentEntries) {
      if (entry.deleting || entry.enabled === false || entry.pendingBase) continue;
      const conn = registry.clients.get(entry.localId);
      if (!conn || !conn.ready || conn.workflowsEnabled !== true ||
        conn.canScope('orchestration:read') !== true) continue;
      const liveEnvId = typeof conn.currentEnvironmentId === 'function' ? (conn.currentEnvironmentId() || '').trim() : '';
      const envKey = liveEnvId || (entry.environmentId || '').trim() || entry.localId;
      const snap = this.workflowSnapshots.get(entry.localId);
      const hasActiveSnap = snap !== undefined && this.workflowUnsubs.has(entry.localId);
      const serverCounts = this.workflowServerCounts ? this.workflowServerCounts.get(entry.localId) : undefined;
      const hasCachedCount = this.workflowCountsCache.has(entry.localId);
      let tier = 1;
      let count = 0;
      if (hasActiveSnap && snap !== undefined) {
        tier = 3;
        count = workflowNeedsYouCount(snap, serverCounts);
      } else if (serverCounts !== undefined) {
        tier = 2;
        count = workflowNeedsYouCount(snap, serverCounts);
      } else if (hasCachedCount) {
        tier = 2;
        count = this.workflowCountsCache.get(entry.localId) || 0;
      } else if (snap !== undefined) {
        tier = 2;
        count = workflowNeedsYouCount(snap);
      }
      const seq = this.workflowCountUpdatedSeq ? (this.workflowCountUpdatedSeq.get(entry.localId) || 0) : 0;
      const lastAt = this.workflowCountsLastAt ? (this.workflowCountsLastAt.get(entry.localId) || 0) : 0;
      const existing = byEnv.get(envKey);
      if (!existing ||
        tier > existing.tier ||
        (tier === existing.tier && seq > existing.seq) ||
        (tier === existing.tier && seq === existing.seq && lastAt > existing.lastAt)) {
        byEnv.set(envKey, { tier, seq, lastAt, count });
      }
    }
    let total = 0;
    byEnv.forEach((candidate: WorkflowBadgeCandidate) => {
      total += candidate.count;
    });
    if (this.workflowBadgeCount !== total) {
      this.workflowBadgeCount = total;
    }
  }

  private stopWorkflowSubscriptionFor(localId: string): void {
    const hadActive = this.workflowUnsubs.has(localId) || this.workflowSubKeys.has(localId);
    const unsub = this.workflowUnsubs.get(localId);
    this.workflowUnsubs.delete(localId);
    this.workflowSubKeys.delete(localId);
    this.workflowLoading.delete(localId);
    if (hadActive) {
      this.bumpWorkflowSnapshotEpoch(localId);
    }
    if (unsub) {
      try { unsub(); } catch (_) {}
    }
  }

  private stopAllWorkflowSubscriptions(): void {
    if (this.workflowUnsubs.size === 0 && this.workflowSubKeys.size === 0 && this.workflowLoading.size === 0) return;
    const stoppedIds = new Set<string>();
    this.workflowUnsubs.forEach((_unsub: () => void, id: string) => stoppedIds.add(id));
    this.workflowSubKeys.forEach((_key: string, id: string) => stoppedIds.add(id));
    const unsubs = Array.from(this.workflowUnsubs.values());
    this.workflowUnsubs.clear();
    this.workflowSubKeys.clear();
    this.workflowLoading.clear();
    stoppedIds.forEach((id: string) => this.bumpWorkflowSnapshotEpoch(id));
    for (const unsub of unsubs) {
      try { unsub(); } catch (_) {}
    }
  }

  private rebuildWorkflowEntries(): void {
    const registry = this.optionalRegistry();
    if (!registry) return;
    const next: WorkflowEnvironmentSnapshotEntry[] = [];
    for (const entry of this.environmentEntries) {
      if (entry.deleting || entry.enabled === false || entry.pendingBase) continue;
      const conn = registry.clients.get(entry.localId);
      const connected = !!conn && conn.ready === true;
      const enabled = connected && conn.workflowsEnabled === true;
      const readable = enabled && conn.canScope('orchestration:read') === true;
      const envId = (conn && conn.currentEnvironmentId()) || entry.environmentId || '';
      next.push({
        localId: entry.localId,
        environmentId: envId,
        label: entry.label || envId || entry.localId,
        connected,
        workflowsEnabled: enabled,
        snapshot: readable ? this.workflowSnapshots.get(entry.localId) : undefined,
        loading: readable && this.workflowLoading.has(entry.localId),
        error: readable ? (this.workflowErrors.get(entry.localId) || '') : ''
      });
    }
    this.workflowEntries = next;
    this.workflowRevision += 1;
    this.updateWorkflowBadgeCount();
  }

  private clearWorkflowStateOnAccessOrOffError(localId: string, conn: T3Client, error: Object | undefined): void {
    this.workflowSnapshots.delete(localId);
    this.workflowCountsCache.delete(localId);
    if (this.workflowServerCounts) this.workflowServerCounts.delete(localId);
    this.workflowCountsFetchedKeys.delete(localId);
    this.workflowCountsLastAt.delete(localId);
    if (this.workflowCountUpdatedSeq) {
      this.workflowCountUpdatedSeq.delete(localId);
    }
    this.bumpWorkflowSnapshotEpoch(localId);
    if (typeof conn.refreshSessionAccess === 'function') {
      void conn.refreshSessionAccess().catch(() => {});
    }
    if (this.isWorkflowsOffError(error) && typeof conn.refreshPeerAccess === 'function') {
      void conn.refreshPeerAccess().then(() => {
        if (this.alive) this.syncWorkflowsLifecycle();
      }).catch(() => {});
    }
  }

  private startWorkflowSubscription(localId: string, conn: T3Client, subKey: string): void {
    this.stopWorkflowSubscriptionFor(localId);
    this.workflowLoading.add(localId);
    this.workflowErrors.delete(localId);
    this.workflowSubKeys.set(localId, subKey);
    try {
      const unsub = conn.subscribeWorkflows(
        (frame: Object): void => {
          if (!this.alive || !this.isWorkflowPageActive() || this.workflowSubKeys.get(localId) !== subKey) return;
          const liveRegistry = this.optionalRegistry();
          const liveConn = liveRegistry ? liveRegistry.clients.get(localId) : undefined;
          if (liveConn !== conn || !liveConn.ready || liveConn.workflowsEnabled !== true ||
            liveConn.canScope('orchestration:read') !== true) return;
          const update = parseWorkflowRunsUpdate(frame);
          const merged = applyWorkflowRunsUpdate(this.workflowSnapshots.get(localId), update);
          this.workflowSnapshots.set(localId, merged);
          this.bumpWorkflowSnapshotEpoch(localId);
          this.workflowLoading.delete(localId);
          this.workflowErrors.delete(localId);
          this.workflowFailedSubKeys.delete(localId);
          const serverCounts = this.workflowServerCounts ? this.workflowServerCounts.get(localId) : undefined;
          const needsYou = workflowNeedsYouCount(merged, serverCounts);
          if (serverCounts === undefined) {
            this.workflowCountsCache.set(localId, needsYou);
          }
          this.markWorkflowCountUpdated(localId);
          this.workflowCountsFetchedKeys.set(localId, subKey + ':1');
          this.rebuildWorkflowEntries();
        },
        (error: Error): void => {
          if (!this.alive || this.workflowSubKeys.get(localId) !== subKey) return;
          this.workflowUnsubs.delete(localId);
          this.workflowSubKeys.delete(localId);
          this.workflowLoading.delete(localId);
          this.workflowFailedSubKeys.set(localId, subKey);
          this.workflowErrors.set(localId, error.message || '工作流订阅失败');
          if (this.isWorkflowAccessOrOffError(error)) {
            this.clearWorkflowStateOnAccessOrOffError(localId, conn, error);
          } else {
            this.bumpWorkflowSnapshotEpoch(localId);
          }
          this.rebuildWorkflowEntries();
        },
        true
      );
      if (this.workflowSubKeys.get(localId) === subKey) {
        this.workflowUnsubs.set(localId, unsub);
      } else {
        try { unsub(); } catch (_) {}
      }
    } catch (error) {
      this.workflowUnsubs.delete(localId);
      this.workflowSubKeys.delete(localId);
      this.workflowLoading.delete(localId);
      this.workflowFailedSubKeys.set(localId, subKey);
      this.workflowErrors.set(localId, (error as Error).message || '无法订阅工作流');
      if (this.isWorkflowAccessOrOffError(error as Object)) {
        this.clearWorkflowStateOnAccessOrOffError(localId, conn, error as Object);
      } else {
        this.bumpWorkflowSnapshotEpoch(localId);
      }
    }
  }

  private refreshWorkflowBadgeCounts(): void {
    if (!this.alive || !this.appForeground) return;
    const registry = this.optionalRegistry();
    if (!registry) return;
    const now = Date.now();
    for (const entry of this.environmentEntries) {
      if (entry.deleting || entry.enabled === false || entry.pendingBase) continue;
      const conn = registry.clients.get(entry.localId);
      const readable = !!conn && conn.ready === true && conn.workflowsEnabled === true &&
        conn.canScope('orchestration:read') === true;
      if (!readable || !conn) continue;
      if (this.workflowUnsubs.has(entry.localId)) continue;
      const envId = conn.currentEnvironmentId() || entry.environmentId || '';
      const countKey = String(conn.generationValue()) + ':' + envId + ':1';
      if (this.workflowCountsInFlight.has(entry.localId)) continue;
      const lastAt = this.workflowCountsLastAt.get(entry.localId) || 0;
      if (this.workflowCountsFetchedKeys.get(entry.localId) === countKey && now - lastAt < 30000) continue;
      if (now - lastAt < 10000) continue;
      this.workflowCountsInFlight.add(entry.localId);
      this.workflowCountsLastAt.set(entry.localId, now);
      const localId = entry.localId;
      const expectedGen = conn.generationValue();
      const startEpoch = this.workflowSnapshotEpoch ? (this.workflowSnapshotEpoch.get(localId) || 0) : 0;
      void conn.workflowCounts().then((raw: Object) => {
        if (!this.alive) return;
        const currentEpoch = this.workflowSnapshotEpoch ? (this.workflowSnapshotEpoch.get(localId) || 0) : 0;
        if (currentEpoch !== startEpoch || this.workflowUnsubs.has(localId)) return;
        const liveRegistry = this.optionalRegistry();
        const liveConn = liveRegistry ? liveRegistry.clients.get(localId) : undefined;
        if (liveConn !== conn || !liveConn.ready || liveConn.workflowsEnabled !== true ||
          liveConn.canScope('orchestration:read') !== true ||
          liveConn.generationValue() !== expectedGen) return;
        const counts = parseWorkflowCounts(raw);
        if (this.workflowServerCounts) this.workflowServerCounts.set(localId, counts);
        this.workflowCountsCache.set(localId, counts.needsYou);
        this.markWorkflowCountUpdated(localId);
        this.workflowCountsFetchedKeys.set(localId, countKey);
        this.updateWorkflowBadgeCount();
      }).catch((error: Object) => {
        if (!this.alive) return;
        const currentEpoch = this.workflowSnapshotEpoch ? (this.workflowSnapshotEpoch.get(localId) || 0) : 0;
        if (currentEpoch !== startEpoch || this.workflowUnsubs.has(localId)) return;
        const liveRegistry = this.optionalRegistry();
        const liveConn = liveRegistry ? liveRegistry.clients.get(localId) : undefined;
        if (liveConn !== conn || liveConn.generationValue() !== expectedGen) return;
        if (this.isWorkflowAccessOrOffError(error)) {
          this.workflowSnapshots.delete(localId);
          this.workflowCountsCache.delete(localId);
          if (this.workflowServerCounts) this.workflowServerCounts.delete(localId);
          this.workflowCountsFetchedKeys.delete(localId);
          if (this.workflowCountUpdatedSeq) {
            this.workflowCountUpdatedSeq.delete(localId);
          }
          this.bumpWorkflowSnapshotEpoch(localId);
          this.rebuildWorkflowEntries();
          if (typeof conn.refreshSessionAccess === 'function') {
            void conn.refreshSessionAccess().catch(() => {});
          }
          if (this.isWorkflowsOffError(error) && typeof conn.refreshPeerAccess === 'function') {
            void conn.refreshPeerAccess().then(() => {
              if (this.alive) this.syncWorkflowsLifecycle();
            }).catch(() => {});
          }
        }
      }).finally(() => {
        this.workflowCountsInFlight.delete(localId);
      });
    }
  }

  private syncIssueSessionRevision(): void {
    const registry = this.optionalRegistry();
    if (!registry) return;
    if (!this.lastIssueSessionRefs) {
      this.lastIssueSessionRefs = new Map<string, Object | undefined>();
    }
    const prevRefs = this.lastIssueSessionRefs;
    const nextRefs = new Map<string, Object | undefined>();
    const parts: string[] = [];
    let refChanged = false;
    const entries = this.environmentEntries || [];
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      if (entry.deleting || entry.enabled === false || entry.pendingBase) continue;
      const conn = registry.clients.get(entry.localId);
      const ready = !!conn && conn.ready === true;
      const gen = conn && typeof conn.generationValue === 'function' ? String(conn.generationValue()) : '-1';
      const envId = conn && typeof conn.currentEnvironmentId === 'function'
        ? (conn.currentEnvironmentId() || '').trim()
        : (entry.environmentId || '').trim();
      const supportsIssues = ready && conn !== undefined && typeof conn.supportsIssues === 'function'
        ? (conn.supportsIssues() ? '1' : '0')
        : '0';
      const canRead = ready && conn !== undefined && typeof conn.canScope === 'function'
        ? String(conn.canScope('orchestration:read'))
        : 'u';
      const canOperate = ready && conn !== undefined && typeof conn.canScope === 'function'
        ? String(conn.canScope('orchestration:operate'))
        : 'u';
      const sessionRef: Object | undefined = conn !== undefined ? conn.sessionAccess : undefined;
      const sessionSig =
        typeof issueSessionIdentityKey === 'function' ? issueSessionIdentityKey(sessionRef) : '';
      if (!prevRefs.has(entry.localId) || prevRefs.get(entry.localId) !== sessionRef) {
        refChanged = true;
      }
      nextRefs.set(entry.localId, sessionRef);
      parts.push(JSON.stringify([
        entry.localId,
        envId,
        entry.label || '',
        ready ? '1' : '0',
        gen,
        supportsIssues,
        canRead,
        canOperate,
        sessionSig
      ]));
    }
    if (!refChanged && prevRefs.size !== nextRefs.size) {
      refChanged = true;
    }
    const nextSig = parts.join('\n');
    const prevSig = typeof this.lastIssueSessionSig === 'string' ? this.lastIssueSessionSig : '';
    if (nextSig !== prevSig || refChanged) {
      this.lastIssueSessionSig = nextSig;
      this.lastIssueSessionRefs = nextRefs;
      this.issueRevision = (this.issueRevision || 0) + 1;
    }
  }

  private syncWorkflowsLifecycle(): void {
    const registry = this.optionalRegistry();
    if (!registry) return;
    this.syncIssueSessionRevision();
    const activeEntries: EnvironmentEntry[] = [];
    const readableKeys = new Map<string, string>();
    const metaParts: string[] = [];
    for (const entry of this.environmentEntries) {
      if (entry.deleting || entry.enabled === false || entry.pendingBase) continue;
      activeEntries.push(entry);
      const conn = registry.clients.get(entry.localId);
      const connected = !!conn && conn.ready === true;
      const rawEnabled = !!conn && conn.workflowsEnabled === true;
      const enabled = connected && rawEnabled;
      const canRead = connected && conn.canScope('orchestration:read') === true;
      const canOperate = connected && conn.canScope('orchestration:operate') === true;
      const readable = enabled && canRead;
      const envId = (conn && conn.currentEnvironmentId()) || entry.environmentId || '';
      const gen = conn ? String(conn.generationValue()) : '0';
      if (readable && conn) {
        readableKeys.set(entry.localId, gen + ':' + envId);
      }
      metaParts.push(entry.localId + ':' + envId + ':' + entry.label + ':' + gen + ':' +
        (connected ? '1' : '0') + ':' + (rawEnabled ? '1' : '0') + ':' +
        (canRead ? '1' : '0') + ':' + (canOperate ? '1' : '0'));
    }

    let stateChanged = false;
    for (const id of Array.from(this.workflowSnapshots.keys())) {
      if (!readableKeys.has(id)) {
        this.workflowSnapshots.delete(id);
        this.bumpWorkflowSnapshotEpoch(id);
        stateChanged = true;
      }
    }
    for (const id of Array.from(this.workflowErrors.keys())) {
      if (!readableKeys.has(id)) {
        this.workflowErrors.delete(id);
        stateChanged = true;
      }
    }
    for (const id of Array.from(this.workflowCountsCache.keys())) {
      if (!readableKeys.has(id)) {
        this.workflowCountsCache.delete(id);
        if (this.workflowServerCounts) this.workflowServerCounts.delete(id);
        this.workflowCountsFetchedKeys.delete(id);
        this.workflowCountsLastAt.delete(id);
        if (this.workflowCountUpdatedSeq) {
          this.workflowCountUpdatedSeq.delete(id);
        }
        this.bumpWorkflowSnapshotEpoch(id);
        stateChanged = true;
      }
    }
    for (const id of Array.from(this.workflowFailedSubKeys.keys())) {
      const nextKey = readableKeys.get(id);
      if (!nextKey || this.workflowFailedSubKeys.get(id) !== nextKey) {
        this.workflowFailedSubKeys.delete(id);
      }
    }

    const metaSignature = metaParts.join('\n');
    if (!this.isWorkflowPageActive()) {
      if (this.workflowUnsubs.size > 0 || this.workflowSubKeys.size > 0 || this.workflowLoading.size > 0) {
        this.stopAllWorkflowSubscriptions();
      }
      if (stateChanged || metaSignature !== this.lastWorkflowAccessSignature) {
        this.lastWorkflowAccessSignature = metaSignature;
        this.workflowRevision += 1;
      }
      if (this.alive && this.appForeground && this.isRootTab()) {
        this.refreshWorkflowBadgeCounts();
      }
      this.updateWorkflowBadgeCount();
      return;
    }

    for (const id of Array.from(this.workflowUnsubs.keys())) {
      const wantedKey = readableKeys.get(id);
      if (!wantedKey || this.workflowSubKeys.get(id) !== wantedKey) {
        this.stopWorkflowSubscriptionFor(id);
        stateChanged = true;
      }
    }
    for (const entry of activeEntries) {
      const subKey = readableKeys.get(entry.localId);
      if (!subKey) continue;
      if (this.workflowUnsubs.has(entry.localId) && this.workflowSubKeys.get(entry.localId) === subKey) continue;
      if (this.workflowFailedSubKeys.get(entry.localId) === subKey) continue;
      const conn = registry.clients.get(entry.localId);
      if (!conn) continue;
      this.startWorkflowSubscription(entry.localId, conn, subKey);
      stateChanged = true;
    }

    if (stateChanged || metaSignature !== this.lastWorkflowMetaSignature ||
      metaSignature !== this.lastWorkflowAccessSignature) {
      this.lastWorkflowMetaSignature = metaSignature;
      this.lastWorkflowAccessSignature = metaSignature;
      this.rebuildWorkflowEntries();
    } else {
      this.updateWorkflowBadgeCount();
    }
  }

  private refreshWorkflows(): void {
    this.stopAllWorkflowSubscriptions();
    this.workflowErrors.clear();
    this.workflowFailedSubKeys.clear();
    this.workflowCountsFetchedKeys.clear();
    this.workflowCountsLastAt.clear();
    this.lastWorkflowMetaSignature = '';
    this.lastWorkflowAccessSignature = '';
    this.syncWorkflowsLifecycle();
  }

  private handleWorkflowAccessOrOffError(
    localId: string,
    sourceClient: T3Client | undefined,
    expectedGen: number,
    error: Object | undefined
  ): void {
    if (!this.alive || !localId) return;
    const registry = this.optionalRegistry();
    const conn = registry ? registry.clients.get(localId) : undefined;
    if (sourceClient !== undefined) {
      if (!conn || conn !== sourceClient || conn.generationValue() !== expectedGen) return;
    }
    const entry = this.environmentEntries.find((item: EnvironmentEntry) => item.localId === localId);
    const envId = (conn && typeof conn.currentEnvironmentId === 'function' ? conn.currentEnvironmentId() : '') ||
      entry?.environmentId || '';
    const gen = conn ? String(conn.generationValue()) : '0';
    this.stopWorkflowSubscriptionFor(localId);
    this.workflowFailedSubKeys.set(localId, gen + ':' + envId);
    const msg = error instanceof Error && error.message.trim() !== ''
      ? error.message.trim()
      : (this.isWorkflowsOffError(error) ? '当前环境已关闭工作流功能' : '当前连接没有查看工作流的权限');
    this.workflowErrors.set(localId, msg);
    if (conn) {
      this.clearWorkflowStateOnAccessOrOffError(localId, conn, error);
    } else {
      this.workflowSnapshots.delete(localId);
      this.workflowCountsCache.delete(localId);
      if (this.workflowServerCounts) this.workflowServerCounts.delete(localId);
      this.workflowCountsFetchedKeys.delete(localId);
      this.workflowCountsLastAt.delete(localId);
      if (this.workflowCountUpdatedSeq) {
        this.workflowCountUpdatedSeq.delete(localId);
      }
      this.bumpWorkflowSnapshotEpoch(localId);
    }
    this.rebuildWorkflowEntries();
  }

  private workflowRunConnection(): T3Client | undefined {
    const registry = this.optionalRegistry();
    if (!this.workflowRunLocalId || !registry) return undefined;
    return registry.clients.get(this.workflowRunLocalId);
  }

  private workflowRunEnvironmentLabel(): string {
    const entry = this.environmentEntries.find((item: EnvironmentEntry) => item.localId === this.workflowRunLocalId);
    const conn = this.workflowRunConnection();
    return entry?.label || conn?.environmentLabel || this.workflowRunEnvironmentId || '环境';
  }

  private workflowRunCanRead(): boolean {
    const conn = this.workflowRunConnection();
    return !!conn && conn.ready === true && conn.canScope('orchestration:read') === true;
  }

  private workflowRunWorkflowsEnabled(): boolean {
    const conn = this.workflowRunConnection();
    return !!conn && conn.workflowsEnabled === true;
  }

  private workflowRunCanOperate(): boolean {
    const conn = this.workflowRunConnection();
    return !!conn && conn.ready === true && conn.canScope('orchestration:operate') === true;
  }

  private workflowSessionId(connection: T3Client | undefined): string {
    if (!connection || !connection.sessionAccess) return '';
    const row = optionalRecord(connection.sessionAccess);
    return row && typeof row.sessionId === 'string' ? row.sessionId.trim() : '';
  }

  private consumePullRequestOpenTarget(token: number): void {
    if (this.prOpenTarget && this.prOpenTarget.nonce === token) {
      this.prOpenTarget = undefined;
    }
  }

  private peerLinkNamesLoadedFor(localId: string, conn: T3Client | undefined): boolean {
    if (!conn || !conn.ready) return false;
    if (conn.peerLinkNamesSnapshot().length > 0) return true;
    return this.workflowPeerLinkNamesLoadedGen.get(localId) === conn.generationValue();
  }

  private markPeerLinkNamesLoaded(localId: string, conn: T3Client, expectedGen: number): void {
    if (conn.ready && conn.generationValue() === expectedGen) {
      this.workflowPeerLinkNamesLoadedGen.set(localId, expectedGen);
    }
  }

  private openWorkflowRun(
    localId: string,
    environmentId: string,
    runId: string,
    returnPage: string = 'workflows'
  ): void {
    if (typeof runId !== 'string' || runId.length === 0) return;
    const resolvedLocalId = localId || this.selectedLocalId;
    const entry = this.environmentEntries.find((item: EnvironmentEntry) => item.localId === resolvedLocalId);
    const registry = this.optionalRegistry();
    const conn = registry ? registry.clients.get(resolvedLocalId) : undefined;
    const resolvedEnvId = environmentId || conn?.currentEnvironmentId() || entry?.environmentId || '';
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = returnPage || 'workflows';
    this.workflowRunHistory = [];
    this.workflowRunLocalId = resolvedLocalId;
    this.workflowRunEnvironmentId = resolvedEnvId;
    this.workflowRunId = runId;
    this.panelOpen = false;
    if (conn && conn.ready && conn.linkedEnvironmentsEnabled()) {
      const prewarmGen = conn.generationValue();
      void conn.refreshPeerLinkNamesLacking([]).then(() => {
        if (!this.alive) return;
        const liveRegistry = this.optionalRegistry();
        if (liveRegistry && liveRegistry.clients.get(resolvedLocalId) === conn) {
          this.markPeerLinkNamesLoaded(resolvedLocalId, conn, prewarmGen);
        }
      }).catch(() => {});
    }
    this.page = 'workflow-run';
  }

  private openWorkflowRunFromPullRequest(
    localId: string,
    environmentId: string,
    runId: string,
    returnPage: string = 'home-pulls'
  ): void {
    this.openWorkflowRun(localId, environmentId, runId, returnPage);
  }

  private openNestedWorkflowRun(runId: string): void {
    if (typeof runId !== 'string' || runId.length === 0 || runId === this.workflowRunId) return;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    if (this.workflowRunId.length > 0) {
      this.workflowRunHistory.push(this.workflowRunId);
    }
    this.workflowRunId = runId;
  }

  private leaveWorkflowRun(): void {
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    if (this.workflowRunHistory.length > 0) {
      const previousRunId = this.workflowRunHistory.pop();
      if (previousRunId !== undefined && previousRunId.length > 0) {
        this.workflowRunId = previousRunId;
        return;
      }
    }
    this.workflowRunId = '';
    const targetReturnPage = this.workflowReturnPage || 'workflows';
    this.workflowReturnPage = 'workflows';
    this.page = targetReturnPage;
  }

  private openWorkflowLabs(): void {
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.homeTabDetailOpen = false;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.settingsSection = 'labs';
    this.page = 'settings';
    void this.refreshSessions();
  }

  private findWorkflowTargetEnvironment(targetEnvId: string): EnvironmentEntry | undefined {
    const wanted = targetEnvId.trim();
    if (!wanted) return undefined;
    const registry = this.optionalRegistry();
    let fallback: EnvironmentEntry | undefined = undefined;
    for (const candidate of this.environmentEntries) {
      if (candidate.deleting || candidate.enabled === false || candidate.pendingBase) continue;
      const conn = registry ? registry.clients.get(candidate.localId) : undefined;
      const liveEnvId = conn && typeof conn.currentEnvironmentId === 'function'
        ? (conn.currentEnvironmentId() || '').trim()
        : '';
      const isReady = !!conn && conn.ready === true;
      const matches = isReady
        ? (liveEnvId ? liveEnvId === wanted : candidate.environmentId === wanted)
        : (candidate.environmentId === wanted || (liveEnvId !== '' && liveEnvId === wanted));
      if (!matches) continue;
      if (isReady) {
        return candidate;
      }
      if (!fallback) {
        fallback = candidate;
      }
    }
    return fallback;
  }

  private resolveWorkflowThreadOpenMode(
    sourceLocalId: string,
    sourceEnvironmentId: string,
    threadId: string,
    remoteEnvironmentId: string,
    requireConfirmedLinked: boolean = false
  ): 'direct' | 'linked' | 'unavailable' {
    const tid = threadId.trim();
    if (!tid) return 'unavailable';
    const registry = this.optionalRegistry();
    if (!registry) return 'unavailable';
    const sourceClient = sourceLocalId ? registry.clients.get(sourceLocalId) : undefined;
    const sourceEntry = this.environmentEntries.find((candidate: EnvironmentEntry) =>
      !candidate.deleting && candidate.localId === sourceLocalId);
    const viaEnvId = (sourceEnvironmentId || sourceClient?.currentEnvironmentId() || sourceEntry?.environmentId || '').trim();
    const targetEnvId = (remoteEnvironmentId || viaEnvId).trim();
    const ownEntry = targetEnvId
      ? this.findWorkflowTargetEnvironment(targetEnvId)
      : sourceEntry;
    const ownClient = ownEntry ? registry.clients.get(ownEntry.localId) : undefined;
    const ownConnected = ownEntry !== undefined && ownClient !== undefined && ownClient.ready === true;
    if ((viaEnvId !== '' && targetEnvId === viaEnvId) ||
      (!targetEnvId && (sourceEntry !== undefined || sourceClient !== undefined))) {
      return 'direct';
    }
    if (ownConnected) {
      return 'direct';
    }
    const linkedEnabled = sourceClient !== undefined && sourceClient.ready === true &&
      sourceClient.linkedEnvironmentsEnabled();
    const knownPeerLinks = sourceClient ? sourceClient.peerLinkNamesSnapshot() : [];
    const confirmedLinked = linkedEnabled &&
      viaEnvId !== '' &&
      targetEnvId !== '' &&
      targetEnvId !== viaEnvId &&
      knownPeerLinks.some((item: PeerLinkName) => item.environmentId === targetEnvId);
    if (confirmedLinked) {
      return 'linked';
    }
    if (ownEntry !== undefined) {
      return 'direct';
    }
    const peerLinksLoaded = this.peerLinkNamesLoadedFor(sourceLocalId, sourceClient);
    if (!requireConfirmedLinked && linkedEnabled && viaEnvId !== '' && targetEnvId !== '' &&
      targetEnvId !== viaEnvId && !peerLinksLoaded) {
      return 'linked';
    }
    return 'unavailable';
  }

  private async openWorkflowThread(
    sourceLocalId: string,
    sourceEnvironmentId: string,
    threadId: string,
    remoteEnvironmentId: string
  ): Promise<void> {
    if (this.busy) return;
    const tid = threadId.trim();
    if (!tid) return;
    const registry = this.optionalRegistry();
    if (!registry) return;
    const sourceClient = sourceLocalId ? registry.clients.get(sourceLocalId) : undefined;
    const sourceEntry = this.environmentEntries.find((candidate: EnvironmentEntry) =>
      !candidate.deleting && candidate.localId === sourceLocalId);
    const viaEnvId = (sourceEnvironmentId || sourceClient?.currentEnvironmentId() || sourceEntry?.environmentId || '').trim();
    const targetEnvId = (remoteEnvironmentId || viaEnvId).trim();
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    const epoch = this.workflowNavEpoch;
    const sourcePage = this.page;
    const sourceRunId = this.workflowRunId;
    const sourceGen = sourceClient ? sourceClient.generationValue() : -1;
    const stillCurrent = (): boolean => {
      if (!this.alive) return false;
      if ((this.workflowNavEpoch || 0) !== epoch) return false;
      if (this.page !== sourcePage) return false;
      if (this.workflowRunId !== sourceRunId) return false;
      if (sourceClient) {
        const liveRegistry = this.optionalRegistry();
        const liveConn = liveRegistry ? liveRegistry.clients.get(sourceLocalId) : undefined;
        if (liveConn !== sourceClient || liveConn.generationValue() !== sourceGen) return false;
      }
      return true;
    };
    const findOwnEntry = (): EnvironmentEntry | undefined => targetEnvId
      ? this.findWorkflowTargetEnvironment(targetEnvId)
      : sourceEntry;
    const isConfirmedLinked = (): boolean => sourceClient !== undefined &&
      sourceClient.ready === true &&
      sourceClient.linkedEnvironmentsEnabled() &&
      viaEnvId !== '' &&
      targetEnvId !== '' &&
      targetEnvId !== viaEnvId &&
      sourceClient.peerLinkNamesSnapshot().some((item: PeerLinkName) => item.environmentId === targetEnvId);

    const initialOwnEntry = findOwnEntry();
    const initialOwnClient = initialOwnEntry ? registry.clients.get(initialOwnEntry.localId) : undefined;
    const initialOwnConnected = initialOwnEntry !== undefined && initialOwnClient !== undefined && initialOwnClient.ready === true;
    const isCrossEnv = targetEnvId !== '' && viaEnvId !== '' && targetEnvId !== viaEnvId;
    if (isCrossEnv && !initialOwnConnected && !isConfirmedLinked() && sourceClient && sourceClient.ready) {
      try {
        await sourceClient.refreshPeerLinkNamesLacking([targetEnvId]);
        if (sourceClient.ready && sourceClient.generationValue() === sourceGen) {
          this.markPeerLinkNamesLoaded(sourceLocalId, sourceClient, sourceGen);
        }
      } catch (_) {}
      if (!stillCurrent()) return;
    }

    const mode = this.resolveWorkflowThreadOpenMode(sourceLocalId, viaEnvId, tid, remoteEnvironmentId, true);
    if (mode === 'direct') {
      const ownEntry = findOwnEntry();
      const targetLocalId = ownEntry ? ownEntry.localId : sourceLocalId;
      const scoped = this.scopedThreads.find((t: ScopedThread) => t.localId === targetLocalId && t.id === tid);
      const returnTarget: WorkflowThreadReturnTarget | undefined = sourcePage === 'workflow-run' && sourceRunId.length > 0
        ? {
            localId: this.workflowRunLocalId || sourceLocalId,
            environmentId: this.workflowRunEnvironmentId || viaEnvId,
            runId: sourceRunId,
            history: this.workflowRunHistory ? this.workflowRunHistory.slice() : [],
            returnPage: this.workflowReturnPage || 'workflows'
          }
        : undefined;
      const prepareChatCommit = (): void => {
        this.panelOpen = false;
        this.sideThreadReturnStack = [];
        this.pendingScrollRestore = undefined;
        this.workflowThreadReturnTarget = returnTarget;
        this.issueThreadReturnTarget = undefined;
        this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      };
      try {
        if (scoped) {
          await this.openScopedThread(scoped, () => stillCurrent(), prepareChatCommit);
          return;
        }
        if (targetLocalId && registry.clients.has(targetLocalId)) {
          this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
          this.pendingEnvSelectLocalId = targetLocalId;
          this.pendingEnvSelectThreadId = tid;
          try {
            await registry.select(targetLocalId);
            if (!stillCurrent()) return;
            this.bindEnvironment();
          } finally {
            this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
            if (this.preservePageDuringEnvSelectDepth === 0) {
              this.pendingEnvSelectLocalId = '';
              this.pendingEnvSelectThreadId = '';
            }
          }
        }
        if (!stillCurrent()) return;
        const targetClient = registry.clients.get(targetLocalId);
        const targetGen = targetClient ? targetClient.generationValue() : -1;
        const targetStillValid = (): boolean => {
          if (!stillCurrent()) return false;
          if (targetLocalId && this.selectedLocalId !== targetLocalId) return false;
          if (targetClient) {
            const live = registry.clients.get(targetLocalId);
            if (live !== targetClient || live.generationValue() !== targetGen) return false;
          }
          return true;
        };
        if (!targetStillValid()) return;
        if (!targetClient || targetClient.ready) {
          await this.watch(tid, false, targetStillValid, prepareChatCommit);
        } else {
          this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
          if (typeof targetClient.selectPendingThread === 'function') {
            targetClient.selectPendingThread(tid);
          }
          prepareChatCommit();
          if (typeof this.resetChatForPendingThread === 'function') {
            this.resetChatForPendingThread(tid, '', '', '', '', '', targetClient);
          } else {
            this.messages = [];
            if (this.source && typeof this.source.update === 'function') this.source.update([]);
            this.renderedThreadKey = '';
            this.lastAutoWatchKey = '';
            this.draftMode = false;
            this.threadId = tid;
            this.page = 'chat';
          }
          if (!targetClient.connectionPending && typeof registry.reconnect === 'function') {
            void registry.reconnect(targetLocalId).catch(() => {});
          }
        }
      } catch (error) {
        if (stillCurrent()) {
          this.status = (error as Error).message || '无法打开工作流会话';
        }
      }
      return;
    }
    if (mode === 'linked' && sourceClient && targetEnvId && isConfirmedLinked()) {
      let label = sourceClient.peerLinkLabel(targetEnvId);
      if (!label) {
        try {
          const names = await sourceClient.refreshPeerLinkNamesLacking([targetEnvId]);
          if (sourceClient.ready && sourceClient.generationValue() === sourceGen) {
            this.markPeerLinkNamesLoaded(sourceLocalId, sourceClient, sourceGen);
          }
          if (!stillCurrent()) return;
          const matched = names.find((item: PeerLinkName) => item.environmentId === targetEnvId);
          if (matched && matched.label) label = matched.label;
        } catch (_) {
          if (!stillCurrent()) return;
        }
        if (!isConfirmedLinked()) {
          this.status = '当前环境未链接目标环境';
          return;
        }
      }
      if (!stillCurrent()) return;
      this.linkedThreadTarget = {
        viaLocalId: sourceLocalId,
        viaEnvironmentId: viaEnvId,
        viaLabel: sourceEntry?.label || sourceClient.environmentLabel || viaEnvId || '来源环境',
        environmentId: targetEnvId,
        threadId: tid,
        label: label || targetEnvId
      };
      this.linkedConnecting = false;
      this.linkedConnectNotice = '';
      this.linkedConnectError = false;
      this.linkedThreadReturnPage = this.page === 'workflow-run' ? 'workflow-run' : 'workflows';
      this.panel = 'linked-thread';
      this.panelOpen = true;
      return;
    }
    this.status = '当前环境未链接目标环境';
  }

  private openWorkflowSubject(localId: string, environmentId: string, subject: WorkflowRunSubject): void {
    const pr = workflowReferencePullRequest(subject);
    if (pr !== null) {
      const registry = this.optionalRegistry();
      const targetLocalId = (localId || '').trim();
      const conn = targetLocalId && registry ? registry.clients.get(targetLocalId) : undefined;
      const expectedEnvId = (environmentId || '').trim();
      const liveEnvId = conn ? (conn.currentEnvironmentId() || '').trim() : '';
      if (conn && conn.ready && expectedEnvId !== '' && liveEnvId === expectedEnvId) {
        this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        this.workflowThreadReturnTarget = undefined;
        this.issueThreadReturnTarget = undefined;
        this.issueOpenTarget = undefined;
        this.workflowReturnPage = 'workflows';
        this.panelOpen = false;
        this.prOpenTarget = {
          localId: targetLocalId,
          environmentId: expectedEnvId,
          projectId: pr.projectId,
          repository: pr.repository,
          number: pr.number,
          host: pr.host || '',
          title: subject.title || '',
          url: subject.url || '',
          nonce: ++this.prOpenNonce
        };
        this.page = 'home-pulls';
        return;
      }
      const fallbackUrl = workflowSafeWebUrl(subject.url);
      if (fallbackUrl !== null) {
        void this.openExternalUrl(fallbackUrl);
        return;
      }
      this.status = '对应环境未连接，无法打开拉取请求';
      return;
    }
    const issue = workflowReferenceIssue(subject);
    if (issue !== null) {
      const registry = this.optionalRegistry();
      const targetLocalId = (localId || '').trim();
      const conn = targetLocalId && registry ? registry.clients.get(targetLocalId) : undefined;
      const expectedEnvId = (environmentId || '').trim();
      const liveEnvId = conn ? (conn.currentEnvironmentId() || '').trim() : '';
      if (conn && conn.ready && expectedEnvId !== '' && liveEnvId === expectedEnvId && conn.supportsIssues()) {
        this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
        this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
        this.workflowThreadReturnTarget = undefined;
        this.issueThreadReturnTarget = undefined;
        this.prOpenTarget = undefined;
        this.workflowReturnPage = 'workflows';
        this.panelOpen = false;
        this.issueOpenTarget = {
          localId: targetLocalId,
          environmentId: expectedEnvId,
          projectId: issue.projectId,
          tracker: issue.tracker,
          scope: issue.scope,
          key: issue.key,
          host: issue.host || '',
          title: subject.title || '',
          url: subject.url || '',
          nonce: ++this.issueOpenNonce
        };
        this.page = 'home-issues';
        return;
      }
      const fallbackUrl = workflowSafeWebUrl(subject.url);
      if (fallbackUrl !== null) {
        void this.openExternalUrl(fallbackUrl);
        return;
      }
      this.status = '对应环境未连接或不支持议题，无法打开议题';
      return;
    }
    const threadId = workflowReferenceThreadId(subject);
    if (threadId !== null) {
      const addr = subject.address !== null ? optionalRecord(subject.address) : undefined;
      const remoteEnvId = addr && typeof addr.environmentId === 'string' ? addr.environmentId.trim() : '';
      void this.openWorkflowThread(localId, environmentId, threadId, remoteEnvId);
      return;
    }
    const safeUrl = workflowSafeWebUrl(subject.url);
    if (safeUrl !== null) {
      void this.openExternalUrl(safeUrl);
      return;
    }
    this.status = '暂不支持直接打开此主题';
  }

  private consumeIssueOpenTarget(token: number): void {
    if (this.issueOpenTarget && this.issueOpenTarget.nonce === token) {
      this.issueOpenTarget = undefined;
    }
  }

  private openWorkflowRunFromIssue(
    localId: string,
    environmentId: string,
    runId: string,
    returnPage: 'home-issues' | 'issues' | 'project-issues' = 'home-issues'
  ): void {
    this.openWorkflowRun(localId, environmentId, runId, returnPage);
  }

  private async openIssueLinkedThread(
    localId: string,
    environmentId: string,
    threadId: string,
    returnPage: 'home-issues' | 'issues' | 'project-issues'
  ): Promise<void> {
    if (this.busy) return;
    const tid = (threadId || '').trim();
    const targetLocalId = (localId || '').trim();
    const expectedEnvId = (environmentId || '').trim();
    if (!tid || !targetLocalId) return;
    const registry = this.optionalRegistry();
    if (!registry) return;
    const sourceClient = registry.clients.get(targetLocalId);
    if (!sourceClient) {
      this.status = '对应环境不可用，无法打开关联会话';
      return;
    }
    const liveEnvId = typeof sourceClient.currentEnvironmentId === 'function'
      ? (sourceClient.currentEnvironmentId() || '').trim()
      : '';
    if (expectedEnvId !== '') {
      if (sourceClient.ready) {
        if (liveEnvId !== expectedEnvId) {
          this.status = '环境身份已变化，无法打开关联会话';
          return;
        }
      } else {
        const entry = this.environmentEntries.find((item: EnvironmentEntry) =>
          !item.deleting && item.localId === targetLocalId);
        const effectiveEnvId = liveEnvId || (entry?.environmentId || '').trim();
        if (effectiveEnvId !== expectedEnvId) {
          this.status = '环境身份不匹配，无法打开关联会话';
          return;
        }
      }
    }
    if (sourceClient.ready && sourceClient.canScope('orchestration:read') !== true) {
      this.status = '缺少读取权限，无法打开关联会话';
      return;
    }
    const navEpoch = (this.issueNavEpoch || 0) + 1;
    this.issueNavEpoch = navEpoch;
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    const sourcePage = this.page;
    const sourceGen = sourceClient.generationValue();
    const sourceSessionRef: Object | undefined = sourceClient.sessionAccess;
    const sourceSessionSig =
      typeof issueSessionIdentityKey === 'function' ? issueSessionIdentityKey(sourceSessionRef) : '';
    const sourceSessionPrincipal =
      typeof issueSessionPrincipalKey === 'function' ? issueSessionPrincipalKey(sourceSessionRef) : '';
    const stillCurrent = (): boolean => {
      if (!this.alive) return false;
      if ((this.issueNavEpoch || 0) !== navEpoch) return false;
      if (this.page !== sourcePage) return false;
      const liveRegistry = this.optionalRegistry();
      const liveConn = liveRegistry ? liveRegistry.clients.get(targetLocalId) : undefined;
      if (liveConn !== sourceClient || liveConn.generationValue() !== sourceGen) return false;
      if (expectedEnvId !== '' && liveConn.ready) {
        const currentEnvId = typeof liveConn.currentEnvironmentId === 'function'
          ? (liveConn.currentEnvironmentId() || '').trim()
          : '';
        if (currentEnvId !== expectedEnvId) return false;
      }
      if (liveConn.ready && liveConn.canScope('orchestration:read') !== true) return false;
      const liveSessionRef: Object | undefined = liveConn.sessionAccess;
      const liveSessionSig =
        typeof issueSessionIdentityKey === 'function' ? issueSessionIdentityKey(liveSessionRef) : '';
      const liveSessionPrincipal =
        typeof issueSessionPrincipalKey === 'function' ? issueSessionPrincipalKey(liveSessionRef) : '';
      if (sourceSessionSig.length > 0) {
        if (liveSessionSig !== sourceSessionSig) return false;
        if (sourceSessionPrincipal.length > 0) {
          if (liveSessionPrincipal !== sourceSessionPrincipal) return false;
        } else if (liveSessionRef !== sourceSessionRef) {
          return false;
        }
      } else if (liveSessionRef !== sourceSessionRef) {
        return false;
      }
      return true;
    };
    const prepareChatCommit = (): void => {
      this.panelOpen = false;
      this.sideThreadReturnStack = [];
      this.pendingScrollRestore = undefined;
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = { returnPage };
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    };
    const scoped = this.scopedThreads.find((t: ScopedThread) => t.localId === targetLocalId && t.id === tid);
    try {
      if (scoped) {
        await this.openScopedThread(scoped, () => stillCurrent(), prepareChatCommit);
        return;
      }
      if (registry.clients.has(targetLocalId)) {
        this.preservePageDuringEnvSelectDepth = (this.preservePageDuringEnvSelectDepth || 0) + 1;
        this.pendingEnvSelectLocalId = targetLocalId;
        this.pendingEnvSelectThreadId = tid;
        try {
          await registry.select(targetLocalId);
          if (!stillCurrent()) return;
          this.bindEnvironment();
        } finally {
          this.preservePageDuringEnvSelectDepth = Math.max(0, (this.preservePageDuringEnvSelectDepth || 0) - 1);
          if (this.preservePageDuringEnvSelectDepth === 0) {
            this.pendingEnvSelectLocalId = '';
            this.pendingEnvSelectThreadId = '';
          }
        }
      }
      if (!stillCurrent()) return;
      const targetClient = registry.clients.get(targetLocalId);
      const targetGen = targetClient ? targetClient.generationValue() : -1;
      const targetStillValid = (): boolean => {
        if (!stillCurrent()) return false;
        if (targetLocalId && this.selectedLocalId !== targetLocalId) return false;
        if (targetClient) {
          const live = registry.clients.get(targetLocalId);
          if (live !== targetClient || live.generationValue() !== targetGen) return false;
        }
        return true;
      };
      if (!targetStillValid()) return;
      if (!targetClient || targetClient.ready) {
        await this.watch(tid, false, targetStillValid, prepareChatCommit);
      } else {
        this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
        if (typeof targetClient.selectPendingThread === 'function') {
          targetClient.selectPendingThread(tid);
        }
        prepareChatCommit();
        if (typeof this.resetChatForPendingThread === 'function') {
          this.resetChatForPendingThread(tid, '', '', '', '', '', targetClient);
        } else {
          this.messages = [];
          if (this.source && typeof this.source.update === 'function') this.source.update([]);
          this.renderedThreadKey = '';
          this.lastAutoWatchKey = '';
          this.draftMode = false;
          this.threadId = tid;
          this.page = 'chat';
        }
        if (!targetClient.connectionPending && typeof registry.reconnect === 'function') {
          void registry.reconnect(targetLocalId).catch(() => {});
        }
      }
    } catch (error) {
      if (stillCurrent()) {
        this.status = (error as Error).message || '无法打开关联会话';
      }
    }
  }

  private isStandaloneIssueTrackerHost(host: string): boolean {
    const normalized = (host || '').trim().toLowerCase();
    if (!normalized) return false;
    let hostName = '';
    if (normalized.startsWith('[')) {
      const closeIdx = normalized.indexOf(']');
      if (closeIdx < 0) return false;
      hostName = normalized.slice(0, closeIdx + 1);
    } else {
      hostName = normalized.split(':')[0].replace(/\.+$/, '');
    }
    if (!hostName) return false;
    if (!hostName.startsWith('[') && !hostName.includes('.') && !isGitHostIssueTracker(hostName)) {
      return true;
    }
    return (
      hostName === 'linear.app' ||
      hostName.endsWith('.linear.app') ||
      hostName === 'atlassian.net' ||
      hostName.endsWith('.atlassian.net') ||
      hostName === 'atlassian.com' ||
      hostName.endsWith('.atlassian.com') ||
      hostName === 'jira.com' ||
      hostName.endsWith('.jira.com')
    );
  }

  private normalizeHttpAuthority(rawHost: string, scheme: string = 'https'): string {
    let authority = (rawHost || '').trim();
    if (!authority) return '';
    const atIdx = authority.lastIndexOf('@');
    if (atIdx >= 0) {
      authority = authority.slice(atIdx + 1).trim();
    }
    if (!authority) return '';
    const normalizedScheme = (scheme || 'https').trim().toLowerCase().replace(/:$/, '');
    const defaultPort = normalizedScheme === 'http' ? '80' : '443';
    let hostPart = '';
    let portPart = '';
    if (authority.startsWith('[')) {
      const closeIdx = authority.indexOf(']');
      if (closeIdx < 0) return '';
      hostPart = authority.slice(0, closeIdx + 1).toLowerCase();
      const rest = authority.slice(closeIdx + 1);
      if (rest.length > 0) {
        if (!rest.startsWith(':')) return '';
        portPart = rest.slice(1).trim();
      }
    } else {
      const colonIdx = authority.indexOf(':');
      if (colonIdx >= 0) {
        if (authority.indexOf(':', colonIdx + 1) >= 0) {
          return '';
        }
        hostPart = authority.slice(0, colonIdx).trim().toLowerCase().replace(/\.+$/, '');
        portPart = authority.slice(colonIdx + 1).trim();
      } else {
        hostPart = authority.toLowerCase().replace(/\.+$/, '');
      }
    }
    if (!hostPart) return '';
    if (portPart.length > 0) {
      if (!/^\d+$/.test(portPart)) return '';
      const portNum = Number(portPart);
      if (!Number.isSafeInteger(portNum) || portNum < 1 || portNum > 65535) return '';
      const canonicalPort = String(portNum);
      if (canonicalPort === defaultPort) {
        return hostPart;
      }
      return hostPart + ':' + canonicalPort;
    }
    return hostPart;
  }

  private extractSafeUrlScheme(rawUrl: string): string {
    const safe = issueSafeWebUrl(rawUrl);
    if (safe === null) return '';
    const match = /^(https?):\/\//i.exec(safe);
    return match && match[1] ? match[1].toLowerCase() : '';
  }

  private extractSafeUrlAuthority(rawUrl: string): string {
    const safe = issueSafeWebUrl(rawUrl);
    if (safe === null) return '';
    const match = /^(https?):\/\/([^\/?#]+)/i.exec(safe);
    if (!match || !match[1] || !match[2]) return '';
    return this.normalizeHttpAuthority(match[2], match[1]);
  }

  private openPullRequestFromIssue(
    localId: string,
    environmentId: string,
    projectId: string,
    repository: string,
    number: number,
    host: string,
    url: string
  ): void {
    const registry = this.optionalRegistry();
    const targetLocalId = (localId || '').trim();
    const expectedEnvId = (environmentId || '').trim();
    const cleanRepo = (repository || '').trim();
    const cleanProjectId = (projectId || '').trim();
    const cleanHost = (host || '').trim();
    const safeScheme = this.extractSafeUrlScheme(url || '') || 'https';
    const urlAuthority = this.extractSafeUrlAuthority(url || '');
    const normalizedHost = this.normalizeHttpAuthority(cleanHost, safeScheme);
    const isShortGitTrackerName =
      cleanHost !== '' &&
      normalizedHost !== '' &&
      !normalizedHost.includes(':') &&
      !normalizedHost.startsWith('[') &&
      !normalizedHost.includes('.') &&
      isGitHostIssueTracker(normalizedHost);
    const invalidHostFormat = cleanHost !== '' && normalizedHost === '';
    const standaloneHost =
      this.isStandaloneIssueTrackerHost(cleanHost) ||
      ((normalizedHost === '' || isShortGitTrackerName) && this.isStandaloneIssueTrackerHost(urlAuthority));
    const hostMismatchesPrUrl =
      normalizedHost !== '' &&
      !isShortGitTrackerName &&
      urlAuthority !== '' &&
      normalizedHost !== urlAuthority;
    const conn = targetLocalId && registry ? registry.clients.get(targetLocalId) : undefined;
    const liveEnvId = conn ? (conn.currentEnvironmentId() || '').trim() : '';
    const connCanReadPr = conn !== undefined && conn.canScope('orchestration:read') !== false;
    const resolvedHost = isShortGitTrackerName
      ? urlAuthority
      : (normalizedHost || cleanHost);
    if (
      !standaloneHost &&
      !invalidHostFormat &&
      !hostMismatchesPrUrl &&
      conn &&
      conn.ready &&
      connCanReadPr &&
      expectedEnvId !== '' &&
      liveEnvId === expectedEnvId &&
      cleanProjectId !== '' &&
      cleanRepo !== '' &&
      Number.isSafeInteger(number) &&
      number > 0
    ) {
      this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
      this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
      this.workflowThreadReturnTarget = undefined;
      this.issueThreadReturnTarget = undefined;
      this.issueOpenTarget = undefined;
      this.workflowReturnPage = 'workflows';
      this.panelOpen = false;
      this.prOpenTarget = {
        localId: targetLocalId,
        environmentId: expectedEnvId,
        projectId: cleanProjectId,
        repository: cleanRepo,
        number,
        host: resolvedHost,
        title: '',
        url: url || '',
        nonce: ++this.prOpenNonce
      };
      this.page = 'home-pulls';
      return;
    }
    const fallbackUrl = issueSafeWebUrl(url);
    if (fallbackUrl !== null) {
      void this.openExternalUrl(fallbackUrl);
      return;
    }
    this.status = standaloneHost || invalidHostFormat || hostMismatchesPrUrl
      ? '该拉取请求不支持在应用内打开'
      : '对应环境未连接，无法打开拉取请求';
  }

  private openIssueTrackerSettings(): void {
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.homeTabDetailOpen = false;
    this.prOpenTarget = undefined;
    this.issueOpenTarget = undefined;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.settingsSection = 'issue-trackers';
    this.page = 'settings';
    void this.refreshSessions();
  }

  private handleIssueAccessOrUnavailableError(
    localId: string,
    sourceClient: T3Client,
    clientGen: number,
    error: Object
  ): void {
    if (!this.alive || !localId) return;
    const registry = this.optionalRegistry();
    const conn = registry ? registry.clients.get(localId) : undefined;
    if (!conn || conn !== sourceClient || conn.generationValue() !== clientGen) return;
    const authErr = isIssueAuthorizationError(error);
    const unavailErr = isIssueUnavailableError(error);
    if (authErr) {
      void conn.refreshSessionAccess().catch(() => {});
    }
    if (authErr || unavailErr) {
      this.issueRevision = (this.issueRevision || 0) + 1;
    }
  }

  private hasEnabledEnvironment(): boolean {
    return this.environmentEntries.some((entry: EnvironmentEntry) => !entry.deleting && entry.enabled !== false);
  }
  private homeWaitingForFirstSnapshot(): boolean {
    return this.loaded && this.hasEnabledEnvironment() && this.scopedThreads.length === 0 &&
      !this.anyEnvironmentHasShell &&
      (this.restoringEnvironments || this.reconnectingCount > 0 || this.anyEnvironmentReady);
  }
  private homeAllOfflineWithoutCache(): boolean {
    return this.loaded && this.hasEnabledEnvironment() && this.scopedThreads.length === 0 &&
      !this.anyEnvironmentHasShell && !this.anyEnvironmentReady &&
      !this.restoringEnvironments && this.reconnectingCount === 0;
  }
  private homeThreadListLoading(): boolean {
    return !this.loaded || (this.scopedThreads.length === 0 && !this.anyEnvironmentLiveSynced &&
      (this.restoringEnvironments || this.reconnectingCount > 0));
  }
  private homeShowReconnectingHeader(): boolean {
    if (this.clientOffline) return false;
    return this.scopedThreads.length > 0 && (this.restoringEnvironments || this.reconnectingCount > 0);
  }
  private homeShowOfflineHeader(): boolean {
    if (this.clientOffline && this.scopedThreads.length > 0) return true;
    return this.scopedThreads.length > 0 && !this.restoringEnvironments &&
      this.reconnectingCount === 0 && this.offlineCount > 0;
  }
  private homeConnectionLabel(): string {
    if (this.clientOffline) return '当前离线';
    if (this.restoringEnvironments || this.reconnectingCount > 0) {
      const count = this.reconnectingCount > 0 ? this.reconnectingCount : 1;
      return count > 1 ? ('正在重连 ' + count + ' 个环境') : '正在重连环境';
    }
    return this.offlineCount > 1 ? (this.offlineCount + ' 个环境离线') : '工作环境离线';
  }
  private showChatStatusBanner(): boolean {
    if (!this.status || this.status === '会话已同步' || this.status === '已连接' || this.status === '未连接') {
      return false;
    }
    if (!this.draftMode && !this.ready && (client.reconnectPending || this.clientOffline || this.suppressReconnectUi)) {
      return false;
    }
    if (this.status === '正在鉴权' || this.status === '正在连接与校验服务器' ||
      this.status === '正在通过 T3 Connect 授权' || this.status === '正在连接中继环境' ||
      this.status === '正在同步会话' || this.status === '正在重新连接' ||
      this.status === '后台已暂停连接，任务在服务端继续' || this.status.startsWith('任务状态') ||
      this.status === '正在提交' || this.status === '指令已确认，请等待回复' ||
      this.status === '附件已上传，发送指令时附带') {
      return false;
    }
    return true;
  }
  private showHomeStatusBanner(): boolean {
    if (!this.status || this.homeShowReconnectingHeader() || this.homeWaitingForFirstSnapshot()) return false;
    if (this.status === '会话已同步' || this.status === '已连接' || this.status === '未连接' ||
      this.status === '正在鉴权' || this.status === '正在连接与校验服务器' ||
      this.status === '正在通过 T3 Connect 授权' || this.status === '正在连接中继环境' ||
      this.status === '正在同步会话' || this.status === '正在重新连接' ||
      this.status === '后台已暂停连接，任务在服务端继续' || this.status.startsWith('任务状态')) {
      return false;
    }
    return true;
  }

  @Builder
  iconButton(icon: Resource, label: string, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Image(icon).width(21).height(21)
    }.width(44).height(44).backgroundColor(Color.Transparent).borderRadius(22)
      .accessibilityText(label).onClick(action)
  }

  @Builder
  emptyState(title: string, detail: string) {
    Column({ space: Space.xs }) {
      Text(title).fontSize(FontSize.title).fontWeight(Weight.bold).lineHeight(LineHeight.title)
        .fontColor($r('app.color.ink')).textAlign(TextAlign.Center)
      Text(detail).fontSize(FontSize.body).lineHeight(LineHeight.body)
        .fontColor($r('app.color.muted')).textAlign(TextAlign.Center)
    }.width('100%').padding(Space.lg)
  }

  @Builder
  attachmentActionsMenu() {
    Menu() {
      if (this.selectedAttachment && canSaveToPhotoGallery(
        this.selectedAttachment.name,
        this.selectedAttachment.mimeType,
        this.attachmentMediaKind(this.selectedAttachment)
      )) {
        MenuItem({ content: '保存到相册' }).onClick(() => { void this.saveAttachmentToGallery(false); })
      }
      MenuItem({ content: '保存到文件' }).onClick(() => { void this.saveAttachment(); })
      MenuItem({ content: '分享' }).onClick(() => { void this.shareAttachment(); })
      if (this.attachmentPreviewUrl && /^https?:\/\//i.test(this.attachmentPreviewUrl)) {
        MenuItem({ content: '复制预览链接' }).onClick(() => { void this.copy(this.attachmentPreviewUrl); })
      }
    }
  }

  @Builder
  markdownMediaActionsMenu() {
    Menu() {
      if (this.markdownPreviewCanSaveGallery()) {
        MenuItem({ content: '保存到相册' }).onClick(() => { void this.saveMarkdownMediaToGallery(false); })
      }
      MenuItem({ content: '保存到文件' }).onClick(() => { void this.saveMarkdownMediaToFile(); })
      MenuItem({ content: '分享' }).onClick(() => { void this.shareMarkdownMedia(); })
      if (mediaCopyValue(this.markdownImagePath, this.markdownImageUrl)) {
        MenuItem({ content: mediaCopyLabel(this.markdownImagePath, this.markdownImageUrl) })
          .onClick(() => {
            const target = mediaCopyValue(this.markdownImagePath, this.markdownImageUrl);
            if (target) void this.copy(target);
          })
      }
    }
  }

  @Builder
  panelContent() {
    if (this.panel === 'attachment' && this.selectedAttachment) {
      Column() {
        TopBar({
          title: this.selectedAttachment.name,
          subtitle: this.selectedAttachment.mimeType + ' · ' + Math.ceil(this.selectedAttachment.sizeBytes / 1024) + ' KB',
          showBack: true,
          closeStyle: true,
          onBack: () => { this.panelOpen = false; }
        }) {
          Button({ type: ButtonType.Circle, stateEffect: true }) {
            Image($r('app.media.ui_more'))
              .width(Sizes.icon)
              .height(Sizes.icon)
              .objectFit(ImageFit.Contain)
              .draggable(false)
              .accessibilityLevel('no')
          }
          .width(Sizes.iconHit)
          .height(Sizes.iconHit)
          .backgroundColor(Color.Transparent)
          .accessibilityText('附件操作')
          .bindMenu(this.attachmentActionsMenu())
        }
        if (this.attachmentPreviewUrl && (this.selectedAttachment.mimeType === 'text/html' || isHtml(this.selectedAttachment.name))) {
          Column({ space: Space.sm }) {
            Column() {
              HtmlRenderWebView({
                uri: this.attachmentPreviewUrl,
                title: this.selectedAttachment.name,
                nested: false,
                isHtmlRender: false,
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); }
              })
            }
            .width('100%')
            .layoutWeight(1)
            .backgroundColor($r('app.color.card'))
            .borderRadius(Radius.card)
            .clip(true)
            Row({ space: Space.xs }) {
              Column() {
                AppButton({
                  label: this.busy ? '保存中…' : '保存到文件',
                  kind: 'primary',
                  fill: true,
                  disabled: this.busy,
                  onTap: () => { void this.saveAttachment(); }
                })
              }.layoutWeight(1)
              Column() {
                AppButton({
                  label: '分享',
                  kind: 'secondary',
                  fill: true,
                  disabled: this.busy,
                  onTap: () => { void this.shareAttachment(); }
                })
              }.layoutWeight(1)
            }.width('100%')
            if (this.attachmentStatus) {
              Text(this.attachmentStatus).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
            }
          }.layoutWeight(1).width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.md }).alignItems(HorizontalAlign.Start)
        } else {
          Scroll() {
            Column({ space: Space.sm }) {
              if ((this.selectedAttachment.type === 'image' || this.attachmentMediaKind(this.selectedAttachment) === 'image') && this.attachmentPreviewUrl) {
                Image(this.attachmentPreviewUrl).width('100%').constraintSize({ maxHeight: 420 })
                  .objectFit(ImageFit.Contain).backgroundColor($r('app.color.card')).borderRadius(Radius.card)
                  .onError(() => {
                    const failedUrl = this.attachmentPreviewUrl;
                    const att = this.selectedAttachment;
                    if (att && /^https?:\/\//i.test(failedUrl)) {
                      void this.downloadMediaToLocalCache(client, failedUrl, 'image', att.name, 't3-attachment://' + att.id).then((localUri: string) => {
                        if (this.attachmentPreviewUrl === failedUrl && localUri) this.attachmentPreviewUrl = localUri;
                      }).catch((err: Error) => { this.attachmentStatus = err.message || '图片加载失败'; });
                    }
                  })
              }
              if ((this.selectedAttachment.mimeType.startsWith('video/') || this.attachmentMediaKind(this.selectedAttachment) === 'video') && this.attachmentPreviewUrl) {
                Video({ src: this.attachmentPreviewUrl }).width('100%').height(320).objectFit(ImageFit.Contain).controls(true)
                  .backgroundColor(Color.Black).borderRadius(Radius.card)
                  .onError(() => {
                    const failedUrl = this.attachmentPreviewUrl;
                    const att = this.selectedAttachment;
                    if (att && /^https?:\/\//i.test(failedUrl)) {
                      void this.downloadMediaToLocalCache(client, failedUrl, 'video', att.name, 't3-attachment://' + att.id).then((localUri: string) => {
                        if (this.attachmentPreviewUrl === failedUrl && localUri) this.attachmentPreviewUrl = localUri;
                      }).catch((err: Error) => { this.attachmentStatus = err.message || '视频加载失败'; });
                    }
                  })
              }
              if (canSaveToPhotoGallery(
                this.selectedAttachment.name,
                this.selectedAttachment.mimeType,
                this.attachmentMediaKind(this.selectedAttachment)
              )) {
                Column({ space: Space.xs }) {
                  Row({ space: Space.xs }) {
                    Column() {
                      SaveButton({
                        icon: SaveIconStyle.FULL_FILLED,
                        text: SaveDescription.SAVE_TO_GALLERY,
                        buttonType: ButtonType.Normal
                      })
                        .width('100%')
                        .height(Sizes.buttonHeight)
                        .borderRadius(Radius.button)
                        .backgroundColor($r('app.color.prominent'))
                        .fontColor($r('app.color.on_prominent'))
                        .iconColor($r('app.color.on_prominent'))
                        .fontSize(FontSize.body)
                        .iconSize(16)
                        .onClick((event: ClickEvent, result: SaveButtonOnClickResult) => {
                          if (this.busy) return;
                          if (result === SaveButtonOnClickResult.SUCCESS) {
                            void this.saveAttachmentToGallery(true);
                          } else {
                            this.attachmentStatus = '未授予临时保存权限或已取消，可改用“保存到文件”';
                          }
                        })
                    }.layoutWeight(1)
                    Column() {
                      AppButton({
                        label: '分享',
                        kind: 'secondary',
                        fill: true,
                        disabled: this.busy,
                        onTap: () => { void this.shareAttachment(); }
                      })
                    }.layoutWeight(1)
                  }.width('100%')
                  Row({ space: Space.xs }) {
                    Column() {
                      AppButton({
                        label: this.busy ? '保存中…' : '保存到文件',
                        kind: 'secondary',
                        compact: true,
                        fill: true,
                        disabled: this.busy,
                        onTap: () => { void this.saveAttachment(); }
                      })
                    }.layoutWeight(1)
                    if (this.attachmentPreviewUrl && /^https?:\/\//i.test(this.attachmentPreviewUrl)) {
                      Column() {
                        AppButton({
                          label: '复制链接',
                          kind: 'secondary',
                          compact: true,
                          fill: true,
                          onTap: () => { void this.copy(this.attachmentPreviewUrl); }
                        })
                      }.layoutWeight(1)
                    }
                  }.width('100%')
                }
                .width('100%')
                .padding(Space.sm)
                .backgroundColor($r('app.color.card'))
                .borderRadius(Radius.card)
              } else {
                Column({ space: Space.xs }) {
                  if (this.attachmentPreviewUrl && /^https?:\/\//i.test(this.attachmentPreviewUrl)) {
                    AppButton({
                      label: '复制预览链接',
                      kind: 'secondary',
                      fill: true,
                      compact: true,
                      onTap: () => { void this.copy(this.attachmentPreviewUrl); }
                    })
                  }
                  AppButton({
                    label: this.busy ? '保存中…' : '保存到文件',
                    kind: 'primary',
                    fill: true,
                    disabled: this.busy,
                    onTap: () => { void this.saveAttachment(); }
                  })
                  AppButton({
                    label: '分享文件',
                    kind: 'secondary',
                    fill: true,
                    disabled: this.busy,
                    onTap: () => { void this.shareAttachment(); }
                  })
                }
                .width('100%')
                .padding(Space.sm)
                .backgroundColor($r('app.color.card'))
                .borderRadius(Radius.card)
              }
              if (this.attachmentStatus) {
                Text(this.attachmentStatus).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
              }
            }.width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.md }).alignItems(HorizontalAlign.Start)
          }.layoutWeight(1).width('100%').align(Alignment.TopStart)
        }
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else if (this.panel === 'markdown-image') {
      Column() {
        TopBar({
          title: this.markdownPreviewFileName(),
          subtitle: this.markdownImageKind === 'video' ? '视频预览' : '图片预览',
          showBack: true,
          closeStyle: true,
          onBack: () => { this.panelOpen = false; }
        }) {
          if (this.markdownImageUrl || this.markdownImageSource) {
            Button({ type: ButtonType.Circle, stateEffect: true }) {
              Image($r('app.media.ui_more'))
                .width(Sizes.icon)
                .height(Sizes.icon)
                .objectFit(ImageFit.Contain)
                .draggable(false)
                .accessibilityLevel('no')
            }
            .width(Sizes.iconHit)
            .height(Sizes.iconHit)
            .backgroundColor(Color.Transparent)
            .accessibilityText('媒体操作')
            .bindMenu(this.markdownMediaActionsMenu())
          }
        }
        Scroll() {
          Column({ space: Space.sm }) {
            Column({ space: Space.sm }) {
              if (this.markdownImageUrl && this.markdownImageKind === 'video') {
                Video({ src: this.markdownImageUrl }).width('100%').height(320).objectFit(ImageFit.Contain).controls(true)
                  .backgroundColor(Color.Black).borderRadius(Radius.tool)
                  .onError(() => {
                    const failedUrl = this.markdownImageUrl;
                    const owner = this.markdownImageOwner || client;
                    if (/^https?:\/\//i.test(failedUrl)) {
                      void this.downloadMediaToLocalCache(owner, failedUrl, 'video', this.markdownImagePath, this.markdownImageSource).then((localUri: string) => {
                        if (this.markdownImageUrl === failedUrl && localUri) this.markdownImageUrl = localUri;
                      }).catch((err: Error) => { this.markdownImageStatus = err.message || '视频加载失败'; });
                    }
                  })
              } else if (this.markdownImageUrl) {
                Stack({ alignContent: Alignment.Center }) {
                  Image(this.markdownImageUrl)
                    .width('100%')
                    .height('100%')
                    .objectFit(ImageFit.Contain)
                    .scale({ x: this.markdownImageScale, y: this.markdownImageScale })
                    .translate({ x: this.markdownImageOffsetX, y: this.markdownImageOffsetY })
                    .onError(() => {
                      const failedUrl = this.markdownImageUrl;
                      const owner = this.markdownImageOwner || client;
                      if (/^https?:\/\//i.test(failedUrl)) {
                        void this.downloadMediaToLocalCache(owner, failedUrl, 'image', this.markdownImagePath, this.markdownImageSource).then((localUri: string) => {
                          if (this.markdownImageUrl === failedUrl && localUri) this.markdownImageUrl = localUri;
                        }).catch((err: Error) => { this.markdownImageStatus = err.message || '图片加载失败'; });
                      }
                    })
                }
                .width('100%')
                .height(this.markdownImageGallery.length > 0 ? 440 : 400)
                .clip(true)
                .borderRadius(Radius.tool)
                .backgroundColor($r('app.color.group'))
                .gesture(
                  GestureGroup(
                    GestureMode.Parallel,
                    TapGesture({ count: 2 }).onAction(() => {
                      if (this.markdownImageScale > 1.05) {
                        this.resetMarkdownImageZoom();
                      } else {
                        this.markdownImageScale = 2.5;
                        this.markdownImageBaseScale = 2.5;
                        this.markdownImageOffsetX = 0;
                        this.markdownImageOffsetY = 0;
                      }
                    }),
                    PinchGesture({ fingers: 2 })
                      .onActionStart(() => { this.markdownImageBaseScale = this.markdownImageScale; })
                      .onActionUpdate((event: GestureEvent) => {
                        const next = Math.max(1, Math.min(4, this.markdownImageBaseScale * event.scale));
                        this.markdownImageScale = next;
                        if (next <= 1.02) {
                          this.markdownImageOffsetX = 0;
                          this.markdownImageOffsetY = 0;
                        }
                      })
                      .onActionEnd(() => {
                        if (this.markdownImageScale <= 1.02) this.resetMarkdownImageZoom();
                        else this.markdownImageBaseScale = this.markdownImageScale;
                      }),
                    PanGesture({ fingers: 1 })
                      .onActionStart(() => {
                        this.markdownImagePanStartX = this.markdownImageOffsetX;
                        this.markdownImagePanStartY = this.markdownImageOffsetY;
                      })
                      .onActionUpdate((event: GestureEvent) => {
                        if (this.markdownImageScale <= 1.05) return;
                        const maxShift = (this.markdownImageScale - 1) * 180;
                        this.markdownImageOffsetX = Math.max(-maxShift, Math.min(maxShift, this.markdownImagePanStartX + event.offsetX));
                        this.markdownImageOffsetY = Math.max(-maxShift, Math.min(maxShift, this.markdownImagePanStartY + event.offsetY));
                      })
                  )
                )
                if (this.markdownImageGallery.length > 1 || this.markdownImageScale > 1.05) {
                  Row({ space: Space.xs }) {
                    if (this.markdownImageGallery.length > 1) {
                      AppButton({
                        label: '上一张',
                        kind: 'secondary',
                        compact: true,
                        disabled: this.markdownImageIndex <= 0,
                        onTap: () => { this.selectGalleryImage(this.markdownImageIndex - 1); }
                      })
                      Text((this.markdownImageIndex + 1) + ' / ' + this.markdownImageGallery.length)
                        .fontSize(FontSize.caption)
                        .fontColor($r('app.color.muted'))
                        .textAlign(TextAlign.Center)
                        .layoutWeight(1)
                      AppButton({
                        label: '下一张',
                        kind: 'secondary',
                        compact: true,
                        disabled: this.markdownImageIndex >= this.markdownImageGallery.length - 1,
                        onTap: () => { this.selectGalleryImage(this.markdownImageIndex + 1); }
                      })
                    } else {
                      Blank().layoutWeight(1)
                    }
                    if (this.markdownImageScale > 1.05) {
                      AppButton({
                        label: '还原缩放',
                        kind: 'secondary',
                        compact: true,
                        onTap: () => { this.resetMarkdownImageZoom(); }
                      })
                    }
                  }.width('100%').alignItems(VerticalAlign.Center)
                }
              } else {
                Text(this.markdownImageKind === 'video' ? '没有可播放的视频' : '没有可显示的图片').fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%')
              }
              if (this.markdownImagePath) {
                Text(this.markdownImagePath)
                  .fontSize(FontSize.caption).lineHeight(LineHeight.caption).fontColor($r('app.color.muted'))
                  .width('100%').maxLines(2).wordBreak(WordBreak.BREAK_ALL)
              }
            }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).alignItems(HorizontalAlign.Start)

            if (this.markdownImageUrl || this.markdownImageSource) {
              Column({ space: Space.xs }) {
                Row({ space: Space.xs }) {
                  if (this.markdownPreviewCanSaveGallery()) {
                    Column() {
                      SaveButton({
                        icon: SaveIconStyle.FULL_FILLED,
                        text: SaveDescription.SAVE_TO_GALLERY,
                        buttonType: ButtonType.Normal
                      })
                        .width('100%')
                        .height(Sizes.buttonHeight)
                        .borderRadius(Radius.button)
                        .backgroundColor($r('app.color.prominent'))
                        .fontColor($r('app.color.on_prominent'))
                        .iconColor($r('app.color.on_prominent'))
                        .fontSize(FontSize.body)
                        .iconSize(16)
                        .onClick((event: ClickEvent, result: SaveButtonOnClickResult) => {
                          if (this.markdownImageBusy) return;
                          if (result === SaveButtonOnClickResult.SUCCESS) {
                            void this.saveMarkdownMediaToGallery(true);
                          } else {
                            this.markdownImageStatus = '未授予临时保存权限或已取消，可改用“保存到文件”';
                          }
                        })
                    }.layoutWeight(1)
                  } else {
                    Column() {
                      AppButton({
                        label: this.markdownImageBusy ? '保存中…' : '保存到文件',
                        kind: 'primary',
                        fill: true,
                        disabled: this.markdownImageBusy,
                        onTap: () => { void this.saveMarkdownMediaToFile(); }
                      })
                    }.layoutWeight(1)
                  }
                  Column() {
                    AppButton({
                      label: '分享',
                      kind: 'secondary',
                      fill: true,
                      disabled: this.markdownImageBusy,
                      onTap: () => { void this.shareMarkdownMedia(); }
                    })
                  }.layoutWeight(1)
                }.width('100%')

                Row({ space: Space.xs }) {
                  if (this.markdownPreviewCanSaveGallery()) {
                    Column() {
                      AppButton({
                        label: this.markdownImageBusy ? '处理中…' : '保存到文件',
                        kind: 'secondary',
                        compact: true,
                        fill: true,
                        disabled: this.markdownImageBusy,
                        onTap: () => { void this.saveMarkdownMediaToFile(); }
                      })
                    }.layoutWeight(1)
                  }
                  if (mediaCopyValue(this.markdownImagePath, this.markdownImageUrl)) {
                    Column() {
                      AppButton({
                        label: mediaCopyLabel(this.markdownImagePath, this.markdownImageUrl),
                        kind: 'secondary',
                        compact: true,
                        fill: true,
                        onTap: () => {
                          const target = mediaCopyValue(this.markdownImagePath, this.markdownImageUrl);
                          if (target) void this.copy(target);
                        }
                      })
                    }.layoutWeight(1)
                  }
                }.width('100%')
              }
              .width('100%')
              .padding(Space.sm)
              .backgroundColor($r('app.color.card'))
              .borderRadius(Radius.card)
            }

            if (this.markdownImageStatus) {
              Text(this.markdownImageStatus)
                .fontSize(FontSize.caption)
                .lineHeight(LineHeight.caption)
                .fontColor($r('app.color.muted'))
                .width('100%')
            }
          }.width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.md }).alignItems(HorizontalAlign.Start)
        }.layoutWeight(1).width('100%').align(Alignment.TopStart)
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else if (this.panel === 'paste-context') {
      Column() {
        TopBar({
          title: '粘贴结构化上下文',
          showBack: true,
          closeStyle: true,
          onBack: () => { this.panelOpen = false; }
        })
        Column({ space: Space.sm }) {
          Column({ space: Space.sm }) {
            Text('使用系统粘贴按钮读取剪贴板中的结构化上下文片段；不会读取密码或任意页面。')
              .fontSize(FontSize.callout).lineHeight(LineHeight.callout).fontColor($r('app.color.muted')).width('100%')
            PasteButton({ icon: PasteIconStyle.LINES, text: PasteDescription.PASTE, buttonType: ButtonType.Capsule })
              .height(44).onClick((event: ClickEvent, result: PasteButtonOnClickResult) => {
                if (result !== PasteButtonOnClickResult.SUCCESS) {
                  this.status = '未获得剪贴板临时授权';
                  return;
                }
                void this.pasteContext();
              })
            if (this.status) {
              Text(this.status).fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
            }
          }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).borderRadius(Radius.card).alignItems(HorizontalAlign.Start)
        }.layoutWeight(1).width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.md }).alignItems(HorizontalAlign.Start)
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else if (this.panel === 'composer-command') {
      ComposerCommandPanel({ mode: this.commandPanel, query: this.commandQuery, busy: this.busy,
        commands: client.providerCommands(), skills: client.providerSkills(), files: this.mentionFiles,
        mentionThreads: this.commandPanel === 'mention' ? this.sheetMentionGroups().threads : [],
        mentionEnvironments: this.commandPanel === 'mention' ? this.sheetMentionGroups().environments : [],
        mentionModels: this.commandPanel === 'mention' ? this.sheetMentionGroups().models : [],
        mentionFileItems: this.commandPanel === 'mention' ? this.sheetMentionGroups().files : [],
        mentionSkills: this.commandPanel === 'mention' ? this.sheetMentionGroups().skills : [],
        mentionPullRequests: this.commandPanel === 'mention' ? this.sheetMentionGroups().pullRequests : [],
        mentionLoading: this.commandPanel === 'mention' ? this.mentionLoading : false,
        branches: this.branches,
        branchesHasMore: this.branchNextCursor !== null,
        branchesLoadingMore: this.branchesLoadingMore,
        environments: this.environmentLabels(),
        repoChoices: this.draftRepoChoices,
        repoChoicesLoaded: this.draftRepoChoicesLoaded,
        selectedRepos: this.draftWorkspace.repositories,
        worktree: this.draftWorkspace.mode === 'worktree',
        startFromOrigin: this.draftWorkspace.startFromOrigin,
        onClose: () => this.panelOpen = false,
        onQuery: (value: string) => {
          if (this.commandPanel === 'mention') this.triggerSheetMentionSearch(value, false);
          else if (this.commandPanel === 'branch') this.scheduleDraftBranchSearch(value);
          else this.commandQuery = value;
        },
        onCommand: (value: string) => this.insertCommand(value),
        onSkill: (name: string) => { this.addSkillContext(name); this.panelOpen = false; },
        onFile: (path: string) => { this.addFileContext(path); this.panelOpen = false; },
        onMentionSelect: (item: MentionItem) => { this.applyMentionItem(item); },
        onBranch: (ref: BranchView) => { void this.selectBranch(ref).catch((error: Error) => this.status = error.message); },
        onLoadMoreBranches: () => {
          if (this.branchNextCursor !== null && !this.branchesLoadingMore) {
            void this.loadBranches(this.commandQuery, this.branchNextCursor);
          }
        },
        onEnvironment: (label: string) => {
          const id = this.environmentIdForLabel(label);
          if (id) void this.switchDraftEnvironment(id).catch((error: Error) => this.status = error.message);
        },
        onWorktree: (value: boolean) => this.setWorkspaceMode(value ? 'worktree' : 'local'),
        onStartFromOrigin: (value: boolean) => {
          if (!this.draftMode || this.busy || this.unknown || this.draftWorkspace.mode !== 'worktree') return;
          this.draftWorkspace.startFromOrigin = value; this.scheduleDraftSave();
        },
        onSwitchCheckout: () => { void this.applyCurrentCheckoutBranch().catch((error: Error) => this.status = error.message); },
        onRepositoriesChange: (paths: string[]) => this.updateDraftRepositories(paths),
        onOpenRepositories: () => { this.commandPanel = 'repositories'; this.commandQuery = ''; }
      })
    } else if (this.panel === 'extras') {
      ThreadExtrasPanel({ busy: this.busy, plans: this.extraPlans, subagents: this.extraSubagents,
        sideChats: sideChatsForThread(this.threads, this.threadId),
        backgroundTasks: this.extraBackground,
        usage: this.extraUsage, guest: this.extraGuest, connected: this.ready,
        onClose: () => this.panelOpen = false,
        onCopy: (value: string) => { void this.copy(value); },
        onOpenThread: (threadId: string, remoteEnvironmentId: string, remoteLabel: string) => {
          void this.openSideThread('subagent', threadId, remoteEnvironmentId, remoteLabel);
        },
        onOpenSideChat: (threadId: string) => {
          void this.openSideThread('side-chat', threadId, '', '');
        },
        onStopSubagent: (id: string) => {
          this.busy = true;
          void client.stopSubagent(id).then(() => { this.status = '已请求停止子 Agent'; })
            .catch((error: Error) => this.status = error.message)
            .finally(() => { this.busy = false; this.refreshExtras(); });
        },
        onFork: (sideChat: boolean) => { void this.runFork(sideChat); },
        onCreateGuest: () => { void this.copyGuestLink(); },
        onResolveGuest: (id: string, send: boolean) => {
          this.busy = true;
          void client.resolveGuestMessage(id, send).then(() => {
            this.status = send ? '访客消息已提交' : '访客消息已忽略';
          }).catch((error: Error) => this.status = error.message)
            .finally(() => { this.busy = false; this.refreshExtras(); });
        },
        onCloseGuest: () => {
          this.busy = true;
          void client.closeGuestShare().catch((error: Error) => this.status = error.message)
            .finally(() => { this.busy = false; this.refreshExtras(); });
        },
        onUsage: () => { this.panel = 'thread'; }
      })
    } else if (this.panel === 'agents') {
      ThreadAgentsPanel({
        subagents: this.turnSubagents.length ? this.turnSubagents : this.extraSubagents,
        rawSubagents: this.currentRawSubagents(),
        executionNodes: client.thread ? client.thread.nodes.slice() : [],
        busy: this.busy,
        connected: this.ready,
        onClose: () => { this.panelOpen = false; },
        onOpenThread: (threadId: string, remoteEnvironmentId: string, remoteLabel: string) => {
          void this.openRemoteOrLocalThread(threadId, remoteEnvironmentId, remoteLabel);
        },
        onStopSubagent: (id: string) => {
          this.busy = true;
          void client.stopSubagent(id).then(() => { this.status = '已请求停止子 Agent'; })
            .catch((error: Error) => { this.status = error.message; })
            .finally(() => { this.busy = false; this.refreshExtras(); this.refreshFloatingCapsule(); });
        }
      })
    } else if (this.panel === 'background-work') {
      ThreadBackgroundWorkPanel({
        tasks: this.pendingBackgroundItems,
        currentEnvironmentLabel: client.environmentLabel || this.environmentEntries.find((entry: EnvironmentEntry) =>
          entry.localId === this.selectedLocalId)?.label || '',
        canOperate: this.ready && client.canScope('orchestration:operate') !== false,
        stopPending: isBackgroundWorkStopPending(this.backgroundStopRequest, this.selectedLocalId + ':' + this.threadId, this.pendingBackgroundItems, this.nowMs),
        busy: this.busy,
        onClose: () => { this.panelOpen = false; },
        onOpenThread: (threadId: string, remoteEnvironmentId?: string, remoteLabel?: string) => {
          void this.openSideThread('subagent', threadId, remoteEnvironmentId || '', remoteLabel || '');
        },
        onStopAll: () => { this.stopBackgroundWork(); }
      })
    } else if (this.panelOpen && this.panel === 'task-settings') {
      TaskSettingsPanel({ models: this.models, config: client.config, localFavorites: this.localFavorites,
        runtimeModeLimits: this.taskRuntimeModeLimits,
        settings: this.taskSettings, busy: this.busy || this.unknown, status: this.status,
        onSave: (settings: TaskSettings) => { void this.saveTaskSettings(settings); }, onClose: () => this.panelOpen = false,
        onInstall: (id: string) => { void this.installProvider(id); },
        onAuth: (id: string) => { void this.startProviderAuth(id); },
        onRefreshProviders: (id: string) => { void this.refreshProvider(id); },
        onProviderInstanceChange: (id: string) => { void this.refreshTaskRuntimeModeLimits(id); },
        onToggleFavorite: (provider: string, model: string, favorite: boolean) =>
          this.toggleModelFavorite(provider, model, favorite) })
    } else if (this.panel === 'queue') {
      QueuePanel({ runs: this.queued, models: this.models, config: client.config, busy: this.busy || this.unknown,
        active: !!client.thread && client.thread.runs.some((run: Record<string, Object>) =>
          ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status))),
        status: this.status, onClose: () => this.panelOpen = false,
        onAction: (action: string, id: string, before: string | null, prompt: string, modelSelection?: ModelSelection) =>
          this.queueAction(action, id, before, prompt, modelSelection) })
    } else if (this.panel === 'snooze' && this.snoozeThread) {
      SnoozePanel({ thread: this.snoozeThread, settings: this.workspace().presets(this.snoozeThread.localId),
        onClose: () => { this.panelOpen = false; this.snoozeThread = undefined; },
        onSnooze: (thread: ScopedThread, value: string) => this.snoozeSelected(thread, value) })
    } else if (this.panel === 'group-snooze' && this.snoozeGroupHeading) {
      SnoozePanel({
        thread: this.resolveThreadsByKeys(this.snoozeGroupHeading.threadKeys)[0],
        title: '暂缓整组',
        subtitleText: this.snoozeGroupHeading.group.name + ' · ' + String(this.snoozeGroupHeading.count) + ' 个会话',
        settings: this.workspace().presets(this.snoozeGroupHeading.localIds[0] || this.selectedLocalId),
        onClose: () => { this.panelOpen = false; this.snoozeGroupHeading = undefined; },
        onSnooze: async (_thread: ScopedThread, value: string): Promise<void> => {
          await this.snoozeGroupMembers(value);
        }
      })
    } else if (this.panel === 'group-edit' && this.editGroupTarget) {
      ThreadGroupEditPanel({
        group: this.editGroupTarget,
        existingIcon: this.editGroupIcon,
        onClose: () => {
          this.panelOpen = false;
          this.editGroupTarget = undefined;
          this.editGroupIcon = undefined;
        },
        onSave: (draft: ThreadGroupDraft): Promise<void> => this.saveEditedThreadGroup(draft)
      })
    } else if (this.panel === 'group-assign' && this.assignGroupThread) {
      ThreadGroupAssignPanel({
        thread: this.assignGroupThread,
        currentGroup: this.assignGroupThread.group ||
          this.activeThreadGroupsMap()[this.assignGroupThread.localId + ':' + this.assignGroupThread.id] ||
          null,
        groups: listedThreadGroups<ScopedThread>(this.scopedThreads),
        onClose: () => {
          this.panelOpen = false;
          this.assignGroupThread = undefined;
        },
        onJoinGroup: (thread: ScopedThread, group: ThreadGroup): Promise<void> => this.setSingleThreadGroup(thread, group),
        onCreateGroup: (thread: ScopedThread, name: string): Promise<void> => this.createAndJoinThreadGroup(thread, name),
        onRemoveGroup: (thread: ScopedThread): Promise<void> => this.setSingleThreadGroup(thread, null)
      })
    } else if (this.panel === 'rename' && this.renameThread) {
      ThreadRenamePanel({ thread: this.renameThread,
        onClose: () => { this.panelOpen = false; this.renameThread = undefined; },
        onRename: (thread: ScopedThread, title: string) => this.renameSelected(thread, title) })
    } else if (this.panel === 'filter') {
      Column({ space: 0 }) {
        TopBar({
          title: '筛选与排序',
          showBack: true,
          closeStyle: true,
          backLabel: '关闭筛选',
          onBack: () => { this.panelOpen = false; }
        })
        Scroll() {
          Column({ space: 0 }) {
            GroupCard({ title: '筛选范围' }) {
              Row({ space: 10 }) {
                Text('环境').fontSize(FontSize.body).fontColor($r('app.color.ink')).flexShrink(0)
                Select(this.environmentOptions()).value(this.environmentEntries.find((entry: EnvironmentEntry) =>
                  entry.localId === this.environmentFilter && !entry.deleting)?.label ||
                  (this.environmentFilter ? '已选环境暂不可用' : '所有环境'))
                  .onSelect((index: number) => void this.filterEnvironment(index))
                  .layoutWeight(1).constraintSize({ minHeight: 38 })
                  .backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              Row({ space: 10 }) {
                Text('项目').fontSize(FontSize.body).fontColor($r('app.color.ink')).flexShrink(0)
                Select([{ value: '所有项目' } as SelectOption].concat(
                  this.filterableProjectGroups().map((group: ProjectGroup) => {
                    return { value: group.label } as SelectOption;
                  }))).value(this.projectFilterLabel)
                  .onSelect((index: number) => this.filterProjectKey(index === 0 ? '' : this.filterableProjectGroups()[index - 1]?.key || ''))
                  .layoutWeight(1).constraintSize({ minHeight: 38 })
                  .backgroundColor(Color.Transparent).fontColor($r('app.color.ink'))
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
            }

            GroupCard({ title: '会话排序' }) {
              FormRow({
                kind: 'choice',
                label: '最近用户消息',
                checked: this.threadSortOrder === 'updated_at',
                isFirst: true,
                onTap: () => this.setThreadSortOrder('updated_at')
              })
              FormRow({
                kind: 'choice',
                label: '创建时间',
                checked: this.threadSortOrder === 'created_at',
                onTap: () => this.setThreadSortOrder('created_at')
              })
            }

            Column() {
              AppButton({
                label: '清除环境与项目筛选',
                kind: 'secondary',
                fill: true,
                onTap: () => { void this.filterEnvironment(0); }
              })
            }.width('100%').padding({ top: Space.md })
          }.width('100%').padding({ left: Space.sm, right: Space.sm, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
        }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else if (this.panel === 'cloud') {
      CloudAccountPanel({
        configured: this.cloudConfigured,
        signInReady: this.cloudSignInReady,
        signedIn: this.cloudSignedIn,
        accountId: this.cloudAccountId,
        accountEmail: this.cloudAccountEmail,
        accountDisplayName: this.cloudAccountDisplayName,
        deviceCode: this.cloudDeviceCode,
        relayUrl: this.cloudRelayUrl,
        publishableKey: this.cloudPublishableKey,
        jwtTemplate: this.cloudJwtTemplate,
        isCustomConfig: this.cloudCustomConfig,
        showOnboarding: this.cloudShowOnboarding,
        status: this.cloudStatus,
        error: this.cloudError,
        busy: this.cloudBusy,
        refreshing: this.cloudRefreshing,
        environments: this.cloudEnvironments,
        entries: this.environmentEntries,
        hostRequests: this.cloudRevision >= 0 && cloud ? cloud.hostRequests.slice() : [],
        hostRequestsLoading: this.cloudRevision >= 0 && cloud ? cloud.hostRequestsLoading : false,
        hostRequestsError: this.cloudRevision >= 0 && cloud ? cloud.hostRequestsError : '',
        approvalCodes: this.environmentApprovalCodes,
        ssoProviders: this.cloudSsoProviders,
        emailCodeEnabled: this.cloudEmailCodeEnabled,
        passwordEnabled: this.cloudPasswordEnabled,
        pendingSsoStrategy: this.cloudPendingSsoStrategy,
        signInStep: this.cloudSignInStep,
        signInEmail: this.cloudSignInEmail,
        canUseEmailCode: this.cloudCanUseEmailCode,
        canUsePassword: this.cloudCanUsePassword,
        secondFactors: this.cloudSecondFactors,
        backLabel: this.cloudReturnPanel ? '返回' : '关闭',
        onClose: () => this.closeCloudPanel(),
        onCopy: (value: string) => { void this.copy(value); },
        onBeginSso: (strategy: string) => this.cloudBeginSso(strategy),
        onStartEmail: (email: string) => this.cloudStartEmail(email),
        onSendEmailCode: () => this.cloudSendEmailCode(),
        onVerifyEmailCode: (code: string) => this.cloudVerifyEmailCode(code),
        onVerifyPassword: (password: string) => this.cloudVerifyPassword(password),
        onPrepareSecondFactor: (strategy: string) => this.cloudPrepareSecondFactor(strategy),
        onVerifySecondFactor: (strategy: string, code: string) => this.cloudVerifySecondFactor(strategy, code),
        onCancelSignIn: () => this.cloudCancelSignIn(),
        onSignOut: () => this.cloudSignOut(),
        onRefresh: () => this.cloudRefresh(),
        onConnect: (id: string) => this.cloudConnect(id),
        onLink: (id: string) => this.cloudLink(id),
        onUnlink: (id: string) => this.cloudUnlink(id),
        onResetDeviceKey: () => this.cloudResetDeviceKey(),
        onDismissOnboarding: (dontShowAgain: boolean) => { this.cloudManager().dismissOnboarding(dontShowAgain); this.syncCloudState(); },
        onSaveCustomConfig: (pk: string, tpl: string, relayUrl: string) => this.cloudSaveCustomConfig(pk, tpl, relayUrl),
        onResetCustomConfig: () => this.cloudResetCustomConfig(),
        onRefreshHostRequests: () => this.cloudManager().refreshHostRequests(),
        onApproveHostRequest: (req: RelayHostRequestView) => this.cloudManager().approveHostRequest(req),
        onRejectHostRequest: (requestId: string) => this.cloudManager().rejectHostRequest(requestId)
      })
    } else if (this.panel === 'side-thread' && this.sideThreadTarget) {
      SideThreadPanel({
        target: this.sideThreadTarget,
        ownerClient: this.registry().clients.get(this.sideThreadTarget.localId) || client,
        ownerReady: this.environmentReady[this.sideThreadTarget.localId] === true ||
          (this.sideThreadTarget.localId === this.selectedLocalId && this.ready),
        onClose: () => {
          this.panelOpen = false;
          this.sideThreadTarget = undefined;
        },
        onOpenInMain: () => {
          const current = this.sideThreadTarget;
          if (!current) return;
          this.panelOpen = false;
          this.sideThreadTarget = undefined;
          void this.openSideThread(current.kind, current.threadId, current.environmentId, current.environmentLabel, 'main');
        },
        onOpenForkSource: (sourceThreadId: string) => {
          const current = this.sideThreadTarget;
          if (!current || !sourceThreadId) return;
          this.panelOpen = false;
          this.sideThreadTarget = undefined;
          void this.openRemoteOrLocalThread(sourceThreadId, current.environmentId, current.environmentLabel);
        },
        onCopy: (value: string) => { void this.copy(value); },
        onOpenLink: (url: string) => { void this.openLink(url); },
        onOpenImage: (source: string) => {
          const target = this.sideThreadTarget;
          const owner = target ? (this.registry().clients.get(target.localId) || client) : client;
          void this.openMarkdownImageFor(owner, target ? target.threadId : '', owner.threadCwd(), source, target ? target.localId : this.selectedLocalId);
        },
        onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const target = this.sideThreadTarget;
          const owner = target ? (this.registry().clients.get(target.localId) || client) : client;
          void this.shareInlineMediaFor(owner, target ? target.localId : this.selectedLocalId, target ? target.threadId : '', owner.threadCwd(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const target = this.sideThreadTarget;
          const owner = target ? (this.registry().clients.get(target.localId) || client) : client;
          void this.saveInlineMediaToGalleryFor(owner, target ? target.threadId : '', owner.threadCwd(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const target = this.sideThreadTarget;
          const owner = target ? (this.registry().clients.get(target.localId) || client) : client;
          void this.saveInlineMediaToFileFor(owner, target ? target.threadId : '', owner.threadCwd(), source, alt, kind, resolvedUrl, displayPath);
        },
        downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> => {
          const target = this.sideThreadTarget;
          const owner = target ? (this.registry().clients.get(target.localId) || client) : client;
          return this.downloadMediaToLocalCache(owner, url, kind, displayPath, source || '');
        }
      })
    } else if (this.panel === 'linked-thread' && this.linkedThreadTarget) {
      LinkedThreadPanel({
        target: this.linkedThreadTarget,
        viaClient: this.registry().clients.get(this.linkedThreadTarget.viaLocalId) || client,
        viaReady: this.environmentReady[this.linkedThreadTarget.viaLocalId] === true ||
          (this.linkedThreadTarget.viaLocalId === this.selectedLocalId && this.ready),
        showOpenInMain: true,
        connecting: this.linkedConnecting,
        connectNotice: this.linkedConnectNotice,
        connectError: this.linkedConnectError,
        onOpenInMain: () => {
          const current = this.linkedThreadTarget;
          if (!current) return;
          this.panelOpen = false;
          const parentPos = this.captureCurrentChatPosition();
          if (parentPos) {
            this.sideThreadReturnStack = pushSideThreadReturn(this.sideThreadReturnStack, parentPos);
          }
          this.page = 'linked-thread';
        },
        onConnect: (target: LinkedThreadTarget) => this.connectLinkedThreadEnvironment(target),
        onClose: () => {
          this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
          this.panelOpen = false;
          this.linkedThreadTarget = undefined;
          this.linkedConnectNotice = '';
          this.linkedConnectError = false;
        },
        onCopy: (value: string) => { void this.copy(value); },
        onOpenLink: (url: string) => { void this.openLink(url); },
        onOpenImage: (source: string) => { void this.openMarkdownImage(source); },
        onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
          this.downloadMediaToLocalCache(client, url, kind, displayPath, source || '')
      })
    } else if (this.panel === 'peer-link' && this.activeLink && this.linkOwner) {
      PeerLinkForm({ request: this.activeLink, machines: this.linkMachines, connection: this.linkOwner,
        onClose: () => { this.panelOpen = false; },
        onBusy: (busy: boolean) => { this.busy = busy; if (!busy) { this.peerCanAnswer = this.linkOwner === client && !!this.linkOwner?.canManagePeerAccess(); this.incomingPairing(); } } })
    } else if (this.panel === 'link-batch' && this.linkBatchSourceLocalId) {
      LinkSeveralEnvironmentsPanel({
        sourceLocalId: this.linkBatchSourceLocalId,
        sourceLabel: this.environmentEntries.find((e: EnvironmentEntry) => e.localId === this.linkBatchSourceLocalId)?.label || '当前环境',
        entries: this.environmentEntries,
        connectionFor: (localId: string) => this.registry().clients.get(localId),
        onClose: () => { this.panel = 'server'; this.linkBatchSourceLocalId = ''; },
        onLinked: () => { void this.loadLinkedEnvironments(); }
      })
    } else if (this.panel === 'server') {
          ConnectionsPanel({ entries: this.environmentEntries, linkedGroups: this.linkedGroups, statuses: this.environmentStatuses, readyMap: this.environmentReady, approvalCodes: this.environmentApprovalCodes, canLinkBatchMap: this.canLinkBatchMap(), initialized: this.loaded,
            cloudConfigured: this.cloudConfigured, cloudSignedIn: this.cloudSignedIn, cloudAccountLabel: this.cloudAccountSummary(), cloudStatus: this.cloudStatus, cloudEnvironments: this.cloudEnvironments,
            deviceEnvironmentLabel: this.deviceEnvironmentLabel, pendingDevices: this.pendingDevices,
            approvedDevices: this.approvedDevices,
            directEndpointsMap: this.directEndpointsMap(),
            onPairDirectFromConnect: (cloudLocalId: string, endpointUrl: string) =>
              this.pairDirectFromConnect(cloudLocalId, endpointUrl),
            onClose: () => { this.panelOpen = false; this.credential = ''; this.credentialBoundOrigin = ''; this.pairingLinkInput = ''; },
            onAdd: () => { this.routeFor = ''; this.linkedConnectTarget = undefined; this.address = ''; this.credential = ''; this.credentialBoundOrigin = ''; this.pairingLinkInput = ''; this.pairingError = false; this.pairingStatus = '填写地址与配对码后确认'; this.panel = 'connection-new'; },
            onAddRoute: (id: string) => { this.routeFor = id; this.linkedConnectTarget = undefined; this.address = ''; this.credential = ''; this.credentialBoundOrigin = ''; this.pairingLinkInput = ''; this.pairingError = false; this.pairingStatus = '为当前环境添加连接路径'; this.panel = 'connection-new'; },
            onLinkBatch: (localId: string) => { this.linkBatchSourceLocalId = localId; this.panel = 'link-batch'; },
            onRemoveLink: (sourceLocalId: string, targetEnvironmentId: string, targetLabel: string) =>
              this.removePeerLinkFromConnections(sourceLocalId, targetEnvironmentId, targetLabel),
            onInitialize: () => this.restoreAddress(),
            onRetry: (id: string) => this.registry().reconnect(id),
            onEnabled: (id: string, enabled: boolean) => this.registry().setEnabled(id, enabled),
            onEdit: (id: string, label: string, address: string) => this.registry().edit(id, label, address),
            onRemove: (id: string) => this.forget(id),
            onReorderRoutes: (id: string, references: string[]) => this.registry().reorderRoutes(id, references),
            onRemoveRoute: (id: string, reference: string) => this.registry().removeRoute(id, reference),
            onRouting: (id: string, permission: string) => this.registry().setPullRequestRouting(id, permission),
            onCloudAccount: () => this.openCloudPanel('server'),
            onConnectCloud: (id: string) => this.cloudConnect(id),
            onLinkCloud: (id: string) => this.cloudLink(id),
            onApproveDevice: (id: string) => this.approveDevice(id),
            onDenyDevice: (id: string) => this.denyDevice(id),
            onRevokeDevice: (id: string) => this.revokeDevice(id),
            onCopy: (value: string) => { void this.copy(value); } })
    } else if (this.panel === 'connection-new') {
      Column({ space: 0 }) {
        TopBar({
          title: this.routeFor ? '添加路径' : (this.linkedConnectTarget ? '连接 ' + (this.linkedConnectTarget.label || '环境') : '添加环境'),
          showBack: true,
          backLabel: this.linkedConnectTarget ? '返回只读会话' : '返回环境',
          onBack: () => {
            const backToLinked = this.linkedConnectTarget !== undefined && this.linkedThreadTarget !== undefined;
            this.panel = backToLinked ? 'linked-thread' : 'server';
            this.credential = '';
            this.credentialBoundOrigin = '';
            this.pairingLinkInput = '';
            this.routeFor = '';
            this.linkedConnectTarget = undefined;
            this.pairingError = false;
          }
        }) {
          AppButton({
            label: this.busy ? '连接中' : '确认',
            kind: 'text',
            a11yLabel: this.routeFor ? '确认添加路径' : '确认添加环境',
            disabled: !this.loaded || this.busy || !this.address.trim(),
            onTap: () => this.connect()
          })
        }
        Scroll() {
          Column({ space: 0 }) {
            PairingScanCard({ active: this.panelOpen && this.panel === 'connection-new' && !this.busy,
              onTarget: (target: PairingTarget) => {
                this.applyImportedPairingTarget(
                  target,
                  this.routeFor ? '请确认目标后添加连接路径' : '请确认目标后添加环境'
                );
              } })

            GroupCard({
              title: '导入完整配对链接',
              footnote: '粘贴完整配对链接后会解析并填入下方地址与配对码，请核对目标地址后再确认。'
            }) {
              Row({ space: Space.xs }) {
                TextInput({ placeholder: 'lessagent://pair?... 或含 token 的配对链接', text: this.pairingLinkInput })
                  .layoutWeight(1).height(42)
                  .fontSize(FontSize.body).fontColor($r('app.color.ink')).placeholderColor($r('app.color.placeholder'))
                  .backgroundColor(Color.Transparent).padding(0)
                  .accessibilityText('完整配对链接').type(InputType.Password).enableAutoFill(false).enabled(!this.busy)
                  .onChange((value: string) => { this.pairingLinkInput = value; })
                AppButton({
                  label: '解析填入',
                  kind: 'secondary',
                  compact: true,
                  disabled: this.busy || !this.pairingLinkInput.trim(),
                  onTap: () => { this.importPairingLink(this.pairingLinkInput); }
                })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
            }

            GroupCard({
              title: '或在这里输入',
              footnote: '适用于局域网或 tailnet 中的机器。凭据由目标机器保管。'
            }) {
              Row({ space: 12 }) {
                Text('地址').fontSize(FontSize.body).fontColor($r('app.color.ink')).width(64).flexShrink(0)
                TextInput({ placeholder: '192.168.1.100:3773', text: this.address }).layoutWeight(1).height(42)
                  .fontSize(FontSize.body).fontColor($r('app.color.ink')).placeholderColor($r('app.color.placeholder'))
                  .backgroundColor(Color.Transparent).padding(0)
                  .accessibilityText('服务器地址').enabled(!this.busy)
                  .onChange((value: string) => this.onPairingAddressChange(value))
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              Row({ space: 12 }) {
                Text('配对码').fontSize(FontSize.body).fontColor($r('app.color.ink')).width(64).flexShrink(0)
                TextInput({ placeholder: 'Code', text: this.credential }).layoutWeight(1).height(42)
                  .fontSize(FontSize.body).fontColor($r('app.color.ink')).placeholderColor($r('app.color.placeholder'))
                  .backgroundColor(Color.Transparent).padding(0)
                  .type(InputType.Password).enableAutoFill(false).enabled(!this.busy)
                  .onChange((value: string) => {
                    this.credential = value;
                    if (!value.trim()) this.credentialBoundOrigin = '';
                  })
              }
              .width('100%')
              .alignItems(VerticalAlign.Center)
              .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
              .constraintSize({ minHeight: Sizes.formRowMin })
              .border({ width: { top: Sizes.hairline }, color: { top: $r('app.color.separator') } })
            }

            if (this.pairingStatus) {
              Text(this.pairingStatus).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                .fontColor(this.pairingError ? $r('app.color.danger') : $r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs }).width('100%')
            }

            if (this.cloudConfigured) {
              GroupCard({ title: '云托管' }) {
                FormRow({
                  kind: 'value',
                  label: this.cloudSignedIn ? 'T3 Connect 已登录' : '使用 T3 Connect',
                  subtitle: this.cloudSignedIn ? (this.cloudAccountSummary() || this.cloudStatus || '使用托管中继') : '通过上游托管中继访问已链接的机器（可切换自建中继）',
                  value: '',
                  disabled: this.busy,
                  isFirst: true,
                  onTap: () => this.openCloudPanel('connection-new')
                })
              }
            }
          }.width('100%').padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.lg }).alignItems(HorizontalAlign.Start)
        }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else if (this.panel === 'mcp-sign-in' && (this.activeMcpSignIn !== undefined || this.mcpGatewaySignInServer.length > 0)) {
      McpSignInPanel({
        connection: client,
        target: this.activeMcpSignIn,
        gatewayServer: this.mcpGatewaySignInServer,
        gatewayProjectId: this.mcpGatewaySignInProjectId,
        canDismiss: this.ready && client.canScope('providers:manage') === true && client.canScope('settings:write') === true,
        onOpenExternalUrl: (url: string) => this.openExternalUrl(url),
        onSignedIn: (server: string, signedInAt: string) => {
          const targetThreadId = this.activeMcpSignIn?.threadId || (client.thread ? client.thread.threadId : '');
          if (targetThreadId) {
            this.recordMcpServerSignedIn(targetThreadId, server, signedInAt);
          }
          this.recomputeMcpSignInNotices();
          this.panelOpen = false;
          this.activeMcpSignIn = undefined;
          this.mcpGatewaySignInServer = '';
          this.mcpGatewaySignInProjectId = '';
          this.status = '已完成 MCP 服务「' + server + '」登录';
        },
        onDismissPermanently: async (server: string) => {
          await client.dismissMcpSignIn(server);
          this.recomputeMcpSignInNotices();
          this.status = '已永久忽略 MCP 服务「' + server + '」的登录提醒';
        },
        onClose: () => {
          this.panelOpen = false;
          this.activeMcpSignIn = undefined;
          this.mcpGatewaySignInServer = '';
          this.mcpGatewaySignInProjectId = '';
        }
      })
    } else if (this.panel === 'secret-paste') {
      SecretPasteSheet({
        threadId: this.secretPastePin !== undefined ? this.secretPastePin.scope.threadId : this.threadId,
        scopeKey: secretPasteScopeKey(this.currentSecretPasteScope()),
        canStoreValue: this.isSecretPastePinValid(this.secretPastePin) && client.canStorePastedSecrets(),
        canUseReferences: this.isSecretPastePinValid(this.secretPastePin) && client.canUsePastedSecretReferences(),
        secretProviders: client.configuredSecretProviders(),
        detectedKind: this.secretPasteDetectedKind,
        onStoreValue: async (tid: string, val: string): Promise<string> => {
          const pin = this.secretPastePin;
          if (!this.isSecretPastePinValid(pin, tid)) {
            this.clearSecretPasteState();
            throw new Error('当前环境、连接或会话已变更，已取消密钥发送');
          }
          const pinned = pin as SecretPastePin;
          const res = await pinned.owner.storePastedSecretValue(pinned.scope.threadId, val);
          if (!this.isSecretPastePinValid(pinned, tid)) {
            this.clearSecretPasteState();
            throw new Error('保存返回时环境或会话已变更，未插入引用');
          }
          return res.file;
        },
        onStoreReference: async (tid: string, provider: string, ref: string): Promise<string> => {
          const pin = this.secretPastePin;
          if (!this.isSecretPastePinValid(pin, tid)) {
            this.clearSecretPasteState();
            throw new Error('当前环境、连接或会话已变更，已取消密钥发送');
          }
          const pinned = pin as SecretPastePin;
          const res = await pinned.owner.storePastedSecretReference(pinned.scope.threadId, provider, ref);
          if (!this.isSecretPastePinValid(pinned, tid)) {
            this.clearSecretPasteState();
            throw new Error('保存返回时环境或会话已变更，未插入引用');
          }
          return res.file;
        },
        onInserted: (_filePath: string, promptSnippet: string) => {
          if (!this.isSecretPastePinValid(this.secretPastePin)) {
            this.clearSecretPasteState();
            return;
          }
          const prefix = this.prompt.length > 0 && !this.prompt.endsWith('\n') ? '\n' : '';
          this.prompt = this.prompt + prefix + promptSnippet;
          this.scheduleDraftSave();
          this.clearSecretPasteState();
          this.status = '密钥已安全保存为受保护文件并插入引用';
        },
        onClose: () => {
          this.clearSecretPasteState();
        }
      })
    } else if (this.panel === 'mcp-app' && this.fullscreenMcpApp) {
      Column({ space: 0 }) {
        TopBar({
          title: this.fullscreenMcpApp.app.title,
          subtitle: this.fullscreenMcpApp.app.server + ' · ' + this.fullscreenMcpApp.app.tool,
          showBack: true,
          closeStyle: true,
          backLabel: '关闭应用',
          onBack: () => {
            this.panelOpen = false;
            this.fullscreenMcpApp = undefined;
          }
        })
        McpAppView({
          connection: client,
          entry: this.fullscreenMcpApp,
          environmentId: this.draftEnvironment(),
          threadId: this.threadId,
          awaitingUser: this.actions.length > 0,
          enablePreviewTunnel: client.previewTunnelEnabled(),
          fullscreen: true,
          onExitFullscreen: () => {
            this.panelOpen = false;
            this.fullscreenMcpApp = undefined;
          },
          onOpenThread: (envId: string, tid: string, decodedTid?: string) => {
            this.panelOpen = false;
            this.fullscreenMcpApp = undefined;
            void this.openThreadLink({ environmentId: envId, threadId: tid, decodedThreadId: decodedTid || tid });
          },
          onOpenLocalPreview: (url: string) => { void this.openLocalPreviewUrl(url); },
          onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
          onSendMessage: (body: string, pinnedThreadId?: string) => this.sendMcpAppMessage(body, pinnedThreadId)
        }).layoutWeight(1)
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    } else {
      Column() {
        TopBar({
          title: '会话操作',
          showBack: true,
          closeStyle: true,
          onBack: () => { this.panelOpen = false; }
        })
        Scroll() {
          Column({ space: Space.xs }) {
            if (this.draftMode) {
              GroupCard({ title: '新任务' }) {
                FormRow({
                  label: '切换项目',
                  subtitle: this.projects.find((p: ProjectView) => p.id === this.projectId)?.label || '选择目标项目',
                  isFirst: true,
                  disabled: this.busy || this.unknown,
                  onTap: () => this.openProjectPicker(false, true)
                })
              }
            }
            GroupCard({ title: '工作区工具' }) {
              FormRow({
                label: '文件与源码',
                subtitle: '浏览目录并查看文件内容',
                isFirst: true,
                disabled: !this.currentWorkspace(),
                onTap: () => this.openFiles()
              })
              FormRow({
                label: '审阅 Diff',
                subtitle: '查看工作区或分支改动',
                disabled: !this.currentWorkspace(),
                onTap: () => this.openReview()
              })
              FormRow({
                label: 'Git 状态与提交',
                subtitle: '暂存、提交、分支与推送同步',
                disabled: !this.currentWorkspace(),
                onTap: () => this.openGit()
              })
              FormRow({
                label: '拉取请求',
                subtitle: '查看、评审、回复与合并 PR',
                onTap: () => this.openPullRequests()
              })
              FormRow({
                label: '议题',
                subtitle: '查看、筛选、评论与管理议题',
                onTap: () => this.openIssues()
              })
              FormRow({
                label: '终端',
                subtitle: '打开当前工作区远端终端',
                disabled: !(this.ready && !this.draftMode && !!this.currentWorkspace() && client.canScope('terminal:read') !== false),
                onTap: () => {
                  this.terminalConnection = client;
                  this.terminalThreadId = this.threadId;
                  this.terminalCwd = this.currentWorkspace();
                  this.panelOpen = false;
                  this.page = 'terminal';
                }
              })
              FormRow({
                label: '浏览器预览',
                subtitle: this.floatingCapsule.browserPreview
                  ? this.floatingCapsule.browserPreview.label + ' · 查看与控制远端页面'
                  : '查看与控制本地开发页面',
                disabled: !(this.ready && !this.draftMode &&
                  (client.canScope('preview:operate') !== false || this.floatingCapsule.browserPreview !== undefined)),
                onTap: () => { void this.openPreview(); }
              })
              FormRow({
                label: '设备预览',
                subtitle: 'iOS Simulator 与 Android Emulator',
                disabled: !(this.ready && !this.draftMode && !this.busy),
                onTap: () => {
                  this.previewConnection = client;
                  this.previewThreadId = this.threadId;
                  this.previewGeneration = client.generationValue();
                  this.panelOpen = false;
                  this.page = 'device-picker';
                }
              })
            }
            GroupCard({ title: '任务与连接', footnote: this.status }) {
              FormRow({
                label: '同步会话',
                isFirst: true,
                chevron: false,
                disabled: !(this.ready && !this.busy && !this.draftMode),
                onTap: () => { void this.watch(this.threadId); }
              })
              FormRow({
                label: '会话状态、计划与子 Agent',
                onTap: () => this.openThreadExtras()
              })
              if (this.canResumeLatestRun && this.currentThreadReadOnlyReason() === '') {
                FormRow({
                  label: '恢复最近的运行',
                  chevron: false,
                  disabled: !(this.ready && !this.busy && !this.unknown && !this.draftMode && this.currentThreadReadOnlyReason() === ''),
                  onTap: () => {
                    const ro = this.currentThreadReadOnlyReason();
                    if (ro) { this.status = ro; return; }
                    this.busy = true;
                    void client.resumeLatestRun().catch((error: Error) => { this.status = error.message; })
                      .finally(() => { this.busy = false; });
                  }
                })
              }
              FormRow({
                label: '停止任务',
                destructive: true,
                chevron: false,
                disabled: !(this.ready && !this.busy && !this.unknown && !this.draftMode),
                onTap: () => this.stop()
              })
              FormRow({
                label: '强制停止最近的运行',
                destructive: true,
                chevron: false,
                disabled: !(this.ready && !this.busy && !this.unknown && !this.draftMode && client.supports('threadForceStop')),
                onTap: () => {
                  const runs = client.thread?.runs || [];
                  const active = runs.slice().reverse().find((run: Record<string, Object>) =>
                    ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
                  if (!active) { this.status = '没有正在运行的运行'; return; }
                  this.busy = true;
                  void client.forceStop(String(active.id)).catch((error: Error) => { this.status = error.message; })
                    .finally(() => { this.busy = false; });
                }
              })
              FormRow({
                label: '管理连接',
                onTap: () => { this.panel = 'server'; }
              })
            }
          }.padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.lg }).width('100%').alignItems(HorizontalAlign.Start)
        }.width('100%').layoutWeight(1).align(Alignment.TopStart).edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
      }.width('100%').height('100%').backgroundColor($r('app.color.group')).foregroundColor($r('app.color.ink'))
    }
  }

  @Builder
  sessionsPage() {
    if (!this.loaded || this.environmentEntries.length === 0 || !this.hasEnabledEnvironment() ||
      this.homeWaitingForFirstSnapshot() || this.homeAllOfflineWithoutCache()) {
      Column() {
        Blank()
        if (!this.loaded) {
          this.emptyState(this.restoringEnvironments ? '正在读取工作环境' : '未能恢复工作环境',
            this.restoringEnvironments ? '正在安全读取已保存的连接。' : this.status)
          if (this.restoringEnvironments) { LoadingProgress().width(28).height(28) }
          else { AppButton({ label: '重试恢复', kind: 'primary', onTap: () => { void this.restoreAddress(); } }) }
        } else if (this.environmentEntries.length === 0) {
          this.emptyState('添加你的工作环境', '连接你的远程工作环境（兼容 T3 Code 服务端），在手机上继续工作。')
          AppButton({ label: '＋ 添加环境', kind: 'primary', onTap: () => this.openPanel('server') })
        } else if (!this.hasEnabledEnvironment()) {
          this.emptyState('工作环境已停用', '启用已保存的环境后继续工作。')
          AppButton({ label: '管理连接', kind: 'secondary', onTap: () => this.openPanel('server') })
        } else if (this.homeWaitingForFirstSnapshot()) {
          this.emptyState(this.anyEnvironmentReady ? '正在同步会话' : '正在连接工作环境',
            '已保留你的环境和会话，连接恢复后继续工作。')
          LoadingProgress().width(28).height(28).margin({ bottom: Space.md })
          AppButton({ label: '管理连接', kind: 'secondary', onTap: () => this.openPanel('server') })
        } else {
          this.emptyState('工作环境尚未连接', '已保留你的环境和会话，连接恢复后继续工作。')
          Row({ space: Space.sm }) {
            AppButton({ label: '重试连接', kind: 'primary', onTap: () => { void this.restoreAddress(); } })
            AppButton({ label: '管理连接', kind: 'secondary', onTap: () => this.openPanel('server') })
          }
        }
        Blank()
      }.layoutWeight(1).width('100%').padding({ bottom: this.homeTabBottomInset() })
    } else {
      Column() {
        if (this.strainedMachines().length > 0) {
          HostPressurePill({
            entries: this.strainedMachines(),
            onOpenThread: (localId: string, environmentId: string, threadId: string) => {
              this.openHostPressureThread(localId, environmentId, threadId);
            },
            onForceStop: (localId: string, environmentId: string, threadId: string, runId: string) => {
              this.forceStopHostPressureAgent(localId, environmentId, threadId, runId);
            },
            onDismiss: (choice: HostPressureHide) => {
              this.dismissHostPressureNotice(choice);
            }
          })
        }
        ThreadList({
          shelves: this.shelves, query: this.threadQuery, searchHits: this.threadSearchHits,
        turnable: this.turnableThreads, capabilities: this.threadCapabilities,
        selectedKey: (!this.usesSplitView() || this.page !== 'sessions') ? (this.selectedLocalId + ':' + this.threadId) : '',
        nowMs: this.nowMs, environmentEntries: this.environmentEntries,
        environmentFilter: this.environmentFilter, projectFiltered: !!this.projectFilterKey, projectFilterLabel: this.projectFilterLabel,
        loading: this.homeThreadListLoading(), workingShelfExpanded: this.workingExpanded,
        snoozedShelfExpanded: this.snoozedExpanded, settledShelfExpanded: this.settledExpanded,
        settledLimit: this.settledLimit,
        searchOpen: this.searchOpen,
        bottomInset: this.homeTabBottomInset(),
        splitMode: this.usesSplitView(),
        keyboardFocusedKey: this.listFocusedThreadKey,
        keyboardListActive: shouldShowListSelectionHighlight(
          this.isLandscapeWindow,
          this.keyboardNavHighlight,
          this.searchFocused,
          this.effectiveKeyboardFocusZone(),
          this.panelOpen
        ),
        listScroller: this.threadListScroller,
        searchController: this.threadSearchController,
        onScrollPosition: (yOffset: number, firstIndex: number) => {
          this.recordThreadListScrollPosition(yOffset, firstIndex);
        },
        onSelect: (thread: ScopedThread) => {
          this.captureThreadListScrollPosition();
          if (this.searchFocused) {
            try { this.threadSearchController.stopEditing(); } catch (_) {}
            this.searchFocused = false;
            this.searchComposingText = false;
          }
          const jumpQuery = this.threadQuery.trim();
          const jumpTarget = jumpQuery.length >= 2
            ? this.threadSearchTargets[thread.localId + ':' + thread.id]
            : undefined;
          this.sideThreadReturnStack = [];
          this.workflowThreadReturnTarget = undefined;
          this.issueThreadReturnTarget = undefined;
          this.workflowReturnPage = 'workflows';
          this.pendingScrollRestore = undefined;
          this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
          this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
          this.listFocusedThreadKey = threadFocusKey(thread.localId, thread.id);
          this.keyboardFocusZone = 'chat';
          this.keyboardNavHighlight = false;
          void this.openScopedThread(thread).then((opened: boolean) => {
            if (opened && this.alive && this.page === 'chat' && jumpQuery.length >= 2) {
              void this.locateHistoricalSearchMatch(thread.localId, thread.id, jumpQuery, jumpTarget);
            }
          });
        },
        onAction: (thread: ScopedThread, action: string) => { void this.threadAction(thread, action); },
        onSnooze: (thread: ScopedThread) => { this.snoozeThread = thread; this.openPanel('snooze'); },
        onMove: (thread: ScopedThread, ordered: ScopedThread[], up: boolean) => {
          if (!thread.pinnedAt && (workspacePrefs.workingShelfEnabled || workspacePrefs.boringSidebarEnabled === true)) return;
          this.busy = true;
          void this.workspace().move(thread, ordered, up)
            .catch((error: Error) => this.status = error.message)
            .finally(() => { this.busy = false; this.rebuildWorkspace(); });
        },
        onFilterEnvironment: () => this.openPanel('filter'),
        onFilterProject: () => this.openPanel('filter'),
        onClearFilters: () => { void this.filterEnvironment(0); },
        onSearch: (value: string) => this.setThreadQuery(value),
        onSearchFocus: (focused: boolean) => {
          this.searchFocused = focused;
          if (focused) {
            this.keyboardFocusZone = 'list';
            this.keepListKeyboardFocusValid();
          }
          this.keyboard.reset();
        },
        onSearchComposingChange: (composing: boolean) => { this.searchComposingText = composing; },
        onSearchKeyPreIme: (event: KeyEvent): boolean => this.keyboardEvent(event, true),
        onListKeyEvent: (event: KeyEvent): boolean => this.keyboardEvent(event, false),
        onCloseSearch: () => {
          const hadQuery = this.threadQuery.trim().length > 0;
          try { this.threadSearchController.stopEditing(); } catch (_) {}
          this.searchOpen = false;
          this.searchFocused = false;
          this.searchComposingText = false;
          if (this.threadQuery) this.setThreadQuery('');
          if (hadQuery && typeof this.restoreThreadListScrollIfReset === 'function') {
            this.restoreThreadListScrollIfReset();
          }
        },
        onNewTask: () => { void this.startNewTask(); },
        onSettings: () => this.openSettings(),
        rowLayout: this.currentSidebarRowLayout(),
        threadGroups: this.activeThreadGroupsMap(),
        threadGroupsEnabled: this.threadGroupsEnabled(),
        boringSidebarEnabled: workspacePrefs.boringSidebarEnabled === true,
        sidebarThreadGroupTint: workspacePrefs.sidebarThreadGroupTint === true,
        toggledThreadGroups: workspacePrefs.toggledThreadGroups.slice(),
        projectFolderScopes: this.boringProjectFolderScopes(),
        projectGroups: this.projectGroups,
        collapsedProjectFolders: workspacePrefs.collapsedProjectFolders.slice(),
        showAllProjectFolders: this.showAllProjectFolders.slice(),
        canOperateByLocalId: this.canOperateByLocalIdMap(),
        canTriageByLocalId: this.canTriageByLocalIdMap(),
        threadGroupEnabledByLocalId: this.threadGroupEnabledByLocalIdMap(),
        preferredNewThreadProjectRef: this.preferredNewThreadProjectRef(),
        onToggleThreadGroup: (section: ThreadListSectionKind, groupId: string) => {
          this.toggleThreadGroup(section, groupId);
        },
        onGroupAction: (heading: ThreadGroupHeading, action: string) => {
          void this.handleGroupAction(heading, action);
        },
        onThreadGroupMenu: (thread: ScopedThread, action: string) => {
          void this.handleThreadGroupMenu(thread, action);
        },
        onToggleProjectFolder: (folderKey: string) => {
          this.toggleProjectFolder(folderKey);
        },
        onToggleProjectFolderShowAll: (folderKey: string) => {
          this.toggleProjectFolderShowAll(folderKey);
        },
        onNewThreadInProject: (project: ScopedProject) => {
          void this.chooseProject(project);
        },
        onBatchSettle: (threads: ScopedThread[]): Promise<BatchTriageOutcome> => this.batchTriageThreads(threads, 'settle'),
        onBatchArchive: (threads: ScopedThread[]): Promise<BatchTriageOutcome> => this.batchTriageThreads(threads, 'archive'),
        onBatchSnooze: (threads: ScopedThread[]): Promise<BatchTriageOutcome> => this.batchTriageThreads(threads, 'snooze'),
        onBatchGroup: (threads: ScopedThread[]): Promise<BatchTriageOutcome> => this.batchTriageThreads(threads, 'group'),
        onAddProject: () => this.openAddProject('choose-project'),
        onToggleWorking: () => {
          this.workingExpanded = !this.workingExpanded;
          workspacePrefs.workingShelfExpanded = this.workingExpanded;
          saveWorkspacePreferences({ workingShelfExpanded: this.workingExpanded });
        },
        onToggleSnoozed: () => {
          this.snoozedExpanded = !this.snoozedExpanded;
          workspacePrefs.snoozedShelfExpanded = this.snoozedExpanded;
          saveWorkspacePreferences({ snoozedShelfExpanded: this.snoozedExpanded });
        },
        onToggleSettled: () => {
          this.settledExpanded = !this.settledExpanded;
          workspacePrefs.settledShelfExpanded = this.settledExpanded;
          saveWorkspacePreferences({ settledShelfExpanded: this.settledExpanded });
        },
        onShowMoreSettled: () => { this.settledLimit += 25; }
        }).layoutWeight(1).width('100%')
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
      }.layoutWeight(1).width('100%')
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    }
  }

  private openMessageTextSelect(value: string): void {
    const text = value || '';
    if (!text.trim()) return;
    this.selectingMessageText = text;
  }

  private messageTextEditMenuOptions(fullText: string): EditMenuOptions {
    return {
      onCreateMenu: (menuItems: Array<TextMenuItem>): Array<TextMenuItem> => {
        if (!fullText || !fullText.trim()) return menuItems;
        const item: TextMenuItem = {
          content: '自由选择全文',
          id: TextMenuItemId.of('t3.free_select')
        };
        return menuItems.concat([item]);
      },
      onMenuItemClick: (menuItem: TextMenuItem, _range: TextRange): boolean => {
        if (menuItem.id.equals(TextMenuItemId.of('t3.free_select'))) {
          try { this.getUIContext().getFocusController().clearFocus(); } catch (_) {}
          this.openMessageTextSelect(fullText);
          return false;
        }
        return false;
      }
    };
  }

  @Builder
  messageMenu(message: ChatMessage) {
    Menu() {
      MenuItem({ content: '复制消息' }).onClick(() => { void this.copy(message.text); })
      if (message.text && message.text.trim().length > 0) {
        MenuItem({ content: '自由选择文本' }).onClick(() => { this.openMessageTextSelect(message.text); })
        MenuItem({ content: '朗读消息' }).onClick(() => { this.readMessageAloud(message.id, message.text); })
      }
      if (this.messageFooterMap[message.id]?.canFork && this.canOperateChat) {
        MenuItem({ content: '从此处分叉会话' }).onClick(() => {
          const meta = this.messageFooterMap[message.id];
          if (meta && meta.canFork) {
            void this.forkFromMessage(message.id, meta.forkRunId, meta.forkSourceThreadId);
          }
        })
      }
      MenuItem({ content: '分享消息' }).onClick(() => { void this.shareMessage(message.text); })
    }
  }

  @Builder
  sendModeContextMenu() {
    Menu() {
      MenuItem({ content: this.sendMode === 'auto' ? '✓ 自动发送' : '自动发送' }).onClick(() => { this.sendMode = 'auto'; })
      MenuItem({ content: this.sendMode === 'queue' ? '✓ 排队发送' : '排队发送' }).onClick(() => { this.sendMode = 'queue'; })
      MenuItem({ content: this.sendMode === 'steer' ? '✓ 引导运行' : '引导运行' }).onClick(() => { this.sendMode = 'steer'; })
    }
  }

  private toggleUserMessage(messageId: string): void {
    this.expandedUserMessages = toggleExpandedUserMessage(this.expandedUserMessages, messageId);
  }

  @Builder
  messageAttachmentsView(message: ChatMessage, userStyle: boolean) {
    if (message.attachments && message.attachments.length > 0) {
      ForEach(message.attachments, (att: ChatAttachment) => {
        if (this.attachmentMediaKind(att) !== '') {
          Column() {
            MarkdownMediaBlock({
              source: 't3-attachment://' + att.id,
              alt: att.name,
              initialKind: this.attachmentMediaKind(att),
              scopeKey: this.markdownMediaScopeKey(),
              mediaReady: this.ready,
              resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                this.resolveMarkdownMedia(source, refresh),
              downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                this.downloadMediaToLocalCache(client, url, kind, displayPath, source || ''),
              onOpenImage: () => { void this.openAttachment(att.name); },
              onCopy: (value: string) => { void this.copy(value); },
              onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
              },
              onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
              },
              onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
              }
            })
          }.width(userStyle ? '84%' : '100%')
        } else {
          Button('附件 · ' + att.name, { type: ButtonType.Normal })
            .constraintSize({ minHeight: 36, minWidth: userStyle ? 0 : '100%' })
            .fontSize(FontSize.callout).fontColor($r('app.color.ink'))
            .backgroundColor($r('app.color.card')).border({ width: Sizes.hairline, color: $r('app.color.border') })
            .borderRadius(Radius.tool).padding({ left: Space.sm, right: Space.sm })
            .onClick(() => { void this.openAttachment(att.name); })
        }
      }, (att: ChatAttachment) => att.id + ':' + att.name)
    } else if (message.attachmentNames && message.attachmentNames.length > 0) {
      ForEach(message.attachmentNames, (name: string) => {
        Button('附件 · ' + name, { type: ButtonType.Normal })
          .constraintSize({ minHeight: 36, minWidth: userStyle ? 0 : '100%' })
          .fontSize(FontSize.callout).fontColor($r('app.color.ink'))
          .backgroundColor($r('app.color.card')).border({ width: Sizes.hairline, color: $r('app.color.border') })
          .borderRadius(Radius.tool).padding({ left: Space.sm, right: Space.sm })
          .onClick(() => { void this.openAttachment(name); })
      })
    }
  }

  @Builder
  userBubble(message: ChatMessage) {
    Row() {
      Column({ space: Space.xs }) {
        this.messageAttachmentsView(message, true)
        if (isPlainUserText(message.text)) {
          Column() {
            CollapsibleUserMessageBody({
              messageKey: message.id,
              collapsible: true,
              onToggle: () => { this.toggleUserMessage(message.id); }
            }) {
              Text(message.text)
                .fontSize(FontSize.body).lineHeight(LineHeight.body)
                .fontColor($r('app.color.bubble_ink'))
                .copyOption(CopyOptions.LocalDevice)
                .editMenuOptions(this.messageTextEditMenuOptions(message.text))
            }
          }.alignItems(HorizontalAlign.Start)
            .constraintSize({ maxWidth: '84%' }).clip(true)
            .padding({ left: 14, right: 14, top: 10, bottom: 10 })
            .backgroundColor($r('app.color.bubble'))
            .borderRadius({ topLeft: Radius.bubble, topRight: Radius.bubble, bottomLeft: Radius.bubble, bottomRight: 6 })
        } else {
          Column({ space: Space.xs }) {
            CollapsibleUserMessageBody({
              messageKey: message.id,
              collapsible: true,
              onToggle: () => { this.toggleUserMessage(message.id); }
            }) {
              MarkdownView({ markdown: message.text, selectable: true, literalMath: true,
                mediaScopeKey: this.markdownMediaScopeKey(),
                mediaReady: this.ready,
                onCopy: (value: string) => { void this.copy(value); },
                onSelectText: () => { this.openMessageTextSelect(message.text); },
                onOpenLink: (url: string) => { void this.openLink(url); },
                onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
                onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                  this.resolveMarkdownMedia(source, refresh),
                downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                  this.downloadMediaToLocalCache(client, url, kind, displayPath, source || '') })
            }
          }.alignItems(HorizontalAlign.Start)
            .width('84%').clip(true)
            .padding({ left: 14, right: 14, top: 10, bottom: 10 })
            .backgroundColor($r('app.color.bubble'))
            .borderRadius({ topLeft: Radius.bubble, topRight: Radius.bubble, bottomLeft: Radius.bubble, bottomRight: 6 })
        }
      }.alignItems(HorizontalAlign.End)
    }.width('100%').justifyContent(FlexAlign.End)
      .accessibilityText('我的消息：' + message.text)
  }

  @Builder
  assistantBlock(message: ChatMessage) {
    Column({ space: Space.xs }) {
      if (message.streaming) {
        Text('正在回复…').fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
      }
      this.messageAttachmentsView(message, false)
      MarkdownView({ markdown: message.text, selectable: true,
        mediaScopeKey: this.markdownMediaScopeKey(),
        mediaReady: this.ready,
        onCopy: (value: string) => { void this.copy(value); },
        onSelectText: () => { this.openMessageTextSelect(message.text); },
        onOpenLink: (url: string) => { void this.openLink(url); },
        onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
        onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
          const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
          void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
        },
        resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
          this.resolveMarkdownMedia(source, refresh),
        downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
          this.downloadMediaToLocalCache(client, url, kind, displayPath, source || '') })
    }.width('100%').alignItems(HorizontalAlign.Start)
      .accessibilityText('回复：' + message.text)
  }

  private toggleWorkGroup(group: TurnWorkGroup): void {
    const next: Record<string, boolean> = {};
    for (const key of Object.keys(this.expandedWorkGroups)) {
      next[key] = this.expandedWorkGroups[key];
    }
    const current = next[group.groupId] !== undefined ? next[group.groupId] : group.defaultExpanded;
    next[group.groupId] = !current;
    this.expandedWorkGroups = next;
  }

  @Builder
  turnWorkView(group: TurnWorkGroup) {
    ThreadActivity({
      connection: client,
      groupId: group.groupId,
      items: group.items,
      prominentItems: group.prominent,
      htmlRenders: group.htmlRenders,
      viewedImages: group.viewedImages,
      generatedImages: group.generatedImages,
      adjacentMessageImagePaths: group.adjacentMessageImagePaths,
      htmlRenderScopeKey: this.markdownMediaScopeKey(),
      mediaReady: this.ready,
      headerLabel: group.runMeta ? group.runMeta.headerLabel : '',
      summaryLabel: group.summary.label,
      summaryIcon: group.summary.summaryIcon,
      failureLabel: group.summary.failureLabel,
      checkpointText: group.checkpoint ? group.checkpoint.label : '',
      checkpointAdditions: group.checkpoint ? group.checkpoint.additionsText : '',
      checkpointDeletions: group.checkpoint ? group.checkpoint.deletionsText : '',
      checkpointFiles: group.checkpoint ? group.checkpoint.filePaths.join('\n') : '',
      checkpointAccessible: group.checkpoint ? group.checkpoint.accessibleLabel : '',
      isRunning: group.runMeta ? group.runMeta.running : group.summary.running,
      isInterrupted: group.runMeta ? group.runMeta.interrupted : false,
      defaultExpanded: group.defaultExpanded,
      canOpenDiff: this.canOpenDiff,
      revision: group.revision,
      onToggleGroup: () => this.toggleWorkGroup(group),
      onCopy: (value: string) => { void this.copy(value); },
      onReference: (line: ActivityLine) => this.addTerminalContext(line),
      onOpenDiff: () => this.openReview(),
      onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => this.openHtmlFullscreen(entry, uri),
      onOpenHtmlImage: (req: HtmlRenderImageRequest) => this.openHtmlRenderImage(req),
      onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
      onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
      resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
        this.resolveMarkdownMedia(source, refresh),
      downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
        this.downloadMediaToLocalCache(client, url, kind, displayPath, source || ''),
      onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
        const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
        void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
      },
      onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
        const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
        void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
      },
      onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
        const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
        void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
      }
    })
  }

  private draftProject(): ProjectView | undefined {
    return this.projects.find((project: ProjectView) => project.id === this.projectId);
  }

  private draftScopedProject(): ScopedProject | undefined {
    return this.scopedProjects.find((project: ScopedProject) =>
      project.localId === this.selectedLocalId && project.id === this.projectId);
  }

  private draftProjectFaviconFallbacks(): ProjectFaviconRef[] {
    const project = this.draftProject();
    if (!project) return [];
    for (let i = 0; i < this.projectGroups.length; i += 1) {
      const group = this.projectGroups[i];
      for (let j = 0; j < group.projects.length; j += 1) {
        const member = group.projects[j];
        if (member.localId === this.selectedLocalId && member.id === project.id) {
          return groupProjectFaviconTargets(group);
        }
      }
    }
    return [];
  }

  @Builder
  chatSearchBar() {
    Column() {
      Row({ space: Space.xxs }) {
        Image($r('app.media.ui_search')).width(16).height(16).margin({ left: Space.sm }).opacity(0.75).accessibilityLevel('no')
        TextInput({ placeholder: '搜索当前会话消息', text: this.chatSearchQuery, controller: this.chatSearchController })
          .id('chat-search-input')
          .layoutWeight(1)
          .constraintSize({ minHeight: 38 })
          .fontSize(FontSize.callout)
          .fontColor($r('app.color.ink'))
          .placeholderColor($r('app.color.placeholder'))
          .backgroundColor(Color.Transparent)
          .padding({ left: 4, right: 4 })
          .accessibilityText('搜索当前会话消息')
          .onChange((value: string, preview?: PreviewText) => {
            this.chatSearchComposingText = !!(preview?.value);
            this.updateChatSearch(value);
          })
          .onFocus(() => {
            this.chatSearchFocused = true;
            this.keyboardFocusZone = 'chat';
            this.keyboardNavHighlight = false;
            this.keyboard.reset();
          })
          .onBlur(() => {
            this.chatSearchFocused = false;
            this.chatSearchComposingText = false;
            this.keyboard.reset();
          })
          .onKeyPreIme((event: KeyEvent): boolean => this.keyboardEvent(event, true))
        if (this.chatSearchQuery.trim()) {
          Text(this.chatSearchMatchCount > 0 ? ((this.chatSearchIndex + 1) + '/' + this.chatSearchMatchCount) : '0/0')
            .fontSize(FontSize.caption)
            .fontFamily('monospace')
            .fontColor(this.chatSearchMatchCount > 0 ? $r('app.color.ink') : $r('app.color.muted'))
            .padding({ left: 2, right: 2 })
        }
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.ui_down')).width(16).height(16).rotate({ angle: 180 })
            .opacity(this.chatSearchMatchCount > 0 ? 0.9 : 0.3).accessibilityLevel('no')
        }
          .width(34).height(34).backgroundColor(Color.Transparent).borderRadius(Radius.button)
          .enabled(this.chatSearchMatchCount > 0)
          .accessibilityText('上一条匹配')
          .onClick(() => this.stepChatSearchMatch(-1))
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.ui_down')).width(16).height(16).opacity(this.chatSearchMatchCount > 0 ? 0.9 : 0.3).accessibilityLevel('no')
        }
          .width(34).height(34).backgroundColor(Color.Transparent).borderRadius(Radius.button)
          .enabled(this.chatSearchMatchCount > 0)
          .accessibilityText('下一条匹配')
          .onClick(() => this.stepChatSearchMatch(1))
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.ui_close')).width(15).height(15).opacity(0.8).accessibilityLevel('no')
        }
          .width(34).height(34).backgroundColor(Color.Transparent).borderRadius(Radius.button)
          .accessibilityText('关闭会话内搜索')
          .onClick(() => this.closeChatSearch(true))
      }
        .width('100%')
        .constraintSize({ maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%' })
        .backgroundColor($r('app.color.control'))
        .borderRadius(Radius.button)
        .border({ width: Sizes.hairline, color: $r('app.color.border') })
        .padding({ right: Space.xxs })
        .alignItems(VerticalAlign.Center)
    }
      .width('100%')
      .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xxs })
      .alignItems(HorizontalAlign.Center)
  }

  @Builder
  pinnedHandoffRequestCard(
    req: HandoffRequestView,
    cardOwner: T3Client,
    cardOwnerGen: number,
    cardLocalId: string,
    cardThreadId: string
  ) {
    HandoffRequestCard({
      item: req,
      scopeKey: this.scheduledConnectionKey + ':' + this.threadId + ':' + req.id,
      canOperate: this.canOperateChat && client.canScope('orchestration:operate') === true,
      onLoadOptions: async () => {
        if (!cardThreadId || cardOwner !== client || cardOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== cardLocalId || this.threadId !== cardThreadId || !cardOwner.ready) {
          return [];
        }
        const res = await cardOwner.threadHandoffOptions(cardThreadId);
        if (cardOwner !== client || cardOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== cardLocalId || this.threadId !== cardThreadId) {
          return [];
        }
        return res.options;
      },
      onApprove: async (turnItemId: string, environmentId: string, projectId: string) => {
        if (!cardThreadId || turnItemId !== req.id || cardOwner !== client ||
          cardOwnerGen !== client.generationValue() || this.selectedLocalId !== cardLocalId ||
          this.threadId !== cardThreadId) {
          throw new Error('会话状态已变更，请重新核对迁移请求');
        }
        await cardOwner.threadHandoffStart(cardThreadId, environmentId, projectId || undefined, turnItemId);
        if (cardOwner === client && cardOwnerGen === client.generationValue() &&
          this.selectedLocalId === cardLocalId && this.threadId === cardThreadId) {
          this.status = '已同意会话迁移';
        }
      },
      onDecline: async (turnItemId: string) => {
        if (!cardThreadId || turnItemId !== req.id || cardOwner !== client ||
          cardOwnerGen !== client.generationValue() || this.selectedLocalId !== cardLocalId ||
          this.threadId !== cardThreadId) {
          throw new Error('会话状态已变更，请重新核对迁移请求');
        }
        await cardOwner.threadHandoffCancel(cardThreadId, turnItemId);
        if (cardOwner === client && cardOwnerGen === client.generationValue() &&
          this.selectedLocalId === cardLocalId && this.threadId === cardThreadId) {
          this.status = '已拒绝会话迁移';
        }
      }
    })
  }

  @Builder
  pinnedWorkspaceRecoveryBanner(
    bannerOwner: T3Client,
    bannerOwnerGen: number,
    bannerLocalId: string,
    bannerThreadId: string
  ) {
    WorkspaceRecoveryBanner({
      missingPath: this.currentMissingWorkspacePath(),
      projectChoices: this.currentWorkspaceProjectChoices(),
      originLabel: this.currentThreadOriginLabel(),
      canAdopt: this.canAdoptCurrentThread(),
      canOperate: this.canOperateChat && client.canScope('orchestration:operate') === true,
      onMoveToProject: async (projectId: string) => {
        if (!bannerThreadId || bannerOwner !== client || bannerOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== bannerLocalId || this.threadId !== bannerThreadId) {
          throw new Error('会话状态已变更，请重新核对工作区迁移');
        }
        await bannerOwner.moveThreadWorkspace(bannerThreadId, { type: 'project', projectId });
        if (bannerOwner === client && bannerOwnerGen === client.generationValue() &&
          this.selectedLocalId === bannerLocalId && this.threadId === bannerThreadId) {
          this.status = '已迁移会话至目标项目';
        }
      },
      onMoveToScratch: async () => {
        if (!bannerThreadId || bannerOwner !== client || bannerOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== bannerLocalId || this.threadId !== bannerThreadId) {
          throw new Error('会话状态已变更，请重新核对工作区迁移');
        }
        await bannerOwner.moveThreadWorkspace(bannerThreadId, { type: 'scratch' });
        if (bannerOwner === client && bannerOwnerGen === client.generationValue() &&
          this.selectedLocalId === bannerLocalId && this.threadId === bannerThreadId) {
          this.status = '已迁移会话至临时工作区';
        }
      },
      onMoveToDirectory: async (path: string) => {
        if (!bannerThreadId || bannerOwner !== client || bannerOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== bannerLocalId || this.threadId !== bannerThreadId) {
          throw new Error('会话状态已变更，请重新核对工作区迁移');
        }
        await bannerOwner.moveThreadWorkspace(bannerThreadId, { type: 'directory', path });
        if (bannerOwner === client && bannerOwnerGen === client.generationValue() &&
          this.selectedLocalId === bannerLocalId && this.threadId === bannerThreadId) {
          this.status = '已迁移会话至指定目录';
        }
      },
      onAdopt: async () => {
        if (!bannerThreadId || bannerOwner !== client || bannerOwnerGen !== client.generationValue() ||
          this.selectedLocalId !== bannerLocalId || this.threadId !== bannerThreadId) {
          throw new Error('会话状态已变更，请重新核对会话接管');
        }
        await bannerOwner.threadHandoffAdopt(bannerThreadId);
        if (bannerOwner === client && bannerOwnerGen === client.generationValue() &&
          this.selectedLocalId === bannerLocalId && this.threadId === bannerThreadId) {
          this.status = '已转为当前环境的常规会话';
        }
      }
    })
  }

  @Builder
  chatPage() {
    if (this.chatSearchOpen) {
      this.chatSearchBar()
    }
    if (this.draftMode) {
      Column({ space: Space.xs }) {
        Row({ space: Space.xs }) {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 6 }) {
              if (this.draftProject()) {
                ProjectMonogram({
                  projectId: this.draftProject()!.id,
                  name: this.draftProject()!.label,
                  icon: this.draftProject()!.projectIcon,
                  localId: this.selectedLocalId,
                  environmentId: this.draftScopedProject()?.environmentId || '',
                  workspaceRoot: this.draftProject()!.workspaceRoot,
                  faviconPath: this.draftProject()!.faviconPath || '',
                  fallbackTargets: this.draftProjectFaviconFallbacks(),
                  boxSize: 18
                })
              } else {
                Image($r('app.media.ui_folder')).width(14).height(14).opacity(0.75).accessibilityLevel('no')
              }
              Text(this.draftProject()?.label || '选择项目')
                .fontSize(FontSize.callout).fontColor($r('app.color.ink')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              Image($r('app.media.ui_chevron_right')).width(12).height(12).accessibilityLevel('no')
            }.width('100%').alignItems(VerticalAlign.Center)
          }.constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.xs })
            .backgroundColor($r('app.color.control')).borderRadius(Radius.button).layoutWeight(1).enabled(!this.busy && !this.unknown)
            .accessibilityDescription('切换项目').onClick(() => this.openProjectPicker(false, true))
          Button({ type: ButtonType.Normal }) {
            Row({ space: 6 }) {
              Image($r('app.media.ui_env_desktop')).width(14).height(14).opacity(0.75).accessibilityLevel('no')
              Text(this.environmentEntries.find((entry: EnvironmentEntry) => entry.localId === this.selectedLocalId)?.label || '环境')
                .fontSize(FontSize.callout).fontColor($r('app.color.ink')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              Image($r('app.media.ui_chevron_right')).width(12).height(12).accessibilityLevel('no')
            }.width('100%').alignItems(VerticalAlign.Center)
          }.constraintSize({ minHeight: 38 }).padding({ left: Space.sm, right: Space.xs })
            .backgroundColor($r('app.color.control')).borderRadius(Radius.button).layoutWeight(1).enabled(!this.busy && !this.unknown)
            .accessibilityDescription('选择环境').onClick(() => this.openComposerCommand('environment'))
        }.width('100%')
        Button({ type: ButtonType.Normal }) {
          Row({ space: 4 }) {
            Text((this.draftWorkspace.mode === 'worktree' ? '新工作树' :
              this.draftWorkspace.worktreePath ? '已有工作树' : '当前 checkout') + ' · ' +
              (this.draftWorkspace.branch || (this.draftWorkspace.mode === 'worktree' && !this.draftIsGitRepo && this.draftRepoChoices.length > 0 ? '各仓库默认分支' : '未选分支')) +
              (this.draftWorkspace.mode === 'local' && this.draftRepoChoices.length > 0 ? (' · ' + this.draftRepoChoices.length + ' 个仓库') : ''))
              .fontSize(FontSize.callout).fontColor($r('app.color.ink')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
            Image($r('app.media.ui_chevron_right')).width(12).height(12).accessibilityLevel('no')
          }.width('100%').alignItems(VerticalAlign.Center)
        }.width('100%').constraintSize({ minHeight: 36 }).padding({ left: Space.sm, right: Space.xs })
          .backgroundColor($r('app.color.control')).borderRadius(Radius.button).enabled(!this.busy)
          .accessibilityDescription('选择分支与工作区').onClick(() => this.openComposerCommand('branch'))
        if (this.draftWorkspace.mode === 'worktree' && (this.draftRepoChoices.length > 0 || !this.draftRepoChoicesLoaded)) {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 4 }) {
              Text('关联仓库 · ' + resolveWorktreeRepositorySelection(
                this.draftRepoChoicesLoaded ? this.draftRepoChoices : null,
                this.draftWorkspace.repositories
              ).label)
                .fontSize(FontSize.callout)
                .fontColor(resolveWorktreeRepositorySelection(
                  this.draftRepoChoicesLoaded ? this.draftRepoChoices : null,
                  this.draftWorkspace.repositories
                ).needsChoice ? $r('app.color.warning') : $r('app.color.ink'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
              Image($r('app.media.ui_chevron_right')).width(12).height(12).accessibilityLevel('no')
            }.width('100%').alignItems(VerticalAlign.Center)
          }.width('100%').constraintSize({ minHeight: 36 }).padding({ left: Space.sm, right: Space.xs })
            .backgroundColor($r('app.color.control')).borderRadius(Radius.button).enabled(!this.busy)
            .accessibilityDescription('选择新工作树包含的关联仓库')
            .onClick(() => this.openComposerCommand('repositories'))
        }
      }.width('100%')
        .constraintSize({ maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%' })
        .padding({ left: Space.md, right: Space.md, top: this.compactHeightWindow ? Space.xs : Space.sm, bottom: this.compactHeightWindow ? 2 : Space.xs })
    }
    Stack({ alignContent: Alignment.Bottom }) {
      List({ space: 14, scroller: this.scroller }) {
      if (!this.draftMode && this.hasMoreHistory) {
        ListItem() {
          AppButton({ label: '加载更早的记录', kind: 'text', fill: true, disabled: this.busy,
            onTap: () => {
              this.busy = true;
              void client.loadOlderHistory().catch((error: Error) => this.status = error.message)
                .finally(() => this.busy = false);
            } })
        }
      }
      if (!this.messages.length) {
        if (!this.draftMode && (this.status === '正在同步会话' || !this.ready || !client.thread || client.thread.threadId !== this.threadId || client.thread.cursor < 0)) {
          ListItem() {
            Column({ space: Space.xs }) {
              Text(this.status === '无法同步消息' && client.threadSyncError
                ? client.threadSyncError : (this.ready ? '正在同步会话…' : '正在连接服务器…'))
                .fontSize(FontSize.title).fontWeight(Weight.bold).lineHeight(LineHeight.title)
                .fontColor($r('app.color.ink')).textAlign(TextAlign.Center)
              Text(this.status || '连接恢复后将自动加载最新消息。')
                .fontSize(FontSize.body).lineHeight(LineHeight.body)
                .fontColor($r('app.color.muted')).textAlign(TextAlign.Center)
            }.width('100%').padding(Space.lg)
          }
        } else {
          ListItem() { this.emptyState(this.draftMode ? '新任务' : '开始对话', '描述你想完成的任务。') }
        }
      }
      LazyForEach(this.source, (message: ChatMessage) => {
        ListItem() {
          Column({ space: 0 }) {
            if (message.role !== 'user' && !this.draftMode) {
              MessageWorkSlot({
                connection: client,
                messageId: message.id,
                slotKind: 'before',
                htmlRenderScopeKey: this.markdownMediaScopeKey(),
                mediaReady: this.ready,
                onToggleGroup: (group: TurnWorkGroup) => this.toggleWorkGroup(group),
                onCopy: (value: string) => { void this.copy(value); },
                onReference: (line: ActivityLine) => this.addTerminalContext(line),
                onOpenDiff: () => this.openReview(),
                onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => this.openHtmlFullscreen(entry, uri),
                onOpenHtmlImage: (req: HtmlRenderImageRequest) => this.openHtmlRenderImage(req),
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
                resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                  this.resolveMarkdownMedia(source, refresh),
                downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                  this.downloadMediaToLocalCache(client, url, kind, displayPath, source || ''),
                onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                }
              })
            }
            Column({ space: 4 }) {
              if (message.role === 'user') {
                this.userBubble(message)
              } else {
                this.assistantBlock(message)
              }
              MessageFooter({
                messageId: message.id,
                role: message.role,
                text: message.text,
                timestampLabel: this.messageTime(message.timestamp),
                onCopy: (value: string): Promise<boolean> => this.copy(value),
                onFork: (msgId: string, runId: string, sourceThreadId: string) => {
                  void this.forkFromMessage(msgId, runId, sourceThreadId);
                }
              })
            }.width('100%')
              .padding(this.isChatSearchMatch(message.id) ? Space.xs : 0)
              .backgroundColor(this.chatSearchActiveMessageId === message.id
                ? $r('app.color.warning_bg')
                : (this.isChatSearchMatch(message.id) ? $r('app.color.info_bg') : Color.Transparent))
              .borderRadius(this.isChatSearchMatch(message.id) ? Radius.card : 0)
              .border(this.chatSearchActiveMessageId === message.id
                ? { width: 1.5, color: $r('app.color.warning') }
                : (this.isChatSearchMatch(message.id) ? { width: 1, color: $r('app.color.primary') } : { width: 0 }))
              .bindContextMenu(this.messageMenu(message), ResponseType.LongPress)
            if (message.role === 'user' && !this.draftMode) {
              MessageWorkSlot({
                connection: client,
                messageId: message.id,
                slotKind: 'afterUser',
                htmlRenderScopeKey: this.markdownMediaScopeKey(),
                mediaReady: this.ready,
                onToggleGroup: (group: TurnWorkGroup) => this.toggleWorkGroup(group),
                onCopy: (value: string) => { void this.copy(value); },
                onReference: (line: ActivityLine) => this.addTerminalContext(line),
                onOpenDiff: () => this.openReview(),
                onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => this.openHtmlFullscreen(entry, uri),
                onOpenHtmlImage: (req: HtmlRenderImageRequest) => this.openHtmlRenderImage(req),
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
                resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                  this.resolveMarkdownMedia(source, refresh),
                downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                  this.downloadMediaToLocalCache(client, url, kind, displayPath, source || ''),
                onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                }
              })
            } else if (message.role !== 'user' && !this.draftMode) {
              MessageWorkSlot({
                connection: client,
                messageId: message.id,
                slotKind: 'afterAssistant',
                htmlRenderScopeKey: this.markdownMediaScopeKey(),
                mediaReady: this.ready,
                onToggleGroup: (group: TurnWorkGroup) => this.toggleWorkGroup(group),
                onCopy: (value: string) => { void this.copy(value); },
                onReference: (line: ActivityLine) => this.addTerminalContext(line),
                onOpenDiff: () => this.openReview(),
                onOpenHtmlFullscreen: (entry: HtmlRenderEntry, uri: string) => this.openHtmlFullscreen(entry, uri),
                onOpenHtmlImage: (req: HtmlRenderImageRequest) => this.openHtmlRenderImage(req),
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onOpenImage: (url: string) => { void this.openMarkdownImage(url); },
                resolveMedia: (source: string, refresh: boolean): Promise<ResolvedMarkdownMedia> =>
                  this.resolveMarkdownMedia(source, refresh),
                downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                  this.downloadMediaToLocalCache(client, url, kind, displayPath, source || ''),
                onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                },
                onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                  const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                  void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                }
              })
            }
          }.width('100%')
        }
      }, (message: ChatMessage) => message.id + ':' + message.role + ':' + message.text.length + ':' +
        (message.streaming ? '1' : '0') + ':' + (message.timestamp || '') + ':' +
        (message.attachmentNames ? message.attachmentNames.length : 0) + ':' + message.text.slice(-16))
      if (!this.draftMode && this.workMap.tail) {
        ListItem() {
          this.turnWorkView(this.workMap.tail)
        }
      }
      if (!this.draftMode && this.liveThinking.visible) {
        ListItem() {
          ThreadThinkingRow({
            label: this.liveThinking.label,
            kind: this.liveThinking.kind,
            providerDriver: this.liveThinking.providerDriver,
            providerModel: this.liveThinking.providerModel,
            active: true
          })
        }
      }
      if (!this.draftMode && this.gitBannerText && this.gitBannerThreadKey === this.selectedLocalId + ':' + this.threadId) {
        ListItem() {
          Row({ space: Space.xs }) {
            Text(this.gitBannerText)
              .fontSize(FontSize.caption)
              .lineHeight(LineHeight.caption)
              .fontColor($r('app.color.ink'))
              .layoutWeight(1)
            Button('关闭', { type: ButtonType.Normal })
              .height(28)
              .fontSize(FontSize.badge)
              .fontColor($r('app.color.muted'))
              .backgroundColor(Color.Transparent)
              .onClick(() => { this.gitBannerText = ''; this.gitBannerThreadKey = ''; })
          }
          .width('100%')
          .padding({ left: Space.sm, right: Space.xs, top: Space.xs, bottom: Space.xs })
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.tool)
          .alignItems(VerticalAlign.Center)
        }
      }
      ForEach(this.actions, (card: ActionCard) => { ListItem() { RequestCard({ card, connection: client, canUseSecretReferences: this.canUseSecretReferences }) } }, (card: ActionCard) => this.selectedLocalId + ':' + card.id)
      ForEach(this.feedbackItems, (item: AgentFeedbackRequestView) => {
        ListItem() {
          FeedbackRequestCard({
            item,
            canOperate: this.canOperateChat,
            busy: this.busy || this.unknown,
            onAnswer: (turnItemId: string, answer: AgentFeedbackAnswer, includeConversation: boolean) =>
              this.answerAgentFeedbackItem(turnItemId, answer, includeConversation)
          })
        }
      }, (item: AgentFeedbackRequestView) => this.selectedLocalId + ':' + item.id + ':' + item.status)
      ForEach(this.currentPendingHandoffRequests(), (req: HandoffRequestView) => {
        ListItem() {
          this.pinnedHandoffRequestCard(req, client, client.generationValue(), this.selectedLocalId, this.threadId)
        }
      }, (req: HandoffRequestView) => this.selectedLocalId + ':' + String(client.generationValue()) + ':' + this.threadId + ':handoff:' + req.id + ':' + req.status + ':' + req.failure)
      if (this.currentMissingWorkspacePath().length > 0 || this.canAdoptCurrentThread()) {
        ListItem() {
          this.pinnedWorkspaceRecoveryBanner(client, client.generationValue(), this.selectedLocalId, this.threadId)
        }
      }
      ForEach(this.mcpSignInNotices, (notice: McpSignInNoticeView) => {
        ListItem() {
          Column({ space: Space.xs }) {
            Text('MCP 服务需要登录：' + notice.server)
              .fontSize(FontSize.body).fontWeight(Weight.semibold).fontColor($r('app.color.ink')).width('100%')
            if (notice.message) {
              Text(notice.message).fontSize(FontSize.callout).lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted')).width('100%')
            }
            AppButton({
              label: '登录到 ' + notice.server + '…',
              kind: 'primary',
              compact: true,
              fill: true,
              disabled: !this.ready || this.busy || this.unknown || client.canScope('providers:manage') !== true,
              onTap: () => {
                this.activeMcpSignIn = notice;
                this.mcpGatewaySignInServer = '';
                this.mcpGatewaySignInProjectId = '';
                this.panel = 'mcp-sign-in';
                this.panelOpen = true;
              }
            })
          }
          .padding(Space.md).width('100%')
          .backgroundColor($r('app.color.card'))
          .border({ width: 1, color: $r('app.color.border') })
          .borderRadius(Radius.card)
          .alignItems(HorizontalAlign.Start)
        }
      }, (notice: McpSignInNoticeView) => this.selectedLocalId + ':mcpsignin:' + notice.id + ':' + notice.server)
      ForEach(this.mcpAppEntries, (entry: McpAppEntry) => {
        ListItem() {
          McpAppView({
            connection: client,
            entry,
            environmentId: this.draftEnvironment(),
            threadId: this.threadId,
            awaitingUser: this.actions.length > 0,
            enablePreviewTunnel: client.previewTunnelEnabled(),
            presentedFullscreen: this.panelOpen && this.panel === 'mcp-app' && this.fullscreenMcpApp?.id === entry.id,
            fullscreen: false,
            onExpand: (target: McpAppEntry) => {
              this.fullscreenMcpApp = target;
              this.panel = 'mcp-app';
              this.panelOpen = true;
            },
            onOpenThread: (envId: string, tid: string, decodedTid?: string) => {
              void this.openThreadLink({ environmentId: envId, threadId: tid, decodedThreadId: decodedTid || tid });
            },
            onOpenLocalPreview: (url: string) => { void this.openLocalPreviewUrl(url); },
            onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
            onSendMessage: (body: string, pinnedThreadId?: string) => this.sendMcpAppMessage(body, pinnedThreadId)
          })
        }
      }, (entry: McpAppEntry) => this.selectedLocalId + ':mcpapp:' + entry.id + ':' + entry.app.attachmentId)
      ForEach(this.linkItems, (item: LinkRequestView) => {
        ListItem() {
          if (item.status === 'pending' && item.visibility === 'local') {
            Column({ space: Space.sm }) {
              Text(item.url || item.environmentId ? '将 ' + (linkOrigin(item.url) || '目标环境') + ' 链接到此环境' : '将一台机器链接到此环境')
                .fontSize(FontSize.body).fontWeight(Weight.semibold).fontColor($r('app.color.ink')).width('100%')
              if (item.reason.trim()) { Text(item.reason).fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%') }
              if (this.peerCanAnswer) {
                Row({ space: Space.xs }) {
                  Column() {
                    AppButton({ label: '拒绝', kind: 'secondary', compact: true, fill: true, disabled: this.busy || this.unknown,
                      onTap: () => this.declinePeerLink(item) })
                  }.layoutWeight(1)
                  Column() {
                    AppButton({ label: item.url || item.environmentId ? '审阅链接…' : '选择机器…', kind: 'primary', compact: true, fill: true,
                      disabled: this.busy || this.unknown, onTap: () => { void this.openPeerLink(item); } })
                  }.layoutWeight(1)
                }.width('100%')
              } else { Text('只有管理此环境访问权限的连接才能答复此请求。').fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%') }
            }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
          } else { Text(this.peerOutcome(item)).fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%') }
        }
      }, (item: LinkRequestView) => this.selectedLocalId + ':' + item.id)
      if (!this.draftMode) {
        ForEach(this.extraPlans, (plan: PlanView) => {
          ListItem() {
            Column({ space: Space.xs }) {
              Text(plan.streaming ? '正在生成计划…' : '计划').fontSize(FontSize.caption).fontWeight(Weight.semibold).fontColor($r('app.color.muted')).width('100%')
              Text(plan.markdown).fontSize(FontSize.callout).lineHeight(LineHeight.callout).width('100%').copyOption(CopyOptions.LocalDevice)
              Row({ space: Space.xs }) {
                AppButton({ label: '复制计划', kind: 'secondary', compact: true, onTap: () => { void this.copy(plan.markdown); } })
                AppButton({ label: '保存 plan.md', kind: 'secondary', compact: true, disabled: this.busy || !client.canWriteFiles(),
                  onTap: () => {
                    const project = this.scopedProjects.find((item: ScopedProject) =>
                      item.localId === this.selectedLocalId && item.id === this.projectId) ||
                      this.scopedProjects.find((item: ScopedProject) => item.localId === this.selectedLocalId);
                    if (!project) { this.status = '找不到工作区'; return; }
                    this.busy = true;
                    void client.writeWorkspaceFile(project.workspaceRoot, 'plan.md', plan.markdown.trimEnd() + '\n')
                      .then((path: string) => this.status = '计划已保存：' + path)
                      .catch((error: Error) => this.status = error.message)
                      .finally(() => this.busy = false);
                  } })
              }.width('100%')
            }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
          }
        }, (plan: PlanView) => plan.id)
        if (this.extraUsage) {
          ListItem() {
            Text(this.extraUsage.inputTokens + ' 输入 · ' + this.extraUsage.outputTokens + ' 输出')
              .fontSize(FontSize.badge).fontColor($r('app.color.muted')).width('100%')
          }
        }
        if (this.extraGuest) {
          ForEach(this.extraGuest.messages.filter((message: GuestMessageView) => message.status === 'pending'), (message: GuestMessageView) => {
            ListItem() {
              Column({ space: Space.xs }) {
                Text('来自访客 ' + (this.extraGuest?.guestName || '') + (message.text ? '\n' + message.text : ''))
                  .fontSize(FontSize.callout).width('100%')
                Row({ space: Space.xs }) {
                  Column() {
                    AppButton({ label: '忽略', kind: 'secondary', compact: true, fill: true, disabled: this.busy,
                      onTap: () => {
                        this.busy = true;
                        void client.resolveGuestMessage(message.id, false).catch((error: Error) => this.status = error.message)
                          .finally(() => { this.busy = false; this.refreshExtras(); });
                      } })
                  }.layoutWeight(1)
                  Column() {
                    AppButton({ label: '发送', kind: 'primary', compact: true, fill: true, disabled: this.busy,
                      onTap: () => {
                        this.busy = true;
                        void client.resolveGuestMessage(message.id, true).catch((error: Error) => this.status = error.message)
                          .finally(() => { this.busy = false; this.refreshExtras(); });
                      } })
                  }.layoutWeight(1)
                }.width('100%')
              }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
            }
          })
        }
      }
      if (!this.draftMode && this.worktreeSetup && client.worktreeSetupThreadId === this.threadId) {
        ListItem() {
          Column({ space: Space.xs }) {
            Text('工作树准备 · ' + String(this.worktreeSetup.phase || 'running')).fontSize(FontSize.callout).fontWeight(Weight.semibold).width('100%')
            if (typeof this.worktreeSetup.branch === 'string') {
              Text('分支 ' + this.worktreeSetup.branch + (typeof this.worktreeSetup.worktreePath === 'string' ? '\n' + this.worktreeSetup.worktreePath : ''))
                .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
            }
            if (typeof this.worktreeSetup.error === 'string' && this.worktreeSetup.error) {
              Text(formatWorktreeLayoutError(this.worktreeSetup.error, client.config) || this.worktreeSetup.error)
                .fontSize(FontSize.caption).fontColor($r('app.color.danger')).width('100%')
            }
            if (this.worktreeSetup.phase === 'failed') {
              Column({ space: Space.xs }) {
                Row({ space: Space.xs }) {
                  AppButton({ label: '重试准备', kind: 'secondary', compact: true, disabled: this.busy, onTap: () => {
                    const pinnedThreadId = this.threadId;
                    if (!pinnedThreadId || client.thread?.threadId !== pinnedThreadId || client.worktreeSetupThreadId !== pinnedThreadId) {
                      this.status = '当前会话已变化，未重试准备'; return;
                    }
                    const runs = client.thread?.runs || [];
                    const failed = runs.slice().reverse().find((run: Record<string, Object>) =>
                      ['preparing', 'failed'].includes(String(run.status)));
                    if (!failed) { this.status = '没有可重试的准备运行'; return; }
                    this.busy = true;
                    void client.retryPreparedRun(String(failed.id)).catch((error: Error) => this.status = error.message)
                      .finally(() => this.busy = false);
                  } })
                  AppButton({ label: '取消准备', kind: 'secondary', compact: true, disabled: this.busy, onTap: () => {
                    const pinnedThreadId = this.threadId;
                    this.busy = true;
                    void client.cancelWorktreeSetup(pinnedThreadId).catch((error: Error) => this.status = error.message)
                      .finally(() => this.busy = false);
                  } })
                }.width('100%')
                if (this.worktreeRecoveryDraftFor(this.selectedLocalId, this.threadId) !== undefined ||
                  this.worktreeDraftRecoveries.has(this.selectedLocalId + ':' + this.threadId)) {
                  Row({ space: Space.xs }) {
                    AppButton({ label: '恢复草稿', kind: 'primary', compact: true, disabled: this.busy || this.unknown, onTap: () => {
                      void this.restoreWorktreeDraft(false);
                    } })
                    AppButton({ label: '改用当前工作区恢复', kind: 'secondary', compact: true, disabled: this.busy || this.unknown, onTap: () => {
                      void this.restoreWorktreeDraft(true);
                    } })
                  }.width('100%')
                }
              }.width('100%')
            }
          }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
        }
      } else if (this.hasRestorableFailedWorktreeDraft()) {
        ListItem() {
          Column({ space: Space.xs }) {
            Text('工作树准备未完成').fontSize(FontSize.callout).fontWeight(Weight.semibold).width('100%')
            Text('已保留本次任务的原始草稿、附件与工作区设置，可恢复编辑或改用当前工作区重新发送。')
              .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
            Row({ space: Space.xs }) {
              AppButton({ label: '恢复草稿', kind: 'primary', compact: true, disabled: this.busy || this.unknown, onTap: () => {
                void this.restoreWorktreeDraft(false);
              } })
              AppButton({ label: '改用当前工作区恢复', kind: 'secondary', compact: true, disabled: this.busy || this.unknown, onTap: () => {
                void this.restoreWorktreeDraft(true);
              } })
              AppButton({ label: '放弃草稿', kind: 'text', compact: true, disabled: this.busy, onTap: () => {
                this.clearPersistedWorktreeRecovery(this.selectedLocalId, this.threadId);
              } })
            }.width('100%')
          }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
        }
      }
      if (!this.draftMode && client.thread && client.thread.threadId === this.threadId &&
        typeof client.thread.details.usageLimitResetAt === 'string') {
        ListItem() {
          Column({ space: Space.xs }) {
            Text('用量限制').fontSize(FontSize.callout).fontWeight(Weight.semibold).width('100%')
            Text('重置时间：' + String(client.thread.details.usageLimitResetAt))
              .fontSize(FontSize.caption).fontColor($r('app.color.muted')).width('100%')
            Flex({ wrap: FlexWrap.Wrap }) {
              AppButton({ label: '到点自动恢复', kind: 'secondary', compact: true, disabled: this.busy, onTap: () => {
                this.busy = true;
                void client.setLimitRecovery(true, undefined).catch((error: Error) => this.status = error.message)
                  .finally(() => this.busy = false);
              } })
              AppButton({ label: '取消自动恢复', kind: 'secondary', compact: true, disabled: this.busy, onTap: () => {
                this.busy = true;
                void client.setLimitRecovery(false, undefined).catch((error: Error) => this.status = error.message)
                  .finally(() => this.busy = false);
              } })
              AppButton({ label: '暂缓到重置', kind: 'secondary', compact: true, disabled: this.busy, onTap: () => {
                this.busy = true;
                void client.setLimitRecovery(undefined, true).catch((error: Error) => this.status = error.message)
                  .finally(() => this.busy = false);
              } })
            }.width('100%')
          }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
        }
      }
      if (this.unknown) {
        ListItem() {
          Column({ space: Space.sm }) {
            Text('核对上次提交').fontSize(FontSize.body).fontWeight(Weight.semibold).width('100%')
            Text('同步原会话并核对结果后，才能再次发送。').fontSize(FontSize.callout).fontColor($r('app.color.muted')).width('100%')
            Row({ space: Space.xs }) {
              Column() {
                AppButton({ label: '同步会话', kind: 'secondary', compact: true, fill: true,
                  disabled: !this.ready || this.busy || this.draftMode, onTap: () => { void this.watch(this.threadId); } })
              }.layoutWeight(1)
              Column() {
                AppButton({ label: '已核对提交结果', kind: 'primary', compact: true, fill: true,
                  disabled: !this.ready || this.busy, onTap: () => this.acknowledge() })
              }.layoutWeight(1)
            }.width('100%')
          }.padding(Space.md).width('100%').backgroundColor($r('app.color.card')).border({ width: 1, color: $r('app.color.border') }).borderRadius(Radius.card)
        }
      }
      }.width('100%').height('100%').cachedCount(2)
        .constraintSize({ maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%' })
        .padding({ left: Space.md, right: Space.md })
        .contentStartOffset(Space.xs)
        .contentEndOffset(this.floatingCapsule.visible ? 56 : Space.sm)
        .scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        .onAreaChange((_, area: Area) => {
          const height = Number(area.height);
          if (Number.isFinite(height) && height > 0) this.chatListHeightVp = height;
        })
        .onScrollIndex((start: number): void => {
          this.chatScrollIndex = start;
        })
        .onDidScroll((): void => {
          this.chatAwayFromBottom = this.messages.length > 0 && !this.scroller.isAtEnd();
        })
        .onReachEnd((): void => {
          this.chatAwayFromBottom = false;
        })
      FloatingStatusCapsule({
        model: this.floatingCapsule,
        showScrollToEnd: this.chatAwayFromBottom && this.messages.length > 0,
        onStatusTap: () => this.openCapsuleStatus(),
        onActionTap: () => this.triggerCapsuleAction(),
        onOpenBrowserPreview: () => { void this.openPreview(); },
        onOpenAgents: () => {
          this.refreshExtras();
          this.refreshFloatingCapsule();
          this.openPanel('agents');
        },
        onOpenQueue: () => this.openPanel('queue'),
        onScrollToEnd: () => {
          this.scroller.scrollEdge(Edge.Bottom);
          this.chatAwayFromBottom = false;
        }
      })
        .hitTestBehavior(HitTestMode.Transparent)
    }.width('100%').layoutWeight(1)
    if (this.inlineMentionTrigger !== undefined && !this.busy && !this.unknown && !this.panelOpen) {
      Column() {
        Column() {
          ComposerMentionPopover({
            items: this.inlineMentionItems,
            query: this.inlineMentionTrigger.query,
            loading: this.inlineMentionLoading,
            onSelect: (item: MentionItem) => {
              if (this.inlineMentionTrigger) {
                this.applyMentionItem(item, this.inlineMentionTrigger);
              }
            },
            onDismiss: () => this.dismissInlineMention()
          })
        }
        .width('100%')
        .constraintSize({ maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%' })
      }
      .width('100%')
      .padding({ left: Space.sm, right: Space.sm, top: Space.xxs, bottom: Space.xxs })
      .alignItems(HorizontalAlign.Center)
    }
    Column() {
      Column({ space: 0 }) {
      if (!this.draftMode && this.ready && client.canStorePastedSecrets() &&
        this.prompt.length >= 16 && detectSecretPasteKind(this.prompt).length > 0) {
        Row({ space: Space.xs }) {
          Text('检测到疑似「' + detectSecretPasteKind(this.prompt) + '」，建议改用安全密钥存储，避免明文进入对话')
            .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
            .fontColor($r('app.color.ink')).layoutWeight(1)
          AppButton({
            label: '清空并安全存储',
            kind: 'primary',
            compact: true,
            onTap: () => {
              const detected = detectSecretPasteKind(this.prompt);
              this.prompt = '';
              this.scheduleDraftSave();
              this.openSecretPasteSheet(detected);
            }
          })
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
        .backgroundColor($r('app.color.warning_bg'))
        .border({ width: { bottom: Sizes.hairline }, color: $r('app.color.warning_border') })
        .alignItems(VerticalAlign.Center)
      }
      if (!this.draftMode && (this.currentThreadReadOnlyReason() !== '' || this.currentThreadHandoff() !== undefined)) {
        Column({ space: Space.xxs }) {
          if (this.currentThreadHandoff()?.status === 'pending') {
            Text('本轮结束后将迁移至 ' + (this.currentThreadHandoff()?.targetEnvironmentLabel ||
              this.currentThreadHandoff()?.targetEnvironmentId || '目标环境') + '；发送新消息或取消迁移可保留在此。')
              .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor($r('app.color.ink'))
              .width('100%')
          } else if (this.currentThreadHandoff()?.status === 'failed') {
            Text('会话迁移失败' + (this.currentThreadHandoff()?.failure ? ('：' + this.currentThreadHandoff()?.failure) : ''))
              .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor($r('app.color.danger'))
              .width('100%')
          } else {
            Text(this.currentThreadReadOnlyReason())
              .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor($r('app.color.muted'))
              .width('100%')
          }
          if (this.currentThreadHandoff()?.status === 'departed' &&
            planHandoffDraftTransfer('departed', this.prompt, this.attachments.length).needsTargetReupload) {
            Text('当前有 ' + String(this.attachments.length) + ' 个未发送附件不会随迁移传输，前往目标会话后需重新上传；未发送草稿文本将保留。')
              .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
              .fontColor($r('app.color.warning'))
              .width('100%')
          }
          Row({ space: Space.xs }) {
            if (this.currentThreadHandoff()?.status === 'pending') {
              AppButton({
                label: '取消迁移',
                kind: 'secondary',
                compact: true,
                disabled: this.busy || !this.canOperateChat || client.canScope('orchestration:operate') !== true,
                onTap: () => {
                  const handoff = this.currentThreadHandoff();
                  if (handoff) void this.cancelActiveThreadHandoff(handoff);
                }
              })
            }
            if (this.currentThreadHandoff()?.status === 'failed') {
              AppButton({
                label: '清除失败状态',
                kind: 'secondary',
                compact: true,
                disabled: this.busy || !this.canOperateChat || client.canScope('orchestration:operate') !== true,
                onTap: () => {
                  const handoff = this.currentThreadHandoff();
                  if (handoff) void this.cancelActiveThreadHandoff(handoff);
                }
              })
            }
            if (this.currentThreadHandoff()?.targetThreadId) {
              AppButton({
                label: '前往目标会话',
                kind: 'secondary',
                compact: true,
                onTap: () => {
                  const handoff = this.currentThreadHandoff();
                  if (handoff) this.openHandoffTarget(handoff);
                }
              })
            }
          }
          .width('100%')
        }
        .width('100%')
        .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: Space.xs })
        .backgroundColor($r('app.color.card'))
        .border({ width: { bottom: Sizes.hairline }, color: $r('app.color.border') })
        .alignItems(HorizontalAlign.Start)
      }
      if (!this.draftMode && this.threadId) {
        PromptSuggestionBar({
          threadScopeKey: this.selectedLocalId + ':' + this.threadId + ':' + this.scheduledConnectionKey,
          threadId: this.threadId,
          suggestionsEnabled: this.promptSuggestionsEnabled(),
          ready: this.ready,
          suppressed: this.isPromptSuggestionSuppressed(),
          hasRunState: this.promptSuggestionRunEligibility().hasRunState,
          latestRunCompleted: this.promptSuggestionRunEligibility().completed,
          eligibleRunId: this.promptSuggestionRunEligibility().eligibleRunId,
          subscribe: (tid: string, onUpdate: (raw: Object | null) => void): (() => void) =>
            client.subscribePromptSuggestion(tid, onUpdate),
          onAccept: (value: string) => { this.applyPromptSuggestion(value); }
        })
      }
      ReadAloudBar({ controller: readAloudController })
      if (this.isVoiceBannerVisibleForCurrentDraft()) {
        ComposerVoiceBanner({
          phase: this.voiceSnapshot.state.phase,
          errorText: this.voiceSnapshot.state.error || '',
          errorAction: this.voiceSnapshot.state.errorAction,
          preservedTranscript: this.voiceSnapshot.state.preservedTranscript || '',
          noticeText: this.voiceSnapshot.notice || '',
          hasRetryBuffer: this.voiceSnapshot.hasRetryBuffer,
          onDismissError: () => voiceSession.dismissError(),
          onDismissNotice: () => voiceSession.dismissNotice(),
          onRetry: () => { void voiceSession.retry(); },
          onOpenSettings: () => { void voiceSession.openPermissionSettingsAndRetry(); },
          onOpenVoiceSettings: () => this.openVoiceSettings(),
          onCopyPreserved: (value: string) => { void this.copyVoiceTranscript(value); }
        })
      }
      if (this.draftContext.length || this.attachments.length || this.uploadingAttachment) {
        ComposerAttachmentStrip({
          attachments: this.attachments,
          contexts: this.draftContext,
          uploading: this.uploadingAttachment,
          previewUris: this.attachmentPreviewMap,
          scopeKey: this.markdownMediaScopeKey(),
          mediaReady: this.ready,
          lookupLocalPreview: (item: DraftAttachment): string => this.lookupLocalAttachmentPreview(item),
          resolvePreview: (item: DraftAttachment): Promise<string> => this.resolveComposerAttachmentPreview(item),
          downloadLocalPreview: (url: string, item: DraftAttachment): Promise<string> =>
            this.downloadComposerAttachmentPreview(url, item),
          onOpenAttachment: (item: DraftAttachment) => { void this.openAttachmentItem(item); },
          onRemoveAttachment: (id: string) => {
            client.removeAttachment(id);
            this.refreshAttachments();
            this.scheduleDraftSave();
          },
          onRemoveContext: (contextId: string) => this.removeContext(contextId),
          onCancelUpload: () => this.cancelAttachmentUpload()
        })
      }
      Stack({ alignContent: Alignment.BottomStart }) {
        if (this.isVoiceActiveForCurrentDraft()) {
          ComposerVoiceBar({
            phase: this.voiceSnapshot.state.phase,
            compact: !this.composerExpanded,
            showStopButton: !this.draftMode && this.threadRunning && !this.busy && !this.unknown,
            stopEnabled: this.ready,
            onCancel: () => { void voiceSession.cancel(); },
            onConfirm: () => { void voiceSession.confirm(); },
            onSkipPostProcessing: () => voiceSession.skipPostProcessing(),
            onStop: () => this.stop()
          })
        } else {
          Row({ space: 4 }) {
            Button({ type: ButtonType.Circle, stateEffect: true }) {
              Image($r('app.media.ui_plus'))
                .width(20).height(20)
                .opacity(this.busy || this.unknown ? Opacity.disabled : 0.9)
                .accessibilityLevel('no')
            }.width(38).height(38).flexShrink(0)
              .backgroundColor(Color.Transparent)
              .accessibilityText('添加附件与工具')
              .bindMenu(this.composerAttachmentMenu(
                this.uploadingAttachment,
                this.canRetryAttachment,
                this.attachments.length > 0,
                this.draftMode,
                this.sendMode,
                this.queued.length,
                this.threadRunning
              ))
            if (!this.draftMode && this.sendMode !== 'auto') {
              Button({ type: ButtonType.Capsule, stateEffect: true }) {
                Text(this.sendMode === 'queue' ? '排队' : '引导')
                  .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                  .fontWeight(Weight.medium)
                  .fontColor($r('app.color.primary_text'))
              }.height(28).padding({ left: 10, right: 10 }).flexShrink(0)
                .backgroundColor($r('app.color.info_bg'))
                .accessibilityText('消息发送方式，' + (this.sendMode === 'queue' ? '排队' : '引导'))
                .bindMenu(this.composerSendModeMenu())
            }
            if (!this.composerExpanded) {
              Row()
                .layoutWeight(1)
                .height(38)
                .constraintSize({ minWidth: 60 })
                .hitTestBehavior(HitTestMode.None)
                .onAreaChange((_, area: Area) => {
                  const x = Number(area.position.x);
                  const w = Number(area.width);
                  if (Number.isFinite(x) && Number.isFinite(w) && w > 0) {
                    if (Math.abs(x - this.compactSlotLeft) > 0.5 || Math.abs(w - this.compactSlotWidth) > 0.5) {
                      this.compactSlotLeft = x;
                      this.compactSlotWidth = w;
                      this.syncComposerExpanded();
                    }
                  }
                })
              Button({ type: ButtonType.Normal, stateEffect: true }) {
                Row({ space: 3 }) {
                  if (this.hasCurrentModelLogo()) {
                    Row() {
                      ProviderLogo({ driver: this.currentModelDriver(), model: this.currentModelSlug(), logoSize: 18 })
                    }.width(18).height(18).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center).flexShrink(0)
                  } else {
                    Image($r('app.media.ui_settings')).width(17).height(17).opacity(0.75).flexShrink(0).accessibilityLevel('no')
                  }
                  Image($r('app.media.ui_chevron_down')).width(11).height(11).opacity(0.65).flexShrink(0).accessibilityLevel('no')
                }.alignItems(VerticalAlign.Center)
              }.height(36).padding({ left: 8, right: 6 }).flexShrink(0)
                .backgroundColor(Color.Transparent)
                .borderRadius(Radius.button)
                .enabled(!this.busy && !this.unknown)
                .opacity(!this.busy && !this.unknown ? 1 : Opacity.disabled)
                .accessibilityText('模型与选项，' + (this.currentModelDisplayLabel() || '模型') +
                  (this.currentModelSummary() ? ' ' + this.currentModelSummary() : ''))
                .onClick(() => this.openTaskSettings())
            } else {
              Row() {
                Button({ type: ButtonType.Normal, stateEffect: true }) {
                  Row({ space: this.expandedModelIconOnly() ? 3 : 5 }) {
                    if (this.hasCurrentModelLogo()) {
                      Row() {
                        ProviderLogo({ driver: this.currentModelDriver(), model: this.currentModelSlug(), logoSize: 17 })
                      }.width(17).height(17).justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center).flexShrink(0)
                    } else {
                      Image($r('app.media.ui_settings')).width(16).height(16).opacity(0.75).flexShrink(0).accessibilityLevel('no')
                    }
                    if (!this.expandedModelIconOnly()) {
                      Text(this.currentModelDisplayLabel() || '模型')
                        .fontSize(FontSize.callout).lineHeight(LineHeight.callout)
                        .fontWeight(Weight.medium)
                        .fontColor($r('app.color.ink'))
                        .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                        .wordBreak(WordBreak.BREAK_ALL)
                        .constraintSize({ minWidth: 0, maxWidth: this.expandedModelMaxLabelWidth() })
                        .flexShrink(1)
                      if (this.expandedModelShowSummary()) {
                        Text(this.currentModelSummary())
                          .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                          .fontColor($r('app.color.muted'))
                          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                          .wordBreak(WordBreak.BREAK_ALL)
                          .constraintSize({ minWidth: 0, maxWidth: this.expandedModelMaxSummaryWidth() })
                          .flexShrink(1)
                      }
                    }
                    Image($r('app.media.ui_chevron_down')).width(12).height(12).opacity(0.7).flexShrink(0).accessibilityLevel('no')
                  }
                  .alignItems(VerticalAlign.Center)
                  .constraintSize({ minWidth: 0, maxWidth: this.expandedModelMaxButtonWidth() })
                  .clip(true)
                }.height(36).padding({ left: 8, right: 6 })
                  .backgroundColor(Color.Transparent)
                  .borderRadius(Radius.button)
                  .constraintSize({ minWidth: 0, maxWidth: this.expandedModelMaxButtonWidth() })
                  .clip(true)
                  .enabled(!this.busy && !this.unknown)
                  .opacity(!this.busy && !this.unknown ? 1 : Opacity.disabled)
                  .accessibilityText('模型与选项，' + (this.currentModelDisplayLabel() || '模型') +
                    (this.currentModelSummary() ? ' ' + this.currentModelSummary() : ''))
                  .onClick(() => this.openTaskSettings())
              }.layoutWeight(1).constraintSize({ minWidth: 0 }).justifyContent(FlexAlign.End).alignItems(VerticalAlign.Center).clip(true)
                .onAreaChange((_, area: Area) => {
                  const w = Number(area.width);
                  if (Number.isFinite(w) && w > 0 && Math.abs(w - this.expandedModelSlotWidth) > 0.5) {
                    this.expandedModelSlotWidth = w;
                  }
                })
            }
            if (this.composerVoiceSlotLayout().showMicButton && !this.composerVoiceSlotLayout().micReplacesSend) {
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                Image($r('app.media.ui_mic'))
                  .width(19).height(19)
                  .opacity(this.busy || this.unknown || isVoiceSessionActive(this.voiceSnapshot.state.phase) ? Opacity.disabled : 0.9)
                  .accessibilityLevel('no')
              }.width(36).height(36).flexShrink(0)
                .backgroundColor(Color.Transparent)
                .enabled(!this.busy && !this.unknown && !isVoiceSessionActive(this.voiceSnapshot.state.phase))
                .accessibilityText('语音输入')
                .onClick(() => { void this.startInlineVoiceInput(); })
            }
            if (this.composerVoiceSlotLayout().showStopButton) {
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                Rect().width(11).height(11).radius(2.5).fill($r('app.color.danger'))
              }.width(36).height(36).flexShrink(0)
                .backgroundColor($r('app.color.danger_bg'))
                .border({ width: 1, color: $r('app.color.danger_border') })
                .enabled(this.ready)
                .opacity(this.ready ? 1 : Opacity.disabled)
                .accessibilityText('停止任务')
                .onClick(() => this.stop())
            } else if (this.composerVoiceSlotLayout().micReplacesSend) {
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                Image($r('app.media.ui_mic'))
                  .width(19).height(19)
                  .opacity(this.busy || this.unknown || isVoiceSessionActive(this.voiceSnapshot.state.phase) ? Opacity.disabled : 0.9)
                  .accessibilityLevel('no')
              }.width(36).height(36).flexShrink(0)
                .backgroundColor($r('app.color.tab_bar_active'))
                .enabled(!this.busy && !this.unknown && !isVoiceSessionActive(this.voiceSnapshot.state.phase))
                .accessibilityText('语音输入')
                .onClick(() => { void this.startInlineVoiceInput(); })
            } else if (this.draftMode) {
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                if (this.busy) {
                  LoadingProgress().width(16).height(16).color($r('app.color.on_prominent')).accessibilityLevel('no')
                } else {
                  Image($r('app.media.ui_send')).width(17).height(17).accessibilityLevel('no')
                }
              }.width(36).height(36).flexShrink(0).backgroundColor($r('app.color.prominent'))
                .opacity(this.busy || (this.ready && !this.unknown && (this.prompt.trim().length > 0 || this.attachments.length > 0 || this.draftContext.length > 0)) ? 1 : 0.28)
                .accessibilityText(this.busy ? '正在提交' : '发送消息')
                .enabled(this.ready && !this.busy && !this.unknown && (this.prompt.trim().length > 0 || this.attachments.length > 0 || this.draftContext.length > 0))
                .onClick(() => this.send())
            } else {
              Button({ type: ButtonType.Circle, stateEffect: true }) {
                if (this.busy) {
                  LoadingProgress().width(16).height(16).color($r('app.color.on_prominent')).accessibilityLevel('no')
                } else {
                  Image($r('app.media.ui_send')).width(17).height(17).accessibilityLevel('no')
                }
              }.width(36).height(36).flexShrink(0).backgroundColor($r('app.color.prominent'))
                .opacity(this.busy || (this.ready && !this.unknown && (this.prompt.trim().length > 0 || this.attachments.length > 0 || this.draftContext.length > 0)) ? 1 : 0.28)
                .accessibilityText(this.busy ? '正在提交' : '发送消息')
                .enabled(this.ready && !this.busy && !this.unknown && (this.prompt.trim().length > 0 || this.attachments.length > 0 || this.draftContext.length > 0))
                .bindContextMenu(this.sendModeContextMenu(), ResponseType.LongPress)
                .onClick(() => this.send())
            }
          }.width('100%').height(this.composerExpanded ? 46 : 48)
            .padding({ left: 6, right: 8, top: 0, bottom: this.composerExpanded ? 2 : 0 })
            .alignItems(VerticalAlign.Center)
        }
        TextArea({
          placeholder: this.draftMode ? '描述要完成的任务…' : '继续追问…',
          text: this.prompt,
          controller: this.composerController
        })
          .id('composer-input')
          .width(this.composerExpanded ? '100%' : this.compactEditorGeometry().widthVp)
          .visibility(!this.composerExpanded && this.isVoiceActiveForCurrentDraft() ? Visibility.Hidden : Visibility.Visible)
          .hitTestBehavior(!this.composerExpanded && this.isVoiceActiveForCurrentDraft() ? HitTestMode.None : HitTestMode.Default)
          .fontSize(FontSize.body).lineHeight(LineHeight.body)
          .fontColor($r('app.color.ink')).placeholderColor($r('app.color.placeholder'))
          .onChange((value: string, preview: PreviewText) => {
            const previewValue = preview?.value || '';
            this.composerPreviewText = previewValue;
            this.composingText = !!previewValue;
            const prevPrompt = this.prompt;
            const unchanged = prevPrompt === value;
            if (!unchanged) {
              this.pendingVoiceCaretPos = -1;
              this.pendingVoiceCaretSeq = (this.pendingVoiceCaretSeq || 0) + 1;
            }
            this.prompt = value;
            if (unchanged) this.syncComposerExpanded(value, previewValue);
            this.scheduleDraftSave();
            if (!previewValue) {
              const delta = value.length - prevPrompt.length;
              const baseCursor = this.composerCursor === this.composerSelectionEnd &&
                this.composerSelectionEnd <= prevPrompt.length
                ? this.composerSelectionEnd
                : prevPrompt.length;
              const estimated = Math.max(0, Math.min(value.length, baseCursor + delta));
              this.composerCursor = estimated;
              this.composerSelectionEnd = estimated;
              this.syncInlineMention(value, estimated, estimated);
            }
          })
          .onTextSelectionChange((selectionStart: number, selectionEnd: number) => {
            if (this.pendingVoiceCaretPos >= 0) {
              if (selectionStart !== this.pendingVoiceCaretPos || selectionEnd !== this.pendingVoiceCaretPos) {
                return;
              }
              this.pendingVoiceCaretPos = -1;
            }
            this.voiceCursorResetPending = false;
            this.composerCursor = selectionStart;
            this.composerSelectionEnd = selectionEnd;
            if (!this.composingText) {
              this.syncInlineMention(this.prompt, selectionStart, selectionEnd);
            }
          })
          .onFocus(() => {
            this.composerFocused = true;
            this.keyboardFocusZone = 'chat';
            this.keyboardNavHighlight = false;
            this.keyboard.reset();
          })
          .onBlur(() => { this.composerFocused = false; this.composingText = false; this.composerPreviewText = ''; this.keyboard.reset(); })
          .onKeyPreIme((event: KeyEvent): boolean => this.keyboardEvent(event, true))
          .onAreaChange((_, area: Area) => {
            const h = Number(area.height);
            if (Number.isFinite(h) && h > 0 && Math.abs(h - this.lastComposerEditorHeight) > 1) {
              this.lastComposerEditorHeight = h;
              this.syncComposerExpanded();
            }
          })
          .enterKeyType(EnterKeyType.NEW_LINE)
          .constraintSize({ minHeight: this.composerExpanded ? 46 : 38, maxHeight: 156 })
          .barState(BarState.Auto)
          .padding(this.composerExpanded
            ? { left: 14, right: 14, top: (this.draftContext.length || this.attachments.length || this.uploadingAttachment) ? 6 : 12, bottom: 4 }
            : { left: 4, right: 4, top: 8, bottom: 8 })
          .margin(this.composerExpanded
            ? { left: 0, bottom: 46 }
            : { left: this.compactEditorGeometry().leftVp, top: 5, bottom: 5 })
          .align(this.composerExpanded ? Alignment.TopStart : Alignment.Center)
          .backgroundColor(Color.Transparent).accessibilityText('消息输入框')
      }
      .width('100%')
      .onAreaChange((_, area: Area) => {
        const w = Number(area.width);
        if (Number.isFinite(w) && w > 0 && Math.abs(w - this.composerRowWidth) > 0.5) {
          const widthChanged = this.composerRowWidth > 0 && Math.abs(w - this.composerRowWidth) > 2;
          this.composerRowWidth = w;
          if (widthChanged) {
            this.compactSlotWidth = 0;
            if (!this.composerExpanded) {
              this.expandedModelSlotWidth = 0;
            }
          }
          this.syncComposerExpanded();
        }
      })
      }
      .width('100%')
      .constraintSize({
        maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%',
        maxHeight: this.compactHeightWindow ? 148 : '100%'
      })
      .backgroundColor($r('app.color.bubble')).borderRadius(Radius.composer)
      .border({ width: 1, color: $r('app.color.border') })
      .clip(true)
      .onAreaChange((_, area: Area) => {
        const h = Number(area.height);
        if (Number.isFinite(h) && h > 0 && Math.abs(h - this.composerAreaHeight) > 1) {
          this.composerAreaHeight = h;
        }
      })
    }
    .width('100%')
    .padding({
      left: Space.sm,
      right: Space.sm,
      top: Space.xxs,
      bottom: resolveChatComposerPaddingBottom(this.composerFocused, this.compactHeightWindow, this.navIndicatorBottomVp)
    })
    .alignItems(HorizontalAlign.Center)
  }

  private measureTextVp(value: string, fontSize: number, fontWeight: number = Weight.regular): number {
    if (!value) return 0;
    try {
      const ui = this.getUIContext();
      const px = ui.getMeasureUtils().measureText({ textContent: value, fontSize, fontWeight });
      const vp = ui.px2vp(px);
      return Number.isFinite(vp) && vp > 0 ? vp : 0;
    } catch (_) {
      return 0;
    }
  }

  private composerLineCount(): number {
    try {
      const count = this.composerController.getTextContentLineCount();
      return Number.isFinite(count) && count > 0 ? count : 0;
    } catch (_) {
      return 0;
    }
  }

  private isVoiceActiveForCurrentDraft(): boolean {
    const key = this.draftKey();
    return !!key && this.voiceSnapshot.ownerKey === key && isVoiceSessionActive(this.voiceSnapshot.state.phase);
  }

  private isVoiceBannerVisibleForCurrentDraft(): boolean {
    const key = this.draftKey();
    if (!key || this.voiceSnapshot.ownerKey !== key) return false;
    const phase = this.voiceSnapshot.state.phase;
    if (phase === 'recording' || phase === 'transcribing') {
      return true;
    }
    if (phase === 'error' && this.voiceSnapshot.state.error !== null && this.voiceSnapshot.state.error.length > 0) {
      return true;
    }
    return this.voiceSnapshot.notice !== null && this.voiceSnapshot.notice.length > 0;
  }

  private homeTabBottomInset(): number {
    return resolveHomeBottomBarContentInset(this.usesSplitView(), this.navIndicatorBottomVp);
  }

  private homeBottomBarPaddingBottom(): number {
    return resolveHomeBottomBarPaddingBottom(this.navIndicatorBottomVp);
  }

  private undoNoticeLayout(): UndoNoticeLayout {
    return resolveUndoNoticeLayout({
      usesSplitView: this.usesSplitView(),
      splitSidebarVisible: this.splitSidebarVisible(),
      splitSidebarMode: this.splitSidebarMode(),
      navRailWidthVp: this.navRailWidthVp,
      sidebarWidthVp: this.sidebarWidthVp,
      showHomeBottomBar: this.showHomeBottomBar(),
      page: this.page,
      composerAreaHeightVp: this.composerAreaHeight,
      navigationIndicatorBottomVp: this.navIndicatorBottomVp
    });
  }

  private floatingVoiceBottomOffset(): number {
    const undoExtra = this.undoNotice ? 56 : 0;
    if (this.showHomeBottomBar()) return 66 + this.homeBottomBarPaddingBottom() + undoExtra;
    if (this.page === 'chat') return Math.max(76, Math.ceil(this.composerAreaHeight) + 20) + undoExtra;
    if (this.page === 'terminal' || this.page === 'files' || this.page === 'git' || this.page === 'preview' ||
      this.page === 'review' || this.page === 'share') {
      return 72 + undoExtra;
    }
    return Space.md + undoExtra;
  }

  private composerVoiceSlotLayout(): ComposerVoiceSlotLayout {
    return resolveComposerVoiceSlotLayout({
      prompt: this.prompt,
      attachmentCount: this.attachments.length,
      contextCount: this.draftContext.length,
      draftMode: this.draftMode,
      threadRunning: this.threadRunning,
      composerExpanded: this.composerExpanded,
      busy: this.busy,
      unknown: this.unknown,
      voiceActiveOnCurrentDraft: this.isVoiceActiveForCurrentDraft()
    });
  }

  private compactEditorGeometry(): CompactEditorGeometry {
    return resolveCompactEditorGeometry({
      rowWidthVp: this.composerRowWidth,
      measuredSlotLeftVp: this.compactSlotLeft,
      measuredSlotWidthVp: this.compactSlotWidth,
      hasSendModeBadge: !this.draftMode && this.sendMode !== 'auto',
      hasExtraRightAction: this.composerVoiceSlotLayout().hasExtraRightAction
    });
  }

  private syncComposerExpanded(text: string = this.prompt, previewText: string = this.composerPreviewText): void {
    const effective = (text || '') + (previewText || '');
    if (this.isVoiceActiveForCurrentDraft() && effective.length > 0) {
      if (!this.composerExpanded) this.composerExpanded = true;
      return;
    }
    const geom = this.compactEditorGeometry();
    const needsWidthMeasure = effective.length > 0 && !effective.includes('\n') && !effective.includes('\r');
    const singleLineTextWidthVp = needsWidthMeasure ? this.measureTextVp(effective, FontSize.body, Weight.regular) : 0;
    const next = shouldExpandComposer({
      text,
      previewText,
      compactTextWidthVp: geom.textWidthVp,
      singleLineTextWidthVp,
      measuredLineCount: effective.length > 0 ? this.composerLineCount() : 0,
      currentlyExpanded: this.composerExpanded
    });
    if (next !== this.composerExpanded) {
      this.composerExpanded = next;
    }
  }

  private onPromptStateChanged(): void {
    if (this.voiceCursorResetPending) {
      this.voiceCursorResetPending = false;
      this.composerCursor = this.prompt.length;
      this.composerSelectionEnd = this.prompt.length;
    }
    if (!this.prompt) this.composerPreviewText = '';
    this.syncComposerExpanded(this.prompt, this.composerPreviewText);
  }

  private onComposerChromeChanged(): void {
    if (this.composerExpanded) {
      this.compactSlotWidth = 0;
      this.expandedModelSlotWidth = 0;
    }
    this.syncComposerExpanded();
  }

  private expandedModelSlotWidthVp(): number {
    if (this.expandedModelSlotWidth > 0) return this.expandedModelSlotWidth;
    if (this.composerRowWidth > 0) {
      const reserved = (!this.draftMode && this.sendMode !== 'auto') ? 194 : 140;
      return Math.max(0, this.composerRowWidth - reserved);
    }
    return 0;
  }

  private expandedModelLayout(measureText: boolean): ExpandedModelLayout {
    const summary = this.currentModelSummary();
    const hasSummary = summary.length > 0;
    const label = this.currentModelDisplayLabel() || '模型';
    const labelWidth = measureText ? this.measureTextVp(label, FontSize.callout, Weight.medium) : 0;
    const summaryWidth = measureText && hasSummary ? this.measureTextVp(summary, FontSize.caption, Weight.regular) : 0;
    return layoutExpandedModelControl(this.expandedModelSlotWidthVp(), labelWidth, summaryWidth, hasSummary);
  }

  private expandedModelIconOnly(): boolean {
    return this.expandedModelLayout(false).iconOnly;
  }

  private expandedModelShowSummary(): boolean {
    return this.expandedModelLayout(false).showSummary && this.currentModelSummary().length > 0;
  }

  private expandedModelMaxButtonWidth(): number {
    return this.expandedModelLayout(false).maxButtonWidthVp;
  }

  private expandedModelMaxLabelWidth(): number {
    return this.expandedModelLayout(true).maxLabelWidthVp;
  }

  private expandedModelMaxSummaryWidth(): number {
    return this.expandedModelLayout(true).maxSummaryWidthVp;
  }

  private resolveActiveModel(owner: T3Client): void {
    let instanceId = '';
    let slug = '';
    let selection: ModelSelection | undefined = undefined;
    let reportedSelection: ModelSelection | undefined = undefined;
    if (this.draftMode) {
      selection = this.taskSettings.modelSelection;
      instanceId = selection.instanceId || '';
      slug = selection.model || '';
    } else if (this.threadId) {
      if (owner.thread && owner.thread.threadId === this.threadId) {
        const details = owner.thread.details;
        selection = parseModelSelection(details.modelSelection);
        reportedSelection = parseModelSelection(details.reportedModelSelection);
        if (selection) {
          instanceId = selection.instanceId;
          slug = selection.model;
        }
        if (!reportedSelection && typeof details.activeProviderThreadId === 'string' && details.activeProviderThreadId) {
          const activeProviderThreadId = details.activeProviderThreadId;
          const providerThread = owner.thread.providerThreads.find((candidate: Record<string, Object>) =>
            candidate.id === activeProviderThreadId &&
            (!instanceId || candidate.providerInstanceId === instanceId));
          if (providerThread && providerThread.nativeMetadata !== undefined && providerThread.nativeMetadata !== null) {
            reportedSelection = parseModelSelection(record(providerThread.nativeMetadata).modelSelection);
          }
        }
        if (!instanceId && typeof details.providerInstanceId === 'string') {
          instanceId = details.providerInstanceId;
        }
      }
      if (!instanceId || !slug) {
        const matchedThread = this.threads.find((t: ThreadView) => t.id === this.threadId);
        const matchedScopedThread = this.scopedThreads.find((t: ScopedThread) =>
          t.localId === this.selectedLocalId && t.id === this.threadId);
        if (!instanceId) instanceId = matchedThread?.providerInstanceId || matchedScopedThread?.providerInstanceId || '';
        if (!slug) slug = matchedThread?.model || matchedScopedThread?.model || '';
      }
      if (!instanceId && !slug && this.renderedThreadKey === (this.selectedLocalId + ':' + this.threadId)) {
        instanceId = this.activeModelInstanceId;
        slug = this.activeModelSlug;
      }
    }
    if (!selection && instanceId && slug) {
      selection = { instanceId, model: slug };
    }
    let driver = instanceId;
    let rawName = slug;
    const rawProviders = owner.config ? record(owner.config).providers : undefined;
    const providers = Array.isArray(rawProviders) ? objects(rawProviders as Object) : [];
    for (const value of providers) {
      const provider = record(value);
      if (typeof provider.instanceId !== 'string' || provider.instanceId !== instanceId) continue;
      if (typeof provider.driver === 'string' && provider.driver.trim()) driver = provider.driver;
      const modelsList = Array.isArray(provider.models) ? objects(provider.models as Object) : [];
      for (const item of modelsList) {
        const model = record(item);
        if (typeof model.slug === 'string' && model.slug === slug) {
          const shortText = typeof model.shortName === 'string' ? model.shortName : '';
          const nameText = typeof model.name === 'string' ? model.name : '';
          rawName = shortText || nameText || slug;
          break;
        }
      }
      break;
    }
    this.activeModelInstanceId = instanceId;
    this.activeModelDriver = driver;
    this.activeModelSlug = slug;
    this.activeModelLabel = composerModelShortName(rawName, slug, driver);
    this.activeModelSummary = selection ? modelOptionsSummary(owner.config, selection, reportedSelection) : '';
  }

  private currentModelSlug(): string {
    return this.activeModelSlug || (this.draftMode ? this.taskSettings.modelSelection.model : '');
  }

  private currentModelDriver(): string {
    if (this.activeModelDriver) return this.activeModelDriver;
    const instanceId = this.activeModelInstanceId || (this.draftMode ? this.taskSettings.modelSelection.instanceId : '');
    const rawProviders = client.config ? record(client.config).providers : undefined;
    const providers = Array.isArray(rawProviders) ? objects(rawProviders as Object) : [];
    for (const value of providers) {
      const provider = record(value);
      if (typeof provider.instanceId === 'string' && provider.instanceId === instanceId &&
        typeof provider.driver === 'string' && provider.driver.trim()) {
        return provider.driver;
      }
    }
    return instanceId;
  }

  private hasCurrentModelLogo(): boolean {
    return providerLogoKind(this.currentModelDriver(), this.currentModelSlug()) !== 'none';
  }

  private currentModelDisplayLabel(): string {
    if (this.activeModelLabel) return this.activeModelLabel;
    const instanceId = this.activeModelInstanceId || (this.draftMode ? this.taskSettings.modelSelection.instanceId : '');
    const slug = this.currentModelSlug();
    const hit = this.models.find((item: ModelChoice) => item.instanceId === instanceId && item.model === slug);
    return composerModelShortName(hit?.label || slug, slug, this.currentModelDriver());
  }

  private currentModelSummary(): string {
    if (this.activeModelSummary) return this.activeModelSummary;
    if (this.draftMode) return modelOptionsSummary(client.config, this.taskSettings.modelSelection);
    if (this.taskSettings.modelSelection.instanceId === this.activeModelInstanceId &&
      this.taskSettings.modelSelection.model === this.activeModelSlug) {
      return modelOptionsSummary(client.config, this.taskSettings.modelSelection);
    }
    return '';
  }

  private isRootTab(): boolean {
    return this.page === 'sessions' || this.page === 'home-pulls' || this.page === 'home-issues' ||
      this.page === 'workflows' || this.page === 'usage' || this.page === 'settings';
  }

  private isChatSubpage(): boolean {
    if (this.page === 'files' || this.page === 'review' || this.page === 'git' ||
      this.page === 'pull-requests' || this.page === 'issues' || this.page === 'terminal' ||
      this.page === 'preview' || this.page === 'device-picker') {
      return true;
    }
    if (this.page === 'workflow-run' &&
      (this.workflowReturnPage === 'pull-requests' || this.workflowReturnPage === 'issues')) {
      return true;
    }
    if (this.page === 'html-viewer') return this.htmlViewerEntry !== undefined;
    if (this.page === 'android-device' || this.page === 'device-preview') return this.deviceChoice !== undefined;
    if (this.page === 'linked-thread') return this.linkedThreadTarget !== undefined;
    return false;
  }

  private showHomeBottomBar(): boolean {
    if (this.splitViewWindow === true) return false;
    return (this.page === 'sessions' && !this.searchFocused) ||
      (this.page === 'home-pulls' && !this.homeTabDetailOpen) ||
      (this.page === 'home-issues' && !this.homeTabDetailOpen) ||
      this.page === 'workflows' ||
      (this.page === 'usage' && !this.homeTabDetailOpen) ||
      (this.page === 'settings' && !this.settingsSection);
  }

  private activeHomeTab(): HomeTab {
    if (this.page === 'home-pulls' || this.page === 'home-issues') return 'home-pulls';
    if (this.page === 'workflows') return 'workflows';
    if (this.page === 'usage') return 'usage';
    if (this.page === 'settings') return 'settings';
    return 'sessions';
  }

  private selectHomeTab(tab: HomeTab): void {
    if (this.page === 'sessions' && tab !== 'sessions' && typeof this.captureThreadListScrollPosition === 'function') {
      this.captureThreadListScrollPosition();
    }
    this.homeTabDetailOpen = false;
    this.prOpenTarget = undefined;
    this.issueOpenTarget = undefined;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
    this.watchEpoch = (this.watchEpoch || 0) + 1;
    if (tab === 'settings') {
      this.settingsSection = '';
      void this.refreshSessions();
    }
    if (tab === 'home-pulls') {
      this.page = workspacePrefs.homeReviewSubTab === 'issues' ? 'home-issues' : 'home-pulls';
      return;
    }
    this.page = tab;
    if (tab === 'sessions' && typeof this.restoreThreadListScrollIfReset === 'function') {
      this.restoreThreadListScrollIfReset();
    }
  }

  private switchHomeReviewSubTab(subTab: 'pulls' | 'issues'): void {
    void setHomeReviewSubTab(subTab).catch(() => {});
    this.homeTabDetailOpen = false;
    this.prOpenTarget = undefined;
    this.issueOpenTarget = undefined;
    this.workflowThreadReturnTarget = undefined;
    this.issueThreadReturnTarget = undefined;
    this.workflowReturnPage = 'workflows';
    this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
    this.threadOpenEpoch = (this.threadOpenEpoch || 0) + 1;
    this.watchEpoch = (this.watchEpoch || 0) + 1;
    this.page = subTab === 'issues' ? 'home-issues' : 'home-pulls';
  }

  private keepHomePullsMounted(): boolean {
    if (this.page === 'home-pulls') return true;
    if (this.page === 'workflow-run' && this.workflowReturnPage === 'home-pulls') return true;
    if (this.page === 'linked-thread' && this.linkedThreadReturnPage === 'workflow-run' &&
      this.workflowReturnPage === 'home-pulls') return true;
    if (this.workflowThreadReturnTarget && this.workflowThreadReturnTarget.returnPage === 'home-pulls' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    return false;
  }

  private keepHomeIssuesMounted(): boolean {
    if (this.page === 'home-issues') return true;
    if (this.page === 'workflow-run' && this.workflowReturnPage === 'home-issues') return true;
    if (this.page === 'linked-thread' && this.linkedThreadReturnPage === 'workflow-run' &&
      this.workflowReturnPage === 'home-issues') return true;
    if (this.workflowThreadReturnTarget && this.workflowThreadReturnTarget.returnPage === 'home-issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    if (this.issueThreadReturnTarget && this.issueThreadReturnTarget.returnPage === 'home-issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    return false;
  }

  private keepProjectIssuesMounted(): boolean {
    if (this.page === 'project-issues') return true;
    if (this.page === 'workflow-run' && this.workflowReturnPage === 'project-issues') return true;
    if (this.page === 'linked-thread' && this.linkedThreadReturnPage === 'workflow-run' &&
      this.workflowReturnPage === 'project-issues') return true;
    if (this.workflowThreadReturnTarget && this.workflowThreadReturnTarget.returnPage === 'project-issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    if (this.issueThreadReturnTarget && this.issueThreadReturnTarget.returnPage === 'project-issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    return false;
  }

  private keepChatPullRequestsMounted(): boolean {
    if (this.page === 'pull-requests') return true;
    if (this.page === 'workflow-run' && this.workflowReturnPage === 'pull-requests') return true;
    if (this.page === 'linked-thread' && this.linkedThreadReturnPage === 'workflow-run' &&
      this.workflowReturnPage === 'pull-requests') return true;
    if (this.workflowThreadReturnTarget && this.workflowThreadReturnTarget.returnPage === 'pull-requests' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    return false;
  }

  private keepChatIssuesMounted(): boolean {
    if (this.page === 'issues') return true;
    if (this.page === 'workflow-run' && this.workflowReturnPage === 'issues') return true;
    if (this.page === 'linked-thread' && this.linkedThreadReturnPage === 'workflow-run' &&
      this.workflowReturnPage === 'issues') return true;
    if (this.workflowThreadReturnTarget && this.workflowThreadReturnTarget.returnPage === 'issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    if (this.issueThreadReturnTarget && this.issueThreadReturnTarget.returnPage === 'issues' &&
      (this.page === 'chat' || this.isChatSubpage())) return true;
    return false;
  }

  private isHomePullsWithWorkflowOverlay(): boolean {
    return this.keepHomePullsMounted() && this.page !== 'home-pulls';
  }

  private toggleHomeSearch(): void {
    if (this.searchOpen && !this.threadQuery) {
      try { this.threadSearchController.stopEditing(); } catch (_) {}
      this.searchOpen = false;
      this.searchFocused = false;
      this.searchComposingText = false;
      return;
    }
    this.searchOpen = true;
    this.focusListSearchSoon();
  }

  private usesSplitView(): boolean {
    return this.splitViewWindow === true;
  }

  private splitSidebarMode(): 'sessions' | 'workflows' | 'settings' | 'none' {
    return resolveSplitSidebarMode(this.page, this.workflowReturnPage, this.linkedThreadReturnPage);
  }

  private isSplitRootWithoutDetail(): boolean {
    return this.page === 'sessions' ||
      this.page === 'workflows' ||
      (this.page === 'settings' && !this.settingsSection);
  }

  private splitSidebarVisible(): boolean {
    if (!this.usesSplitView()) return false;
    if (this.splitSidebarMode() === 'none') return false;
    if (this.isSplitRootWithoutDetail()) return true;
    return !this.splitSidebarCollapsed;
  }

  private onLandscapeWindowChanged(): void {
    if (!this.isLandscapeWindow) {
      this.keyboardNavHighlight = false;
    }
  }

  private onSettingsSectionChanged(): void {
    if (this.usesSplitView() && this.settingsSection &&
      (this.page === 'project-overview' || this.page === 'archive' || this.page === 'project-issues')) {
      this.page = 'settings';
    }
  }

  private toggleSplitSidebar(): void {
    const next = !this.splitSidebarCollapsed;
    this.splitSidebarCollapsed = next;
    void setSplitSidebarCollapsed(next).catch(() => {});
  }

  private toggleOrientationQuick(): void {
    void toggleQuickOrientation().catch(() => {});
  }

  private selectOrientationMode(mode: string): void {
    void setDisplayOrientation(mode).catch(() => {});
    void applySavedDisplayOrientation(mode).catch(() => {});
  }

  private sheetPreferType(): SheetType {
    const kind = resolveSheetKind(this.panel, this.usesSplitView());
    if (kind === 'side') return SheetType.SIDE;
    if (kind === 'center') return SheetType.CENTER;
    return SheetType.BOTTOM;
  }

  private latestQuickResumeThread(): ScopedThread | undefined {
    if (this.shelves.pinned.length > 0) return this.shelves.pinned[0];
    if (this.shelves.active.length > 0) return this.shelves.active[0];
    if (this.shelves.working.length > 0) return this.shelves.working[0];
    if (this.shelves.settled.length > 0) return this.shelves.settled[0];
    return undefined;
  }

  @Builder
  orientationQuickMenu() {
    Menu() {
      MenuItem({ content: (this.displayOrientation === 'auto' && !this.quickOrientationOverride ? '✓ ' : '') + '跟随系统旋转' })
        .onClick(() => this.selectOrientationMode('auto'))
      MenuItem({ content: (this.displayOrientation === 'landscape' ? '✓ ' : '') + '锁定横屏' })
        .onClick(() => this.selectOrientationMode('landscape'))
      MenuItem({ content: (this.displayOrientation === 'portrait' ? '✓ ' : '') + '锁定竖屏' })
        .onClick(() => this.selectOrientationMode('portrait'))
    }
  }

  @Builder
  orientationQuickButton() {
    Stack({ alignContent: Alignment.TopEnd }) {
      IconButton({
        icon: $r('app.media.ui_rotate'),
        label: this.isLandscapeWindow ? '切换竖屏，长按选择方向模式' : '切换横屏视图，长按选择方向模式',
        onTap: () => this.toggleOrientationQuick()
      })
      if (this.displayOrientation !== 'auto' || this.quickOrientationOverride !== '') {
        Circle().width(6).height(6).fill($r('app.color.primary')).margin({ top: 7, right: 7 })
          .hitTestBehavior(HitTestMode.None)
      }
    }
    .bindContextMenu(this.orientationQuickMenu(), ResponseType.LongPress)
  }

  @Builder
  sessionsPaneView() {
    Column() {
      Row({ space: 2 }) {
        Button({ type: ButtonType.Normal }) {
          if (this.homeShowReconnectingHeader()) {
            Row({ space: 6 }) {
              LoadingProgress().width(16).height(16).color($r('app.color.muted'))
              Text(this.homeConnectionLabel())
                .fontSize(this.usesSplitView() ? FontSize.body : FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.muted'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
            }.width('100%').justifyContent(FlexAlign.Start).alignItems(VerticalAlign.Center)
          } else if (this.homeShowOfflineHeader()) {
            Row({ space: 6 }) {
              Circle().width(7).height(7).fill($r('app.color.warning'))
              Text(this.homeConnectionLabel())
                .fontSize(this.usesSplitView() ? FontSize.body : FontSize.headline).fontWeight(Weight.semibold).fontColor($r('app.color.muted'))
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
            }.width('100%').justifyContent(FlexAlign.Start).alignItems(VerticalAlign.Center)
          } else {
            Row({ space: 0 }) {
              Text('Less').fontSize(this.usesSplitView() ? FontSize.headline : FontSize.title).fontWeight(Weight.bold).fontColor($r('app.color.ink'))
              Text('Agent').fontSize(this.usesSplitView() ? FontSize.headline : FontSize.title).fontWeight(Weight.regular).fontColor($r('app.color.muted'))
            }.width('100%').justifyContent(FlexAlign.Start).alignItems(VerticalAlign.Center)
          }
        }.layoutWeight(1).constraintSize({ minHeight: Sizes.iconHit }).padding({ left: Space.xxs, right: Space.xxs })
          .backgroundColor(Color.Transparent)
          .accessibilityText((this.homeShowReconnectingHeader() || this.homeShowOfflineHeader())
            ? (this.homeConnectionLabel() + '，管理环境') : 'LessAgent，管理环境')
          .onClick(() => this.openPanel('server'))
        if (!this.usesSplitView()) {
          this.orientationQuickButton()
        }
        IconButton({ icon: $r('app.media.ui_search'), label: '搜索会话', onTap: () => this.toggleHomeSearch() })
        Stack({ alignContent: Alignment.TopEnd }) {
          IconButton({ icon: $r('app.media.ui_filter'),
            label: (this.environmentFilter || this.projectFilterKey) ? '筛选环境与项目，已启用' : '筛选环境与项目',
            onTap: () => this.openPanel('filter') })
          if (this.environmentFilter || this.projectFilterKey) {
            Circle().width(6).height(6).fill($r('app.color.primary')).margin({ top: 7, right: 7 })
              .hitTestBehavior(HitTestMode.None)
          }
        }
      }.width('100%').constraintSize({ minHeight: this.compactHeightWindow ? 48 : Sizes.topBar })
        .padding({ left: this.usesSplitView() ? Space.sm : Space.md, right: Space.xs })
        .alignItems(VerticalAlign.Center)
      Column() {
        if (this.showHomeStatusBanner()) {
          Text(this.status).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
            .fontColor($r('app.color.muted')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
            .width('100%').padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.xxs })
            .accessibilityText('状态：' + this.status).onClick(() => this.openPanel('server'))
        }
        this.sessionsPage()
      }.width('100%').layoutWeight(1).backgroundColor($r('app.color.screen'))
        .borderRadius(this.usesSplitView() ? { topLeft: 18, topRight: 18 } : { topLeft: 26, topRight: 26 }).clip(true)
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.shell'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .onTouch(() => {
      if (this.usesSplitView()) this.keyboardFocusZone = 'list';
      this.keyboardNavHighlight = false;
    })
  }

  @Builder
  splitEmptyDetailView() {
    Column({ space: Space.sm }) {
      Blank()
      if (this.page === 'workflows') {
        Text('工作流')
          .fontSize(FontSize.title).lineHeight(LineHeight.title)
          .fontWeight(Weight.bold).fontColor($r('app.color.ink'))
        Text('从左侧选择一个工作流运行，在这里查看步骤时间线、问题回复与详情。')
          .fontSize(FontSize.callout).lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted')).textAlign(TextAlign.Center)
          .constraintSize({ maxWidth: 360 })
        AppButton({
          label: '刷新工作流',
          kind: 'secondary',
          compact: true,
          onTap: () => { this.refreshWorkflows(); }
        })
      } else {
        Row({ space: 0 }) {
          Text('Less').fontSize(26).fontWeight(Weight.bold).fontColor($r('app.color.ink'))
          Text('Agent').fontSize(26).fontWeight(Weight.regular).fontColor($r('app.color.muted'))
        }.alignItems(VerticalAlign.Center)
        Text('从左侧会话列表选择任意对话，或直接开始新任务。')
          .fontSize(FontSize.callout).lineHeight(LineHeight.callout)
          .fontColor($r('app.color.muted')).textAlign(TextAlign.Center)
          .constraintSize({ maxWidth: 360 })
        Row({ space: Space.sm }) {
          AppButton({
            label: '＋ 新建任务',
            kind: 'primary',
            compact: true,
            disabled: !this.ready && this.scopedProjects.length === 0,
            onTap: () => { void this.startNewTask(); }
          })
          if (this.latestQuickResumeThread() !== undefined) {
            AppButton({
              label: '继续最近会话',
              kind: 'secondary',
              compact: true,
              onTap: () => {
                const target = this.latestQuickResumeThread();
                if (target) void this.openScopedThread(target);
              }
            })
          }
        }.padding({ top: Space.xs })
      }
      Blank()
    }
    .width('100%')
    .height('100%')
    .padding(Space.lg)
    .justifyContent(FlexAlign.Center)
    .alignItems(HorizontalAlign.Center)
    .backgroundColor($r('app.color.screen'))
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }

  @Builder
  settingsSidebarView() {
    SettingsPanel({
      environments: this.environmentEntries,
      projects: this.scopedProjects,
      connection: client,
      connectionReady: this.ready,
      activeLocalId: this.selectedLocalId,
      activeThreadId: this.draftMode ? '' : this.threadId,
      activeProjectId: this.activeSettingsProjectId(),
      activeProjectLabel: this.activeSettingsProjectLabel(),
      scheduledConnectionKey: this.scheduledConnectionKey,
      settingsWriteAllowed: this.settingsWriteAllowed,
      voiceEnvSignature: this.voiceEnvSignature,
      embedded: true,
      splitRole: 'list',
      bottomInset: Space.md,
      connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
      section: $settingsSection,
      groupingMode: workspacePrefs.projectGroupingMode,
      projectCount: this.projectGroups.length,
      archivedCount: this.archivedThreadCount(),
      environmentCount: this.environmentEntries.filter((entry: EnvironmentEntry) => !entry.deleting).length,
      cloudConfigured: this.cloudConfigured,
      cloudSignedIn: this.cloudSignedIn,
      cloudAccountLabel: this.cloudAccountSummary(),
      cloudCustomConfig: this.cloudCustomConfig,
      onBack: () => this.page = 'sessions',
      onEnvironments: () => this.openPanel('server'),
      onCloudAccount: () => this.openCloudPanel(''),
      onProjects: () => this.openProjectOverview(),
      onArchive: () => this.openArchive(),
      onGrouping: (mode: string) => this.chooseGrouping(mode),
      onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
      onOpenMcpGatewaySignIn: (server: string, projectId?: string) => {
        this.activeMcpSignIn = undefined;
        this.mcpGatewaySignInServer = server;
        this.mcpGatewaySignInProjectId = projectId || '';
        this.openPanel('mcp-sign-in');
      },
      workingShelfEnabled: this.shelves.workingShelfEnabled,
      onWorkingShelf: async (enabled: boolean): Promise<void> => {
        await setWorkingShelfEnabled(enabled);
        this.rebuildWorkspace();
      }
    })
  }

  @Builder
  workflowRunView() {
    WorkflowRunPanel({
      connection: this.workflowRunConnection(),
      localId: this.workflowRunLocalId,
      environmentId: this.workflowRunEnvironmentId,
      environmentLabel: this.workflowRunEnvironmentLabel(),
      runId: this.workflowRunId,
      snapshot: this.workflowRunCanRead() && this.workflowRunWorkflowsEnabled()
        ? this.workflowSnapshots.get(this.workflowRunLocalId) : undefined,
      snapshotRevision: this.workflowRevision,
      sessionId: this.workflowSessionId(this.workflowRunConnection()),
      canRead: this.workflowRunCanRead(),
      workflowsEnabled: this.workflowRunWorkflowsEnabled(),
      canOperate: this.workflowRunCanOperate(),
      resolveThreadOpenMode: (threadId: string, remoteEnvironmentId: string): 'direct' | 'linked' | 'unavailable' =>
        this.resolveWorkflowThreadOpenMode(this.workflowRunLocalId, this.workflowRunEnvironmentId, threadId, remoteEnvironmentId),
      onBack: () => { this.leaveWorkflowRun(); },
      onOpenRun: (runId: string) => { this.openNestedWorkflowRun(runId); },
      onOpenThread: (threadId: string, remoteEnvironmentId: string) => {
        void this.openWorkflowThread(this.workflowRunLocalId, this.workflowRunEnvironmentId, threadId, remoteEnvironmentId);
      },
      onOpenSubject: (subject: WorkflowRunSubject) => {
        this.openWorkflowSubject(this.workflowRunLocalId, this.workflowRunEnvironmentId, subject);
      },
      onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
      onRefreshList: () => { this.refreshWorkflows(); },
      onAccessDeniedOrDisabled: (localId: string, sourceClient: T3Client, clientGen: number, error: Object) => {
        this.handleWorkflowAccessOrOffError(localId, sourceClient, clientGen, error);
      }
    })
  }

  private rootSurfaceColor(): ResourceColor {
    if (this.usesSplitView()) return $r('app.color.shell');
    if (this.page === 'html-viewer') return $r('app.color.screen');
    if (this.page === 'sessions' || this.page === 'chat' || this.page === 'usage') {
      return $r('app.color.shell');
    }
    if (this.page === 'settings' && this.settingsSection === 'usage') {
      return $r('app.color.shell');
    }
    return $r('app.color.group');
  }

  build() {
    Stack({ alignContent: Alignment.Bottom }) {
      Row({ space: 0 }) {
        if (this.usesSplitView()) {
          WorkspaceNavRail({
            railWidth: this.navRailWidthVp,
            compactHeight: this.compactHeightWindow,
            activeTab: resolveRailActiveTab(this.page, this.workflowReturnPage, this.linkedThreadReturnPage),
            workflowsBadgeCount: this.workflowsNeedsYouCount(),
            showSidebarToggle: this.splitSidebarMode() !== 'none' && !this.isSplitRootWithoutDetail(),
            sidebarOpen: this.splitSidebarVisible(),
            displayOrientation: this.displayOrientation,
            quickOrientationOverride: this.quickOrientationOverride,
            isLandscape: this.isLandscapeWindow,
            onSelectTab: (tab: HomeTab) => this.selectHomeTab(tab),
            onToggleSidebar: () => this.toggleSplitSidebar(),
            onToggleOrientation: () => this.toggleOrientationQuick(),
            onSelectOrientationMode: (mode: string) => this.selectOrientationMode(mode),
            onNewTask: () => { void this.startNewTask(); }
          })
        }

        if (this.splitSidebarVisible()) {
          Column() {
            if (this.splitSidebarMode() === 'workflows') {
              WorkflowsPanel({
                entries: this.workflowEntries,
                refreshTick: this.workflowRevision,
                bottomInset: Space.md,
                onRefresh: () => { this.refreshWorkflows(); },
                onOpenRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRun(localId, environmentId, runId, 'workflows');
                },
                onOpenSubject: (localId: string, environmentId: string, subject: WorkflowRunSubject) => {
                  this.openWorkflowSubject(localId, environmentId, subject);
                },
                onOpenLabs: () => { this.openWorkflowLabs(); }
              })
            } else if (this.splitSidebarMode() === 'settings') {
              this.settingsSidebarView()
            } else {
              this.sessionsPaneView()
            }
          }
          .width(this.sidebarWidthVp)
          .height('100%')
          .backgroundColor(this.splitSidebarMode() === 'sessions' ? $r('app.color.shell') : $r('app.color.group'))
          .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
          .border({ width: { right: Sizes.hairline }, color: { right: $r('app.color.border_subtle') } })
        }

      Column() {
        if (this.shareId && this.page !== 'share' && !this.choosingShare) {
          Column() {
            AppButton({
              label: '收到分享 · 审阅并保存草稿',
              kind: 'secondary',
              compact: true,
              fill: true,
              disabled: this.busy || this.unknown,
              onTap: () => { this.panelOpen = false; this.page = 'share'; }
            })
          }.width('100%').padding({ left: Space.page, right: Space.page, top: Space.xs, bottom: Space.xxs })
        }
        Stack() {
          if (!this.usesSplitView()) {
            Column() {
              this.sessionsPaneView()
            }
            .width('100%')
            .height('100%')
            .backgroundColor($r('app.color.shell'))
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'sessions' ? Visibility.Visible : Visibility.Hidden)
            .enabled(this.page === 'sessions')
            .hitTestBehavior(this.page === 'sessions' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'sessions' ? 'auto' : 'no-hide-descendants')
          }

          if (this.keepHomePullsMounted()) {
            Column() {
              PullRequestsPanel({ connection: client,
                environments: this.environmentEntries,
                projects: this.scopedProjects,
                activeLocalId: this.selectedLocalId,
                connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
                projectId: '', projectLabel: '',
                embedded: true, bottomInset: this.homeTabBottomInset(),
                showIssuesSwitch: true,
                panelVisible: this.page === 'home-pulls',
                refreshTick: this.workflowRevision,
                openTarget: this.prOpenTarget,
                onConsumeOpenTarget: (token: number) => { this.consumePullRequestOpenTarget(token); },
                onDetailChange: (open: boolean) => { this.homeTabDetailOpen = open; },
                onSwitchToIssues: () => { this.switchHomeReviewSubTab('issues'); },
                onBack: () => {
                  this.homeTabDetailOpen = false;
                  this.prOpenTarget = undefined;
                  this.workflowThreadReturnTarget = undefined;
                  this.issueThreadReturnTarget = undefined;
                  this.workflowReturnPage = 'workflows';
                  this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  this.page = 'sessions';
                },
                onStatus: (value: string) => this.status = value,
                onCopy: (value: string) => { void this.copy(value); },
                onStartAgentTask: (localId: string, projectId: string, prompt: string) => {
                  void this.startPrAgentTask(localId, projectId, prompt);
                },
                onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRunFromPullRequest(localId, environmentId, runId, 'home-pulls');
                } })
            }
            .width('100%')
            .height('100%')
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'home-pulls' ? Visibility.Visible : Visibility.None)
            .enabled(this.page === 'home-pulls')
            .hitTestBehavior(this.page === 'home-pulls' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'home-pulls' ? 'auto' : 'no-hide-descendants')
          }

          if (this.keepHomeIssuesMounted()) {
            Column() {
              IssuesPanel({
                controller: this.homeIssuesController,
                connection: client,
                environments: this.environmentEntries,
                projects: this.scopedProjects,
                activeLocalId: this.selectedLocalId,
                connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
                projectId: '',
                projectLabel: '',
                embedded: true,
                bottomInset: this.homeTabBottomInset(),
                refreshTick: this.workflowRevision + this.issueRevision,
                openTarget: this.issueOpenTarget,
                onConsumeOpenTarget: (token: number) => { this.consumeIssueOpenTarget(token); },
                onDetailChange: (open: boolean) => {
                  this.homeTabDetailOpen = open;
                  if (!open) {
                    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  }
                },
                onDetailNavigate: () => {
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                },
                onSwitchToPulls: () => { this.switchHomeReviewSubTab('pulls'); },
                onOpenTrackerSettings: () => { this.openIssueTrackerSettings(); },
                onBack: () => {
                  this.homeTabDetailOpen = false;
                  this.issueOpenTarget = undefined;
                  this.workflowThreadReturnTarget = undefined;
                  this.issueThreadReturnTarget = undefined;
                  this.workflowReturnPage = 'workflows';
                  this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  this.page = 'sessions';
                },
                onStatus: (value: string) => this.status = value,
                onCopy: (value: string) => { void this.copy(value); },
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onStartAgentTask: (localId: string, projectId: string, prompt: string, environmentId?: string) => {
                  void this.startIssueAgentTask(localId, projectId, prompt, environmentId);
                },
                onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRunFromIssue(localId, environmentId, runId, 'home-issues');
                },
                onOpenThread: (localId: string, environmentId: string, threadId: string) => {
                  void this.openIssueLinkedThread(localId, environmentId, threadId, 'home-issues');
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
                  this.openPullRequestFromIssue(localId, environmentId, projectId, repository, number, host, url);
                },
                onAccessDeniedOrDisabled: (localId: string, sourceClient: T3Client, clientGen: number, error: Object) => {
                  this.handleIssueAccessOrUnavailableError(localId, sourceClient, clientGen, error);
                },
                fetchIssueSummaries: (refs: IssueSummaryRef[]): Promise<IssueSummaryEntry[]> =>
                  this.fetchIssuesPanelSummaries('', refs)
              })
            }
            .width('100%')
            .height('100%')
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'home-issues' ? Visibility.Visible : Visibility.None)
            .enabled(this.page === 'home-issues')
            .hitTestBehavior(this.page === 'home-issues' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'home-issues' ? 'auto' : 'no-hide-descendants')
          }

          if (this.keepProjectIssuesMounted()) {
            Column() {
              IssuesPanel({
                controller: this.projectIssuesController,
                connection: this.issuesLocalId ? this.registry().clients.get(this.issuesLocalId) : client,
                environments: this.environmentEntries,
                projects: this.scopedProjects,
                activeLocalId: this.issuesLocalId || this.selectedLocalId,
                connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
                projectId: this.issuesProjectId,
                projectLabel: this.issuesProjectLabel,
                embedded: false,
                refreshTick: this.workflowRevision + this.issueRevision,
                onDetailChange: (open: boolean) => {
                  if (!open) {
                    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  }
                },
                onDetailNavigate: () => {
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                },
                onOpenTrackerSettings: () => { this.openIssueTrackerSettings(); },
                onBack: () => {
                  this.workflowReturnPage = 'workflows';
                  this.issueThreadReturnTarget = undefined;
                  this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  this.page = 'project-overview';
                },
                onStatus: (value: string) => this.status = value,
                onCopy: (value: string) => { void this.copy(value); },
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onStartAgentTask: (localId: string, projectId: string, prompt: string, environmentId?: string) => {
                  void this.startIssueAgentTask(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    projectId || this.issuesProjectId,
                    prompt,
                    environmentId
                  );
                },
                onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRunFromIssue(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    runId,
                    'project-issues'
                  );
                },
                onOpenThread: (localId: string, environmentId: string, threadId: string) => {
                  void this.openIssueLinkedThread(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    threadId,
                    'project-issues'
                  );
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
                  this.openPullRequestFromIssue(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    projectId || this.issuesProjectId,
                    repository,
                    number,
                    host,
                    url
                  );
                },
                onAccessDeniedOrDisabled: (localId: string, sourceClient: T3Client, clientGen: number, error: Object) => {
                  this.handleIssueAccessOrUnavailableError(localId, sourceClient, clientGen, error);
                },
                fetchIssueSummaries: (refs: IssueSummaryRef[]): Promise<IssueSummaryEntry[]> =>
                  this.fetchIssuesPanelSummaries(this.issuesLocalId || this.selectedLocalId, refs)
              })
            }
            .width('100%')
            .height('100%')
            .backgroundColor($r('app.color.group'))
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'project-issues' ? Visibility.Visible : Visibility.None)
            .enabled(this.page === 'project-issues')
            .hitTestBehavior(this.page === 'project-issues' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'project-issues' ? 'auto' : 'no-hide-descendants')
          }

          if (this.page !== 'home-pulls' && this.page !== 'home-issues' && this.page !== 'project-issues') {
            if (this.page !== 'sessions' || this.usesSplitView()) {
            Column() {
              if (this.page === 'share') {
                ShareImportPanel({ shareId: this.shareId, parts: this.shareParts, destination: this.shareDestination, busy: this.savingShare,
                  attachments: this.shareAttachments, uploading: this.uploadingShare, uploadedCount: this.shareUploadedCount,
                  error: this.shareError, onEdit: (id: number, value: string) => this.editSharePart(id, value),
                  onRemove: (id: number) => this.removeSharePart(id),
                  onRemoveAttachment: (id: string) => this.removeShareAttachment(id), onCancelUpload: () => this.cancelShareUpload(),
                  loadThumbnail: (shareId: number, attachmentId: string, stillSelected: () => boolean): Promise<image.PixelMap> =>
                    this.previewShareAttachment(shareId, attachmentId, stillSelected),
                  onConfirm: () => { void this.confirmShare(); },
                  onChooseDestination: () => {
                    this.shareError = ''; this.openProjectPicker(true);
                  }, onCancel: () => { removeIncomingShare(this.shareId); this.page = 'sessions'; } })
              } else if (this.page === 'settings') {
                SettingsPanel({ environments: this.environmentEntries, projects: this.scopedProjects, connection: client, connectionReady: this.ready,
                  activeLocalId: this.selectedLocalId,
                  activeThreadId: this.draftMode ? '' : this.threadId,
                  activeProjectId: this.activeSettingsProjectId(),
                  activeProjectLabel: this.activeSettingsProjectLabel(),
                  scheduledConnectionKey: this.scheduledConnectionKey,
                  settingsWriteAllowed: this.settingsWriteAllowed,
                  voiceEnvSignature: this.voiceEnvSignature,
                  embedded: true, splitRole: this.usesSplitView() ? 'detail' : 'both', bottomInset: this.homeTabBottomInset(),
                  connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId), section: $settingsSection, groupingMode: workspacePrefs.projectGroupingMode, projectCount: this.projectGroups.length,
                  archivedCount: this.archivedThreadCount(), environmentCount: this.environmentEntries.filter((entry: EnvironmentEntry) => !entry.deleting).length,
                  cloudConfigured: this.cloudConfigured, cloudSignedIn: this.cloudSignedIn,
                  cloudAccountLabel: this.cloudAccountSummary(), cloudCustomConfig: this.cloudCustomConfig,
                  onBack: () => this.page = 'sessions', onEnvironments: () => this.openPanel('server'),
                  onCloudAccount: () => this.openCloudPanel(''),
                  onProjects: () => this.openProjectOverview(), onArchive: () => this.openArchive(),
                  onGrouping: (mode: string) => this.chooseGrouping(mode),
                  onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                  onOpenMcpGatewaySignIn: (server: string, projectId?: string) => {
                    this.activeMcpSignIn = undefined;
                    this.mcpGatewaySignInServer = server;
                    this.mcpGatewaySignInProjectId = projectId || '';
                    this.openPanel('mcp-sign-in');
                  },
                  workingShelfEnabled: this.shelves.workingShelfEnabled,
                  onWorkingShelf: async (enabled: boolean): Promise<void> => {
                    await setWorkingShelfEnabled(enabled);
                    this.rebuildWorkspace();
                  } })
              } else if (this.page === 'workflows') {
                if (this.usesSplitView()) {
                  this.splitEmptyDetailView()
                } else {
                  WorkflowsPanel({
                    entries: this.workflowEntries,
                    refreshTick: this.workflowRevision,
                    bottomInset: this.homeTabBottomInset() + Space.xs,
                    onRefresh: () => { this.refreshWorkflows(); },
                    onOpenRun: (localId: string, environmentId: string, runId: string) => {
                      this.openWorkflowRun(localId, environmentId, runId, 'workflows');
                    },
                    onOpenSubject: (localId: string, environmentId: string, subject: WorkflowRunSubject) => {
                      this.openWorkflowSubject(localId, environmentId, subject);
                    },
                    onOpenLabs: () => { this.openWorkflowLabs(); }
                  })
                }
              } else if (this.page === 'workflow-run' && this.workflowReturnPage !== 'pull-requests' && this.workflowReturnPage !== 'issues') {
                this.workflowRunView()
              } else if (this.page === 'usage') {
          UsagePanel({ connection: client, environments: this.environmentEntries,
            connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
            embedded: true, bottomInset: this.homeTabBottomInset(),
            onDetailChange: (open: boolean) => { this.homeTabDetailOpen = open; },
            onManageQuotaSources: () => {
              this.homeTabDetailOpen = false;
              this.settingsSection = 'providers';
              this.page = 'settings';
            },
            onBack: () => { this.homeTabDetailOpen = false; this.page = 'sessions'; } })
        } else if (this.page === 'choose-project') {
        ProjectPicker({ groups: this.pickerGroups(), environments: this.pickerEnvironments(), shareTarget: this.choosingShare,
          drafts: this.choosingShare ? [] : this.draftRecords.filter((draft: ComposerDraft) =>
            draft.draftId !== this.pendingDraftId &&
            !draft.worktreeRecoveryThreadId &&
            (!draft.localId || this.environmentEntries.some((entry: EnvironmentEntry) => entry.localId === draft.localId))),
          environmentId: this.pickerEnvironmentId,
          preferredEnvironmentId: this.pickerPreferredEnvironmentId(),
          query: this.pickerQuery,
          scratchAvailable: !this.choosingShare && this.pickerEnvironments().some((environment) => !!environment.scratchWorkspaceRoot && environment.ready),
          busy: this.busy, onBack: () => this.closeProjectPicker(),
          onAddProject: () => { if (this.choosingShare) this.openPanel('server'); else this.openAddProject('choose-project'); },
          onSelect: (project: ScopedProject) => { void this.chooseProject(project); },
          onScratch: (environmentId: string) => { void this.startScratch(environmentId); },
          onResumeDraft: (draft: ComposerDraft) => { void this.resumeDraft(draft); },
          onDeleteDraft: (draft: ComposerDraft) => {
            AlertDialog.show({ title: '删除草稿？', message: '仅删除本机草稿「' + composerDraftLabel(draft).slice(0, 100) + '」。',
              primaryButton: { value: '取消', action: () => {} },
              secondaryButton: { value: '删除', action: () => { void this.deleteDraft(draft.draftId).then(() => this.status = '草稿已删除'); } } });
          },
          onQuery: (value: string) => this.pickerQuery = value,
          onEnvironment: (environmentId: string) => this.pickerEnvironmentId = environmentId })
      } else if (this.page === 'add-project') {
        AddProjectPanel({ environments: this.workspace().addEnvironments(),
          initialEnvironmentId: this.addProjectEnvironmentId, actions: this.workspace(),
          onClose: () => this.page = this.addProjectReturn,
          onEnvironments: () => this.openPanel('server'),
          onOpenProject: (project: ScopedProject) => { void this.openProjectAfterCreate(project); } })
      } else if (this.page === 'project-overview') {
        ProjectOverviewPanel({ groups: this.projectGroups, groupKey: this.overviewGroupKey,
          onAddProject: () => this.openAddProject('project-overview'),
          canOrganize: this.canOrganize(this.selectedGroup()), busy: this.busy,
          showIssuesEntry: true,
          connectionFor: (localId: string) => this.registry().clients.get(localId),
          onBack: () => this.page = 'settings',
          onOpenIssues: (localId: string, projectId: string, projectLabel: string) => {
            this.openIssuesFromProjectOverview(localId, projectId, projectLabel);
          },
          onSelectGroup: (key: string) => this.overviewGroupKey = key,
          onRename: (group: ProjectGroup, title: string) => this.renameGroup(group, title),
          onPin: (group: ProjectGroup, pinned: boolean) => this.pinGroup(group, pinned),
          onArchive: (group: ProjectGroup, archived: boolean) => this.archiveGroup(group, archived),
          onTrackFolder: async (project: ScopedProject, folderPath: string, name: string): Promise<void> => {
            await this.workspace().trackProjectFolder(project, folderPath, name);
            this.rebuildWorkspace();
          },
          onUntrackFolder: async (project: ScopedProject, folderPath: string): Promise<void> => {
            await this.workspace().untrackProjectFolder(project, folderPath);
            this.rebuildWorkspace();
          },
          onRemoveCheckout: (project: ScopedProject) => this.confirmRemoveCheckout(project),
          onRemoveProject: (group: ProjectGroup) => this.confirmRemoveProject(group) })
      } else if (this.page === 'archive') {
        ArchivePanel({ groups: this.archiveGroups, environments: this.environmentEntries.filter((entry: EnvironmentEntry) => !entry.deleting),
          environmentId: this.archiveEnvironmentId, query: this.archiveQuery, sortOrder: this.archiveSort,
          loading: this.archiveLoading, busy: this.busy, nowMs: this.nowMs,
          onBack: () => this.page = 'settings',
          onEnvironment: (environmentId: string) => { this.archiveEnvironmentId = environmentId; this.rebuildArchiveGroups(); },
          onQuery: (value: string) => { this.archiveQuery = value; this.rebuildArchiveGroups(); },
          onSort: (value: string) => { this.archiveSort = value; this.rebuildArchiveGroups(); },
          onRefresh: () => { void this.loadArchive(); },
          onOpen: (thread: ScopedThread) => { void this.openArchivedThread(thread); },
          onUnarchive: (thread: ScopedThread) => {
            this.busy = true;
            void this.workspace().unarchive(thread).catch((error: Error) => this.status = error.message)
              .finally(() => { this.busy = false; void this.loadArchive(); });
          },
          onDelete: (thread: ScopedThread) => {
            AlertDialog.show({ title: '删除归档会话？', message: '“' + thread.label + '”将被永久删除。',
              primaryButton: { value: '取消', action: () => {} },
              secondaryButton: { value: '删除', action: () => {
                this.busy = true;
                void this.workspace().deleteThread(thread).catch((error: Error) => this.status = error.message)
                  .finally(() => { this.busy = false; void this.loadArchive(); });
              } } });
          } })
      } else if (this.page === 'chat' || this.isChatSubpage()) {
        Stack() {
          Column() {
            Row({ space: Space.xxs }) {
              if (!this.usesSplitView() || this.sideThreadReturnStack.length > 0 ||
                this.workflowThreadReturnTarget !== undefined || this.issueThreadReturnTarget !== undefined) {
                IconButton({
                  icon: $r('app.media.ui_back'),
                  label: this.sideThreadReturnStack.length > 0 ? '返回父会话' : (this.workflowThreadReturnTarget ? '返回工作流' : (this.issueThreadReturnTarget ? '返回议题' : '返回会话列表')),
                  onTap: () => { void this.leaveChatOrReturnParent(); }
                })
              }
              Column() {
                Text(this.draftMode ? '新任务' : this.threads.find((t: ThreadView) => t.id === this.threadId)?.label || this.cachedChatTitle || '会话')
                  .fontSize(FontSize.headline).lineHeight(LineHeight.headline).fontWeight(Weight.semibold)
                  .fontColor($r('app.color.ink')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                Row({ space: 3 }) {
                  Text((this.projects.find((p: ProjectView) => p.id === this.projectId)?.label || this.cachedChatProject || 'No project') + ' · ' +
                    (this.environmentEntries.find((e: EnvironmentEntry) => e.localId === this.selectedLocalId)?.label || '环境'))
                    .fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted')).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    .constraintSize({ maxWidth: '92%' })
                  if (this.draftMode) {
                    Image($r('app.media.ui_chevron_right')).width(10).height(10).opacity(0.6).accessibilityLevel('no')
                  }
                }.alignItems(VerticalAlign.Center)
              }.layoutWeight(1).alignItems(HorizontalAlign.Start).justifyContent(FlexAlign.Center)
                .padding({
                  left: (!this.usesSplitView() || this.sideThreadReturnStack.length > 0 ||
                    this.workflowThreadReturnTarget !== undefined || this.issueThreadReturnTarget !== undefined)
                    ? Space.xxs : Space.sm
                }).accessibilityGroup(true)
                .accessibilityDescription(this.draftMode ? '点击切换项目' : '')
                .onClick(() => { if (this.draftMode) this.openProjectPicker(false, true); })
              if (!this.usesSplitView()) {
                this.orientationQuickButton()
              }
              if (!this.draftMode) {
                IconButton({
                  icon: $r('app.media.ui_terminal'),
                  label: '打开终端',
                  disabled: !this.threadTerminalEnabled,
                  onTap: () => {
                    this.terminalConnection = client;
                    this.terminalThreadId = this.threadId;
                    this.terminalCwd = this.currentWorkspace();
                    this.panelOpen = false;
                    this.page = 'terminal';
                  }
                })
              }
              IconButton({ icon: $r('app.media.ui_more'), label: '会话操作', onTap: () => this.openPanel('thread') })
            }.width('100%').constraintSize({ minHeight: this.compactHeightWindow ? 48 : Sizes.topBar })
              .padding({ left: Space.xs, right: Space.xs, top: this.compactHeightWindow ? 2 : 0, bottom: this.compactHeightWindow ? 2 : 0 })
              .alignItems(VerticalAlign.Center)
            Column() {
              if (this.showChatStatusBanner()) {
                Text(this.status).fontSize(FontSize.caption).lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.muted')).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
                  .width('100%')
                  .constraintSize({ maxWidth: this.usesSplitView() ? CHAT_READING_MAX_WIDTH_VP : '100%' })
                  .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xxs })
                  .accessibilityText('状态：' + this.status).onClick(() => this.openPanel('thread'))
              }
              this.chatPage()
            }.width('100%').layoutWeight(1).backgroundColor($r('app.color.screen'))
              .borderRadius(this.usesSplitView() ? { topLeft: 18, topRight: 18 } : { topLeft: 26, topRight: 26 }).clip(true)
              .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
          }
          .width('100%')
          .height('100%')
          .backgroundColor($r('app.color.shell'))
          .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
          .visibility(this.page === 'chat' ? Visibility.Visible : Visibility.Hidden)
          .enabled(this.page === 'chat')
          .hitTestBehavior(this.page === 'chat' ? HitTestMode.Default : HitTestMode.Block)
          .accessibilityLevel(this.page === 'chat' ? 'auto' : 'no-hide-descendants')
          .onTouch(() => {
            this.keyboardFocusZone = 'chat';
            this.keyboardNavHighlight = false;
          })

          if (this.keepChatPullRequestsMounted()) {
            Column() {
              PullRequestsPanel({
                connection: (this.pullRequestsLocalId ? this.registry().clients.get(this.pullRequestsLocalId) : undefined) || client,
                environments: this.environmentEntries,
                activeLocalId: this.pullRequestsLocalId || this.selectedLocalId,
                connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
                projectId: this.pullRequestsProjectId || this.projectId,
                projectLabel: this.pullRequestsProjectLabel || this.projects.find((project: ProjectView) => project.id === this.projectId)?.label || '',
                panelVisible: this.page === 'pull-requests',
                refreshTick: this.workflowRevision,
                onBack: () => { this.workflowReturnPage = 'workflows'; this.page = 'chat'; },
                onStatus: (value: string) => this.status = value,
                onCopy: (value: string) => { void this.copy(value); },
                onStartAgentTask: (localId: string, projectId: string, prompt: string) => {
                  void this.startPrAgentTask(localId, projectId, prompt);
                },
                onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRunFromPullRequest(localId || this.pullRequestsLocalId || this.selectedLocalId, environmentId, runId, 'pull-requests');
                }
              })
            }
            .width('100%')
            .height('100%')
            .backgroundColor($r('app.color.group'))
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'pull-requests' ? Visibility.Visible : Visibility.None)
            .enabled(this.page === 'pull-requests')
            .hitTestBehavior(this.page === 'pull-requests' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'pull-requests' ? 'auto' : 'no-hide-descendants')
          }

          if (this.keepChatIssuesMounted()) {
            Column() {
              IssuesPanel({
                controller: this.chatIssuesController,
                connection: this.issuesLocalId ? this.registry().clients.get(this.issuesLocalId) : client,
                environments: this.environmentEntries,
                projects: this.scopedProjects,
                activeLocalId: this.issuesLocalId || this.selectedLocalId,
                connectionFor: (localId: string): T3Client | undefined => this.registry().clients.get(localId),
                projectId: this.issuesProjectId || this.projectId,
                projectLabel: this.issuesProjectLabel || this.projects.find((project: ProjectView) => project.id === this.projectId)?.label || '',
                embedded: false,
                refreshTick: this.workflowRevision + this.issueRevision,
                onDetailChange: (open: boolean) => {
                  if (!open) {
                    this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  }
                },
                onDetailNavigate: () => {
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                },
                onOpenTrackerSettings: () => { this.openIssueTrackerSettings(); },
                onBack: () => {
                  this.workflowReturnPage = 'workflows';
                  this.issueThreadReturnTarget = undefined;
                  this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
                  this.issueNavEpoch = (this.issueNavEpoch || 0) + 1;
                  this.page = 'chat';
                },
                onStatus: (value: string) => this.status = value,
                onCopy: (value: string) => { void this.copy(value); },
                onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                onStartAgentTask: (localId: string, projectId: string, prompt: string, environmentId?: string) => {
                  void this.startIssueAgentTask(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    projectId || this.issuesProjectId || this.projectId,
                    prompt,
                    environmentId
                  );
                },
                onOpenWorkflowRun: (localId: string, environmentId: string, runId: string) => {
                  this.openWorkflowRunFromIssue(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    runId,
                    'issues'
                  );
                },
                onOpenThread: (localId: string, environmentId: string, threadId: string) => {
                  void this.openIssueLinkedThread(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    threadId,
                    'issues'
                  );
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
                  this.openPullRequestFromIssue(
                    localId || this.issuesLocalId || this.selectedLocalId,
                    environmentId,
                    projectId || this.issuesProjectId || this.projectId,
                    repository,
                    number,
                    host,
                    url
                  );
                },
                onAccessDeniedOrDisabled: (localId: string, sourceClient: T3Client, clientGen: number, error: Object) => {
                  this.handleIssueAccessOrUnavailableError(localId, sourceClient, clientGen, error);
                },
                fetchIssueSummaries: (refs: IssueSummaryRef[]): Promise<IssueSummaryEntry[]> =>
                  this.fetchIssuesPanelSummaries(this.issuesLocalId || this.selectedLocalId, refs)
              })
            }
            .width('100%')
            .height('100%')
            .backgroundColor($r('app.color.group'))
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .visibility(this.page === 'issues' ? Visibility.Visible : Visibility.None)
            .enabled(this.page === 'issues')
            .hitTestBehavior(this.page === 'issues' ? HitTestMode.Default : HitTestMode.None)
            .accessibilityLevel(this.page === 'issues' ? 'auto' : 'no-hide-descendants')
          }

          if (this.page !== 'chat' && this.page !== 'pull-requests' && this.page !== 'issues') {
            Column() {
              if (this.page === 'device-picker') {
                DevicePickerPanel({ connection: this.previewConnection, threadId: this.previewThreadId,
                  onOpen: (device: DevicePreviewChoice, hubPath: string, kind: string): Promise<void> => this.openDevice(device, hubPath, kind),
                  onBack: () => this.page = 'chat' })
              } else if (this.page === 'android-device' && this.deviceChoice) {
                AndroidDevicePanel({ deviceName: this.deviceChoice.name, hostLabel: this.deviceChoice.hostLabel,
                  canOperate: (): boolean => this.previewCurrent() && client.canScope('orchestration:operate') !== false,
                  setOrientation: async (value: string): Promise<void> => {
                    if (!this.previewCurrent() || !this.deviceChoice || client.canScope('orchestration:operate') === false ||
                      !['portrait', 'landscape_left', 'portrait_upside_down', 'landscape_right'].includes(value)) throw new Error('设备目标或权限已变化');
                    await client.rpcRequest('device.action', { hostId: this.deviceChoice.hostId, deviceId: this.deviceChoice.id,
                      type: 'setOrientation', value } as DeviceActionPayload, 15000, false);
                  },
                  prepareConnection: () => this.rebindPreviewConnection(), isCurrent: (): boolean => this.previewCurrent(),
                  getStreamUrl: async (): Promise<string> => {
                    if (!this.previewCurrent() || !this.deviceChoice) throw new Error('设备环境已变化');
                    return this.previewConnection!.androidDeviceStreamUrl(this.deviceHubPath, this.deviceChoice.hostId, this.deviceChoice.id);
                  }, onBack: () => this.page = 'device-picker' })
              } else if (this.page === 'device-preview' && this.deviceChoice) {
                DevicePreviewPanel({ deviceName: this.deviceChoice.name, hostLabel: this.deviceChoice.hostLabel,
                  platform: this.deviceChoice.platform, deviceId: this.deviceChoice.id, openedAs: this.deviceOpenedAs,
                  prepareConnection: () => this.rebindPreviewConnection(), isCurrent: (): boolean => this.previewCurrent(),
                  getAccess: async (): Promise<DeviceStreamAccess> => {
                    if (!this.previewCurrent() || !this.deviceChoice) throw new Error('设备环境已变化');
                    return this.previewConnection!.deviceStreamAccess(this.deviceHubPath, this.deviceChoice.hostId, this.deviceChoice.id);
                  }, onBack: () => this.page = 'device-picker' })
              } else if (this.page === 'preview') {
                PreviewPanel({ initialUrl: this.previewAddress, initialTabId: this.previewTabs.get(this.previewKey) || '',
                  autoConnect: this.previewAutoConnect,
                  createTab: (address: string): Promise<string> => this.createPreviewTab(address),
                  resizeTab: async (tabId: string, viewport: PreviewResizeViewport): Promise<PreviewViewport> => {
                    if (!this.previewCurrent() || client.canScope('preview:operate') === false) throw new Error('预览环境或权限已变化');
                    const owner = this.previewConnection!; const threadId = this.previewThreadId;
                    const result = await owner.rpcRequest('preview.resize', previewResizeInput(threadId, tabId, viewport), 15000, false);
                    if (!this.previewCurrent() || owner !== this.previewConnection || threadId !== this.previewThreadId) throw new Error('预览环境已变化');
                    return verifyPreviewResize(result, threadId, tabId, viewport);
                  },
                  requiresZoomRepair: (): boolean => this.previewZoomRepairRequired(),
                  zoomTab: (tabId: string, zoomFactor: number, viewport?: PreviewViewport,
                    stillControlled?: () => boolean): Promise<PreviewZoomResult> =>
                    this.adjustPreviewZoom(tabId, zoomFactor, viewport, stillControlled),
                  watchTabs: (changed: () => void): (() => void) => {
                    if (!this.previewCurrent()) throw new Error('预览环境已变化');
                    const owner = this.previewConnection!;
                    const threadId = this.previewThreadId;
                    const listener = owner.watchRpcStream('subscribePreviewEvents', {} as Record<string, Object>, (value: Object): void => {
                      if (this.previewCurrent() && owner === this.previewConnection && threadId === this.previewThreadId &&
                        record(value).threadId === threadId) changed();
                    });
                    return (): void => owner.stopRpcStream(listener);
                  },
                  listTabs: async (): Promise<PreviewTab[]> => {
                    if (!this.previewCurrent()) throw new Error('预览环境已变化');
                    const owner = this.previewConnection!;
                    const threadId = this.previewThreadId;
                    const result = await owner.rpcRequest('preview.list', { threadId } as PreviewRefPayload, 15000, false);
                    if (!this.previewCurrent() || owner !== this.previewConnection || threadId !== this.previewThreadId) {
                      throw new Error('预览环境已变化');
                    }
                    return previewTabs(result, threadId);
                  },
                  streamUrl: async (tabId: string): Promise<string> => {
                    if (!this.previewCurrent()) throw new Error('预览环境已变化');
                    return this.previewConnection!.previewStreamUrl(this.previewThreadId, tabId);
                  }, closeTab: async (tabId: string): Promise<void> => {
                    if (!this.previewCurrent() || client.canScope('preview:operate') === false) throw new Error('预览环境或权限已变化');
                    await client.rpcRequest('preview.close', { threadId: this.previewThreadId, tabId } as PreviewRefPayload, 15000, false);
                  }, prepareConnection: () => this.rebindPreviewConnection(), isCurrent: (): boolean => this.previewCurrent(),
                  onTab: (tabId: string) => { this.previewTabs.set(this.previewKey, tabId); },
                  onAttachCapture: (capture: PreviewCaptureAttachment): Promise<boolean> => this.attachPreviewCapture(capture),
                  onBack: () => this.page = 'chat' })
              } else if (this.page === 'terminal') {
                TerminalPanel({ threadId: this.terminalThreadId,
                  onCopy: async (value: string): Promise<void> => {
                    this.terminalOwner();
                    await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, value));
                  },
                  canOperate: (): boolean => {
                    try { return this.terminalOwner().canScope('terminal:operate') !== false; } catch (_) { return false; }
                  },
                  watchTerminals: (receive: (value: Object) => void, failed: (message: string) => void): (() => void) =>
                    this.terminalOwner().watchTerminals(receive, failed),
                  attach: (terminalId: string, size: TerminalSize, resume: boolean, receive: (value: Object) => void,
                    failed: (message: string) => void): (() => void) => {
                    const owner = this.terminalOwner();
                    const threadId = this.terminalThreadId;
                    if (owner.canScope('terminal:operate') === false) {
                      return owner.attachTerminal({ threadId, terminalId } as TerminalRefPayload, receive, failed, true);
                    }
                    return owner.attachTerminal({ threadId, terminalId, cwd: this.terminalCwd,
                      cols: size.cols, rows: size.rows, resume, restartIfNotRunning: !resume,
                      maxHistoryBytes: 524288 } as TerminalAttachPayload, receive, failed);
                  },
                  write: async (terminalId: string, data: string): Promise<void> => {
                    const owner = this.terminalOwner();
                    if (!terminalAccess(owner.canScope('terminal:read'), owner.canScope('terminal:operate')).canOperate) throw new Error('此连接无权操作终端');
                    await owner.rpcRequest('terminal.write', terminalInput(this.terminalThreadId, terminalId, data), 15000, false);
                  },
                  reply: async (terminalId: string, data: string): Promise<void> => {
                    const owner = this.terminalOwner();
                    if (!terminalAccess(owner.canScope('terminal:read'), owner.canScope('terminal:operate')).canOperate) throw new Error('此连接无权操作终端');
                    const payload = record(terminalInput(this.terminalThreadId, terminalId, data));
                    payload.reply = true;
                    await owner.rpcRequest('terminal.write', payload, 15000, false);
                  },
                  resize: async (terminalId: string, size: TerminalSize): Promise<void> => {
                    const owner = this.terminalOwner();
                    if (owner.canScope('terminal:operate') === false) throw new Error('此连接无权操作终端');
                    await owner.rpcRequest('terminal.resize', { threadId: this.terminalThreadId, terminalId,
                      cols: size.cols, rows: size.rows } as TerminalResizePayload, 15000, false);
                  },
                  closeTerminal: async (terminalId: string): Promise<void> => {
                    const owner = this.terminalOwner();
                    if (owner.canScope('terminal:operate') === false) throw new Error('此连接无权操作终端');
                    await owner.rpcRequest('terminal.close', { threadId: this.terminalThreadId, terminalId,
                      deleteHistory: false } as TerminalClosePayload, 15000, false);
                  }, onBack: () => this.page = 'chat' })
              } else if (this.page === 'html-viewer' && this.htmlViewerEntry) {
                Column({ space: 0 }) {
                  TopBar({
                    title: this.htmlViewerEntry.render.title || 'HTML 视图',
                    subtitle: htmlRenderFileName(this.htmlViewerEntry.render.title),
                    showBack: true,
                    closeStyle: true,
                    backLabel: '返回会话',
                    onBack: () => { this.returnToChatWithScrollRestore(); }
                  }) {
                    IconButton({
                      icon: $r('app.media.ui_more'),
                      label: '页面操作',
                      onTap: () => {}
                    })
                      .bindMenu([
                        { value: '重新加载', action: () => { void this.reloadHtmlFullscreen(); } },
                        { value: '保存到文件', action: () => { void this.saveHtmlRender(); } },
                        { value: '分享文件', action: () => { void this.shareHtmlRender(); } }
                      ])
                  }
                  if (this.htmlViewerError) {
                    Column({ space: Space.sm }) {
                      Text(this.htmlViewerError).fontSize(FontSize.callout).fontColor($r('app.color.danger'))
                      AppButton({
                        label: '重新加载',
                        kind: 'secondary',
                        compact: true,
                        onTap: () => { void this.reloadHtmlFullscreen(); }
                      })
                    }
                    .width('100%')
                    .layoutWeight(1)
                    .justifyContent(FlexAlign.Center)
                    .alignItems(HorizontalAlign.Center)
                    .padding(Space.lg)
                  } else if (this.htmlViewerUri) {
                    Column() {
                      ForEach([this.htmlViewerUri + ':' + this.htmlViewerAttempt], (_key: string) => {
                        HtmlRenderWebView({
                          uri: this.htmlViewerUri,
                          title: this.htmlViewerEntry!.render.title,
                          nested: false,
                          isHtmlRender: true,
                          onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                          onOpenImage: (req: HtmlRenderImageRequest) => this.openHtmlRenderImage(req),
                          onLoadError: () => { this.htmlViewerError = '页面加载失败，请重试'; }
                        })
                      }, (key: string) => key)
                    }
                    .width('100%')
                    .layoutWeight(1)
                  } else {
                    Column() {
                      LoadingProgress().width(24).height(24).color($r('app.color.muted'))
                    }
                    .width('100%')
                    .layoutWeight(1)
                    .justifyContent(FlexAlign.Center)
                    .alignItems(HorizontalAlign.Center)
                  }
                }.width('100%').height('100%').backgroundColor($r('app.color.screen')).foregroundColor($r('app.color.ink'))
                  .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
              } else if (this.page === 'files') {
                FilesPanel({ cacheScope: this.selectedLocalId, connection: client, cwd: this.filesOverrideCwd || this.currentWorkspace(),
                  threadId: this.draftMode ? '' : this.threadId,
                  title: this.draftMode ? '草稿文件' : '文件与源码',
                  initialPath: this.filesInitialPath,
                  initialDir: this.filesInitialDir,
                  initialLine: this.filesInitialLine,
                  openRequestNonce: this.filesOpenNonce,
                  directFileOnly: this.filesDirectFileOnly,
                  onBack: () => { this.returnToChatWithScrollRestore(); },
                  onCompose: (value: Object, label: string) => this.addExternalContext(value, label),
                  onCopy: (value: string) => { void this.copy(value); },
                  onStatus: (value: string) => this.status = value,
                  onOpenExternalLink: (url: string) => { void this.openExternalUrl(url); },
                  onOpenLink: (url: string) => { void this.openLink(url, this.filesOverrideCwd || this.currentWorkspace()); } })
              } else if (this.page === 'review') {
                ReviewPanel({ connection: client,
                  connectionKey: this.scheduledConnectionKey,
                  cwd: this.currentWorkspace(), threadId: this.threadId,
                  projectId: this.projectId,
                  worktreePath: this.draftMode ? this.draftWorkspace.worktreePath : client.threadWorktreePath(),
                  project: this.draftMode ? this.draftProject() : client.threadProject(),
                  checkpointScopes: this.draftMode ? [] : client.threadCheckpointScopes(),
                  checkpoints: this.draftMode ? [] : client.threadCheckpoints(),
                  onBack: () => this.page = 'chat',
                  onCompose: (value: Object, label: string) => this.addExternalContext(value, label),
                  onCopy: (value: string) => { void this.copy(value); },
                  onStatus: (value: string) => this.status = value })
              } else if (this.page === 'git') {
                GitPanel({ connection: client, cwd: this.currentWorkspace(), threadId: this.threadId,
                  projectId: this.projectId,
                  worktreePath: this.draftMode ? this.draftWorkspace.worktreePath : client.threadWorktreePath(),
                  project: this.draftMode ? this.draftProject() : client.threadProject(),
                  checkpointScopes: this.draftMode ? [] : client.threadCheckpointScopes(),
                  checkpoints: this.draftMode ? [] : client.threadCheckpoints(),
                  onBack: () => this.page = 'chat',
                  onStatus: (value: string) => this.reportScopedGitStatus(this.selectedLocalId, this.threadId, value) })
              } else if (this.page === 'workflow-run' && (this.workflowReturnPage === 'pull-requests' || this.workflowReturnPage === 'issues')) {
                this.workflowRunView()
              } else if (this.page === 'linked-thread' && this.linkedThreadTarget) {
                LinkedThreadPanel({
                  target: this.linkedThreadTarget,
                  viaClient: this.registry().clients.get(this.linkedThreadTarget.viaLocalId) || client,
                  viaReady: this.environmentReady[this.linkedThreadTarget.viaLocalId] === true ||
                    (this.linkedThreadTarget.viaLocalId === this.selectedLocalId && this.ready),
                  showOpenInMain: false,
                  connecting: this.linkedConnecting,
                  connectNotice: this.linkedConnectNotice,
                  connectError: this.linkedConnectError,
                  onConnect: (target: LinkedThreadTarget) => this.connectLinkedThreadEnvironment(target),
                  onClose: () => { void this.leaveLinkedThreadPage(); },
                  onCopy: (value: string) => { void this.copy(value); },
                  onOpenLink: (url: string) => { void this.openLink(url); },
                  onOpenImage: (source: string) => { void this.openMarkdownImage(source); },
                  onShareMedia: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                    const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                    void this.shareInlineMediaFor(client, this.selectedLocalId, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                  },
                  onSaveMediaToGallery: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                    const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                    void this.saveInlineMediaToGalleryFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                  },
                  onSaveMediaToFile: (source: string, alt: string, kind: string, resolvedUrl: string, displayPath: string) => {
                    const tid = !this.draftMode && client.thread ? client.thread.threadId : '';
                    void this.saveInlineMediaToFileFor(client, tid, this.currentWorkspace(), source, alt, kind, resolvedUrl, displayPath);
                  },
                  downloadLocalMedia: (url: string, kind: string, displayPath: string, source?: string): Promise<string> =>
                    this.downloadMediaToLocalCache(client, url, kind, displayPath, source || '')
                })
              }
            }
            .width('100%')
            .height('100%')
            .backgroundColor(this.page === 'html-viewer' ? $r('app.color.screen') : $r('app.color.group'))
            .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
            .hitTestBehavior(HitTestMode.Default)
          }
        }
        .width('100%')
        .layoutWeight(1)
      } else if (this.usesSplitView()) {
          this.splitEmptyDetailView()
        }
            }
            .width('100%')
            .height('100%')
            .backgroundColor(Color.Transparent)
          }
          }
        }
        .width('100%')
        .layoutWeight(1)
      }.layoutWeight(1).height('100%')
      }
      .width('100%')
      .height('100%')
      .padding({ left: this.safeLeftVp, right: this.safeRightVp })
      if (this.undoNotice || this.showHomeBottomBar()) {
        Stack({ alignContent: Alignment.Bottom }) {
          if (this.showHomeBottomBar()) {
            HomeBottomFadeMask({
              bottomPadding: this.homeBottomBarPaddingBottom(),
              navIndicatorBottom: this.navIndicatorBottomVp,
              fadeSurface: (this.activeHomeTab() === 'sessions' || this.activeHomeTab() === 'usage') ? 'screen' : 'group'
            })
          }
          Column({ space: Space.xxs }) {
            if (this.undoNotice) {
              UndoNoticeBanner({
                label: this.undoNotice.label,
                leftInsetVp: this.undoNoticeLayout().leftInsetVp,
                rightInsetVp: this.undoNoticeLayout().rightInsetVp,
                bottomInsetVp: this.undoNoticeLayout().bottomInsetVp,
                fixedWidthVp: this.undoNoticeLayout().fixedWidthVp,
                maxWidthVp: this.undoNoticeLayout().maxWidthVp,
                alignStart: this.undoNoticeLayout().alignStart,
                onUndo: () => { void this.executeUndo(); },
                onDismiss: () => { this.dismissUndo(); }
              })
            }
            if (this.showHomeBottomBar()) {
              HomeBottomBar({ activeTab: this.activeHomeTab(),
                workflowsBadgeCount: this.workflowsNeedsYouCount(),
                bottomPadding: this.homeBottomBarPaddingBottom(),
                onSelectTab: (tab: HomeTab) => this.selectHomeTab(tab),
                onNewTask: () => { void this.startNewTask(); } })
            }
          }
          .width('100%')
          .hitTestBehavior(HitTestMode.Transparent)
        }
        .width('100%')
        .padding({ left: this.safeLeftVp, right: this.safeRightVp })
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
        .hitTestBehavior(HitTestMode.Transparent)
      }
      if (shouldShowFloatingVoicePill(this.voiceSnapshot)) {
        FloatingVoicePill({
          phase: this.voiceSnapshot.state.phase,
          errorText: this.voiceSnapshot.state.error || '',
          errorAction: this.voiceSnapshot.state.errorAction,
          preservedTranscript: this.voiceSnapshot.state.preservedTranscript || '',
          hasRetryBuffer: this.voiceSnapshot.hasRetryBuffer,
          bottomOffset: this.floatingVoiceBottomOffset(),
          onCancel: () => { void voiceSession.cancel(); },
          onConfirm: () => { void voiceSession.confirm(); },
          onSkipPostProcessing: () => voiceSession.skipPostProcessing(),
          onRetry: () => { void voiceSession.retry(); },
          onDismissError: () => voiceSession.dismissError(),
          onOpenSettings: () => { void voiceSession.openPermissionSettingsAndRetry(); },
          onOpenVoiceSettings: () => this.openVoiceSettings(),
          onCopyPreserved: (value: string) => { void this.copyVoiceTranscript(value); }
        })
      }
      if (this.selectingMessageText.length > 0) {
        Column({ space: 0 }) {
          TopBar({
            title: '自由选择文本',
            showBack: true,
            closeStyle: true,
            backLabel: '关闭',
            onBack: () => { this.selectingMessageText = ''; }
          }) {
            AppButton({
              label: '复制全部',
              kind: 'text',
              onTap: () => {
                void this.copy(this.selectingMessageText);
                this.selectingMessageText = '';
              }
            })
          }
          Scroll() {
            Text(this.selectingMessageText)
              .width('100%')
              .fontSize(FontSize.body)
              .lineHeight(LineHeight.body)
              .fontColor($r('app.color.ink'))
              .copyOption(CopyOptions.LocalDevice)
              .textSelectable(TextSelectableMode.SELECTABLE_UNFOCUSABLE)
              .padding({ left: Space.md, right: Space.md, top: Space.md, bottom: Space.xl })
          }
          .layoutWeight(1)
          .width('100%')
          .align(Alignment.TopStart)
          .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
        }
        .width('100%')
        .height('100%')
        .backgroundColor($r('app.color.screen'))
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      }
      if (!this.privacyAccepted) {
        Column() {
          Column({ space: Space.sm }) {
            Text('隐私政策与用户协议')
              .fontSize(FontSize.headline)
              .lineHeight(LineHeight.headline)
              .fontWeight(Weight.semibold)
              .fontColor($r('app.color.ink'))
              .width('100%')
            Text(PRIVACY_POLICY_SUMMARY)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.muted'))
              .width('100%')
            Button({ type: ButtonType.Normal }) {
              Text(this.privacyDetailExpanded ? '收起完整隐私声明' : '查看完整隐私声明')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontWeight(Weight.medium)
                .fontColor($r('app.color.primary_text'))
            }
            .backgroundColor(Color.Transparent)
            .padding({ top: 4, bottom: 4 })
            .alignSelf(ItemAlign.Start)
            .onClick(() => { this.privacyDetailExpanded = !this.privacyDetailExpanded; })
            if (this.privacyDetailExpanded) {
              Scroll() {
                Text(PRIVACY_POLICY_DETAIL)
                  .fontSize(FontSize.caption)
                  .lineHeight(LineHeight.caption)
                  .fontColor($r('app.color.ink'))
                  .width('100%')
              }
              .width('100%')
              .constraintSize({ maxHeight: 220 })
              .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
              .padding(Space.sm)
              .backgroundColor($r('app.color.group'))
              .borderRadius(Radius.tool)
            }
            Row({ space: Space.sm }) {
              Column() {
                AppButton({
                  label: '不同意并退出',
                  kind: 'secondary',
                  fill: true,
                  onTap: () => { this.declinePrivacy(); }
                })
              }.layoutWeight(1)
              Column() {
                AppButton({
                  label: '同意并继续',
                  kind: 'primary',
                  fill: true,
                  onTap: () => { this.acceptPrivacy(); }
                })
              }.layoutWeight(1)
            }.width('100%').padding({ top: Space.xs })
          }
          .width('100%')
          .constraintSize({ maxWidth: 420 })
          .padding(Space.lg)
          .backgroundColor($r('app.color.card'))
          .borderRadius(Radius.card)
          .border({ width: Sizes.hairline, color: $r('app.color.border') })
          .alignItems(HorizontalAlign.Start)
        }
        .width('100%')
        .height('100%')
        .padding(Space.md)
        .backgroundColor($r('app.color.backdrop'))
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
        .justifyContent(FlexAlign.Center)
        .alignItems(HorizontalAlign.Center)
        .onClick(() => {})
      }
    }.width('100%').height('100%')
      .onAreaChange((_, area: Area) => {
        const w = Number(area.width);
        const h = Number(area.height);
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
          updateFallbackRootArea(w, h);
        }
      })
      .id('keyboard-root')
      .focusable(true)
      .focusBox({ strokeWidth: LengthMetrics.vp(0) })
      .onKeyEvent((event: KeyEvent): boolean => this.keyboardEvent(event, false))
      .backgroundColor(this.rootSurfaceColor())
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .foregroundColor($r('app.color.ink'))
      .bindSheet($$this.panelOpen, this.panelContent(), {
        preferType: this.sheetPreferType(),
        height: resolveSheetHeight(this.panel, this.compactHeightWindow),
        showClose: false,
        onWillDismiss: (action: DismissSheetAction) => {
          if (this.panel !== 'peer-link' || !this.busy) {
            this.workflowNavEpoch = (this.workflowNavEpoch || 0) + 1;
            if (this.panel === 'mcp-app') this.fullscreenMcpApp = undefined;
            if (this.panel === 'connection-new') {
              this.credential = '';
              this.credentialBoundOrigin = '';
              this.pairingLinkInput = '';
            }
            action.dismiss();
          }
        },
        backgroundColor: $r('app.color.group') })
  }
}
