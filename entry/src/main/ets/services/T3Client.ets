import { DeviceStreamAccess, safeDeviceHubBase } from '../protocol/DevicePreview';
import {
  buildVoiceStreamUrl,
  environmentHasTextGenerationModel,
  EnvironmentHttpError,
  parseEnvironmentHttpError,
  ReadAloudHttpClient,
  VOICE_CONTROL_TIMEOUT_MS,
  VoiceAbortSignal,
  VoiceCancelledError,
  VoiceHttpClient,
  VoiceHttpMethod
} from '../protocol/VoiceProtocol';
import { composeMessageWithContexts, MentionFileEntry } from '../protocol/Mentions';
import { ModelFavoriteEntry, modelFavoriteUpdatePatch, ModelSelection, parseProviderRuntimeModeLimits,
  ProviderRuntimeModeLimit, sameModelSelection, TaskSettings, launchTask, validateTaskSettings, queueCommand } from '../protocol/Composer';
import { AgentFeedbackAnswer, agentFeedbackAnswerPayload } from '../protocol/AgentFeedback';
import { clearServerClock, observeServerIsoTime, recordServerClock, serverClockOffset } from '../protocol/ServerClock';
import { BranchPage, branchPageInput, branchesPage, BranchView, branches, branchListInput, ComposerContextRecord, ComposerDraft, contextPayload,
  DraftAttachment, DraftWorkspace, draftSettings, emptyWorkspace, forceStopCommand, forkThreadCommand,
  guestShare, GuestShareView, launchWorkspace, promoteCommand, refreshStatusInput, switchBranchInput,
  SubagentView, subagents, BackgroundTaskView, tokenUsage, TokenUsage, attachmentLimitError,
  uploadAttachmentTarget, attachmentRecord, latestExecutedRun, manualContinuationText,
  deriveResumableRunId } from '../protocol/R4';
import {
  derivePendingBackgroundWork,
  deriveThreadTurnSubagents,
  formatSubagentDisplayTitle,
  PendingBackgroundTaskView,
  PendingBackgroundWorkView,
  presentPendingBackgroundWork,
  ThreadTurnSubagentsView
} from '../protocol/FloatingStatus';
import {
  cloudRenewalDelayMs,
  createHeartbeatState,
  HEARTBEAT_INTERVAL_MS,
  HeartbeatState,
  recordHeartbeatInbound,
  RETRY_BACKOFF_MAX_MS,
  stepHeartbeat
} from '../protocol/PowerPolicy';
import { http, webSocket } from '@kit.NetworkKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { appendAckWindowParam, bootstrapForm, createThread, DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS, objects, parseModelSelection, record, resolveAckWindow, RpcClient,
  RpcFailure, RpcSender, sendMessage, serverBase, socketUrl, text, ThreadState, tokenRenewalForm,
  validateDescriptor, validateServerConfig } from '../protocol/Wire';
import { isShellPatchBaseMissingError, isShellWireDecodeError } from '../protocol/ShellWire';
import {
  applyServerConfigCheckStampsUpdate,
  applyServerConfigDiscoveryUpdate,
  applyServerSettingsWirePatch,
  buildSubscribeServerConfigPayload,
  expandCompactServerConfig,
  expandProviderModelCapabilities,
  expandSnapshotUnchangedConfig,
  serverConfigSnapshotDigest
} from '../protocol/ServerConfigWire';
import { HostPressure, parseHostPressure } from '../protocol/HostPressure';
import { applyThreadStreamItem, MAX_TEXT_DELTA_RESYNCS, ThreadTextDeltaMismatchError } from '../protocol/ThreadDelta';
import { dpopSigner } from './Dpop';
import { withDirectProxyPolicy } from './DirectHttpPolicy';
import { directHostKind, shouldBypassSystemProxy, urlHostname } from '../protocol/Hosts';

import {
  buildPeerLinkPairingMintPayload,
  offersPeerLinksFromConfig,
  supportsPeerLinkPairingCodes,
  validatePeerLinkPairingResponse
} from '../protocol/Capabilities';
import {
  evaluateRpcPermission,
  RpcPermissionVerdict
} from '../protocol/RpcPermissions';
import { CachedShellEntry, ShellState, ModelChoice, models, SavedSession, SessionStorage, stopCommand, secretAnswer,
  secretValuesAnswer, parseSecretFields, mapSecretRequestError,
  secretReferenceAnswer, dismissInputCommand, respondCommand, RecoveryState, RecoveryStorage,
  recoveryState, Attachment, PeerLinkView, peerAccessGranted, peerLinkViews,
  LinkAnswer, linkAnswerPayload, peerPairingScopes } from '../protocol/Core';
import { contentMatches, ContentMatch, contentSearchInput, FILE_PATH_MAX_LENGTH, fileMetadataInput, fullFileTextAssetResource,
  hostOrWorkspaceAssetResource, listEntriesInput, readFileInput, writeFileInput,
  WorkspaceEntry, workspaceAssetResource, workspaceEntries, workspaceFile, WorkspaceFile } from '../protocol/Files';
import {
  checkZipPreviewByteLength,
  DecodedTextPreview,
  decodeTextPreviewBytes,
  FILE_TEXT_PREVIEW_MAX_BYTES,
  MOBILE_FULL_FILE_MAX_BYTES,
  parseContentLengthHeader,
  TextEncodingOverride,
  ZIP_PREVIEW_MAX_BYTES,
  ZipPreviewTooLargeError
} from '../protocol/FilePreview';
import {
  McpAppCallToolResult,
  McpAppDocumentAsset,
  McpAppReference,
  McpAppToolInfoResult,
  McpSignInCompleteResult,
  McpSignInStartResult,
  mcpAppAssetResource,
  mcpSignInCompletePayload,
  mcpSignInStartPayload,
  parseMcpAppCallToolResult,
  parseMcpAppToolInfo,
  parseMcpGatewaySignedInServers,
  parseMcpSignInCompleteResult,
  parseMcpSignInStartResult
} from '../protocol/McpApp';
import { htmlRenderFileName } from '../protocol/HtmlRender';
import { classifyMarkdownMediaSource, markdownMediaAssetResource, parseToolOutputImageSource,
  ResolvedMarkdownMedia, resolveAssetCacheExpiresAt, safeAssetUrl,
  toolOutputImageAssetResource } from '../protocol/Markdown';
import { MarkdownMediaCache } from './MarkdownMediaCache';
import { WorktreeLayoutCommandView, formatWorktreeLayoutError, parseWorktreeLayoutCommands,
  worktreeLayoutBlockMessage } from '../protocol/WorktreeSettings';
import {
  buildMoveWorkspacePayload,
  buildSessionKeyPairingPayload,
  buildThreadHandoffAdoptPayload,
  buildThreadHandoffCancelPayload,
  buildThreadHandoffOptionsPayload,
  buildThreadHandoffStartPayload,
  DirectEndpointCandidate,
  isSafeSessionKeyPairingPayload,
  MoveWorkspaceResult,
  parseDirectEndpoints,
  parseMoveWorkspaceResult,
  parseThreadHandoffOptions,
  supportsDirectPairing,
  ThreadHandoffOptionsResult,
  ThreadWorkspaceDestination
} from '../protocol/ThreadHandoff';
import {
  buildStorePastedReferencePayload,
  buildStorePastedValuePayload,
  parseStorePastedResult,
  StorePastedResult,
  supportsPastedSecretReferences
} from '../protocol/PastedSecrets';
import {
  AgentMcpServer,
  AgentToolsList,
  buildAgentToolsListPayload,
  buildThreadToolOverridesCommand,
  parseAgentMcpServers,
  parseAgentToolsList,
  ThreadToolOverrides
} from '../protocol/AgentTools';
import {
  buildDismissMcpSignInPatch,
  buildMcpGatewayServersPayload,
  buildMcpGatewaySignInCompletePayload,
  buildMcpGatewaySignInStartPayload,
  buildMcpGatewaySignOutPayload,
  McpGatewayServersResult,
  McpGatewaySignInStartResult,
  parseMcpGatewayServers,
  parseMcpGatewaySignInStartResult,
  parseMcpServerIcons
} from '../protocol/McpGateway';
import { actionInput, applyVcsStatus, commentInput, emptyVcs, firstPullRequestCursor, gitActionInput, listRefs,
  parsePublishHostResult, parsePullRequestCursors, parsePullRequestFilesViewed, parsePullRequestStackLayers, publishHostInput, PublishHostLookupResult, pullInput, pullRequestActivity, PullRequestActivityView,
  PullRequestActionExtra, pullRequestDetail, PullRequestDetailView, PullRequestFilesViewedResult, PullRequestFileViewedWrite,
  PullRequestListFilterOptions, PullRequestStackLayer,
  pullRequestChecks, PullRequestChecksView, pullRequestGuide, PullRequestGuideView,
  pullRequestListInput, pullRequestRef, pullRequestRows, PullRequestPage, PullRequestRow, RefPage, refs, refsPage, RefView,
  ReviewerSelection, LinkedPullRequestView, linkedPullRequests, linkedPullRequestCommand,
  reviewPreview, reviewPreviewInput, ReviewPreview, reviewSubmitInput, setPullRequestFilesViewedInput, switchRefInput, VcsView,
  vcsWatchInput } from '../protocol/R5';
import { applyAuthAccessEvent, AuthAccess, CloudSessionExpiredError, ConnectApprovalPendingError } from '../protocol/Cloud';
import { buildProjectFaviconResource, buildThreadSearchInput, capability, HistoricalMessageJumpTarget, isProjectFaviconFallbackUrl, MAX_ENTITY_ID_LENGTH, objectBool, objectText, offeredProvidersFrom, PROJECT_FAVICON_MAX_SOURCE_BYTES, projectFaviconRevisionFromUrl, ProjectView, sessionAllows,
  snoozeSettingsFrom, SnoozePresetSetting, threadComposerReadOnlyReason, threadView, ThreadView } from '../protocol/Projects';
import {
  evaluateWorktreeSetupSnapshot,
  parseTaskFolder,
  parseTaskFolderResult,
  parseWorkspaceFolders,
  parseWorkspaceScan,
  TaskFolder,
  WorkspaceFolder,
  WorkspaceScanResult
} from '../protocol/ThreadRepositories';
import {
  LinkedThreadHistoryPage,
  missingPeerLinkEnvironmentIds,
  parseLinkedThreadHistoryPage,
  parsePeerLinkClientPairingResult,
  parsePeerLinkNames,
  parsePeerLinkRemoveResult,
  PeerLinkClientPairingResult,
  PeerLinkName,
  PeerLinkRemoveResult
} from '../protocol/LinkedThread';
import { PeerLinkCreateInput } from '../protocol/LinkBatch';
import {
  chunkIssueSummaryRefs,
  enrichVerifiedSessionAccess,
  ISSUE_SUMMARY_BATCH_LIMIT,
  IssueCandidates,
  IssueCommentAudience,
  issueCandidatesPayload,
  issueCommentPayload,
  issueCommentsPagePayload,
  IssueCommentsPage,
  issueCreatePayload,
  IssueCreateRequest,
  IssueCreateResult,
  IssueDetail,
  issueDetailPayload,
  IssueLinkedThreadsResult,
  issueLinkedThreadsPayload,
  issueListPayload,
  IssueListRequest,
  IssueListResult,
  issueReactPayload,
  IssueRef,
  IssueScopeRef,
  issueSetStatePayload,
  issueSummariesInput,
  IssueSummaryEntry,
  IssueSummaryRef,
  IssueTemplateList,
  issueTemplatesPayload,
  IssueTrackerBindProjectRequest,
  issueTrackerBindProjectPayload,
  IssueTrackerConnectRequest,
  issueTrackerConnectPayload,
  IssueTrackerConnection,
  IssueTrackerConnectionList,
  IssueUpdatePatch,
  issueUpdatePayload,
  parseIssueCandidates,
  parseIssueCommentsPage,
  parseIssueCreateResult,
  parseIssueDetail,
  parseIssueLinkedThreadsResult,
  parseIssueListResult,
  parseIssueSummariesResult,
  parseIssueTemplateList,
  parseIssueTrackerConnection,
  parseIssueTrackerConnectionList,
  ThreadIssueKey,
  threadIssueLinkCommand,
  ThreadIssueLinkInput,
  threadIssueUnlinkCommand
} from '../protocol/Issues';

class NativeSender implements RpcSender {
  private socket: webSocket.WebSocket;
  constructor(socket: webSocket.WebSocket) { this.socket = socket; }
  async send(frame: string): Promise<void> {
    try {
      if (!await this.socket.send(frame)) throw new Error('发送失败');
    } catch (_) {
      throw new Error('发送失败');
    }
  }
}

class HttpFailure extends Error {
  status: number;
  constructor(status: number) {
    super(status === 401 || status === 403 ? '鉴权失败或权限不足，请检查配对凭据' :
      status === 426 ? '服务端协议不兼容' : 'HTTP 请求失败（' + status + '）');
    this.status = status;
  }
}

class ServerConfigIncompatibleError extends Error {
  constructor(message: string) {
    super(message);
  }
}

class ServerConfigUpdateError extends Error {
  constructor(message: string) {
    super(message);
  }
}

class PreSendMutationError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export type QueueEditOutcomeKind = 'not_sent' | 'rejected' | 'unknown';

export class QueueEditOutcomeError extends Error {
  readonly outcome: QueueEditOutcomeKind;
  constructor(outcome: QueueEditOutcomeKind, message: string) {
    super(message);
    this.outcome = outcome;
  }
}

interface PeerLinkLinkRpcPayload {
  url: string;
  alternateUrls?: string[];
  expectedEnvironmentId: string;
  expectedLabel: string;
  pairingCode: string;
  access: string;
}
interface PeerLinkThreadRpcPayload {
  environmentId: string;
  threadId: string;
}
interface PeerLinkThreadHistoryRpcPayload {
  environmentId: string;
  threadId: string;
  cursor: string;
}
interface PeerLinkThreadItemRpcPayload {
  environmentId: string;
  threadId: string;
  itemId: string;
}
interface PeerLinkPairClientRpcPayload {
  environmentId: string;
}
interface SideThreadSubscribePayload {
  threadId: string;
  initialTurnItemLimit?: number;
  afterSequence?: number;
}

function formatHttpNetworkError(path: string, base: string, code: number | undefined): string {
  if (typeof code !== 'number') return 'HTTP ' + path + ' 失败，响应格式无效';
  if (code === 2300028) {
    return shouldBypassSystemProxy(base)
      ? 'HTTP ' + path + ' 连接超时（系统错误码 2300028）：请确认手机与电脑在同一局域网或 VPN/Tailnet 路由可达，并检查防火墙与端口'
      : 'HTTP ' + path + ' 连接超时（系统错误码 2300028）：请检查网络连接与服务端状态';
  }
  if (code === 2300007) {
    return 'HTTP ' + path + ' 无法连接服务器（系统错误码 2300007）：请确认远端服务端已运行且地址、端口与防火墙正确';
  }
  if (code === 2300006) {
    return 'HTTP ' + path + ' 无法解析域名（系统错误码 2300006）：请检查地址拼写与网络连接';
  }
  if (code === 2300060) {
    return 'HTTP ' + path + ' TLS 证书校验失败（系统错误码 2300060）：不接受不受信任或自签名证书';
  }
  if (code === 2300047) {
    return 'HTTP ' + path + ' 失败，服务端重定向被拒绝（系统错误码 2300047）';
  }
  if (code === 2300052 || code === 2300055 || code === 2300056) {
    return 'HTTP ' + path + ' 网络中断或服务端无响应（系统错误码 ' + code + '）';
  }
  return 'HTTP ' + path + ' 失败，系统错误码 ' + code;
}

interface PeerPairingPayload { label: string; scopes: string[]; }
interface EmptyPayload { }
interface NamePayload { name: string; }
interface ThreadIdPayload { threadId: string; }
interface SubscribeThreadPayload {
  threadId: string;
  acceptBoundedSnapshot: boolean;
  requestCompletionMarker: boolean;
  acceptDedupedBodies: boolean;
  acceptTextDeltas?: boolean;
  afterSequence?: number;
}
interface SubscribeShellPayload {
  requestCompletionMarker: boolean;
  omitIdleSubagents: boolean;
  compactShell?: boolean;
  compactIds?: boolean;
  acceptShellDeltas?: boolean;
  afterSequence?: number;
}
interface PullRequestRefreshSubscribePayload {
  scoped?: boolean;
}
interface PathPayload { partialPath: string; }
interface WorkspaceScanPayload { workspaceRoot: string; }
interface WorkspaceTaskFolderPayload { worktreePath: string; }
interface WorkspaceAddTaskFolderRepositoryPayload { threadId: string; repositoryPath: string; }
interface RepositoryPayload { provider: string; repository: string; }
interface ProjectIdPayload { projectId: string; }
interface ThreadSettingPayload {
  type: string; commandId: string; threadId: string;
  modelSelection?: ModelSelection; runtimeMode?: string; interactionMode?: string;
}
interface MessageDispatchMode { type: string; }
interface FileSearchPayload { cwd: string; query: string; limit: number; imageOnly?: boolean; }
interface SubagentStopCommand { type: string; commandId: string; threadId: string; runId: string; subagentId: string; }
interface WorkflowStopPayload { threadId: string; subagentId: string; }
interface WorkflowSubscribePayload { changes?: boolean; }
interface WorkflowRunIdPayload { runId: string; }
interface WorkflowAnswerPayload { runId: string; name: string; choice: string; reason?: string; }
interface WorkflowCancelPayload { runId: string; reason?: string; }
interface GuestCloseCommand { type: string; commandId: string; threadId: string; }
interface GuestMessageCommand {
  type: string; commandId: string; threadId: string; guestMessageId: string;
  messageId?: string; text?: string; attachments?: Object[]; createdBy?: string;
  creationSource?: string; dispatchMode?: MessageDispatchMode;
}
interface PreparedRetryCommand { type: string; commandId: string; threadId: string; runId: string; }
interface TurnItemPayload { threadId: string; itemId: string; }
interface ResumeMessageCommand {
  type: string; commandId: string; createdBy: string; creationSource: string; threadId: string;
  messageId: string; text: string; attachments: Object[]; manualContinuationOfRunId: string;
  modelSelection?: ModelSelection; dispatchMode: MessageDispatchMode;
}
interface WriteFileInput { cwd: string; relativePath: string; contents: string; }
interface LimitRecoveryUpdate {
  runId: string; resetAt?: string; autoResume?: boolean; snooze?: boolean;
}
interface MetadataLimitCommand {
  type: string; commandId: string; threadId: string; limitRecovery: LimitRecoveryUpdate;
}
interface ProviderRefreshPayload { fresh: boolean; refreshModels: boolean; instanceId?: string; }
interface ProviderInstancePayload { instanceId: string; }
interface ProviderAuthCancelPayload { instanceId: string; flowId: string; }
interface CommandOutputPayload { threadId: string; itemId: string; }
interface AttachmentResource { _tag: string; attachmentId: string; fileName?: string; mimeType?: string; disposition?: string; }
interface AssetUrlInput { resource: AttachmentResource; }
interface ParsedSignedAssetUrl { url: string; expiresAt: number; }

export interface RouteProbeResult {
  ok: boolean;
  base: string;
  descriptor?: Record<string, Object>;
  error?: string;
  checkedAt: number;
}
export interface ConnectOutcome {
  credentialPersisted: boolean;
  persistedBase: string;
}
const SHELL_CACHE_CAPABILITIES: string[] = [
  'threadSettlement', 'threadSnooze', 'threadPinning', 'threadPinReorder',
  'threadActiveReorder', 'threadAutoSettleOptOut', 'threadTitleRegeneration',
  'threadProjectFromScratch', 'projectOrganization', 'threadGroups'
];
const PRECHECKED_DESCRIPTOR_TTL_MS = 5000;
const NEARBY_DESCRIPTOR_TIMEOUT_MS = 3000;
const SOCKET_OPEN_TIMEOUT_MS = 15000;
const CONFIG_SYNC_TIMEOUT_MS = 45000;
const STREAM_SUBSCRIBE_TIMEOUT_MS = 45000;
const BACKOFF_RESET_AFTER_MS = 30000;
const SESSION_LOSS_RETRY_DELAY_MS = 250;
const LOCAL_PROBE_TIMEOUT_MS = 3000;
const REMOTE_PROBE_TIMEOUT_MS = 15000;
const LONG_BACKGROUND_PROBE_TIMEOUT_MS = 1500;
const SILENT_SOCKET_HTTP_DELAY_MS = 500;
const REMOTE_SILENT_SOCKET_AFTER_MS = 2500;
const MAX_LOST_TRANSPORT_RESENDS = 2;
const MESSAGE_DISPATCH_TIMEOUT_MS = 60000;
const RUNTIME_MODE_LIMITS_TTL_MS = 5000;

export interface WorkspaceFileMetadata {
  kind: string;
  byteLength?: number;
  mimeType?: string;
}

export interface ResolvedProjectFaviconUrl {
  missing: boolean;
  url: string;
  revision: string;
  expiresAt: number;
}

export interface DownloadedProjectFavicon {
  bytes: ArrayBuffer;
  contentType: string;
}

export interface BoundedBytesResult {
  bytes: Uint8Array;
  truncated: boolean;
}

export interface DecodedWorkspaceTextResult {
  decoded: DecodedTextPreview;
  rawBytes: Uint8Array;
  rawTruncated: boolean;
}

interface RuntimeModeLimitsCacheEntry {
  at: number;
  limits: ProviderRuntimeModeLimit[];
}

export function harmonyStrictByteDecoder(
  encoding: 'utf-8' | 'gb18030',
  bytes: Uint8Array,
  stream: boolean
): string {
  const decoder = util.TextDecoder.create(encoding, { fatal: true, ignoreBOM: true });
  return decoder.decodeToString(bytes, { stream });
}

function concatUint8Chunks(chunks: Uint8Array[], totalBytes: number): Uint8Array {
  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    out.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  return out;
}

function joinHostWorkspacePath(cwd: string, path: string): string {
  if (!path) return '';
  if (path.startsWith('/') || path.startsWith('~') || /^[A-Za-z]:[\\/]/.test(path)) return path;
  const base = cwd.replace(/[\\/]+$/, '');
  if (!base) return path;
  const rel = path.replace(/^\/+/, '');
  return base + '/' + rel;
}

export interface DirectDpopSigner {
  prove(method: string, target: string, accessToken?: string): Promise<string>;
}

interface DirectDpopSocketResult {
  url: string;
  session: SavedSession;
}

function supportsDirectDpopRenewal(descriptor: Record<string, Object>): boolean {
  const caps = descriptor.capabilities;
  return caps !== undefined && caps !== null && typeof caps === 'object' && !Array.isArray(caps) &&
    (caps as Record<string, Object>).accessTokenRenewal === true;
}

export interface CloudEndpoint { httpBaseUrl: string; wsBaseUrl: string; providerKind: string; }

export interface CloudTransport {
  environmentId: string;
  label: string;
  accountId?: string;
  endpoint(): Promise<CloudEndpoint>;
  cachedEndpoint?(): Promise<CloudEndpoint | undefined>;
  tokenExpiresAt?(): number;
  requestJson(path: string, method: http.RequestMethod, body?: string, json?: boolean,
    extraHeaders?: Record<string, string>, retry?: boolean, readTimeoutMs?: number): Promise<Object>;
  requestVoiceJson?(path: string, method: http.RequestMethod, body?: string,
    timeoutMs?: number, signal?: VoiceAbortSignal): Promise<Object>;
  requestBinary?(path: string, method: http.RequestMethod, body: ArrayBuffer, contentType?: string,
    timeoutMs?: number, signal?: VoiceAbortSignal): Promise<Object>;
  socketUrl(): Promise<string>;
  renew(): Promise<number>;
  reset(): Promise<void>;
}

export const ATTACHMENT_MEMORY_CAP_BYTES: number = 50 * 1024 * 1024;
export const ATTACHMENT_STREAM_MAX_BYTES: number = 2 * 1024 * 1024 * 1024;

export class T3Client implements VoiceHttpClient, ReadAloudHttpClient {
  status: string = '未连接';
  lastConnectionError: string = '';
  lastCredentialExchangeGeneration: number = 0;
  lastCredentialExchangeBase: string = '';
  networkOffline: boolean = false;
  expectedEnvironmentId: string = '';
  recoveryBase: string = '';
  reconnectSavedRoutes: (() => Promise<void>) | undefined = undefined;
  dpop: DirectDpopSigner | undefined = dpopSigner;
  private connectionsPending: number = 0;
  get connectionPending(): boolean { return this.connectionsPending > 0; }
  get reconnectPending(): boolean { return this.connectionsPending > 0 || this.retryTimer !== 0; }
  get shellSynced(): boolean { return this.ready && this.shell.liveSynced; }
  get hasShellData(): boolean { return this.shell.hasSnapshot; }
  get connectedBase(): string { return this.activeBase(); }
  get sessionGeneration(): number { return this.generation; }
  onShellUpdated: (() => void) | undefined = undefined;
  validateIdentity: (environmentId: string) => void = () => {};
  server: string = '';
  environmentLabel: string = '';
  private peerAccessState: Object | undefined = undefined;
  private offersPeerLinks: boolean = false;
  private peerLinkNamesCache: PeerLinkName[] = [];
  private peerLinkNamesPromise: Promise<PeerLinkName[]> | undefined = undefined;
  private peerLinkNamesFetched: boolean = false;
  private peerAccessGeneration: number = 0;
  private sessionAccessRevision: number = 0;
  cloud: CloudTransport | undefined = undefined;
  private cloudBase: string = '';
  private cloudWsBase: string = '';
  private cloudEnvironmentId: string = '';
  private cloudRenewal: number = 0;
  private cloudRenewalFailures: number = 0;
  private directDpopRenewal: number = 0;
  private directDpopLocks: Map<string, Promise<void>> = new Map();
  requireDeviceApproval: boolean = false;
  approvalPendingCode: string = '';
  approvalPendingHost: string = '';
  authAccess: AuthAccess = { pairingLinks: [], devices: [], devicesKnown: false };
  authAccessLoaded: boolean = false;
  private accessChunk: ((value: Object) => void) | undefined = undefined;
  private accessListener: (() => void) | undefined = undefined;
  directAddresses: string[] = [];
  ready: boolean = false;
  thread: ThreadState | undefined = undefined;
  private preservedThread: ThreadState | undefined = undefined;
  onUpdate: () => void = () => {};
  private socket: webSocket.WebSocket | undefined = undefined;
  private rpc: RpcClient | undefined = undefined;
  private timer: number = 0;
  private heartbeat: HeartbeatState = createHeartbeatState(0);
  private inboundFrames: number = 0;
  private probeInboundNotify: (() => void) | undefined = undefined;
  private stopRequestedThreadId: string = '';
  private stopRequestedRunId: string = '';
  private stopRequestedToken: number = 0;
  private stopRequestSeq: number = 0;
  private runtimeModeLimitsCache: Map<string, RuntimeModeLimitsCacheEntry> = new Map();
  private generation: number = 0;
  private mediaCache: MarkdownMediaCache = new MarkdownMediaCache();
  private turnItemDetailCache: Map<string, Record<string, Object>> = new Map<string, Record<string, Object>>();
  private turnItemDetailInFlight: Map<string, Promise<Record<string, Object> | undefined>> =
    new Map<string, Promise<Record<string, Object> | undefined>>();
  private threadChunk: ((value: Object) => void) | undefined = undefined;
  private lastWatchedThreadId: string = '';
  private pendingSelectedThreadId: string = '';
  private resumingWatchThreadId: string = '';
  private watchingThreadId: string = '';
  private watchSeq: number = 0;
  get pendingWatchThreadId(): string { return this.watchingThreadId || this.thread?.threadId || this.resumingWatchThreadId; }
  selectPendingThread(threadId: string): void {
    const normalizedId = threadId.trim();
    if (!normalizedId) return;
    if (this.recovery?.pendingId && this.recovery.threadId !== normalizedId) return;
    this.draftScope = '';
    this.pendingSelectedThreadId = normalizedId;
    this.lastWatchedThreadId = normalizedId;
    if (this.preservedThread && this.preservedThread.threadId !== normalizedId) {
      this.preservedThread = undefined;
    }
  }
  private shellChunk: ((value: Object) => void) | undefined = undefined;
  private configChunk: ((value: Object) => void) | undefined = undefined;
  private worktreeChunk: ((value: Object) => void) | undefined = undefined;
  private workflowSubscriptions: Set<(sendInterrupt: boolean, error?: Error) => void> = new Set();
  private linkedThreadRefreshSubscriptions: Set<(sendInterrupt: boolean, notifyError?: Error) => void> = new Set();
  private prRefreshSubscriptions: Set<(sendInterrupt: boolean) => void> = new Set();
  hostPressure: HostPressure | undefined = undefined;
  private lastConfigSnapshot: Record<string, Object> | undefined = undefined;
  private lastConfigDigest: string = '';
  private lastConfigEnvironmentId: string = '';
  private shellCompactDegraded: boolean = false;
  private shellDecodeErrors: number = 0;
  private textDeltaResyncs: Map<string, number> = new Map();
  worktreeSetupThreadId: string = '';
  private worktreeSetupAttemptId: string = '';
  private worktreeSetupReleased: boolean = false;
  private worktreeSetupRetiredAttempts: Set<string> = new Set();
  historyCommitSeq: number = 0;
  private shellRetryTimer: number = 0;
  private shellRetryDelay: number = 250;
  private threadRetryTimer: number = 0;
  private threadRetryDelay: number = 250;
  private forceThreadSnapshotId: string = '';
  threadSyncError: string = '';
  worktreeSetup: Record<string, Object> | undefined = undefined;
  store: SessionStorage | undefined = undefined;
  shell: ShellState = new ShellState();
  models: ModelChoice[] = [];
  capabilities: Record<string, Object> = {};
  private cachedCapabilities: Record<string, boolean> = {};
  private lastShellEnvironmentId: string = '';
  config: Record<string, Object> = {};
  private launching: boolean = false;
  serverSettings: Record<string, Object> = {};
  platform: string = '';
  newProjectsRoot: string = '';
  scratchWorkspaceRoot: string = '';
  addProjectBaseDirectory: string = '';
  ghqCloneLayout: boolean = false;
  workflowsEnabled: boolean = false;
  threadGroupsEnabled: boolean = false;
  snoozePresets: SnoozePresetSetting[] = snoozeSettingsFrom(undefined);
  offeredSourceControlProviders: Record<string, boolean> = {};
  sessionAccess: Object | undefined = undefined;
  private saved: SavedSession | undefined = undefined;
  recoveryStore: RecoveryStorage | undefined = undefined;
  recovery: RecoveryState | undefined = undefined;
  private mutating: boolean = false;
  private awaitingResend: boolean = false;
  private deferredResumeThreadId: string = '';
  private sessionWaiters: Set<() => void> = new Set();
  private threadSequenceWaiters: Set<() => void> = new Set();
  get mutationPending(): boolean { return this.launching || this.mutating || !!this.recovery?.pendingId; }
  get submitting(): boolean { return this.mutating || this.launching; }
  private reconciled: boolean = false;
  private resumeWanted: boolean = false;
  private inBackground: boolean = false;
  private probing: Promise<boolean> | undefined = undefined;
  private connectedAt: number = 0;
  private retryFailureCount: number = 0;
  private retryTimer: number = 0;
  private retryDelay: number = 1000;
  private notifyTimer: number = 0;

  private emitUpdate(): void {
    try { this.onUpdate(); } catch (_) {}
  }

  private notify(): void {
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => { this.notifyTimer = 0; this.emitUpdate(); }, 50);
  }

  generationValue(): number { return this.generation; }
  canScope(scope: string): boolean | undefined { return sessionAllows(this.sessionAccess, scope); }
  supports(name: string): boolean {
    if (Object.keys(this.capabilities).length > 0) return capability({ capabilities: this.capabilities }, name);
    return this.cachedCapabilities[name] === true;
  }
  hydrateShellCache(cached: CachedShellEntry): void {
    if (this.ready || this.shell.liveSynced) return;
    if (this.expectedEnvironmentId && cached.environmentId !== this.expectedEnvironmentId) return;
    this.shell.hydrateCache(cached.projects, cached.threads);
    this.lastShellEnvironmentId = cached.environmentId;
    const caps: Record<string, boolean> = {};
    for (const key of Object.keys(cached.capabilities)) {
      if (cached.capabilities[key] === true) caps[key] = true;
    }
    this.cachedCapabilities = caps;
    if (cached.scratchWorkspaceRoot && !this.scratchWorkspaceRoot) {
      this.scratchWorkspaceRoot = cached.scratchWorkspaceRoot;
    }
  }
  exportShellCache(): CachedShellEntry | undefined {
    const environmentId = this.activeEnvironmentId();
    if (!this.shell.liveSynced || !environmentId) return undefined;
    const caps: Record<string, boolean> = {};
    for (const key of SHELL_CACHE_CAPABILITIES) {
      if (this.supports(key)) caps[key] = true;
    }
    return {
      environmentId,
      savedAt: Date.now(),
      scratchWorkspaceRoot: this.scratchWorkspaceRoot,
      capabilities: caps,
      projects: this.shell.projects.slice(),
      threads: this.shell.threads.slice()
    };
  }
  canCreateProject(): boolean {
    return this.ready && this.canScope('orchestration:operate') !== false;
  }
  canReadFiles(): boolean {
    return this.ready && this.canScope('filesystem:read') !== false;
  }
  canWriteFiles(): boolean {
    return this.ready && this.canScope('filesystem:write') !== false;
  }
  canWriteSourceControl(): boolean {
    return this.ready && this.canScope('source-control:write') !== false;
  }
  checkRpcPermission(method: string, input?: Object): RpcPermissionVerdict {
    return evaluateRpcPermission(method, input, (scope: string) => this.canScope(scope));
  }
  requireRpcPermission(method: string, input?: Object, deniedMessage: string = ''): void {
    const verdict = this.checkRpcPermission(method, input);
    if (verdict.status === 'denied') {
      throw new Error(deniedMessage || ('此连接缺少必需权限：' + verdict.missingScopes.join(', ')));
    }
  }
  private requireGrantedScope(scope: string, deniedMessage: string): void {
    if (this.canScope(scope) !== true) {
      throw new Error(deniedMessage);
    }
  }
  private requireGrantedRpcPermission(method: string, input?: Object, deniedMessage: string = ''): void {
    const verdict = this.checkRpcPermission(method, input);
    if (verdict.status !== 'allowed') {
      throw new Error(deniedMessage || ('此连接缺少必需权限或权限状态未确认：' + verdict.missingScopes.join(', ')));
    }
  }
  previewTunnelEnabled(): boolean {
    return this.serverSettings.enablePreviewTunnel !== false;
  }
  supportsIssues(): boolean { return this.supports('issues'); }
  supportsIssueLinkedThreads(): boolean { return this.supports('issueLinkedThreads'); }
  supportsIssueTrackerAccounts(): boolean { return this.supports('issueTrackerAccounts'); }
  supportsLinkedThreadRefreshes(): boolean { return this.supports('linkedThreadRefreshes'); }
  canReadIssues(): boolean { return this.canScope('orchestration:read') === true; }
  canWriteIssues(): boolean { return this.canScope('source-control:write') === true; }
  canManageIssueTrackers(): boolean { return this.canScope('settings:write') === true; }
  async refreshSessionAccess(): Promise<void> {
    if (!this.ready || !this.activeBase()) return;
    const rpc = this.rpc;
    const generation = this.generation;
    const revision = ++this.sessionAccessRevision;
    const authToken = this.saved?.token || '';
    const cloudAccount = this.cloud?.accountId || '';
    let access: Object | undefined = undefined;
    try {
      access = record(await this.httpJson(this.activeBase(), '/api/auth/session', http.RequestMethod.GET,
        '', authToken, false, !!this.cloud));
    } catch (_) {}
    if (rpc !== this.rpc || generation !== this.generation || revision !== this.sessionAccessRevision) return;
    this.sessionAccess = enrichVerifiedSessionAccess(
      access,
      this.activeEnvironmentId(),
      this.saved?.token || authToken,
      this.cloud?.accountId || cloudAccount
    );
    this.onUpdate();
  }
  async rpcRequest(method: string, payload: Object, timeoutMs: number = 15000,
    fatalTimeout: boolean = true): Promise<Object> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    const value = await rpc.request(method, payload, undefined, timeoutMs, fatalTimeout);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更，请刷新后核对结果');
    return value;
  }
  watchRpcStream(method: string, payload: Object, onItem: (value: Object) => void): (value: Object) => void {
    const rpc = this.requireRpc();
    const generation = this.generation;
    const wrapped = (value: Object): void => {
      if (rpc === this.rpc && generation === this.generation) onItem(value);
    };
    void rpc.request(method, payload, wrapped, 600000, false).then(() => {}).catch(() => {});
    return wrapped;
  }
  async previewStreamUrl(threadId: string, tabId: string): Promise<string> {
    this.requireRpc();
    if (!threadId.trim() || !tabId.trim() || threadId.length > MAX_ENTITY_ID_LENGTH || tabId.length > 256) throw new Error('预览标识无效');
    const generation = this.generation;
    const base = this.activeBase();
    const result = record(await this.httpJson(base, '/api/auth/websocket-ticket/media',
      http.RequestMethod.POST, '', this.saved?.token || '', false, !!this.cloud));
    if (generation !== this.generation || base !== this.activeBase()) throw new Error('环境连接已变化，请重新打开预览');
    const ticket = text(result.ticket);
    return base.replace(/^http/, 'ws') + '/api/preview-stream/ws?threadId=' + encodeURIComponent(threadId) +
      '&tabId=' + encodeURIComponent(tabId) + '&maxWidth=720&maxHeight=1280&wsTicket=' + encodeURIComponent(ticket);
  }
  async deviceStreamAccess(hubPath: string, hostId: string, deviceId: string): Promise<DeviceStreamAccess> {
    this.requireRpc();
    const path = safeDeviceHubBase(hubPath);
    if (!hostId || !deviceId || hostId.length > 256 || deviceId.length > 256) throw new Error('设备标识无效');
    const generation = this.generation;
    const base = this.activeBase();
    const jpegTicket = record(await this.httpJson(base, '/api/auth/websocket-ticket/media',
      http.RequestMethod.POST, '', this.saved?.token || '', false, !!this.cloud));
    if (generation !== this.generation) throw new Error('设备环境已变化');
    const inputTicket = record(await this.httpJson(base, '/api/auth/websocket-ticket/media',
      http.RequestMethod.POST, '', this.saved?.token || '', false, !!this.cloud));
    if (generation !== this.generation || base !== this.activeBase()) throw new Error('设备环境已变化');
    const host = encodeURIComponent(hostId);
    const device = encodeURIComponent(deviceId);
    return { mjpegUrl: base + path + '/vendor/serve-sim/helper/' + device + '/stream.mjpeg?hostId=' + host +
      '&wsTicket=' + encodeURIComponent(text(jpegTicket.ticket)),
      inputUrl: base.replace(/^http/, 'ws') + path + '/vendor/serve-sim/helper/ws?device=' + device + '&hostId=' + host +
        '&wsTicket=' + encodeURIComponent(text(inputTicket.ticket)) };
  }
  async androidDeviceStreamUrl(hubPath: string, hostId: string, deviceId: string): Promise<string> {
    this.requireRpc();
    const path = safeDeviceHubBase(hubPath);
    if (!hostId || !deviceId || hostId.length > 256 || deviceId.length > 256) throw new Error('设备标识无效');
    const generation = this.generation;
    const base = this.activeBase();
    const result = record(await this.httpJson(base, '/api/auth/websocket-ticket/media',
      http.RequestMethod.POST, '', this.saved?.token || '', false, !!this.cloud));
    if (generation !== this.generation || base !== this.activeBase()) throw new Error('设备环境已变化');
    return base.replace(/^http/, 'ws') + path + '/vendor/serve-emu/ws?device=' + encodeURIComponent(deviceId) +
      '&hostId=' + encodeURIComponent(hostId) + '&frame-meta=1&wsTicket=' + encodeURIComponent(text(result.ticket));
  }
  attachTerminal(payload: Object, onItem: (value: Object) => void,
    failed: (message: string) => void, observe: boolean = false): () => void {
    if (this.canScope('terminal:read') === false || (!observe && this.canScope('terminal:operate') === false)) {
      throw new Error('此连接无权执行此终端操作');
    }
    return this.terminalStream(observe ? 'terminal.observe' : 'terminal.attach', payload, onItem, failed);
  }
  watchTerminals(onItem: (value: Object) => void, failed: (message: string) => void): () => void {
    if (this.canScope('terminal:read') === false) throw new Error('此连接无权查看终端');
    return this.terminalStream('subscribeTerminalMetadata', {} as Record<string, Object>, onItem, failed);
  }
  private terminalStream(method: string, payload: Object, onItem: (value: Object) => void,
    failed: (message: string) => void): () => void {
    const rpc = this.requireRpc();
    const generation = this.generation;
    let cancelled = false;
    const current = (): boolean => !cancelled && rpc === this.rpc && generation === this.generation;
    const receive = (value: Object): void => { if (current()) onItem(value); };
    void rpc.request(method, payload, receive, 600000, false).then(() => {
      if (current()) failed('终端订阅已结束，请重新连接');
    }).catch(() => { if (current()) failed('终端订阅失败，请检查连接与权限后重试'); });
    return (): void => { cancelled = true; rpc.cancelStream(receive); };
  }
  stopRpcStream(onItem: (value: Object) => void): void {
    this.rpc?.cancelStream(onItem);
  }
  async dispatchCommand(command: Object): Promise<Object> {
    return this.rpcRequest('orchestration.dispatchCommand', command);
  }
  async projectMutate(mutation: Object): Promise<Object> {
    this.requireRpcPermission('projects.mutate', mutation, '此连接没有修改或删除项目的权限');
    return this.rpcRequest('projects.mutate', mutation);
  }
  async ensureScratch(): Promise<Object> {
    const payload: EmptyPayload = {};
    return this.rpcRequest('projects.ensureScratch', payload);
  }
  async createNewProject(name: string): Promise<Object> {
    const payload: NamePayload = { name };
    return this.rpcRequest('projects.createNew', payload);
  }
  async createProjectFromThread(threadId: string): Promise<Object> {
    const payload: ThreadIdPayload = { threadId };
    return this.rpcRequest('projects.createFromThread', payload);
  }
  async browseFilesystem(partialPath: string): Promise<Object> {
    const payload: PathPayload = { partialPath };
    return this.rpcRequest('filesystem.browse', payload, 10000, false);
  }
  async listWorkspaceFolders(projectId: string): Promise<WorkspaceFolder[]> {
    const payload: ProjectIdPayload = { projectId };
    const value = await this.rpcRequest('workspace.listFolders', payload, 15000, false);
    return parseWorkspaceFolders(value);
  }
  async scanWorkspaceFolders(workspaceRoot: string): Promise<WorkspaceScanResult> {
    const payload: WorkspaceScanPayload = { workspaceRoot };
    const value = await this.rpcRequest('workspace.scanFolders', payload, 15000, false);
    return parseWorkspaceScan(value);
  }
  async getTaskFolder(worktreePath: string): Promise<TaskFolder | undefined> {
    const payload: WorkspaceTaskFolderPayload = { worktreePath };
    const value = await this.rpcRequest('workspace.taskFolder', payload, 15000, false);
    return parseTaskFolderResult(value);
  }
  async addTaskFolderRepository(threadId: string, repositoryPath: string): Promise<TaskFolder> {
    const payload: WorkspaceAddTaskFolderRepositoryPayload = { threadId, repositoryPath };
    const value = await this.rpcRequest('workspace.addTaskFolderRepository', payload, 60000, false);
    return parseTaskFolder(value);
  }
  async discoverSourceControl(): Promise<Object> {
    const payload: EmptyPayload = {};
    return this.rpcRequest('server.discoverSourceControl', payload, 8000, false);
  }
  async lookupRepository(provider: string, repository: string): Promise<Object> {
    const payload: RepositoryPayload = { provider, repository };
    return this.rpcRequest('sourceControl.lookupRepository', payload, 15000, false);
  }
  async publishHost(cwd: string, provider: string): Promise<PublishHostLookupResult> {
    try {
      const value = await this.rpcRequest('sourceControl.publishHost', publishHostInput(cwd, provider), 10000, false);
      return parsePublishHostResult(value);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason || '');
      if (this.isUnsupportedRpcMethodError(reason, message)) {
        return { supported: false, host: null };
      }
      throw reason instanceof Error ? reason : new Error(message || '查询发布主机失败');
    }
  }
  private isUnsupportedRpcMethodError(reason: Object | undefined, message: string): boolean {
    const parts: string[] = [message.toLowerCase()];
    if (reason instanceof RpcFailure) {
      const tag = (reason.errorTag || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (
        tag === 'methodnotfound' ||
        tag === 'unknownmethod' ||
        tag === 'rpcunsupportedmethod'
      ) {
        return true;
      }
      // Reject known non-RPC domain/provider error tags from degrading to legacy server.
      if (tag && tag !== 'rpcerror' && tag !== 'error' && tag !== 'fail') {
        return false;
      }
      if (reason.errorMessage) parts.push(reason.errorMessage.toLowerCase());
      if (reason.errorReason) parts.push(reason.errorReason.toLowerCase());
    }
    const combined = parts.join(' ');
    return /\b(?:unknown\s+method|method\s+not\s+found|unsupported\s+method|unknown\s+rpc\s+method|no\s+handler\s+for)\b/.test(combined) ||
      /\brpc\s+method\b[^\n]*\bnot\s+implemented\b/.test(combined);
  }
  async publishRepository(payload: Object): Promise<Object> {
    this.requireRpcPermission('sourceControl.publishRepository', payload, '此连接没有发布仓库的权限');
    return this.rpcRequest('sourceControl.publishRepository', payload);
  }
  async startProjectClone(payload: Object): Promise<Object> {
    return this.rpcRequest('projectClone.start', payload);
  }
  async cancelProjectClone(projectId: string): Promise<Object> {
    const payload: ProjectIdPayload = { projectId };
    return this.rpcRequest('projectClone.cancel', payload);
  }
  async retryProjectClone(projectId: string): Promise<Object> {
    const payload: ProjectIdPayload = { projectId };
    return this.rpcRequest('projectClone.retry', payload);
  }
  async archivedShellSnapshot(): Promise<Object> {
    const payload: EmptyPayload = {};
    return this.rpcRequest('orchestration.getArchivedShellSnapshot', payload, 15000, false);
  }
  async searchThreads(payload: Object): Promise<Object> {
    return this.rpcRequest('orchestration.searchThreads', payload, 8000, false);
  }
  async searchThreadMessages(threadId: string, query: string, target?: HistoricalMessageJumpTarget): Promise<Object> {
    const payload = buildThreadSearchInput(threadId, query, target);
    return this.rpcRequest('orchestration.searchThread', payload, 8000, false);
  }
  subscribePromptSuggestion(threadId: string, onUpdate: (value: Object | null) => void): () => void {
    const trimmed = threadId.trim();
    if (!this.ready || !this.rpc || !trimmed || this.canScope('orchestration:read') === false) {
      return (): void => {};
    }
    const rpc = this.rpc;
    const generation = this.generation;
    let cancelled = false;
    const payload: ThreadIdPayload = { threadId: trimmed };
    const receive = (value: Object): void => {
      if (cancelled || rpc !== this.rpc || generation !== this.generation) return;
      onUpdate(value !== undefined ? value : null);
    };
    void rpc.request('orchestration.subscribePromptSuggestion', payload, receive, 600000, false)
      .then(() => {})
      .catch(() => {});
    return (): void => {
      cancelled = true;
      try { rpc.cancelStream(receive); } catch (_) {}
    };
  }
  async setThreadGroup(command: Object): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    if (!this.supports('threadGroups')) {
      throw new Error('当前服务端版本不支持会话分组');
    }
    this.requireGrantedRpcPermission('orchestration.dispatchCommand', command, '此连接没有修改会话分组的权限');
    await rpc.request('orchestration.dispatchCommand', command, undefined, 15000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  private stopWorkflowSubscriptions(sendInterrupt: boolean, notifyError?: Error): void {
    if (this.workflowSubscriptions.size === 0) return;
    const stops = Array.from(this.workflowSubscriptions);
    this.workflowSubscriptions.clear();
    for (const stop of stops) {
      try { stop(sendInterrupt, notifyError); } catch (_) {}
    }
  }

  private stopLinkedThreadRefreshSubscriptions(sendInterrupt: boolean, notifyError?: Error): void {
    if (this.linkedThreadRefreshSubscriptions.size === 0) return;
    const stops = Array.from(this.linkedThreadRefreshSubscriptions);
    this.linkedThreadRefreshSubscriptions.clear();
    for (const stop of stops) {
      try { stop(sendInterrupt, notifyError); } catch (_) {}
    }
  }

  private requireWorkflowScope(scope: 'orchestration:read' | 'orchestration:operate'): void {
    const allowed = this.canScope(scope);
    if (allowed === true) return;
    if (allowed === undefined) {
      throw new Error(scope === 'orchestration:read'
        ? '会话权限尚未确认，暂无法查看工作流'
        : '会话权限尚未确认，暂无法操作工作流');
    }
    throw new Error(scope === 'orchestration:read'
      ? '此连接没有查看工作流的权限'
      : '此连接没有操作工作流的权限');
  }

  async workflowCounts(): Promise<Object> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:read');
    const payload: EmptyPayload = {};
    // Upstream `workflows.counts` is a stream RPC emitting WorkflowCounts chunks; accept both
    // a first streamed Chunk (cancelling immediately) and a direct Exit(Success) response.
    return new Promise<Object>((resolve, reject) => {
      let settled = false;
      const finishResolve = (raw: Object): void => {
        if (settled) return;
        settled = true;
        if (rpc !== this.rpc || generation !== this.generation) {
          reject(new Error('连接已变更'));
          return;
        }
        try {
          resolve(record(raw));
        } catch (error) {
          reject(error instanceof Error ? error : new Error('工作流计数响应格式无效'));
        }
      };
      const finishReject = (error: Error): void => {
        if (settled) return;
        settled = true;
        if (rpc !== this.rpc || generation !== this.generation) {
          reject(new Error('连接已变更'));
          return;
        }
        reject(error);
      };
      const onChunk = (value: Object): void => {
        if (settled) return;
        if (rpc !== this.rpc || generation !== this.generation) {
          finishReject(new Error('连接已变更'));
          return;
        }
        rpc.cancelStream(onChunk);
        finishResolve(value);
      };
      void rpc.request('workflows.counts', payload, onChunk, 15000, false).then((value: Object) => {
        finishResolve(value);
      }).catch((error: Error) => {
        finishReject(error instanceof Error ? error : new Error('获取工作流计数失败'));
      });
    });
  }

  async workflowRunDetail(runId: string): Promise<Object> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:read');
    if (typeof runId !== 'string' || runId.length === 0) throw new Error('工作流运行标识无效');
    const payload: WorkflowRunIdPayload = { runId };
    const value = await rpc.request('workflows.get', payload, undefined, 15000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return record(value);
  }

  async workflowRunsAbout(payload: Object): Promise<Object> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:read');
    const input = record(payload);
    if (typeof input.subject !== 'string' || input.subject.trim().length === 0) {
      throw new Error('工作流查询主题无效');
    }
    if (input.pullRequest !== undefined) {
      const pr = record(input.pullRequest);
      if (typeof pr.projectId !== 'string' || pr.projectId.trim().length === 0) {
        throw new Error('PR 缺少有效 projectId');
      }
      if (typeof pr.repository !== 'string' || pr.repository.trim().length === 0) {
        throw new Error('PR 缺少有效 repository');
      }
      if (typeof pr.number !== 'number' || !Number.isSafeInteger(pr.number) || pr.number <= 0) {
        throw new Error('PR 编号无效');
      }
      if (pr.host !== undefined && (typeof pr.host !== 'string' || pr.host.trim().length === 0)) {
        throw new Error('PR host 无效');
      }
    }
    if (input.issue !== undefined) {
      const issue = record(input.issue);
      if (typeof issue.projectId !== 'string' || issue.projectId.trim().length === 0) {
        throw new Error('Issue 缺少有效 projectId');
      }
      if (typeof issue.tracker !== 'string' || issue.tracker.trim().length === 0) {
        throw new Error('Issue 缺少有效 tracker');
      }
      if (typeof issue.scope !== 'string' || issue.scope.trim().length === 0) {
        throw new Error('Issue 缺少有效 scope');
      }
      if (typeof issue.key !== 'string' || issue.key.trim().length === 0) {
        throw new Error('Issue 缺少有效 key');
      }
      if (issue.host !== undefined && (typeof issue.host !== 'string' || issue.host.trim().length === 0)) {
        throw new Error('Issue host 无效');
      }
    }
    const value = await rpc.request('workflows.about', input, undefined, 15000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return record(value);
  }

  subscribeWorkflows(
    onFrame: (frame: Object) => void,
    onError?: (error: Error) => void,
    changes: boolean = true
  ): () => void {
    const rpc = this.requireRpc();
    this.requireWorkflowScope('orchestration:read');
    const generation = this.generation;
    const payload: WorkflowSubscribePayload = changes ? { changes: true } : {};
    let active = true;
    const isCurrent = (): boolean => active && rpc === this.rpc && generation === this.generation;
    let stop: (sendInterrupt: boolean, error?: Error) => void = () => {};
    const chunk = (value: Object): void => {
      if (!isCurrent()) return;
      let frame: Record<string, Object>;
      try {
        frame = record(value);
      } catch (error) {
        stop(true, error instanceof Error ? error : new Error('工作流推送帧格式无效'));
        return;
      }
      try {
        onFrame(frame);
      } catch (error) {
        if (!isCurrent()) return;
        stop(true, error instanceof Error ? error : new Error('处理工作流推送帧失败'));
      }
    };
    stop = (sendInterrupt: boolean, error?: Error): void => {
      if (!active) return;
      active = false;
      this.workflowSubscriptions.delete(stop);
      if (sendInterrupt && this.rpc === rpc && generation === this.generation) {
        rpc.cancelStream(chunk);
      }
      if (error && onError) {
        try { onError(error); } catch (_) {}
      }
    };
    this.workflowSubscriptions.add(stop);
    void rpc.request('workflows.subscribe', payload, chunk, STREAM_SUBSCRIBE_TIMEOUT_MS, false).then(() => {
      if (!active) return;
      stop(false, new Error('工作流订阅已结束'));
    }).catch((error: Error) => {
      if (!active) return;
      stop(false, error instanceof Error ? error : new Error('工作流订阅失败'));
    });
    return (): void => { stop(true); };
  }

  async answerWorkflowQuestion(runId: string, name: string, choice: string, reason?: string): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:operate');
    if (typeof runId !== 'string' || runId.length === 0) throw new Error('工作流运行标识无效');
    if (typeof name !== 'string' || name.length === 0) throw new Error('工作流问题标识无效');
    if (typeof choice !== 'string' || choice.length === 0) throw new Error('请选择有效的答复选项');
    const payload: WorkflowAnswerPayload = { runId, name, choice };
    if (reason !== undefined && reason !== null) {
      if (typeof reason !== 'string') throw new Error('答复原因格式无效');
      const trimmedReason = reason.trim();
      if (trimmedReason.length > 0) payload.reason = trimmedReason;
    }
    await rpc.request('workflows.answer', payload, undefined, 20000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async resumeWorkflowRun(runId: string): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:operate');
    if (typeof runId !== 'string' || runId.length === 0) throw new Error('工作流运行标识无效');
    const payload: WorkflowRunIdPayload = { runId };
    await rpc.request('workflows.resume', payload, undefined, 20000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async cancelWorkflowRun(runId: string, reason?: string): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireWorkflowScope('orchestration:operate');
    if (typeof runId !== 'string' || runId.length === 0) throw new Error('工作流运行标识无效');
    const payload: WorkflowCancelPayload = { runId };
    if (reason !== undefined && reason !== null) {
      if (typeof reason !== 'string') throw new Error('取消原因格式无效');
      const trimmedReason = reason.trim();
      if (trimmedReason.length > 0) payload.reason = trimmedReason;
    }
    await rpc.request('workflows.cancel', payload, undefined, 20000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  private startHeartbeat(rpc: RpcClient, generation: number): void {
    clearInterval(this.timer);
    this.heartbeat = createHeartbeatState(Date.now());
    this.timer = setInterval(() => {
      if (generation !== this.generation || this.rpc !== rpc) {
        clearInterval(this.timer); this.timer = 0; return;
      }
      try {
        const step = stepHeartbeat(this.heartbeat, Date.now());
        this.heartbeat = step.state;
        if (step.action === 'timeout') {
          try { rpc.fail('服务端响应超时；请重连并核对任务状态'); }
          catch (_) {
            if (generation === this.generation && this.rpc === rpc) {
              this.disconnect('服务端响应超时；请重连并核对任务状态', true, false);
            }
          }
        } else if (step.action === 'ping') {
          rpc.ping();
        }
      } catch (_) {
        // Keep the heartbeat timer alive across unexpected defects; timeout will still fire on later ticks.
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  private isFastRoute(): boolean {
    if (this.cloud) return false;
    const base = this.activeBase();
    if (!base) return false;
    const kind = directHostKind(urlHostname(base));
    return kind === 'loopback' || kind === 'lan';
  }

  private isLoopbackTarget(): boolean {
    if (this.cloud) return false;
    const base = this.activeBase() || this.recoveryBase;
    return !!base && directHostKind(urlHostname(base)) === 'loopback';
  }

  private probeTimeoutForRoute(backgroundDurationMs: number): number {
    if (backgroundDurationMs >= 10000) return LONG_BACKGROUND_PROBE_TIMEOUT_MS;
    if (this.isFastRoute()) return LOCAL_PROBE_TIMEOUT_MS;
    return REMOTE_PROBE_TIMEOUT_MS;
  }

  private async probeLiveSocket(timeoutMs: number, fastFailOnHttp: boolean = false): Promise<boolean> {
    if (!this.ready || !this.rpc) return false;
    if (this.probing) return this.probing;
    const rpc = this.rpc;
    const generation = this.generation;
    const framesBefore = this.inboundFrames;
    const base = this.activeBase();
    const envId = this.activeEnvironmentId();
    const startedAt = Date.now();
    let run: Promise<boolean> | undefined = undefined;
    run = new Promise<boolean>((resolve) => {
      let settled = false;
      let httpDelayTimer = 0;
      let silentTimer = 0;
      const finish = (alive: boolean): void => {
        if (settled) return;
        settled = true;
        if (httpDelayTimer) { clearTimeout(httpDelayTimer); httpDelayTimer = 0; }
        if (silentTimer) { clearTimeout(silentTimer); silentTimer = 0; }
        if (this.probeInboundNotify === onInbound) this.probeInboundNotify = undefined;
        if (this.probing === run) this.probing = undefined;
        resolve(alive);
      };
      const isCurrent = (): boolean => generation === this.generation && this.rpc === rpc && this.ready;
      const onInbound = (): void => {
        if (!isCurrent()) { finish(false); return; }
        if (this.inboundFrames > framesBefore) finish(true);
      };
      this.probeInboundNotify = onInbound;

      if (base && timeoutMs > SILENT_SOCKET_HTTP_DELAY_MS) {
        httpDelayTimer = setTimeout(() => {
          httpDelayTimer = 0;
          if (settled || !isCurrent() || this.inboundFrames > framesBefore) return;
          void this.probeRoute(base, envId, Math.min(2500, timeoutMs)).then((result: RouteProbeResult) => {
            if (settled || !isCurrent()) return;
            if (this.inboundFrames > framesBefore) { finish(true); return; }
            if (!result.ok) return;
            if (fastFailOnHttp) { finish(false); return; }
            const remaining = REMOTE_SILENT_SOCKET_AFTER_MS - (Date.now() - startedAt);
            if (remaining <= 0) { finish(false); return; }
            silentTimer = setTimeout(() => {
              silentTimer = 0;
              if (settled) return;
              finish(isCurrent() && this.inboundFrames > framesBefore);
            }, remaining) as number;
          }).catch(() => {});
        }, SILENT_SOCKET_HTTP_DELAY_MS) as number;
      }

      const empty: EmptyPayload = {};
      const probeSentAt = Date.now();
      void rpc.request('server.probe', empty, undefined, timeoutMs, false).then((result: Object) => {
        if (isCurrent() && result !== null && result !== undefined && typeof result === 'object' && !Array.isArray(result)) {
          const probeRow = result as Record<string, Object>;
          const envId = this.activeEnvironmentId();
          if (typeof probeRow.serverTime === 'string' && envId) {
            recordServerClock(envId, probeRow.serverTime, probeSentAt, Date.now());
          }
        }
        finish(isCurrent());
      }).catch((error: Error) => {
        // A known RPC exit (e.g. an older host without server.probe) still proves the socket is alive.
        if (error instanceof RpcFailure && error.known && isCurrent()) {
          finish(true);
          return;
        }
        finish(isCurrent() && this.inboundFrames > framesBefore);
      });
    });
    this.probing = run;
    return run;
  }

  enterBackground(): void {
    this.inBackground = true;
    clearInterval(this.timer); this.timer = 0;
    clearTimeout(this.retryTimer); this.retryTimer = 0;
    clearTimeout(this.cloudRenewal); this.cloudRenewal = 0;
    clearTimeout(this.directDpopRenewal); this.directDpopRenewal = 0;
    clearTimeout(this.shellRetryTimer); this.shellRetryTimer = 0;
    clearTimeout(this.threadRetryTimer); this.threadRetryTimer = 0;
    this.stopWorkflowSubscriptions(true);
    this.stopLinkedThreadRefreshSubscriptions(true);
  }

  suspend(): void {
    const wanted = this.resumeWanted;
    this.disconnect('后台已暂停连接，任务在服务端继续', false, false);
    this.resumeWanted = wanted;
  }

  private isNonRecoverableError(error: Object | undefined): boolean {
    if (error instanceof ConnectApprovalPendingError) return false;
    if (error instanceof CloudSessionExpiredError) return true;
    if (error instanceof ServerConfigIncompatibleError) return true;
    if (error instanceof HttpFailure) {
      return error.status === 400 || error.status === 401 || error.status === 403 ||
        error.status === 404 || error.status === 426;
    }
    const errMsg = error instanceof Error ? (error.message || '') : String(error || '');
    return errMsg.includes('没有此服务器的有效会话') ||
      errMsg.includes('服务器身份') || errMsg.includes('身份不一致') || errMsg.includes('不兼容') ||
      errMsg.includes('DPoP') || errMsg.includes('配对') || errMsg.includes('账号已切换') ||
      errMsg.includes('登录已过期') || errMsg.includes('登录已失效') || errMsg.includes('拒绝了此设备') ||
      errMsg.includes('鉴权失败') || errMsg.includes('权限不足') ||
      errMsg.includes('HTTP 400') || errMsg.includes('HTTP 401') || errMsg.includes('HTTP 403') ||
      errMsg.includes('HTTP 404') || errMsg.includes('HTTP 426') ||
      errMsg.includes('路径已移除') || errMsg.includes('环境不存在') || errMsg.includes('请先启用环境') ||
      errMsg.includes('无效访问凭据') || errMsg.includes('无效凭据有效期') || errMsg.includes('票据无效');
  }

  private handleReconnectFailure(error: Object | undefined): void {
    if (this.ready || !this.resumeWanted) return;
    const errMsg = error instanceof Error && error.message ? error.message : '连接意外失败，正在重试';
    if (this.isNonRecoverableError(error)) {
      this.resumeWanted = false;
      clearTimeout(this.retryTimer); this.retryTimer = 0;
      this.status = errMsg;
      this.emitUpdate();
      this.notifySessionWaiters();
      return;
    }
    if (this.connectionsPending === 0 && this.retryTimer === 0) {
      this.retryFailureCount++;
      this.lastConnectionError = errMsg;
      this.status = errMsg;
      this.emitUpdate();
      this.retry(this.computeRetryDelay(false));
    }
  }

  handleNetworkStatus(offline: boolean): void {
    const changed = this.networkOffline !== offline;
    this.networkOffline = offline;
    if (offline) {
      if (!this.isLoopbackTarget()) {
        clearTimeout(this.retryTimer); this.retryTimer = 0;
      }
      if (changed) this.emitUpdate();
      return;
    }
    this.retryFailureCount = 0;
    if (this.inBackground) {
      if (changed) this.emitUpdate();
      return;
    }
    if (this.ready && this.rpc) {
      void this.handleNetworkPathChange().catch((error: Error) => this.handleReconnectFailure(error));
      return;
    }
    if (this.resumeWanted && this.connectionsPending === 0) {
      clearTimeout(this.retryTimer); this.retryTimer = 0;
      void this.reconnectAttempt(0).catch((error: Error) => this.handleReconnectFailure(error));
      return;
    }
    if (changed) this.emitUpdate();
  }

  async handleNetworkPathChange(): Promise<void> {
    this.networkOffline = false;
    this.retryFailureCount = 0;
    if (this.inBackground || !this.resumeWanted) return;
    if (this.ready && this.rpc) {
      let alive = false;
      try {
        alive = await this.probeLiveSocket(this.probeTimeoutForRoute(0), this.isFastRoute());
      } catch (_) {
        alive = false;
      }
      if (alive) {
        if (!this.shell.liveSynced && !this.shellChunk) {
          try { this.subscribeShell(); } catch (_) { this.scheduleShellResubscribe(this.generation); }
        }
        if (this.thread && !this.threadChunk && !this.watchingThreadId && !this.resumingWatchThreadId &&
          !this.mutating && !this.launching) {
          void this.watch(this.thread.threadId).catch(() => {});
        }
        this.emitUpdate();
        return;
      }
      if (!this.resumeWanted || this.inBackground) return;
    }
    if (this.connectionsPending === 0) {
      clearTimeout(this.retryTimer); this.retryTimer = 0;
      try {
        await this.reconnectAttempt(0);
      } catch (error) {
        this.handleReconnectFailure(error as Object);
      }
    }
  }

  async resume(backgroundDurationMs: number = 0): Promise<void> {
    this.inBackground = false;
    this.retryFailureCount = backgroundDurationMs < 10000 && this.retryFailureCount >= 3 ? 2 : 0;
    this.retryDelay = 1000;
    try {
      await this.reconnectAttempt(backgroundDurationMs);
    } catch (error) {
      this.handleReconnectFailure(error as Object);
    }
  }

  private async reconnectAttempt(backgroundDurationMs: number = 0): Promise<void> {
    clearTimeout(this.retryTimer); this.retryTimer = 0;
    if (!this.resumeWanted) return;
    if (this.networkOffline && !this.isLoopbackTarget()) {
      this.emitUpdate();
      return;
    }
    if (this.ready && this.rpc) {
      this.startHeartbeat(this.rpc, this.generation);
      const probeTimeout = this.probeTimeoutForRoute(backgroundDurationMs);
      const fastFailOnHttp = backgroundDurationMs >= 10000 || this.isFastRoute();
      let alive = false;
      try {
        alive = await this.probeLiveSocket(probeTimeout, fastFailOnHttp);
      } catch (_) {
        alive = false;
      }
      if (alive) {
        if (!this.shell.liveSynced) {
          try { this.subscribeShell(); } catch (_) { this.scheduleShellResubscribe(this.generation); }
        }
        if (this.thread && !this.threadChunk && !this.watchingThreadId && !this.resumingWatchThreadId &&
          !this.mutating && !this.launching) {
          void this.watch(this.thread.threadId).catch(() => {});
        }
        if (this.cloud) this.scheduleCloudRenewal(this.generation);
        else if (this.saved?.kind === 'dpop') this.scheduleDirectDpopRenewal(this.generation);
        this.emitUpdate();
        return;
      }
      if (!this.resumeWanted || this.inBackground) return;
    } else if (this.connectionsPending > 0) {
      if (backgroundDurationMs < 10000) return;
      const wanted = this.resumeWanted;
      this.disconnect('正在重新连接', false, false, true);
      this.resumeWanted = wanted;
    }
    try {
      if (this.reconnectSavedRoutes) {
        await this.reconnectSavedRoutes();
        return;
      }
      if (this.cloud) {
        await this.connectCloud();
        return;
      }
      const saved = this.store ? await this.store.load() : this.saved;
      if (saved && (saved.kind === 'dpop' || saved.expiresAt > Date.now())) {
        await this.connect(saved.base);
      } else if (this.resumeWanted) {
        this.handleReconnectFailure(new Error('没有此服务器的有效会话，请输入新配对凭据'));
      }
    } catch (error) {
      this.handleReconnectFailure(error as Object);
    }
  }

  private computeRetryDelay(fastDropRetry: boolean): number {
    if (this.approvalPendingCode) {
      return 4000;
    }
    if (fastDropRetry) {
      return Math.max(100, Math.round(SESSION_LOSS_RETRY_DELAY_MS * (0.5 + Math.random() * 0.5)));
    }
    const expStep = Math.max(0, this.retryFailureCount - 1);
    const baseDelay = Math.min(1000 * Math.pow(2, Math.min(expStep, 7)), RETRY_BACKOFF_MAX_MS);
    return Math.max(250, Math.round(baseDelay * (0.5 + Math.random() * 0.5)));
  }

  private retry(delayMs: number): void {
    const hasReconnectSource = !!this.reconnectSavedRoutes || !!this.cloud || !!this.store ||
      (!!this.saved && (this.saved.kind === 'dpop' || this.saved.expiresAt > Date.now()));
    if (this.inBackground || !this.resumeWanted || !hasReconnectSource) return;
    if (this.networkOffline && !this.isLoopbackTarget()) return;
    this.retryDelay = delayMs;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = 0;
      void this.reconnectAttempt(0).catch((error: Error) => this.handleReconnectFailure(error));
    }, delayMs);
  }

  private async saveRecovery(): Promise<void> {
    if (this.recovery && this.recoveryStore) await this.recoveryStore.save(this.recovery);
  }

  async acknowledgeUnknown(): Promise<void> {
    if (this.mutating || !this.reconciled || !this.recovery) throw new Error('请先同步原会话并核对结果');
    const pending = this.recovery;
    this.recovery = { base: pending.base, environmentId: pending.environmentId, threadId: pending.threadId, pendingId: '', pendingKind: '' };
    try { await this.saveRecovery(); } catch (error) { this.recovery = pending; throw error as Error; }
    this.status = '已确认核对，允许手动提交新请求'; this.onUpdate();
  }

  private notifySessionWaiters(): void {
    if (this.sessionWaiters.size === 0) return;
    const waiters = Array.from(this.sessionWaiters);
    this.sessionWaiters.clear();
    for (const wake of waiters) {
      try { wake(); } catch (_) {}
    }
  }

  private notifyThreadSequenceWaiters(): void {
    if (this.threadSequenceWaiters.size === 0) return;
    const waiters = Array.from(this.threadSequenceWaiters);
    this.threadSequenceWaiters.clear();
    for (const wake of waiters) {
      try { wake(); } catch (_) {}
    }
  }

  private hasQueuedRunRecord(threadId: string, runId: string): boolean {
    if (!this.thread || this.thread.threadId !== threadId || this.thread.cursor < 0) return false;
    return this.thread.runs.some((run: Record<string, Object>) => run.id === runId);
  }

  private queuedRunMatchesModelSelection(threadId: string, runId: string, expected: ModelSelection): boolean {
    if (!this.thread || this.thread.threadId !== threadId || this.thread.cursor < 0) return false;
    const updatedRun = this.thread.runs.find((run: Record<string, Object>) => run.id === runId);
    if (!updatedRun) return false;
    const msgId = typeof updatedRun.userMessageId === 'string' ? updatedRun.userMessageId : '';
    const updatedMsg = msgId
      ? this.thread.messageRecords.find((msg: Record<string, Object>) => msg.id === msgId)
      : undefined;
    if (updatedMsg !== undefined && updatedMsg.followsThreadSelection === true) return false;
    return sameModelSelection(parseModelSelection(updatedRun.modelSelection), expected);
  }

  private waitForQueuedEditVerification(
    threadId: string,
    runId: string,
    expected: ModelSelection,
    minSequence: number,
    timeoutMs: number
  ): Promise<void> {
    const settled = (): boolean => {
      if (!this.ready) return true;
      if (!this.thread || this.thread.threadId !== threadId) return false;
      if (this.thread.cursor < 0) return false;
      if (this.queuedRunMatchesModelSelection(threadId, runId, expected)) return true;
      if (minSequence > 0 && this.thread.cursor >= minSequence) return true;
      return false;
    };
    if (settled()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      let done = false;
      let timer: number = 0;
      const finish = (): void => {
        if (done) return;
        done = true;
        if (timer) { clearTimeout(timer); timer = 0; }
        this.threadSequenceWaiters.delete(check);
        resolve();
      };
      const check = (): void => {
        if (settled()) {
          finish();
          return;
        }
        this.threadSequenceWaiters.add(check);
      };
      timer = setTimeout(finish, timeoutMs) as number;
      this.threadSequenceWaiters.add(check);
    });
  }

  private waitForReplacementSession(previousRpc: RpcClient, expectedEnvironmentId: string): Promise<RpcClient | undefined> {
    const currentReplacement = (): RpcClient | undefined => {
      if (this.ready && this.rpc && this.rpc !== previousRpc) {
        if (expectedEnvironmentId && this.activeEnvironmentId() && this.activeEnvironmentId() !== expectedEnvironmentId) {
          return undefined;
        }
        return this.rpc;
      }
      return undefined;
    };
    const isStopped = (): boolean => {
      if (this.ready && this.rpc && this.rpc !== previousRpc) {
        return !!expectedEnvironmentId && !!this.activeEnvironmentId() && this.activeEnvironmentId() !== expectedEnvironmentId;
      }
      return !this.resumeWanted && this.connectionsPending === 0 && this.retryTimer === 0;
    };
    const readyNow = currentReplacement();
    if (readyNow) return Promise.resolve(readyNow);
    if (isStopped()) return Promise.resolve(undefined);
    return new Promise<RpcClient | undefined>((resolve) => {
      const onStateChange = (): void => {
        const replacement = currentReplacement();
        if (replacement) {
          resolve(replacement);
          return;
        }
        if (isStopped()) {
          resolve(undefined);
          return;
        }
        this.sessionWaiters.add(onStateChange);
      };
      this.sessionWaiters.add(onStateChange);
    });
  }

  private mutationWriteReadOnlyReason(method: string, payload: Object): string {
    if (method !== 'orchestration.dispatchCommand') return '';
    const row = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, Object>
      : undefined;
    if (!row) return '';
    const type = typeof row.type === 'string' ? row.type : '';
    const isThreadWrite = type === 'message.dispatch' ||
      type === 'queued-run.edit' ||
      type === 'queued-run.start' ||
      type === 'queued-run.resume' ||
      type === 'queued-run.promote' ||
      type === 'queued-run.delete' ||
      type === 'queued-run.reorder';
    if (!isThreadWrite) return '';
    const tid = typeof row.threadId === 'string' ? row.threadId.trim() : '';
    return this.threadReadOnlyReason(tid);
  }

  private async mutate(method: string, payload: Object, id: string, kind: string, launchOwned: boolean = false,
    resendOnSocketLoss: boolean = false): Promise<Record<string, Object>> {
    let rpc: RpcClient;
    try {
      rpc = this.requireRpc();
    } catch (error) {
      throw new PreSendMutationError((error as Error).message);
    }
    const permVerdict = this.checkRpcPermission(method, payload);
    if (permVerdict.status === 'denied') {
      throw new PreSendMutationError('此连接缺少必需权限：' + permVerdict.missingScopes.join(', '));
    }
    const preReadOnly = this.mutationWriteReadOnlyReason(method, payload);
    if (preReadOnly) {
      throw new PreSendMutationError(preReadOnly);
    }
    if (this.launching && !launchOwned) throw new PreSendMutationError('新任务正在提交，请稍候');
    if (this.mutating || this.recovery?.pendingId) throw new PreSendMutationError('上次提交结果未知，请同步原会话并核对结果');
    if (!this.recovery) throw new PreSendMutationError('请先选择会话');
    const expectedEnvironmentId = this.recovery.environmentId || this.activeEnvironmentId();
    const previous: RecoveryState = {
      base: this.recovery.base,
      environmentId: this.recovery.environmentId,
      threadId: this.recovery.threadId,
      pendingId: this.recovery.pendingId,
      pendingKind: this.recovery.pendingKind
    };
    this.mutating = true;
    this.awaitingResend = false;
    this.reconciled = false;
    this.recovery = {
      base: previous.base,
      environmentId: previous.environmentId,
      threadId: previous.threadId,
      pendingId: id,
      pendingKind: kind
    };
    let sent = false;
    let response: Object = {} as EmptyPayload;
    const timeoutMs = resendOnSocketLoss ? MESSAGE_DISPATCH_TIMEOUT_MS : 30000;
    try {
      try {
        await this.saveRecovery(); // Commit the marker before any modifying request leaves the device.
      } catch (error) {
        if (method === 'orchestration.launchThread') {
          this.recovery = undefined;
          this.thread = undefined;
          if (this.recoveryStore) {
            try { await this.recoveryStore.clear(); } catch (_) {}
          }
        } else {
          this.recovery = previous;
        }
        throw new PreSendMutationError('无法保存提交保护记录，未发送任何请求：' + (error as Error).message);
      }
      for (let resends = 0; ; resends += 1) {
        if (rpc !== this.rpc) {
          if (!resendOnSocketLoss || resends >= MAX_LOST_TRANSPORT_RESENDS) {
            if (!sent) {
              this.recovery = previous;
              try { await this.saveRecovery(); } catch (_) {}
              throw new PreSendMutationError('连接已变更，未发送请求，请重新操作');
            }
            throw new Error('连接已变更，请同步原会话核对');
          }
          this.awaitingResend = true;
          this.status = '连接已断开，重连后将自动重发';
          this.onUpdate();
          const replacement = await this.waitForReplacementSession(rpc, expectedEnvironmentId);
          this.awaitingResend = false;
          if (!replacement) {
            if (!sent) {
              this.recovery = previous;
              try { await this.saveRecovery(); } catch (_) {}
              throw new PreSendMutationError('连接已变更，未发送请求，请重新操作');
            }
            throw new Error('连接已变更，请同步原会话核对');
          }
          rpc = replacement;
        }
        try {
          const liveReadOnly = this.mutationWriteReadOnlyReason(method, payload);
          if (liveReadOnly) {
            if (!sent) {
              this.recovery = previous;
              try { await this.saveRecovery(); } catch (_) {}
              throw new PreSendMutationError(liveReadOnly);
            }
            throw new Error(liveReadOnly);
          }
          const livePerm = this.checkRpcPermission(method, payload);
          if (livePerm.status === 'denied') {
            const msg = '此连接缺少必需权限：' + livePerm.missingScopes.join(', ');
            if (!sent) {
              this.recovery = previous;
              try { await this.saveRecovery(); } catch (_) {}
              throw new PreSendMutationError(msg);
            }
            throw new Error(msg);
          }
          sent = true;
          response = await rpc.request(method, payload, undefined, timeoutMs, false);
          if (rpc !== this.rpc) throw new Error('连接已变更，请核对原会话');
          break;
        } catch (error) {
          const knownRefusal = error instanceof RpcFailure && error.known;
          const lostTransport = !knownRefusal && (rpc !== this.rpc || !this.ready);
          if (!resendOnSocketLoss || !lostTransport || resends >= MAX_LOST_TRANSPORT_RESENDS) {
            throw error as Error;
          }
          this.awaitingResend = true;
          this.status = '连接已断开，等待重连后重发';
          this.onUpdate();
          const replacement = await this.waitForReplacementSession(rpc, expectedEnvironmentId);
          this.awaitingResend = false;
          if (!replacement) throw error as Error;
          rpc = replacement;
        }
      }
      if (method === 'orchestration.launchThread' && record(response).threadId !== this.recovery?.threadId) throw new Error('新任务响应身份不一致，请核对原会话');
      const pending = this.recovery;
      this.recovery = { base: pending.base, environmentId: pending.environmentId, threadId: pending.threadId, pendingId: '', pendingKind: '' };
      try { await this.saveRecovery(); } catch (error) { this.recovery = pending; throw error as Error; }
      return record(response);
    } catch (error) {
      // An explicit launch or secret-answer refusal proves the server did not accept the request;
      // keep transport failures and ambiguous post-write `record_failed` errors pending for reconciliation.
      if (sent && error instanceof RpcFailure && error.known && this.recovery &&
        (method === 'orchestration.launchThread' ||
          (method === 'secrets.answerRequest' && this.recovery.pendingId === id &&
            error.errorReason !== 'record_failed') ||
          (method === 'orchestration.dispatchCommand' &&
            record(payload).type === 'queued-run.edit' &&
            this.recovery.pendingId === id))) {
        const rejected = this.recovery;
        this.recovery = { base: rejected.base, environmentId: rejected.environmentId, threadId: rejected.threadId, pendingId: '', pendingKind: '' };
        try { await this.saveRecovery(); } catch (_) { this.recovery = rejected; }
        this.reconciled = true;
      }
      throw error as Error;
    } finally {
      this.awaitingResend = false;
      this.mutating = false;
      const deferred = this.deferredResumeThreadId;
      this.deferredResumeThreadId = '';
      this.onUpdate();
      if (deferred && !launchOwned && this.ready && !this.threadChunk && !this.watchingThreadId &&
        !this.resumingWatchThreadId && !this.launching) {
        void this.watch(deferred).catch(() => {});
      }
    }
  }
  attachment: Attachment | undefined = undefined;
  attachments: Attachment[] = [];
  attachmentWriteError: string = '';
  private uploadRequest: http.HttpRequest | undefined = undefined;
  private attachmentDraftScope: string = '';
  private attachmentScopeRevision: number = 0;
  get draftScope(): string { return this.attachmentDraftScope; }
  set draftScope(value: string) {
    if (value === this.attachmentDraftScope) return;
    this.attachmentDraftScope = value;
    this.attachmentScopeRevision++;
  }
  captureAttachmentTarget(requireLiveConnection: boolean = true): () => boolean {
    const generation = this.generation;
    const revision = this.attachmentScopeRevision;
    const environment = this.activeEnvironmentId();
    const base = this.activeBase();
    const thread = this.thread;
    const recoveryThread = this.recovery?.threadId;
    const draft = this.draftScope;
    return (): boolean => this.attachmentScopeRevision === revision &&
      (!requireLiveConnection || (this.generation === generation && this.activeEnvironmentId() === environment &&
        this.activeBase() === base && (!!draft || (this.thread === thread && this.recovery?.threadId === recoveryThread))));
  }
  get uploadEnvironmentId(): string { return this.activeEnvironmentId(); }
  private attachmentThread: string = '';
  recoveredMessageId: string = '';

  private async withDirectDpopLock<T>(key: string, action: () => Promise<T>): Promise<T> {
    const previous = this.directDpopLocks.get(key) || Promise.resolve();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => gate);
    this.directDpopLocks.set(key, tail);
    await previous;
    try {
      return await action();
    } finally {
      release();
      if (this.directDpopLocks.get(key) === tail) this.directDpopLocks.delete(key);
    }
  }

  private async signDirectDpopProof(method: string, target: string, accessToken?: string): Promise<string> {
    if (!this.dpop) throw new Error('设备 DPoP 密钥不可用，无法完成鉴权');
    try {
      return await this.dpop.prove(method, target, accessToken);
    } catch (_) {
      throw new Error('无法生成设备 DPoP 鉴权证明');
    }
  }

  private isBlockedDirectDpopError(error: Error): boolean {
    if (error instanceof HttpFailure) {
      return error.status === 400 || error.status === 401 || error.status === 403 || error.status === 404;
    }
    const msg = error.message || '';
    return msg.includes('无效') || msg.includes('不可用') || msg.includes('无法生成设备 DPoP') ||
      msg.includes('没有此服务器的有效会话');
  }

  private async ensureDirectDpopToken(seed: SavedSession, rejectedToken?: string,
    persist: boolean = true, expectedGeneration?: number): Promise<SavedSession> {
    const startGeneration = expectedGeneration !== undefined ? expectedGeneration : this.generation;
    const key = seed.base + '\n' + seed.environmentId;
    return this.withDirectDpopLock(key, async (): Promise<SavedSession> => {
      if (persist && this.generation !== startGeneration) {
        throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
      }
      let current: SavedSession = seed;
      if (persist && this.ready && this.saved && this.saved.kind === 'dpop' &&
        this.saved.base === seed.base && this.saved.environmentId === seed.environmentId &&
        (current.token === rejectedToken || this.saved.expiresAt >= current.expiresAt)) {
        current = this.saved;
      }
      if (current.token !== rejectedToken &&
        current.expiresAt - DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS > Date.now()) {
        return current;
      }
      let storedBeforeRenewal: SavedSession | undefined = undefined;
      if (persist && this.store) {
        try {
          const stored = await this.store.load(seed.base);
          storedBeforeRenewal = stored;
          if (this.generation !== startGeneration) {
            throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
          }
          if (stored && stored.kind === 'dpop' &&
            stored.base === seed.base && stored.environmentId === seed.environmentId) {
            if (stored.token !== rejectedToken &&
              stored.expiresAt - DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS > Date.now()) {
              if (this.ready && this.saved && this.saved.base === stored.base &&
                this.saved.environmentId === stored.environmentId) {
                this.saved = stored;
              }
              return stored;
            }
            if (current.token === rejectedToken || stored.expiresAt > current.expiresAt) current = stored;
          }
        } catch (error) {
          if (this.generation !== startGeneration) throw error as Error;
        }
      }
      if (persist && this.generation !== startGeneration) {
        throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
      }
      const renewedFromToken = current.token;
      const expectedStoredToken = storedBeforeRenewal !== undefined ? storedBeforeRenewal.token : undefined;
      const proof = await this.signDirectDpopProof('POST', current.base + '/oauth/token');
      if (persist && this.generation !== startGeneration) {
        throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
      }
      const headers: Record<string, string> = { 'DPoP': proof };
      const auth = record(await this.rawHttpJson(current.base, '/oauth/token',
        http.RequestMethod.POST, tokenRenewalForm(current.token), '', false, 10000, headers));
      const accessToken = text(auth.access_token);
      if (auth.token_type !== 'DPoP' || !accessToken) {
        throw new Error('环境返回了无效的 DPoP 续期令牌');
      }
      if (typeof auth.expires_in !== 'number' || !Number.isFinite(auth.expires_in) || auth.expires_in <= 0) {
        throw new Error('无效凭据有效期');
      }
      const renewed: SavedSession = {
        base: current.base,
        environmentId: current.environmentId,
        token: accessToken,
        expiresAt: Date.now() + auth.expires_in * 1000,
        kind: 'dpop'
      };
      if (persist) {
        if (this.generation !== startGeneration) {
          throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
        }
        if (this.store) {
          const latest = await this.store.load(renewed.base);
          if (this.generation !== startGeneration) {
            throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
          }
          const matchesPriorStore = expectedStoredToken !== undefined
            ? (latest !== undefined && latest.base === renewed.base &&
              latest.environmentId === renewed.environmentId && latest.token === expectedStoredToken)
            : latest === undefined;
          if (!matchesPriorStore) {
            throw new Error('凭据已更新或移除，已放弃过期 DPoP 续期写入');
          }
          await this.store.save(renewed);
          if (this.generation !== startGeneration) {
            throw new Error('连接已变更，已放弃过期 DPoP 续期写入');
          }
        }
        if (this.ready && this.saved && this.saved.base === renewed.base &&
          this.saved.environmentId === renewed.environmentId &&
          this.saved.token === renewedFromToken &&
          this.generation === startGeneration) {
          this.saved = renewed;
        }
      }
      return renewed;
    });
  }

  private async rawHttpJson(base: string, path: string, method: http.RequestMethod,
    body: string = '', authorization: string = '', json: boolean = false,
    timeoutMs: number = 10000, extraHeaders?: Record<string, string>): Promise<Object> {
    const request = http.createHttp();
    try {
      const headers: Record<string, string> = { 'Accept': 'application/json' };
      if (authorization) headers['Authorization'] = authorization;
      if (body) headers['Content-Type'] = json ? 'application/json' : 'application/x-www-form-urlencoded';
      if (extraHeaders) {
        for (const key of Object.keys(extraHeaders)) headers[key] = extraHeaders[key];
      }
      const options: http.HttpRequestOptions = withDirectProxyPolicy(base, {
        method, header: headers, connectTimeout: Math.min(timeoutMs, 10000), readTimeout: timeoutMs,
        usingCache: false, maxRedirects: 0, expectDataType: http.HttpDataType.STRING
      });
      // NetworkKit rejects an explicitly empty POST extraData with parameter error 401.
      if (body) options.extraData = body;
      const response = await request.request(base + path, options);
      if (response.responseCode < 200 || response.responseCode >= 300) throw new HttpFailure(response.responseCode);
      return JSON.parse(response.result as string) as Object;
    } catch (error) {
      if (error instanceof HttpFailure) throw error as Error;
      const code = (error as BusinessError).code;
      throw new Error(formatHttpNetworkError(path, base, typeof code === 'number' ? code : undefined));
    } finally {
      request.destroy();
    }
  }

  private async directDpopHttpJson(base: string, path: string, method: http.RequestMethod,
    body: string = '', json: boolean = false, timeoutMs: number = 10000,
    extraHeaders?: Record<string, string>): Promise<Object> {
    const requestGen = this.generation;
    const initial = this.saved;
    if (!initial || initial.kind !== 'dpop' || initial.base !== base) {
      throw new Error('没有此服务器的有效会话，请输入新配对凭据');
    }
    let session = await this.ensureDirectDpopToken(initial, undefined, true, requestGen);
    const send = async (current: SavedSession): Promise<Object> => {
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期请求');
      const proof = await this.signDirectDpopProof(method as string, base + path, current.token);
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期请求');
      const headers: Record<string, string> = {};
      if (extraHeaders) {
        for (const key of Object.keys(extraHeaders)) headers[key] = extraHeaders[key];
      }
      headers['DPoP'] = proof;
      return this.rawHttpJson(base, path, method, body, 'DPoP ' + current.token, json, timeoutMs, headers);
    };
    try {
      return await send(session);
    } catch (error) {
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期请求');
      if (!(error instanceof HttpFailure) || error.status !== 401) throw error as Error;
      session = await this.ensureDirectDpopToken(session, session.token, true, requestGen);
      return send(session);
    }
  }

  private async issueDirectDpopRpcTicket(base: string, token: string): Promise<string> {
    const rpcPath = '/api/auth/websocket-ticket/rpc';
    const rpcProof = await this.signDirectDpopProof('POST', base + rpcPath, token);
    const rpcHeaders: Record<string, string> = { 'DPoP': rpcProof };
    try {
      const result = await this.rawHttpJson(base, rpcPath, http.RequestMethod.POST, '', 'DPoP ' + token,
        false, 10000, rpcHeaders);
      return text(record(result).ticket);
    } catch (error) {
      if (!(error instanceof HttpFailure) || error.status !== 404) throw error as Error;
      const barePath = '/api/auth/websocket-ticket';
      const bareProof = await this.signDirectDpopProof('POST', base + barePath, token);
      const bareHeaders: Record<string, string> = { 'DPoP': bareProof };
      const result = await this.rawHttpJson(base, barePath, http.RequestMethod.POST, '', 'DPoP ' + token,
        false, 10000, bareHeaders);
      return text(record(result).ticket);
    }
  }

  private async resolveDirectDpopSocketUrl(seed: SavedSession, persistRenewal: boolean,
    generation: number): Promise<DirectDpopSocketResult> {
    let active = await this.ensureDirectDpopToken(seed, undefined, persistRenewal, generation);
    if (generation !== this.generation) return { url: '', session: active };
    let ticket = '';
    try {
      ticket = await this.issueDirectDpopRpcTicket(active.base, active.token);
    } catch (error) {
      if (generation !== this.generation) return { url: '', session: active };
      if (!(error instanceof HttpFailure) || error.status !== 401) throw error as Error;
      // A token the host refuses before its expiry (e.g. clock jump) renews once.
      active = await this.ensureDirectDpopToken(active, active.token, persistRenewal, generation);
      if (generation !== this.generation) return { url: '', session: active };
      ticket = await this.issueDirectDpopRpcTicket(active.base, active.token);
    }
    if (!ticket || ticket.length > 8192) throw new Error('WebSocket 票据无效');
    const upgradeProof = await this.signDirectDpopProof('GET', active.base + '/ws', ticket);
    return { url: socketUrl(active.base, ticket, upgradeProof), session: active };
  }

  private async httpJson(base: string, path: string, method: http.RequestMethod,
    body: string = '', token: string = '', json: boolean = false,
    cloudAuth: boolean = false, timeoutMs?: number,
    extraHeaders?: Record<string, string>): Promise<Object> {
    if (cloudAuth && this.cloud) {
      return timeoutMs !== undefined
        ? this.cloud.requestJson(path, method, body, json, extraHeaders, true, timeoutMs)
        : this.cloud.requestJson(path, method, body, json, extraHeaders, true);
    }
    const directTimeoutMs = timeoutMs !== undefined ? timeoutMs : 10000;
    if (token && this.saved && this.saved.kind === 'dpop' && this.saved.base === base) {
      return this.directDpopHttpJson(base, path, method, body, json, directTimeoutMs, extraHeaders);
    }
    return this.rawHttpJson(base, path, method, body, token ? 'Bearer ' + token : '', json, directTimeoutMs, extraHeaders);
  }

  private async rawVoiceHttp(
    base: string,
    path: string,
    method: http.RequestMethod,
    body: string | ArrayBuffer | undefined,
    authorization: string,
    contentType: string,
    timeoutMs: number,
    extraHeaders?: Record<string, string>,
    signal?: VoiceAbortSignal
  ): Promise<Object> {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    const request = http.createHttp();
    let unsubscribeAbort: (() => void) | undefined = undefined;
    let destroyed = false;
    const destroyOnce = (): void => {
      if (destroyed) return;
      destroyed = true;
      try { request.destroy(); } catch (_) {}
    };
    try {
      const headers: Record<string, string> = { 'Accept': 'application/json' };
      if (authorization) headers['Authorization'] = authorization;
      if (extraHeaders) {
        for (const key of Object.keys(extraHeaders)) headers[key] = extraHeaders[key];
      }
      const options: http.HttpRequestOptions = withDirectProxyPolicy(base, {
        method,
        header: headers,
        connectTimeout: Math.min(timeoutMs, 15000),
        readTimeout: timeoutMs,
        usingCache: false,
        maxRedirects: 0,
        expectDataType: http.HttpDataType.STRING
      });
      if (body !== undefined) {
        if (typeof body === 'string') {
          if (body.length > 0) {
            options.extraData = body;
            if (contentType) headers['Content-Type'] = contentType;
          }
        } else {
          options.extraData = body;
          headers['Content-Type'] = contentType || 'application/octet-stream';
        }
      }
      const pending = request.request(base + path, options);
      let response: http.HttpResponse;
      if (signal) {
        void pending.catch(() => {});
        let rejectAbort: ((reason: Error) => void) | undefined = undefined;
        const abortPromise = new Promise<http.HttpResponse>((_resolve, reject) => {
          rejectAbort = reject;
        });
        unsubscribeAbort = signal.onAbort(() => {
          destroyOnce();
          if (rejectAbort) rejectAbort(new VoiceCancelledError() as Error);
        });
        response = await Promise.race([pending, abortPromise]);
      } else {
        response = await pending;
      }
      if (signal && signal.aborted) throw new VoiceCancelledError();
      const rawBody = typeof response.result === 'string' ? response.result : '';
      if (response.responseCode < 200 || response.responseCode >= 300) {
        throw parseEnvironmentHttpError(response.responseCode, rawBody);
      }
      if (response.responseCode === 204 || !rawBody.trim()) {
        const empty: Record<string, Object> = {};
        return empty;
      }
      return JSON.parse(rawBody) as Object;
    } catch (error) {
      if (error instanceof VoiceCancelledError) throw error as VoiceCancelledError;
      if (error instanceof EnvironmentHttpError) throw error as EnvironmentHttpError;
      const code = (error as BusinessError).code;
      throw new Error(formatHttpNetworkError(path, base, typeof code === 'number' ? code : undefined));
    } finally {
      if (unsubscribeAbort) {
        unsubscribeAbort();
        unsubscribeAbort = undefined;
      }
      destroyOnce();
    }
  }

  private async directDpopVoiceHttp(
    base: string,
    path: string,
    method: http.RequestMethod,
    body: string | ArrayBuffer | undefined,
    contentType: string,
    timeoutMs: number,
    signal?: VoiceAbortSignal
  ): Promise<Object> {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    const requestGen = this.generation;
    const initial = this.saved;
    if (!initial || initial.kind !== 'dpop' || initial.base !== base) {
      throw new Error('没有此服务器的有效会话，请输入新配对凭据');
    }
    let session = await this.ensureDirectDpopToken(initial, undefined, true, requestGen);
    if (signal && signal.aborted) throw new VoiceCancelledError();
    const send = async (current: SavedSession): Promise<Object> => {
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期语音请求');
      const proof = await this.signDirectDpopProof(method as string, base + path, current.token);
      if (signal && signal.aborted) throw new VoiceCancelledError();
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期语音请求');
      const headers: Record<string, string> = { 'DPoP': proof };
      return this.rawVoiceHttp(base, path, method, body, 'DPoP ' + current.token, contentType, timeoutMs, headers, signal);
    };
    try {
      return await send(session);
    } catch (error) {
      if (error instanceof VoiceCancelledError) throw error as VoiceCancelledError;
      if (this.generation !== requestGen) throw new Error('连接已变更，已放弃过期语音请求');
      if (!(error instanceof EnvironmentHttpError) || error.status !== 401) throw error as Error;
      session = await this.ensureDirectDpopToken(session, session.token, true, requestGen);
      return send(session);
    }
  }

  async voiceHttpJson(
    path: string,
    method: VoiceHttpMethod,
    body: string = '',
    timeoutMs: number = VOICE_CONTROL_TIMEOUT_MS,
    signal?: VoiceAbortSignal
  ): Promise<Object> {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    const requestMethod = method === 'POST' ? http.RequestMethod.POST : http.RequestMethod.GET;
    if (this.cloud) {
      if (this.cloud.requestVoiceJson) {
        return this.cloud.requestVoiceJson(path, requestMethod, body, timeoutMs, signal);
      }
      return this.cloud.requestJson(path, requestMethod, body, body.length > 0, undefined, true, timeoutMs);
    }
    const base = this.activeBase();
    if (!base) throw new Error('环境未连接');
    const token = this.saved?.token || '';
    const contentType = body.length > 0 ? 'application/json' : '';
    const bodyValue = body.length > 0 ? body : undefined;
    if (token && this.saved && this.saved.kind === 'dpop' && this.saved.base === base) {
      return this.directDpopVoiceHttp(base, path, requestMethod, bodyValue, contentType, timeoutMs, signal);
    }
    return this.rawVoiceHttp(base, path, requestMethod, bodyValue, token ? 'Bearer ' + token : '',
      contentType, timeoutMs, undefined, signal);
  }

  async httpBinary(
    path: string,
    body: ArrayBuffer,
    contentType: string = 'application/octet-stream',
    timeoutMs: number = VOICE_CONTROL_TIMEOUT_MS,
    signal?: VoiceAbortSignal
  ): Promise<Object> {
    if (signal && signal.aborted) throw new VoiceCancelledError();
    if (this.cloud) {
      if (this.cloud.requestBinary) {
        return this.cloud.requestBinary(path, http.RequestMethod.POST, body, contentType, timeoutMs, signal);
      }
      throw new Error('当前中继连接不支持二进制语音上传');
    }
    const base = this.activeBase();
    if (!base) throw new Error('环境未连接');
    const token = this.saved?.token || '';
    if (token && this.saved && this.saved.kind === 'dpop' && this.saved.base === base) {
      return this.directDpopVoiceHttp(base, path, http.RequestMethod.POST, body, contentType, timeoutMs, signal);
    }
    return this.rawVoiceHttp(base, path, http.RequestMethod.POST, body, token ? 'Bearer ' + token : '',
      contentType, timeoutMs, undefined, signal);
  }

  async voiceStreamUrl(signal?: VoiceAbortSignal): Promise<string> {
    this.requireRpc();
    if (signal && signal.aborted) throw new VoiceCancelledError();
    const generation = this.generation;
    const base = this.activeBase();
    const result = record(await this.voiceHttpJson('/api/auth/websocket-ticket/media',
      'POST', '', VOICE_CONTROL_TIMEOUT_MS, signal));
    if (generation !== this.generation || base !== this.activeBase()) {
      throw new Error('环境连接已变化，请重试');
    }
    const ticket = text(result.ticket);
    let wsBase = this.cloudWsBase;
    if (this.cloud && !wsBase && this.cloud.cachedEndpoint) {
      try {
        const cached = await this.cloud.cachedEndpoint();
        if (cached && cached.wsBaseUrl) wsBase = cached.wsBaseUrl;
      } catch (_) {}
    }
    return buildVoiceStreamUrl(base, this.cloud ? wsBase : undefined, ticket);
  }

  private captureDirectAddresses(config: Record<string, Object>): void {
    const candidates = parseDirectEndpoints(config);
    this.directEndpointCandidates = candidates;
    const addresses: string[] = [];
    for (const candidate of candidates) {
      if (!addresses.includes(candidate.httpBaseUrl)) {
        addresses.push(candidate.httpBaseUrl);
      }
    }
    this.directAddresses = addresses;
  }
  directEndpointCandidates: DirectEndpointCandidate[] = [];
  canDirectPairFromConnect(): boolean {
    return this.ready &&
      this.cloud !== undefined &&
      this.dpop !== undefined &&
      supportsDirectPairing(this.capabilities) &&
      this.directEndpointCandidates.length > 0 &&
      this.canScope('access:write') === true;
  }
  canStorePastedSecrets(): boolean {
    return this.ready && this.canScope('orchestration:operate') === true;
  }
  canUsePastedSecretReferences(): boolean {
    return this.ready &&
      this.canScope('orchestration:operate') === true &&
      this.canScope('providers:manage') === true &&
      (supportsPastedSecretReferences(this.config) || supportsPastedSecretReferences(this.capabilities));
  }
  async mintSessionKeyPairingCredential(label?: string): Promise<Record<string, string>> {
    const rpc = this.requireRpc();
    if (!this.cloud) {
      throw new Error('仅支持在已通过 T3 Connect 连接的环境上签发直连配对码');
    }
    if (!this.dpop) {
      throw new Error('当前设备未启用 DPoP 密钥，无法安全直连配对');
    }
    if (!supportsDirectPairing(this.capabilities)) {
      throw new Error('请升级服务端上的 T3 Code 以支持安全直连配对');
    }
    this.requireGrantedScope('access:write', '此连接没有创建直连配对码的权限');
    const environmentId = this.activeEnvironmentId();
    if (!environmentId) {
      throw new Error('环境身份未就绪');
    }
    const payload = buildSessionKeyPairingPayload(label);
    if (!isSafeSessionKeyPairingPayload(payload)) {
      throw new Error('直连配对请求参数未绑定会话密钥');
    }
    const result = record(await this.httpJson(this.activeBase(), '/api/auth/pairing-token', http.RequestMethod.POST,
      JSON.stringify(payload), this.saved?.token || '', true, true));
    if (rpc !== this.rpc) throw new Error('连接已变更，请重试');
    if (typeof result.purpose === 'string' && result.purpose.trim().length > 0) {
      throw new Error('服务端返回了非直连用途的配对码，已中止');
    }
    const id = typeof result.id === 'string' ? result.id.trim() : '';
    const credential = typeof result.credential === 'string' ? result.credential.trim() : '';
    if (!id || !credential) {
      throw new Error('服务端未返回有效的直连配对凭据');
    }
    const out: Record<string, string> = {};
    out['id'] = id;
    out['credential'] = credential;
    out['environmentId'] = environmentId;
    return out;
  }
  async revokePairingCredential(id: string): Promise<void> {
    const cleanId = id.trim();
    if (!cleanId || !this.ready) return;
    try {
      await this.httpJson(this.activeBase(), '/api/auth/pairing-links/revoke',
        http.RequestMethod.POST, JSON.stringify({ id: cleanId }), this.saved?.token || '', true, !!this.cloud);
    } catch (_) {}
  }
  async moveThreadWorkspace(threadId: string, target: ThreadWorkspaceDestination): Promise<MoveWorkspaceResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有迁移工作区的权限');
    const payload = buildMoveWorkspacePayload(threadId, target);
    this.requireGrantedRpcPermission('threads.moveWorkspace', payload, '此连接没有迁移工作区的权限');
    const cleanThreadId = threadId.trim();
    const threadBefore = this.thread && this.thread.threadId === cleanThreadId ? this.thread : undefined;
    const projectIdBefore = threadBefore !== undefined ? threadBefore.details['projectId'] : undefined;
    const worktreePathBefore = threadBefore !== undefined ? threadBefore.details['worktreePath'] : undefined;
    const workspaceRootBefore = threadBefore !== undefined ? threadBefore.details['workspaceRoot'] : undefined;
    const projectRootsBefore: Map<string, string> = new Map();
    for (let i = 0; i < this.shell.projects.length; i += 1) {
      projectRootsBefore.set(this.shell.projects[i].id, this.shell.projects[i].workspaceRoot);
    }
    const value = await rpc.request('threads.moveWorkspace', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    const parsed = parseMoveWorkspaceResult(value);
    let projectChanged = false;
    if (target.type === 'project-directory') {
      const hadProjectBefore = projectRootsBefore.has(parsed.projectId);
      const rootBefore = projectRootsBefore.get(parsed.projectId);
      const liveProj = this.shell.projects.find((proj: ProjectView) => proj.id === parsed.projectId);
      const projectUpdatedByEvent = liveProj !== undefined && (!hadProjectBefore || liveProj.workspaceRoot !== rootBefore);
      if (!projectUpdatedByEvent) {
        const updatedProjects: ProjectView[] = [];
        for (let i = 0; i < this.shell.projects.length; i += 1) {
          const proj = this.shell.projects[i];
          if (proj.id === parsed.projectId && proj.workspaceRoot !== parsed.cwd) {
            updatedProjects.push({
              defaultThreadEnvMode: proj.defaultThreadEnvMode,
              defaultModelSelection: proj.defaultModelSelection,
              id: proj.id,
              label: proj.label,
              projectId: proj.projectId,
              workspaceRoot: parsed.cwd,
              repository: proj.repository,
              trackedFolders: proj.trackedFolders,
              faviconPath: proj.faviconPath,
              projectIcon: proj.projectIcon,
              pinnedAt: proj.pinnedAt,
              archivedAt: proj.archivedAt,
              createdAt: proj.createdAt,
              updatedAt: proj.updatedAt,
              hasCustomTitle: proj.hasCustomTitle
            });
            projectChanged = true;
          } else {
            updatedProjects.push(proj);
          }
        }
        if (projectChanged) {
          this.shell.projects = updatedProjects;
        }
      }
    }
    let notified = false;
    if (this.thread && this.thread.threadId === cleanThreadId) {
      // Preserve an authoritative workspace thread update that arrived while the RPC was in flight,
      // while ignoring unrelated non-workspace events (e.g., heartbeats or title updates).
      const workspaceUpdatedByEvent =
        threadBefore !== undefined && (
          this.thread.details['projectId'] !== projectIdBefore ||
          this.thread.details['worktreePath'] !== worktreePathBefore ||
          this.thread.details['workspaceRoot'] !== workspaceRootBefore
        );
      if (!workspaceUpdatedByEvent) {
        const nextDetails: Record<string, Object> = {};
        const setsWorktreePath = target.type === 'directory' || target.type === 'scratch';
        const detailKeys = Object.keys(this.thread.details);
        for (let i = 0; i < detailKeys.length; i += 1) {
          const key = detailKeys[i];
          if (!setsWorktreePath && key === 'worktreePath') continue;
          nextDetails[key] = this.thread.details[key];
        }
        nextDetails['projectId'] = parsed.projectId;
        nextDetails['workspaceRoot'] = parsed.cwd;
        if (setsWorktreePath) {
          nextDetails['worktreePath'] = parsed.cwd;
        }
        this.thread.details = nextDetails;
        this.onUpdate();
        notified = true;
      }
    }
    if (projectChanged && !notified) {
      this.onUpdate();
    }
    return parsed;
  }
  async threadHandoffOptions(threadId: string): Promise<ThreadHandoffOptionsResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:read', '此连接没有读取迁移选项的权限');
    const payload = buildThreadHandoffOptionsPayload(threadId);
    const value = await rpc.request('threadHandoff.options', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseThreadHandoffOptions(value);
  }
  async threadHandoffStart(
    threadId: string,
    environmentId: string,
    projectId?: string,
    turnItemId?: string
  ): Promise<Object> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有发起会话迁移的权限');
    const payload = buildThreadHandoffStartPayload(threadId, environmentId, projectId, turnItemId);
    this.requireGrantedRpcPermission('threadHandoff.start', payload, '此连接没有发起会话迁移的权限');
    const value = await rpc.request('threadHandoff.start', payload, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return value;
  }
  async threadHandoffCancel(threadId: string, turnItemId?: string, handoffId?: string): Promise<void> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有取消会话迁移的权限');
    const payload = buildThreadHandoffCancelPayload(threadId, turnItemId, handoffId);
    this.requireGrantedRpcPermission('threadHandoff.cancel', payload, '此连接没有取消会话迁移的权限');
    await rpc.request('threadHandoff.cancel', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async threadHandoffAdopt(threadId: string): Promise<void> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有接收迁移会话的权限');
    const payload = buildThreadHandoffAdoptPayload(threadId);
    this.requireGrantedRpcPermission('threadHandoff.adopt', payload, '此连接没有接收迁移会话的权限');
    await rpc.request('threadHandoff.adopt', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async storePastedSecretValue(threadId: string, value: string): Promise<StorePastedResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有保存密钥的权限');
    const payload = buildStorePastedValuePayload(threadId, value);
    this.requireGrantedRpcPermission('secrets.storePasted', payload, '此连接没有保存密钥的权限');
    const result = await rpc.request('secrets.storePasted', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseStorePastedResult(result);
  }
  async storePastedSecretReference(
    threadId: string,
    provider: string,
    reference: string
  ): Promise<StorePastedResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有使用密钥提供方引用的权限');
    this.requireGrantedScope('providers:manage', '此连接没有使用密钥提供方引用的权限');
    const supportsRefs = supportsPastedSecretReferences(this.config) || supportsPastedSecretReferences(this.capabilities);
    const payload = buildStorePastedReferencePayload(threadId, provider, reference, supportsRefs);
    this.requireGrantedRpcPermission('secrets.storePasted', payload, '此连接没有使用密钥提供方引用的权限');
    const result = await rpc.request('secrets.storePasted', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseStorePastedResult(result);
  }
  activeBase(): string { return this.saved?.base || this.cloudBase; }
  activeEnvironmentId(): string { return this.saved?.environmentId || this.cloudEnvironmentId; }
  activeWsBase(): string { return this.cloudWsBase; }
  hasConfiguredTextGenerationModel(): boolean {
    return environmentHasTextGenerationModel(this.config, this.serverSettings);
  }
  canListPeerLinks(): boolean { return this.ready && this.offersPeerLinks && peerAccessGranted(this.peerAccessState, false); }
  async refreshPeerAccess(): Promise<void> {
    const rpc = this.requireRpc(); const saved = this.saved;
    const generation = ++this.peerAccessGeneration;
    if (!this.activeEnvironmentId()) throw new Error('环境凭据未加载');
    this.peerAccessState = undefined;
    const config = record(await rpc.request('server.getConfig', {}, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (generation !== this.peerAccessGeneration) throw new Error('权限查询已更新');
    const environmentId = this.activeEnvironmentId();
    if (text(record(config.environment).environmentId) !== environmentId) throw new Error('环境身份不一致');
    this.captureDirectAddresses(config);
    const capabilities = record(config.environment).capabilities; const settings = config.settings;
    if (capabilities !== undefined && capabilities !== null) {
      this.capabilities = record(capabilities);
    }
    this.offersPeerLinks = offersPeerLinksFromConfig(config);
    this.workflowsEnabled = !!settings && record(settings).workflowsEnabled === true;
    this.threadGroupsEnabled = !!settings && record(settings).threadGroupsEnabled === true;
    const state = record(await this.httpJson(this.activeBase(), '/api/auth/session', http.RequestMethod.GET,
      '', saved?.token || '', false, !!this.cloud));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (generation !== this.peerAccessGeneration) throw new Error('权限查询已更新');
    if (typeof state.authenticated !== 'boolean') throw new Error('环境权限响应无效');
    this.peerAccessState = state;
  }
  canManagePeerAccess(): boolean { return this.ready && peerAccessGranted(this.peerAccessState, true); }
  supportsDedicatedPeerPairingCodes(): boolean { return supportsPeerLinkPairingCodes(this.capabilities); }
  canAutoMintPeerPairingCode(): boolean { return this.canManagePeerAccess() && this.supportsDedicatedPeerPairingCodes(); }
  async mintPeerPairingCode(access: string): Promise<string> {
    const rpc = this.requireRpc(); await this.refreshPeerAccess();
    const environmentId = this.activeEnvironmentId();
    if (rpc !== this.rpc || !this.canManagePeerAccess() || !environmentId) {
      throw new Error('此连接不能创建配对码，请粘贴该环境提供的配对码');
    }
    if (!supportsPeerLinkPairingCodes(this.capabilities)) {
      throw new Error('该环境不支持自动签发专用链接配对码，请从该环境手动获取配对码后粘贴');
    }
    const payload = buildPeerLinkPairingMintPayload(access, 'LessAgent link', true, peerPairingScopes(access));
    const result = record(await this.httpJson(this.activeBase(), '/api/auth/pairing-token', http.RequestMethod.POST,
      JSON.stringify(payload), this.saved?.token || '', true, !!this.cloud));
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新获取配对码');
    const verified = validatePeerLinkPairingResponse(result, access, environmentId, true);
    return verified.credential;
  }
  async linkProof(payload: Object): Promise<string> {
    const rpc = this.requireRpc();
    const result = text(await this.httpJson(this.activeBase(), '/api/connect/link-proof',
      http.RequestMethod.POST, JSON.stringify(payload), this.saved?.token || '', true, !!this.cloud));
    if (rpc !== this.rpc || !result || result.length > 8192) throw new Error('环境链接证明无效');
    return result;
  }
  async configureRelay(payload: Object): Promise<void> {
    const rpc = this.requireRpc();
    await this.httpJson(this.activeBase(), '/api/connect/relay-config', http.RequestMethod.POST,
      JSON.stringify(payload), this.saved?.token || '', true, !!this.cloud);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新确认链接');
  }
  async unlinkRelay(): Promise<void> {
    const rpc = this.requireRpc();
    await this.httpJson(this.activeBase(), '/api/connect/unlink', http.RequestMethod.POST,
      '', this.saved?.token || '', false, !!this.cloud);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async answerLinkRequest(id: string, answer: LinkAnswer): Promise<void> {
    const rpc = this.requireRpc(); await this.refreshPeerAccess();
    if (rpc !== this.rpc || !this.canManagePeerAccess()) throw new Error('只有管理此环境访问权限的连接才能答复');
    const item = this.thread?.items.find((row: Record<string, Object>) => row.id === id && row.type === 'link_request');
    if (!this.thread || !item || item.linkStatus !== 'pending' || item.threadId !== this.thread.threadId) throw new Error('链接请求已结束或不属于当前会话');
    await this.mutate('peerLinks.answerRequest', linkAnswerPayload(this.thread.threadId, id, answer),
      util.generateRandomUUID(), 'response');
    this.peerLinkNamesFetched = false;
    if (this.ready && this.offersPeerLinks) {
      void this.refreshPeerLinkNamesLacking([]).catch(() => {});
    }
  }
  async linkedEnvironments(): Promise<PeerLinkView[]> {
    const rpc = this.requireRpc();
    if (!this.canListPeerLinks()) throw new Error('无权查看已链接环境或环境未开启链接');
    const value = await rpc.request('peerLinks.list', {}, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return peerLinkViews(value);
  }
  async removePeerLink(environmentId: string): Promise<PeerLinkRemoveResult> {
    const rpc = this.requireRpc();
    const envId = environmentId.trim();
    if (!envId) throw new Error('目标环境标识无效');
    if (!this.offersPeerLinks) throw new Error('当前环境未开启链接环境');
    const payload: PeerLinkPairClientRpcPayload = { environmentId: envId };
    const value = await rpc.request('peerLinks.remove', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    this.peerLinkNamesCache = this.peerLinkNamesCache.filter((item: PeerLinkName) => item.environmentId !== envId);
    this.peerLinkNamesFetched = false;
    return parsePeerLinkRemoveResult(value);
  }
  async answerAgentFeedback(
    threadId: string,
    turnItemId: string,
    answer: AgentFeedbackAnswer,
    includeConversation: boolean = false
  ): Promise<void> {
    const rpc = this.requireRpc();
    if (this.canScope('orchestration:operate') === false) throw new Error('此连接没有提交反馈答复的权限');
    const payload = agentFeedbackAnswerPayload(threadId, turnItemId, answer, includeConversation);
    await rpc.request('agentFeedback.answerRequest', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async setModelFavorite(
    provider: string,
    model: string,
    favorite: boolean,
    localFallbackFavorites: ModelFavoriteEntry[] = []
  ): Promise<void> {
    const rpc = this.requireRpc();
    if (this.canScope('settings:write') === false) throw new Error('此连接没有修改模型收藏的权限');
    const patch = modelFavoriteUpdatePatch(provider, model, favorite, localFallbackFavorites, this.config);
    const body: Record<string, Object> = {};
    body['patch'] = patch;
    await rpc.request('server.updateSettings', body, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    try {
      const empty: EmptyPayload = {};
      const next = await rpc.request('server.getConfig', empty, undefined, 15000, false);
      if (rpc === this.rpc) {
        const refreshed = record(next);
        if (refreshed.environment !== undefined && refreshed.environment !== null) {
          this.applyConfig(refreshed);
        } else {
          const settingsObj = refreshed.settings !== undefined && refreshed.settings !== null
            ? record(refreshed.settings) : undefined;
          this.workflowsEnabled = settingsObj !== undefined && settingsObj.workflowsEnabled === true;
          this.threadGroupsEnabled = settingsObj !== undefined && settingsObj.threadGroupsEnabled === true;
          this.config = refreshed;
        }
        this.emitUpdate();
      }
    } catch (_) {}
  }
  async linkPeerEnvironment(input: PeerLinkCreateInput): Promise<void> {
    const rpc = this.requireRpc();
    if (!this.offersPeerLinks) throw new Error('当前环境未开启链接环境');
    const payload: PeerLinkLinkRpcPayload = {
      url: input.url,
      expectedEnvironmentId: input.expectedEnvironmentId,
      expectedLabel: input.expectedLabel,
      pairingCode: input.pairingCode,
      access: input.access
    };
    if (input.alternateUrls && input.alternateUrls.length > 0) {
      payload.alternateUrls = input.alternateUrls;
    }
    await rpc.request('peerLinks.link', payload, undefined, 20000, false);
    if (rpc === this.rpc) {
      this.peerLinkNamesFetched = false;
      void this.refreshPeerLinkNamesLacking([input.expectedEnvironmentId]).catch(() => {});
    }
  }
  linkedEnvironmentsEnabled(): boolean {
    return this.offersPeerLinks;
  }
  currentEnvironmentId(): string {
    return this.activeEnvironmentId();
  }
  peerLinkNamesSnapshot(): PeerLinkName[] {
    return this.peerLinkNamesCache.slice();
  }
  peerLinkLabel(environmentId: string): string {
    const target = environmentId.trim();
    if (!target) return '';
    const found = this.peerLinkNamesCache.find((item: PeerLinkName) => item.environmentId === target);
    return found ? found.label : '';
  }
  async peerLinkNames(): Promise<PeerLinkName[]> {
    const rpc = this.requireRpc();
    if (!this.offersPeerLinks) {
      this.peerLinkNamesCache = [];
      return [];
    }
    const value = await rpc.request('peerLinks.names', {}, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    const links = parsePeerLinkNames(value);
    this.peerLinkNamesCache = links;
    this.peerLinkNamesFetched = true;
    return links;
  }
  async refreshPeerLinkNamesLacking(wanted: string[] = []): Promise<PeerLinkName[]> {
    if (!this.ready || !this.rpc) return [];
    const rpc = this.rpc;
    const generation = this.generation;
    if (!this.offersPeerLinks && this.capabilities.peerLinks === true) {
      try {
        const empty: EmptyPayload = {};
        const nextConfig = record(await rpc.request('server.getConfig', empty, undefined, 10000, false));
        if (rpc !== this.rpc || generation !== this.generation) return [];
        const envId = this.activeEnvironmentId();
        if (!envId || text(record(nextConfig.environment).environmentId) === envId) {
          this.applyConfig(nextConfig);
          this.emitUpdate();
        }
      } catch (_) {}
    }
    if (!this.offersPeerLinks || rpc !== this.rpc || generation !== this.generation) {
      return [];
    }
    const ignoreIds = this.activeEnvironmentId() ? [this.activeEnvironmentId()] : [];
    const missing = missingPeerLinkEnvironmentIds(this.peerLinkNamesCache, wanted, ignoreIds);
    if (this.peerLinkNamesFetched && wanted.length > 0 && missing.length === 0) {
      return this.peerLinkNamesCache.slice();
    }
    if (this.peerLinkNamesPromise) {
      return this.peerLinkNamesPromise;
    }
    let run: Promise<PeerLinkName[]> | undefined = undefined;
    run = (async (): Promise<PeerLinkName[]> => {
      try {
        const value = await rpc.request('peerLinks.names', {}, undefined, 15000, false);
        if (rpc !== this.rpc || generation !== this.generation) return [];
        const links = parsePeerLinkNames(value);
        this.peerLinkNamesCache = links;
        this.peerLinkNamesFetched = true;
        this.emitUpdate();
        return links;
      } finally {
        if (this.peerLinkNamesPromise === run) this.peerLinkNamesPromise = undefined;
      }
    })();
    this.peerLinkNamesPromise = run;
    return run;
  }
  subscribeLinkedThread(
    environmentId: string,
    threadId: string,
    onItem: (value: Object) => void,
    onEnd: () => void,
    onError: (error: Error) => void
  ): () => void {
    const envId = environmentId.trim();
    const tid = threadId.trim();
    if (!envId || !tid) {
      onError(new Error('目标环境或会话标识无效'));
      return () => {};
    }
    const rpc = this.requireRpc();
    const payload: PeerLinkThreadRpcPayload = { environmentId: envId, threadId: tid };
    let active = true;
    const chunk = (value: Object): void => {
      if (!active || rpc !== this.rpc) return;
      onItem(value);
    };
    void rpc.request('peerLinks.subscribeThread', payload, chunk, 30000, false).then(() => {
      if (!active) return;
      active = false;
      onEnd();
    }).catch((error: Error) => {
      if (!active) return;
      active = false;
      onError(error);
    });
    return (): void => {
      if (!active) return;
      active = false;
      if (this.rpc === rpc) rpc.cancelStream(chunk);
    };
  }
  async linkedThreadHistoryPage(environmentId: string, threadId: string, cursor: string): Promise<LinkedThreadHistoryPage> {
    const rpc = this.requireRpc();
    const envId = environmentId.trim();
    const tid = threadId.trim();
    const cur = cursor.trim();
    if (!envId || !tid || !cur) throw new Error('历史翻页参数无效');
    const payload: PeerLinkThreadHistoryRpcPayload = { environmentId: envId, threadId: tid, cursor: cur };
    const value = await rpc.request('peerLinks.threadHistoryPage', payload, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseLinkedThreadHistoryPage(value);
  }
  async linkedThreadItem(environmentId: string, threadId: string, itemId: string): Promise<Record<string, Object> | undefined> {
    const rpc = this.requireRpc();
    const envId = environmentId.trim();
    const tid = threadId.trim();
    const id = itemId.trim();
    if (!envId || !tid || !id || id.length > MAX_ENTITY_ID_LENGTH) throw new Error('会话条目标识无效');
    const payload: PeerLinkThreadItemRpcPayload = { environmentId: envId, threadId: tid, itemId: id };
    const value = record(await rpc.request('peerLinks.threadItem', payload, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return value.item === undefined || value.item === null ? undefined : record(value.item);
  }
  async requestPeerClientPairing(environmentId: string): Promise<PeerLinkClientPairingResult | undefined> {
    const envId = environmentId.trim();
    if (!envId || !this.ready || !this.rpc || !this.offersPeerLinks) return undefined;
    const rpc = this.rpc;
    const payload: PeerLinkPairClientRpcPayload = { environmentId: envId };
    try {
      const value = await rpc.request('peerLinks.pairClient', payload, undefined, 15000, false);
      if (rpc !== this.rpc) return undefined;
      return parsePeerLinkClientPairingResult(value);
    } catch (_) {
      return undefined;
    }
  }
  subscribeSideThread(
    threadId: string,
    onItem: (value: Object) => void,
    onEnd: () => void,
    onError: (error: Error) => void,
    afterSequence?: number
  ): () => void {
    const tid = threadId.trim();
    if (!tid) {
      onError(new Error('目标会话标识无效'));
      return () => {};
    }
    const rpc = this.requireRpc();
    const payload: SideThreadSubscribePayload =
      typeof afterSequence === 'number' && Number.isFinite(afterSequence) && afterSequence >= 0
        ? { threadId: tid, afterSequence }
        : { threadId: tid, initialTurnItemLimit: 60 };
    let active = true;
    const chunk = (value: Object): void => {
      if (!active || rpc !== this.rpc) return;
      onItem(value);
    };
    void rpc.request('orchestration.subscribeThread', payload, chunk, 30000, false).then(() => {
      if (!active) return;
      active = false;
      onEnd();
    }).catch((error: Error) => {
      if (!active) return;
      active = false;
      onError(error);
    });
    return (): void => {
      if (!active) return;
      active = false;
      if (this.rpc === rpc) rpc.cancelStream(chunk);
    };
  }
  async sideThreadHistoryPage(threadId: string, cursor: string): Promise<LinkedThreadHistoryPage> {
    const tid = threadId.trim();
    const cur = cursor.trim();
    if (!this.ready || !tid || !cur) throw new Error('历史翻页参数无效');
    const path = '/api/orchestration/threads/' + encodeURIComponent(tid) +
      '/history?cursor=' + encodeURIComponent(cur);
    const protocolHeaders: Record<string, string> = { 'x-t3-orchestration-protocol': '2' };
    const value = await this.httpJson(this.activeBase(), path, http.RequestMethod.GET,
      '', this.saved?.token || '', false, !!this.cloud, 15000, protocolHeaders);
    return parseLinkedThreadHistoryPage(value);
  }
  async sideThreadItem(threadId: string, itemId: string): Promise<Record<string, Object> | undefined> {
    const tid = threadId.trim();
    const id = itemId.trim();
    if (!tid || !id || id.length > MAX_ENTITY_ID_LENGTH) throw new Error('会话条目标识无效');
    const payload: TurnItemPayload = { threadId: tid, itemId: id };
    const value = record(await this.rpcRequest('orchestration.getTurnItem', payload, 15000, false));
    return value.item === undefined || value.item === null ? undefined : record(value.item);
  }
  threadReadOnlyReason(threadId: string = ''): string {
    const tid = threadId.trim() || (this.thread ? this.thread.threadId : '');
    if (!tid) return '';
    const shellActive = this.shell.threads.find((item: ThreadView) => item.id === tid);
    if (shellActive) {
      const reason = threadComposerReadOnlyReason(shellActive);
      if (reason) return reason;
    }
    const shellArchived = this.shell.archived.find((item: ThreadView) => item.id === tid);
    if (shellArchived) {
      const reason = threadComposerReadOnlyReason(shellArchived);
      if (reason) return reason;
    }
    if (this.thread && this.thread.threadId === tid && Object.keys(this.thread.details).length > 0) {
      try {
        const detailView = threadView(this.thread.details);
        const reason = threadComposerReadOnlyReason(detailView);
        if (reason) return reason;
      } catch (_) {}
    }
    return '';
  }
  async sendToSideThread(threadId: string, prompt: string): Promise<void> {
    const tid = threadId.trim();
    if (!tid || !prompt.trim()) throw new Error('请输入指令');
    const readOnly = this.threadReadOnlyReason(tid);
    if (readOnly) throw new PreSendMutationError(readOnly);
    const rpc = this.requireRpc();
    const commandId = util.generateRandomUUID();
    const messageId = util.generateRandomUUID();
    const command = sendMessage(commandId, tid, messageId, prompt);
    this.requireRpcPermission('orchestration.dispatchCommand', command, '此连接没有发送该会话指令的权限');
    await rpc.request('orchestration.dispatchCommand', command, undefined, 15000, false);
  }
  stopAuthAccess(): void {
    const rpc = this.rpc;
    const chunk = this.accessChunk;
    this.accessChunk = undefined;
    if (rpc && chunk) rpc.cancelStream(chunk);
  }
  watchAuthAccess(onUpdate: () => void): void {
    const rpc = this.requireRpc();
    if (!this.canManagePeerAccess()) throw new Error('无权管理此环境的 T3 Connect 设备');
    this.accessListener = onUpdate;
    this.stopAuthAccess();
    this.authAccessLoaded = false;
    const chunk = (value: Object): void => {
      if (rpc !== this.rpc) return;
      this.authAccess = applyAuthAccessEvent(this.authAccess, value);
      this.authAccessLoaded = true;
      onUpdate();
    };
    this.accessChunk = chunk;
    void rpc.request('subscribeAuthAccess', {}, chunk, 30000, false).then(() => {
      if (this.rpc === rpc && this.accessChunk === chunk) this.authAccessLoaded = false;
    }).catch(() => {
      if (this.rpc === rpc && this.accessChunk === chunk) {
        this.accessChunk = undefined;
        this.authAccessLoaded = false;
      }
    });
  }
  async approveDevice(pairingLinkId: string): Promise<void> {
    const rpc = this.requireRpc();
    if (!this.frameDeviceIdentity(pairingLinkId)) throw new Error('设备批准请求已失效');
    const result = record(await this.httpJson(this.activeBase(), '/api/auth/connect-devices/approve',
      http.RequestMethod.POST, JSON.stringify({ pairingLinkId }), this.saved?.token || '', true, !!this.cloud));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (result.approved !== true) throw new Error('批准请求已过期或已被其他设备处理');
    this.authAccess.pairingLinks = this.authAccess.pairingLinks.filter((link) => link.id !== pairingLinkId);
    this.refreshAuthAccess();
  }
  async denyDevice(pairingLinkId: string): Promise<void> {
    const rpc = this.requireRpc();
    if (!this.frameDeviceIdentity(pairingLinkId)) throw new Error('设备批准请求已失效');
    const result = record(await this.httpJson(this.activeBase(), '/api/auth/pairing-links/revoke',
      http.RequestMethod.POST, JSON.stringify({ id: pairingLinkId }), this.saved?.token || '', true, !!this.cloud));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (result.revoked !== true) throw new Error('拒绝请求已过期或已被处理');
    this.authAccess.pairingLinks = this.authAccess.pairingLinks.filter((link) => link.id !== pairingLinkId);
    this.refreshAuthAccess();
  }
  async revokeDevice(proofKeyThumbprint: string): Promise<void> {
    const rpc = this.requireRpc();
    if (!proofKeyThumbprint || proofKeyThumbprint.length > 256) throw new Error('设备密钥标识无效');
    const result = record(await this.httpJson(this.activeBase(), '/api/auth/connect-devices/revoke',
      http.RequestMethod.POST, JSON.stringify({ proofKeyThumbprint }), this.saved?.token || '', true, !!this.cloud));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (result.revoked !== true) throw new Error('设备已撤销或不存在');
    this.authAccess.devices = this.authAccess.devices.filter((device) => device.proofKeyThumbprint !== proofKeyThumbprint);
    this.refreshAuthAccess();
  }
  private refreshAuthAccess(): void {
    const listener = this.accessListener;
    if (!listener || !this.ready || !this.canManagePeerAccess()) return;
    try { this.watchAuthAccess(listener); } catch (_) {}
  }
  private frameDeviceIdentity(pairingLinkId: string): boolean {
    return !!pairingLinkId && pairingLinkId.length <= 256 &&
      this.authAccess.pairingLinks.some((link) => link.id === pairingLinkId && link.expiresAt > Date.now());
  }

  async verifyIdentity(address: string): Promise<void> {
    const descriptor = validateDescriptor(await this.httpJson(serverBase(address), '/.well-known/t3/environment', http.RequestMethod.GET));
    if (!this.expectedEnvironmentId || descriptor.environmentId !== this.expectedEnvironmentId) throw new Error('服务器身份不一致，未更新地址');
  }

  async probeRoute(address: string, expectedEnvironmentId: string, timeoutMs: number = 2500): Promise<RouteProbeResult> {
    let base = '';
    try {
      base = serverBase(address);
      const descriptor = validateDescriptor(await this.httpJson(base, '/.well-known/t3/environment',
        http.RequestMethod.GET, '', '', false, false, timeoutMs));
      const environmentId = text(descriptor.environmentId);
      if (expectedEnvironmentId && environmentId !== expectedEnvironmentId) {
        return { ok: false, base, error: '服务器身份已变化，未发送配对凭据', checkedAt: Date.now() };
      }
      return { ok: true, base, descriptor, checkedAt: Date.now() };
    } catch (error) {
      return { ok: false, base, error: (error as Error).message || '探测连接路径失败', checkedAt: Date.now() };
    }
  }

  async connect(
    address: string,
    credential: string = '',
    prechecked?: RouteProbeResult,
    requireDpop: boolean = false,
    outcome?: ConnectOutcome
  ): Promise<void> {
    if (this.cloud) return this.connectCloud();
    if ((this.mutating || this.launching) && (!this.awaitingResend || !!credential.trim())) {
      throw new Error('请求正在提交，请稍候再重连');
    }
    const base = serverBase(address);
    let generation = this.generation;
    this.connectionsPending++;
    try {
      this.disconnect('正在鉴权', false, false, true);
      this.resumeWanted = true;
      generation = this.generation;
      this.server = '';
      this.status = '正在鉴权';
      this.onUpdate();
      const canReusePrechecked = !credential.trim() && prechecked !== undefined && prechecked.ok &&
        prechecked.base === base && prechecked.descriptor !== undefined &&
        (Date.now() - prechecked.checkedAt) <= PRECHECKED_DESCRIPTOR_TTL_MS &&
        (!this.expectedEnvironmentId || text(prechecked.descriptor.environmentId) === this.expectedEnvironmentId);
      let descriptor: Record<string, Object>;
      if (canReusePrechecked && prechecked?.descriptor) {
        descriptor = prechecked.descriptor;
      } else {
        const hostKind = directHostKind(urlHostname(base));
        const descriptorTimeout = !credential.trim() && (hostKind === 'loopback' || hostKind === 'lan')
          ? NEARBY_DESCRIPTOR_TIMEOUT_MS : 10000;
        descriptor = validateDescriptor(await this.httpJson(base, '/.well-known/t3/environment',
          http.RequestMethod.GET, '', '', false, false, descriptorTimeout));
      }
      if (generation !== this.generation) return;
      const environmentId = text(descriptor.environmentId);
      if (this.expectedEnvironmentId && environmentId !== this.expectedEnvironmentId) {
        throw new Error('服务器身份已变化，未发送配对凭据');
      }
      this.validateIdentity(environmentId);
      this.environmentLabel = text(descriptor.label);
      this.server = text(descriptor.label) + ' · ' + text(descriptor.serverVersion);
      let saved = this.store ? await this.store.load(base) : this.saved;
      if (generation !== this.generation) return;
      let credentialsChanged = false;
      if (credential.trim()) {
        let pairingProof: string | undefined = undefined;
        if (supportsDirectDpopRenewal(descriptor) && this.dpop) {
          try {
            // Create the proof before sending the one-time code so signing failure keeps the code for Bearer.
            pairingProof = await this.dpop.prove('POST', base + '/oauth/token');
          } catch (_) {
            pairingProof = undefined;
          }
        }
        if (requireDpop && !pairingProof) {
          throw new Error('该直连配对要求本机 DPoP 密钥签名，当前无法签名，已中止且未发送配对码');
        }
        if (generation !== this.generation) return;
        const authHeaders: Record<string, string> | undefined = pairingProof ? { 'DPoP': pairingProof } : undefined;
        const auth = record(await this.rawHttpJson(base, '/oauth/token',
          http.RequestMethod.POST, bootstrapForm(credential), '', false, 10000, authHeaders));
        if (generation !== this.generation) return;
        const expectedType = pairingProof ? 'DPoP' : 'Bearer';
        if (auth.token_type !== expectedType) {
          throw new Error(pairingProof ? '服务端未返回预期的 DPoP 令牌' : '该服务要求 DPoP，当前环境不支持或未启用设备密钥');
        }
        const accessToken = text(auth.access_token);
        if (!accessToken) throw new Error('无效访问凭据');
        if (typeof auth.expires_in !== 'number' || !Number.isFinite(auth.expires_in) || auth.expires_in <= 0) {
          throw new Error('无效凭据有效期');
        }
        saved = pairingProof
          ? { base, environmentId, token: accessToken, expiresAt: Date.now() + auth.expires_in * 1000, kind: 'dpop' }
          : { base, environmentId, token: accessToken, expiresAt: Date.now() + auth.expires_in * 1000 };
        credentialsChanged = true;
      }
      if (!saved || saved.base !== base || saved.environmentId !== environmentId ||
        (saved.kind !== 'dpop' && saved.expiresAt <= Date.now())) {
        throw new Error('没有此服务器的有效会话，请输入新配对凭据');
      }
      const descriptorAckWindow = this.descriptorAckWindow(descriptor);
      let targetUrl = '';
      if (saved.kind === 'dpop') {
        const resolved = await this.resolveDirectDpopSocketUrl(saved, !credentialsChanged, generation);
        if (generation !== this.generation) return;
        targetUrl = appendAckWindowParam(resolved.url, descriptorAckWindow);
        saved = resolved.session;
      } else {
        const token = saved.token;
        let ticket: Object;
        try {
          ticket = await this.rawHttpJson(base, '/api/auth/websocket-ticket/rpc', http.RequestMethod.POST, '', 'Bearer ' + token);
        } catch (error) {
          if (generation !== this.generation) return;
          if (!(error instanceof HttpFailure) || error.status !== 404) throw error as Error;
          ticket = await this.rawHttpJson(base, '/api/auth/websocket-ticket', http.RequestMethod.POST, '', 'Bearer ' + token);
        }
        if (generation !== this.generation) return;
        targetUrl = socketUrl(base, text(record(ticket).ticket), undefined, descriptorAckWindow);
      }
      await this.finishConnection(targetUrl, environmentId, base, saved, generation, credentialsChanged, descriptorAckWindow, outcome);
    } catch (error) {
      if (generation === this.generation) {
        const errMsg = (error as Error).message || '连接意外失败，正在重试';
        const nonRecoverable = this.isNonRecoverableError(error as Object) || errMsg.includes('无效');
        const canRecover = (!!this.saved || !!this.cloud || !!this.store || !!this.reconnectSavedRoutes) && !nonRecoverable;
        this.disconnect(errMsg, canRecover, false);
      }
    } finally {
      this.connectionsPending--;
      this.notifySessionWaiters();
    }
  }

  private async connectCloud(): Promise<void> {
    const transport = this.cloud;
    if (!transport) throw new Error('T3 Connect 传输未就绪');
    if ((this.mutating || this.launching) && !this.awaitingResend) throw new Error('请求正在提交，请稍候再重连');
    let generation = this.generation;
    this.connectionsPending++;
    try {
      this.disconnect('正在通过 T3 Connect 授权', false, false, true);
      this.resumeWanted = true;
      generation = this.generation;
      this.server = '';
      this.status = '正在通过 T3 Connect 授权';
      this.onUpdate();
      let base = '';
      let wsBase = '';
      let descriptor: Record<string, Object> | undefined = undefined;
      if (transport.cachedEndpoint) {
        try {
          const cached = await transport.cachedEndpoint();
          if (generation !== this.generation) return;
          if (cached) {
            const candidateBase = serverBase(cached.httpBaseUrl);
            const candidateDescriptor = validateDescriptor(await this.httpJson(candidateBase,
              '/.well-known/t3/environment', http.RequestMethod.GET, '', '', false, false, 5000));
            if (generation !== this.generation) return;
            const candidateEnv = text(candidateDescriptor.environmentId);
            if (candidateEnv === transport.environmentId &&
              (!this.expectedEnvironmentId || candidateEnv === this.expectedEnvironmentId)) {
              base = candidateBase;
              wsBase = cached.wsBaseUrl || '';
              descriptor = candidateDescriptor;
            }
          }
        } catch (_) {
          if (generation !== this.generation) return;
        }
      }
      if (!descriptor) {
        const endpoint = await transport.endpoint();
        if (generation !== this.generation) return;
        base = serverBase(endpoint.httpBaseUrl);
        wsBase = endpoint.wsBaseUrl || '';
        descriptor = validateDescriptor(await this.httpJson(base, '/.well-known/t3/environment', http.RequestMethod.GET));
        if (generation !== this.generation) return;
      }
      const environmentId = text(descriptor.environmentId);
      if (environmentId !== transport.environmentId ||
        (this.expectedEnvironmentId && environmentId !== this.expectedEnvironmentId)) {
        throw new Error('中继服务器身份不一致，已中止连接');
      }
      this.validateIdentity(environmentId);
      this.environmentLabel = text(descriptor.label) || transport.label;
      this.server = text(descriptor.label) + ' · ' + text(descriptor.serverVersion);
      this.status = '正在连接中继环境';
      this.onUpdate();
      const descriptorAckWindow = this.descriptorAckWindow(descriptor);
      const rawTarget = await transport.socketUrl();
      if (generation !== this.generation) return;
      const target = appendAckWindowParam(rawTarget, descriptorAckWindow);
      await this.finishConnection(target, environmentId, base, undefined, generation, false, descriptorAckWindow);
      if (generation === this.generation && this.ready) {
        this.cloudWsBase = wsBase || target;
      }
    } catch (error) {
      if (generation === this.generation) {
        if (error instanceof ConnectApprovalPendingError) {
          this.approvalPendingCode = error.verificationCode;
          this.approvalPendingHost = error.hostLabel || this.environmentLabel || transport.label;
          this.disconnect(error.message, true, false);
        } else {
          this.approvalPendingCode = '';
          this.approvalPendingHost = '';
          const errMsg = (error as Error).message || '中继连接意外失败，正在重试';
          const nonRecoverable = this.isNonRecoverableError(error as Object);
          this.disconnect(errMsg, !nonRecoverable, false);
        }
      }
    } finally {
      this.connectionsPending--;
      this.notifySessionWaiters();
    }
  }

  private descriptorAckWindow(descriptor: Record<string, Object>): number {
    const rawCaps = descriptor.capabilities;
    if (rawCaps === undefined || rawCaps === null || typeof rawCaps !== 'object' || Array.isArray(rawCaps)) {
      return 1;
    }
    const caps = rawCaps as Record<string, Object>;
    const rawWindow = caps.wsAckWindow;
    return typeof rawWindow === 'number' ? resolveAckWindow(rawWindow) : 1;
  }

  private mergeProviderDeltas(previous: Object | undefined, deltas: Object,
    profiles?: Record<string, Object>): Object[] {
    const expandedDeltas: Object[] = profiles !== undefined
      ? expandProviderModelCapabilities(objects(deltas), profiles)
      : objects(deltas);
    const held: Map<string, Record<string, Object>> = new Map();
    if (Array.isArray(previous)) {
      for (const entry of previous as Object[]) {
        if (entry !== null && typeof entry === 'object' && !Array.isArray(entry)) {
          const row = entry as Record<string, Object>;
          if (typeof row.instanceId === 'string') held.set(row.instanceId, row);
        }
      }
    }
    const mergedList: Object[] = [];
    for (const raw of expandedDeltas) {
      const delta = record(raw);
      const instanceId = typeof delta.instanceId === 'string' ? delta.instanceId : '';
      const base = instanceId ? held.get(instanceId) : undefined;
      const merged: Record<string, Object> = {};
      for (const key of Object.keys(delta)) merged[key] = delta[key];
      if (merged.models === undefined && base?.models !== undefined) merged.models = base.models;
      if (merged.slashCommands === undefined && base?.slashCommands !== undefined) merged.slashCommands = base.slashCommands;
      if (merged.skills === undefined && base?.skills !== undefined) merged.skills = base.skills;
      if (merged.models !== undefined) mergedList.push(merged);
    }
    return mergedList;
  }

  private incompatibleConfigMessage(): string {
    const host = this.environmentLabel || '服务端';
    return host + ' 发送了不兼容的服务器配置（服务端版本不兼容），请将客户端和服务器更新到兼容的版本。';
  }

  private incompatibleConfigUpdateMessage(): string {
    const host = this.environmentLabel || '服务端';
    return host + ' 发送了此客户端无法读取的服务器配置更新。';
  }

  private configDecodeError(established: boolean): Error {
    return established
      ? new ServerConfigUpdateError(this.incompatibleConfigUpdateMessage())
      : new ServerConfigIncompatibleError(this.incompatibleConfigMessage());
  }

  private decodeServerConfig(value: Object, environmentId: string, established: boolean): Record<string, Object> {
    let cfg: Record<string, Object>;
    try {
      cfg = validateServerConfig(value);
    } catch (_) {
      throw this.configDecodeError(established);
    }
    if (text(record(cfg.environment).environmentId) !== environmentId) {
      throw new Error('服务器身份不一致，已中止连接');
    }
    return cfg;
  }

  private applyConfigStreamEvent(value: Object, environmentId: string,
    established: boolean): Record<string, Object> | undefined {
    let event: Record<string, Object>;
    try {
      event = record(value);
      text(event.type);
    } catch (_) {
      throw this.configDecodeError(established);
    }
    const type = event.type as string;
    if (type === 'snapshot') {
      if (event.config === undefined || event.config === null) {
        throw this.configDecodeError(established);
      }
      return this.decodeServerConfig(event.config, environmentId, established);
    }
    if (type === 'compactSnapshot') {
      if (event.config === undefined || event.config === null) {
        throw this.configDecodeError(established);
      }
      let expanded: Record<string, Object>;
      try {
        expanded = expandCompactServerConfig(record(event.config));
      } catch (_) {
        throw this.configDecodeError(established);
      }
      return this.decodeServerConfig(expanded, environmentId, established);
    }
    if (type === 'snapshotUnchanged') {
      if (!this.lastConfigSnapshot || this.lastConfigEnvironmentId !== environmentId) {
        throw this.configDecodeError(established);
      }
      let rebuilt: Record<string, Object>;
      try {
        rebuilt = expandSnapshotUnchangedConfig(this.lastConfigSnapshot, event);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      return this.decodeServerConfig(rebuilt, environmentId, established);
    }
    if (type === 'settingsUpdated') {
      let payload: Record<string, Object>;
      try {
        payload = record(event.payload);
        if (payload.settings !== undefined && payload.settings !== null) record(payload.settings);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (payload.settings !== undefined && payload.settings !== null && Object.keys(this.config).length > 0) {
        const next: Record<string, Object> = {};
        for (const key of Object.keys(this.config)) next[key] = this.config[key];
        next.settings = payload.settings;
        this.applyConfig(next);
        this.notify();
      }
      return undefined;
    }
    if (type === 'settingsPatched') {
      let payload: Record<string, Object>;
      try {
        payload = record(event.payload);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (Object.keys(this.config).length > 0) {
        let patchedSettings: Record<string, Object>;
        try {
          patchedSettings = applyServerSettingsWirePatch(this.serverSettings, payload);
        } catch (_) {
          throw this.configDecodeError(established);
        }
        const next: Record<string, Object> = {};
        for (const key of Object.keys(this.config)) next[key] = this.config[key];
        next.settings = patchedSettings;
        this.applyConfig(next);
        this.notify();
      }
      return undefined;
    }
    if (type === 'providerStatuses') {
      let payload: Record<string, Object>;
      let profiles: Record<string, Object> | undefined = undefined;
      try {
        payload = record(event.payload);
        if (payload.providers !== undefined && payload.providers !== null) objects(payload.providers);
        if (payload.modelCapabilityProfiles !== undefined && payload.modelCapabilityProfiles !== null) {
          profiles = record(payload.modelCapabilityProfiles);
        }
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (payload.providers !== undefined && payload.providers !== null && Object.keys(this.config).length > 0) {
        const next: Record<string, Object> = {};
        for (const key of Object.keys(this.config)) next[key] = this.config[key];
        next.providers = profiles !== undefined
          ? expandProviderModelCapabilities(objects(payload.providers), profiles)
          : payload.providers;
        this.applyConfig(next);
        this.notify();
      }
      return undefined;
    }
    if (type === 'providerStatusDeltas') {
      let payload: Record<string, Object>;
      let profiles: Record<string, Object> | undefined = undefined;
      try {
        payload = record(event.payload);
        if (payload.providers !== undefined && payload.providers !== null) objects(payload.providers);
        if (payload.modelCapabilityProfiles !== undefined && payload.modelCapabilityProfiles !== null) {
          profiles = record(payload.modelCapabilityProfiles);
        }
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (payload.providers !== undefined && payload.providers !== null && Object.keys(this.config).length > 0) {
        const next: Record<string, Object> = {};
        for (const key of Object.keys(this.config)) next[key] = this.config[key];
        next.providers = this.mergeProviderDeltas(this.config.providers, payload.providers, profiles);
        this.applyConfig(next);
        this.notify();
      }
      return undefined;
    }
    if (type === 'discoveryUpdated') {
      let payload: Record<string, Object>;
      try {
        payload = record(event.payload);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (Object.keys(this.config).length > 0) {
        const next = applyServerConfigDiscoveryUpdate(this.config, payload);
        if (next !== this.config) {
          this.applyConfig(next);
          this.notify();
        }
      }
      return undefined;
    }
    if (type === 'checkStampsUpdated') {
      let payload: Record<string, Object>;
      try {
        payload = record(event.payload);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      if (Object.keys(this.config).length > 0) {
        const next = applyServerConfigCheckStampsUpdate(this.config, payload);
        if (next !== this.config) {
          this.applyConfig(next);
          this.notify();
        }
      }
      return undefined;
    }
    if (type === 'hostPressureUpdated') {
      let payload: Record<string, Object>;
      try {
        payload = record(event.payload);
      } catch (_) {
        throw this.configDecodeError(established);
      }
      const parsedPressure = parseHostPressure(payload);
      this.hostPressure = parsedPressure;
      if (Object.keys(this.config).length > 0) {
        const next: Record<string, Object> = {};
        for (const key of Object.keys(this.config)) next[key] = this.config[key];
        next.hostPressure = payload;
        this.config = next;
      }
      this.notify();
      return undefined;
    }
    return undefined;
  }

  private async loadInitialConfig(rpc: RpcClient, generation: number,
    environmentId: string): Promise<Record<string, Object>> {
    const knownDigest = this.lastConfigSnapshot !== undefined && this.lastConfigEnvironmentId === environmentId
      ? this.lastConfigDigest : '';
    const payload = buildSubscribeServerConfigPayload({
      knownConfigDigest: knownDigest || undefined
    });
    let locallyCancelled = false;
    try {
      return await new Promise<Record<string, Object>>((resolve, reject) => {
        let settled = false;
        let established = false;
        const finish = (config: Record<string, Object>): void => {
          if (settled) return;
          settled = true;
          established = true;
          resolve(config);
        };
        const fail = (error: Error): void => {
          if (settled) return;
          settled = true;
          reject(error);
        };
        const chunk = (value: Object): void => {
          if (rpc !== this.rpc || generation !== this.generation) {
            fail(new Error('连接已变更'));
            return;
          }
          try {
            const snapshot = this.applyConfigStreamEvent(value, environmentId, established);
            if (snapshot) {
              if (!settled) {
                finish(snapshot);
              } else {
                this.applyConfig(snapshot);
                this.notify();
              }
            }
          } catch (error) {
            const err = error as Error;
            const wasEstablished = established;
            fail(err);
            if (wasEstablished && rpc === this.rpc && generation === this.generation) {
              locallyCancelled = true;
              if (this.configChunk === chunk) this.configChunk = undefined;
              rpc.cancelStream(chunk);
              if (err.message.includes('服务器身份不一致')) {
                this.disconnect(err.message, false, false);
              } else {
                this.disconnect(err instanceof ServerConfigUpdateError
                  ? err.message : this.incompatibleConfigUpdateMessage(), true, false);
              }
            }
          }
        };
        this.configChunk = chunk;
        void rpc.request('subscribeServerConfig', payload, chunk, CONFIG_SYNC_TIMEOUT_MS, false).then(() => {
          if (this.configChunk === chunk) this.configChunk = undefined;
          if (!settled) {
            fail(new Error('FALLBACK_GET_CONFIG'));
          } else if (established && !locallyCancelled && rpc === this.rpc && generation === this.generation) {
            this.disconnect((this.environmentLabel || '服务端') + ' 配置订阅已结束，正在重连', true, false);
          }
        }).catch((error: Error) => {
          if (this.configChunk === chunk) this.configChunk = undefined;
          if (!settled) {
            fail(error);
          } else if (established && !locallyCancelled && rpc === this.rpc && generation === this.generation) {
            this.disconnect((this.environmentLabel || '服务端') + ' 配置订阅中断，正在重连', true, false);
          }
        });
      });
    } catch (error) {
      if (rpc !== this.rpc || generation !== this.generation) throw error as Error;
      const err = error as Error;
      const message = err.message || '';
      if (this.configChunk) {
        locallyCancelled = true;
        rpc.cancelStream(this.configChunk);
        this.configChunk = undefined;
      }
      if (err instanceof ServerConfigIncompatibleError || message.includes('服务器身份不一致') ||
        message.includes('不兼容')) {
        throw err;
      }
      const empty: EmptyPayload = {};
      const raw = await rpc.request('server.getConfig', empty, undefined, 30000, false);
      return this.decodeServerConfig(raw, environmentId, false);
    }
  }

  private async finishConnection(target: string, environmentId: string, base: string,
    saved: SavedSession | undefined, generation: number, credentialsChanged: boolean = false,
    ackWindow: number = 1, outcome?: ConnectOutcome): Promise<void> {
    const socket = webSocket.createWebSocket();
    const rpc = new RpcClient(new NativeSender(socket), ackWindow);
    this.socket = socket;
    this.rpc = rpc;
    this.heartbeat = createHeartbeatState(Date.now());
    this.inboundFrames = 0;
    rpc.onFailure = (message: string) => {
      if (generation !== this.generation) return;
      this.disconnect(message, true, false);
    };
    let opened = false;
    let openTimer = 0;
    let resolveOpen: () => void = () => {};
    let rejectOpen: (error: Error) => void = () => {};
    const openPromise = new Promise<void>((resolve, reject) => {
      resolveOpen = resolve;
      rejectOpen = reject;
    });
    const clearOpenTimer = (): void => {
      if (openTimer) { clearTimeout(openTimer); openTimer = 0; }
    };
    const settleOpen = (): void => {
      if (opened) return;
      opened = true;
      clearOpenTimer();
      resolveOpen();
    };
    const failOpen = (message: string): void => {
      if (opened) return;
      opened = true;
      clearOpenTimer();
      rejectOpen(new Error(message));
    };
    openTimer = setTimeout(() => {
      openTimer = 0;
      if (generation !== this.generation) { settleOpen(); return; }
      failOpen('WebSocket 握手超时，请检查网络和服务器状态');
    }, SOCKET_OPEN_TIMEOUT_MS) as number;

    socket.on('open', (error: BusinessError) => {
      if (generation !== this.generation) { settleOpen(); return; }
      if (error && error.code !== 0) {
        const msg = 'WebSocket 握手失败（错误码 ' + error.code + '），请检查网络和服务端版本';
        failOpen(msg);
        rpc.fail(msg);
        return;
      }
      this.heartbeat = recordHeartbeatInbound(this.heartbeat, Date.now());
      settleOpen();
    });
    socket.on('message', (error: BusinessError, data: string | ArrayBuffer) => {
      if (generation !== this.generation) return;
      if (!opened) settleOpen();
      if ((error && error.code !== 0) || typeof data !== 'string') {
        rpc.fail('收到无效 WebSocket 消息');
        return;
      }
      this.heartbeat = recordHeartbeatInbound(this.heartbeat, Date.now());
      this.inboundFrames++;
      if (this.probeInboundNotify) this.probeInboundNotify();
      rpc.receive(data);
    });
    socket.on('error', (error: BusinessError) => {
      if (generation !== this.generation) { settleOpen(); return; }
      const detail = error && typeof error.code === 'number' && error.code !== 0 ? '（错误码 ' + error.code + '）' : '';
      const msg = 'WebSocket 连接失败或中断' + detail + '；提交中的请求结果未知，请重连并核对会话';
      failOpen(msg);
      rpc.fail(msg);
    });
    socket.on('close', (_error: BusinessError, value: webSocket.CloseResult) => {
      if (generation !== this.generation) { settleOpen(); return; }
      const code = value && typeof value.code === 'number' ? value.code : 0;
      const detail = code > 0 && code !== 1000 ? '（状态码 ' + code + '）' : '';
      const msg = '连接已断开' + detail + '；提交中的任务结果未知，请重连并同步会话';
      failOpen(msg);
      rpc.fail(msg);
    });
    this.status = '正在连接与校验服务器';
    this.onUpdate();
    try {
      const connectOptions: webSocket.WebSocketRequestOptions | undefined =
        shouldBypassSystemProxy(target) ? { proxy: 'no-proxy' } : undefined;
      const started = connectOptions ? await socket.connect(target, connectOptions) : await socket.connect(target);
      if (!started) throw new Error('连接失败');
      await openPromise;
    } catch (error) {
      clearOpenTimer();
      const message = (error as Error).message || '';
      if (message.includes('WebSocket') || message.includes('连接已断开')) throw error as Error;
      throw new Error('WebSocket 连接失败，请检查网络和服务端版本');
    } finally {
      clearOpenTimer();
    }
    if (generation !== this.generation) return;
    if (!this.inBackground) this.startHeartbeat(rpc, generation);
    const config = await this.loadInitialConfig(rpc, generation, environmentId);
    if (generation !== this.generation) return;
    if (this.lastShellEnvironmentId && this.lastShellEnvironmentId !== environmentId) {
      this.shell.clear();
      this.preservedThread = undefined;
      this.forceThreadSnapshotId = '';
      this.threadSyncError = '';
    }
    this.lastShellEnvironmentId = environmentId;
    this.cachedCapabilities = {};
    this.applyConfig(config);
    if (saved) {
      if (this.store && credentialsChanged) {
        await this.store.save(saved);
        if (outcome) {
          outcome.credentialPersisted = true;
          outcome.persistedBase = base;
        }
      }
      if (generation !== this.generation) return;
      this.saved = saved;
      if (credentialsChanged) {
        this.lastCredentialExchangeGeneration = generation;
        this.lastCredentialExchangeBase = base;
      }
    } else {
      this.saved = undefined;
    }
    this.cloudBase = base;
    this.cloudEnvironmentId = environmentId;
    const recovery = this.recoveryStore ? await this.recoveryStore.load() : this.recovery;
    if (generation !== this.generation) return;
    this.recovery = recovery ? recoveryState(recovery, this.recoveryBase || base, environmentId) : undefined;
    this.sessionAccess = undefined;
    this.ready = true;
    this.connectedAt = Date.now();
    this.lastConnectionError = '';
    this.approvalPendingCode = '';
    this.approvalPendingHost = '';
    this.shellRetryDelay = 250;
    this.threadRetryDelay = 250;
    this.subscribeShell();
    this.status = '已连接';
    void this.refreshSessionAccess();
    const hasPendingRecovery = !!this.recovery?.pendingId && !!this.recovery.threadId;
    const resumeThreadId = hasPendingRecovery
      ? (this.recovery as RecoveryState).threadId
      : (this.pendingSelectedThreadId
        ? this.pendingSelectedThreadId
        : (!this.draftScope ? (this.recovery?.threadId || this.lastWatchedThreadId) : ''));
    if (this.awaitingResend) {
      this.deferredResumeThreadId = resumeThreadId;
      this.onUpdate();
      if (this.cloud) this.scheduleCloudRenewal(generation);
      else if (saved?.kind === 'dpop') this.scheduleDirectDpopRenewal(generation);
      this.notifySessionWaiters();
      return;
    }
    this.resumingWatchThreadId = resumeThreadId;
    const watchSeqBeforeUpdate = this.watchSeq;
    this.onUpdate();
    if (this.cloud) this.scheduleCloudRenewal(generation);
    else if (saved?.kind === 'dpop') this.scheduleDirectDpopRenewal(generation);
    this.notifySessionWaiters();
    if (resumeThreadId) {
      if (generation !== this.generation || !this.ready || this.watchSeq !== watchSeqBeforeUpdate) {
        if (this.resumingWatchThreadId === resumeThreadId) this.resumingWatchThreadId = '';
        return;
      }
      const targetThreadId = !hasPendingRecovery && this.pendingSelectedThreadId
        ? this.pendingSelectedThreadId
        : resumeThreadId;
      if (this.pendingSelectedThreadId === targetThreadId) this.pendingSelectedThreadId = '';
      this.resumingWatchThreadId = targetThreadId;
      try { await this.watch(targetThreadId); }
      finally { if (this.resumingWatchThreadId === targetThreadId) this.resumingWatchThreadId = ''; }
    }
  }

  applyVerifiedSettingsConfig(value: Object, environmentId: string, generation: number | undefined): void {
    const config = record(value);
    if (!this.ready || generation !== this.generation || !environmentId ||
      environmentId !== this.activeEnvironmentId() || record(config.environment).environmentId !== environmentId) {
      throw new Error('设置回读环境已变化');
    }
    this.applyConfig(config); this.onUpdate();
  }

  private applyConfig(config: Record<string, Object>): void {
    const nextConfig: Record<string, Object> = {};
    for (const key of Object.keys(config)) nextConfig[key] = config[key];
    this.models = nextConfig.providers ? models(nextConfig) : [];
    const environment = record(nextConfig.environment);
    this.capabilities = environment.capabilities === undefined || environment.capabilities === null ?
      {} : record(environment.capabilities);
    const platform = environment.platform === undefined || environment.platform === null ? undefined : record(environment.platform);
    this.platform = platform === undefined ? '' : objectText(platform, 'os');
    this.serverSettings = nextConfig.settings === undefined || nextConfig.settings === null ? {} : record(nextConfig.settings);
    this.newProjectsRoot = objectText(nextConfig, 'newProjectsRoot');
    this.scratchWorkspaceRoot = objectText(nextConfig, 'scratchWorkspaceRoot');
    this.addProjectBaseDirectory = objectText(this.serverSettings, 'addProjectBaseDirectory');
    this.ghqCloneLayout = objectBool(this.serverSettings, 'ghqCloneLayout');
    this.workflowsEnabled = this.serverSettings.workflowsEnabled === true;
    this.threadGroupsEnabled = this.serverSettings.threadGroupsEnabled === true;
    this.config = nextConfig;
    this.snoozePresets = snoozeSettingsFrom(this.serverSettings.snoozePresets);
    this.offeredSourceControlProviders = offeredProvidersFrom(this.serverSettings.offeredSourceControlProviders);
    this.captureDirectAddresses(nextConfig);
    this.requireDeviceApproval = !!nextConfig.settings && record(nextConfig.settings).requireConnectDeviceApproval === true;
    this.offersPeerLinks = offersPeerLinksFromConfig(nextConfig);
    this.hostPressure = parseHostPressure(nextConfig.hostPressure);
    const configEnvId = typeof environment.environmentId === 'string' ? (environment.environmentId as string) : '';
    if (configEnvId) {
      this.lastConfigSnapshot = nextConfig;
      this.lastConfigEnvironmentId = configEnvId;
      try {
        this.lastConfigDigest = serverConfigSnapshotDigest(nextConfig);
      } catch (_) {
        this.lastConfigDigest = '';
      }
    } else {
      this.lastConfigSnapshot = undefined;
      this.lastConfigEnvironmentId = '';
      this.lastConfigDigest = '';
    }
  }

  private scheduleDirectDpopRenewal(generation: number): void {
    clearTimeout(this.directDpopRenewal); this.directDpopRenewal = 0;
    if (this.cloud || !this.ready || !this.saved || this.saved.kind !== 'dpop') return;
    const scheduleNext = (expiresAt: number): void => {
      if (generation !== this.generation || !this.ready || this.cloud ||
        !this.saved || this.saved.kind !== 'dpop') return;
      const now = Date.now();
      const floor = now < expiresAt ? 5000 : DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS;
      const delay = Math.max(floor, expiresAt - DPOP_ACCESS_TOKEN_REFRESH_SKEW_MS - now);
      this.directDpopRenewal = setTimeout(() => {
        this.directDpopRenewal = 0;
        if (generation !== this.generation || !this.ready || this.cloud ||
          !this.saved || this.saved.kind !== 'dpop') return;
        const current = this.saved;
        try {
          void this.ensureDirectDpopToken(current, undefined, true, generation).then((renewed: SavedSession) => {
            if (generation !== this.generation || !this.ready || this.cloud) return;
            scheduleNext(Math.max(expiresAt, renewed.expiresAt));
          }).catch((error: Error) => {
            if (generation !== this.generation || !this.ready || this.cloud) return;
            if (this.isBlockedDirectDpopError(error)) return;
            scheduleNext(expiresAt);
          });
        } catch (_) {
          scheduleNext(expiresAt);
        }
      }, delay) as number;
    };
    scheduleNext(this.saved.expiresAt);
  }

  private scheduleCloudRenewal(generation: number): void {
    clearTimeout(this.cloudRenewal); this.cloudRenewal = 0;
    if (!this.cloud || this.inBackground) return;
    const transport = this.cloud;
    this.cloudRenewalFailures = 0;
    const renew = (): void => {
      this.cloudRenewal = 0;
      if (generation !== this.generation || this.cloud !== transport || this.inBackground) return;
      const scheduleFailure = (): void => {
        if (generation !== this.generation || this.cloud !== transport || this.inBackground) return;
        this.cloudRenewalFailures += 1;
        this.status = 'T3 Connect 凭证续期失败，正在重试';
        this.emitUpdate();
        const delay = cloudRenewalDelayMs(0, Date.now(), this.cloudRenewalFailures, this.inBackground);
        if (delay > 0) this.cloudRenewal = setTimeout(renew, delay) as number;
      };
      try {
        void transport.renew().then((next: number) => {
          if (generation !== this.generation || this.cloud !== transport || this.inBackground) return;
          this.cloudRenewalFailures = 0;
          const delay = cloudRenewalDelayMs(next, Date.now(), 0, this.inBackground);
          if (delay > 0) this.cloudRenewal = setTimeout(renew, delay) as number;
        }).catch(() => {
          scheduleFailure();
        });
      } catch (_) {
        scheduleFailure();
      }
    };
    let knownExpiresAt = 0;
    try { knownExpiresAt = transport.tokenExpiresAt ? transport.tokenExpiresAt() : 0; } catch (_) {}
    const initialDelay = cloudRenewalDelayMs(knownExpiresAt, Date.now(), 0, this.inBackground);
    if (initialDelay > 0) this.cloudRenewal = setTimeout(renew, initialDelay) as number;
  }

  clearCachedSession(): void {
    this.saved = undefined;
  }

  disconnect(message: string = '已断开；提交中的请求结果未知，请重连并同步会话', recover: boolean = false,
    clearShell: boolean = false, keepBackoff: boolean = false): void {
    if (clearShell) this.saved = undefined;
    const wasReady = this.ready;
    const stayedStable = wasReady && this.connectedAt > 0 && (Date.now() - this.connectedAt) >= BACKOFF_RESET_AFTER_MS;
    if (stayedStable) this.retryFailureCount = 0;
    const useFastDropRetry = wasReady && this.retryFailureCount === 0;
    if (recover) {
      this.retryFailureCount++;
      this.lastConnectionError = message;
    } else if (!keepBackoff) {
      this.retryFailureCount = 0;
      this.lastConnectionError = '';
      this.approvalPendingCode = '';
      this.approvalPendingHost = '';
    }
    if (!clearShell && this.thread && (this.thread.cursor >= 0 || this.thread.resumeCursor >= 0)) {
      this.preservedThread = this.thread;
    } else if (clearShell) {
      this.preservedThread = undefined;
      this.pendingSelectedThreadId = '';
      this.forceThreadSnapshotId = '';
    }
    this.watchSeq++;
    this.watchingThreadId = '';
    this.resumingWatchThreadId = '';
    this.threadSyncError = '';
    this.connectedAt = 0;
    this.resumeWanted = recover;
    clearTimeout(this.retryTimer); this.retryTimer = 0;
    clearTimeout(this.notifyTimer); this.notifyTimer = 0;
    clearTimeout(this.cloudRenewal); this.cloudRenewal = 0;
    this.cloudRenewalFailures = 0;
    clearTimeout(this.directDpopRenewal); this.directDpopRenewal = 0;
    clearTimeout(this.shellRetryTimer); this.shellRetryTimer = 0;
    clearTimeout(this.threadRetryTimer); this.threadRetryTimer = 0;
    this.generation++;
    this.stopWorkflowSubscriptions(false, recover ? new Error(message) : undefined);
    this.stopLinkedThreadRefreshSubscriptions(false, recover ? new Error(message) : undefined);
    this.stopPullRequestRefreshSubscriptions(false);
    this.hostPressure = undefined;
    this.heartbeat = createHeartbeatState(0);
    this.mediaCache.clear();
    this.turnItemDetailCache.clear();
    this.turnItemDetailInFlight.clear();
    this.runtimeModeLimitsCache.clear();
    this.stopRequestedToken = 0;
    this.stopRequestedThreadId = '';
    this.stopRequestedRunId = '';
    this.notifyThreadSequenceWaiters();
    this.probing = undefined;
    this.probeInboundNotify = undefined;
    this.ready = false; this.peerAccessState = undefined; this.offersPeerLinks = false;
    this.peerLinkNamesCache = []; this.peerLinkNamesPromise = undefined; this.peerLinkNamesFetched = false;
    this.requireDeviceApproval = false;
    this.authAccessLoaded = false;
    this.accessChunk = undefined;
    this.accessListener = undefined;
    this.authAccess = { pairingLinks: [], devices: [], devicesKnown: false };
    this.threadChunk = undefined;
    this.shellChunk = undefined;
    this.configChunk = undefined;
    this.worktreeChunk = undefined;
    this.worktreeSetup = undefined;
    this.worktreeSetupThreadId = '';
    this.worktreeSetupAttemptId = '';
    this.worktreeSetupReleased = false;
    this.worktreeSetupRetiredAttempts.clear();
    this.historyCommitSeq += 1;
    if (clearShell) {
      this.shell.clear();
      this.cachedCapabilities = {};
      this.lastShellEnvironmentId = '';
      this.lastConfigSnapshot = undefined;
      this.lastConfigDigest = '';
      this.lastConfigEnvironmentId = '';
      this.shellCompactDegraded = false;
      this.shellDecodeErrors = 0;
      this.textDeltaResyncs.clear();
    } else {
      this.shell.resetForReconnect();
    }
    this.models = [];
    this.config = {};
    this.capabilities = {};
    this.serverSettings = {};
    this.platform = '';
    this.newProjectsRoot = '';
    if (clearShell) this.scratchWorkspaceRoot = '';
    this.addProjectBaseDirectory = '';
    this.ghqCloneLayout = false;
    this.workflowsEnabled = false;
    this.threadGroupsEnabled = false;
    this.snoozePresets = snoozeSettingsFrom(undefined);
    this.offeredSourceControlProviders = {};
    this.sessionAccess = undefined;
    this.thread = undefined;
    this.cloudBase = '';
    this.cloudWsBase = '';
    this.cloudEnvironmentId = '';
    clearInterval(this.timer);
    this.timer = 0;
    const rpc = this.rpc;
    const socket = this.socket;
    this.rpc = undefined;
    this.socket = undefined;
    rpc?.fail(message);
    if (socket) void socket.close().catch(() => {});
    this.status = message;
    if (recover) this.retry(this.computeRetryDelay(useFastDropRetry));
    this.emitUpdate();
    if (!keepBackoff) this.notifySessionWaiters();
  }

  async workspaceLayoutCommands(projectId: string): Promise<WorktreeLayoutCommandView[]> {
    const rpc = this.requireRpc();
    if (this.canScope('filesystem:read') !== true) return [];
    const payload: Record<string, Object> = {};
    payload['projectId'] = projectId;
    const value = await rpc.request('workspace.layoutCommands', payload, undefined, 10000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseWorktreeLayoutCommands(value);
  }

  async launch(projectId: string, prompt: string, settings: TaskSettings,
    workspace: DraftWorkspace = emptyWorkspace(), context: ComposerContextRecord[] = [],
    isGitRepo: boolean = true): Promise<string> {
    const rpc = this.requireRpc();
    if (this.mutationPending) throw new Error('请先核对上次提交结果');
    validateTaskSettings(this.config, projectId, settings);
    const draft: ComposerDraft = { version: 1, draftId: 'launch', localId: '', environmentId: this.activeEnvironmentId(),
      projectId, text: prompt, modelSelection: settings.modelSelection, runtimeMode: settings.runtimeMode,
      interactionMode: settings.interactionMode, workspace, attachments: [], context, updatedAt: Date.now() };
    const attachments: DraftAttachment[] = this.attachments.slice();
    const limit = attachmentLimitError(attachments);
    if (limit) throw new Error(limit);
    const composed = composeMessageWithContexts(prompt, context);
    const threadId = util.generateRandomUUID();
    const messageId = util.generateRandomUUID();
    const input = record(launchTask(util.generateRandomUUID(), threadId, messageId, projectId, composed.text, settings,
      attachments, composed.context.length ? contextPayload(composed.context) : undefined, launchWorkspace(draft, isGitRepo)));
    if (workspace.mode === 'worktree' && this.canScope('filesystem:read') === true) {
      let commands: WorktreeLayoutCommandView[] = [];
      try {
        commands = await this.workspaceLayoutCommands(projectId);
      } catch (_) {
        if (rpc !== this.rpc) throw new Error('连接已变更');
      }
      if (rpc !== this.rpc) throw new Error('连接已变更');
      if (commands.length > 0) {
        const blocked = worktreeLayoutBlockMessage(commands, this.config);
        if (blocked) throw new Error(blocked);
      }
    }
    this.launching = true;
    this.watchSeq++;
    this.watchingThreadId = '';
    this.pendingSelectedThreadId = '';
    try {
      await this.selectRecovery(threadId);
      // Retain the allocated identity if the launch acknowledgement is lost.
      this.thread = new ThreadState(threadId);
      await this.mutate('orchestration.launchThread', input, messageId, 'message', true, true);
      if (!this.thread) this.thread = new ThreadState(threadId);
      if (workspace.mode === 'worktree') this.watchWorktreeSetup();
      this.draftScope = ''; this.attachment = undefined; this.attachments = [];
      return threadId;
    } catch (error) {
      // A known rejection created no run. Drop the provisional marker so a reconnect does not
      // open a nonexistent thread and the user can retry from the intact draft.
      if (error instanceof RpcFailure && error.known && this.recovery && !this.recovery.pendingId) {
        this.recovery = undefined;
        this.thread = undefined;
        if (this.recoveryStore) {
          try { await this.recoveryStore.clear(); } catch (_) {}
        }
      }
      if (error instanceof RpcFailure) {
        const layoutMessage = formatWorktreeLayoutError(error.errorMessage, this.config);
        if (layoutMessage) throw new Error(layoutMessage);
      }
      throw error as Error;
    } finally { this.launching = false; this.onUpdate(); }
  }

  async configureThread(settings: TaskSettings): Promise<void> {
    if (!this.thread || this.thread.cursor < 0) throw new Error('请先同步会话');
    const projectId = typeof this.thread.details.projectId === 'string' ? this.thread.details.projectId : '';
    validateTaskSettings(this.config, projectId, settings);
    const id = util.generateRandomUUID();
    const command: ThreadSettingPayload = { type: 'thread.model-selection.set', commandId: id,
      threadId: this.thread.threadId, modelSelection: settings.modelSelection };
    const state = this.thread;
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
    if (this.thread === state) state.details.modelSelection = settings.modelSelection;
  }

  async changeThreadMode(mode: string, interaction: boolean): Promise<void> {
    if (!this.thread || this.thread.cursor < 0) throw new Error('请先同步会话');
    const id = util.generateRandomUUID();
    const command: ThreadSettingPayload = interaction ? { type: 'thread.interaction-mode.set', commandId: id,
      threadId: this.thread.threadId, interactionMode: mode } : { type: 'thread.runtime-mode.set', commandId: id,
      threadId: this.thread.threadId, runtimeMode: mode };
    const current = this.thread.details;
    const settings: TaskSettings = { modelSelection: record(current.modelSelection) as Object as ModelSelection,
      runtimeMode: interaction ? text(current.runtimeMode) : mode,
      interactionMode: interaction ? mode : text(current.interactionMode) };
    validateTaskSettings(this.config, typeof current.projectId === 'string' ? current.projectId : '', settings);
    const state = this.thread;
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
    if (this.thread === state) { if (interaction) state.details.interactionMode = mode; else state.details.runtimeMode = mode; }
  }

  async providerRuntimeModeLimits(instanceId: string, cwd: string): Promise<ProviderRuntimeModeLimit[]> {
    const cleanInstance = (instanceId || '').trim();
    const cleanCwd = (cwd || '').trim();
    if (!this.ready || !this.rpc || !cleanInstance || !cleanCwd) return [];
    const rpc = this.rpc;
    const generation = this.generation;
    const key = String(generation) + ':' + cleanInstance + '\0' + cleanCwd;
    const cached = this.runtimeModeLimitsCache.get(key);
    if (cached && (Date.now() - cached.at) < RUNTIME_MODE_LIMITS_TTL_MS) {
      return cached.limits.slice();
    }
    try {
      const payload: Record<string, Object> = {};
      payload['instanceId'] = cleanInstance;
      payload['cwd'] = cleanCwd;
      const value = await rpc.request('server.getProviderRuntimeModeLimits', payload, undefined, 10000, false);
      if (rpc !== this.rpc || generation !== this.generation) return [];
      const limits = parseProviderRuntimeModeLimits(value);
      if (this.runtimeModeLimitsCache.size >= 32) {
        const first = this.runtimeModeLimitsCache.keys().next();
        if (!first.done) this.runtimeModeLimitsCache.delete(first.value);
      }
      this.runtimeModeLimitsCache.set(key, { at: Date.now(), limits: limits.slice() });
      return limits;
    } catch (_) {
      // Older servers without server.getProviderRuntimeModeLimits degrade silently.
      return [];
    }
  }

  async queue(
    action: string,
    runId: string = '',
    beforeRunId: string | null = null,
    prompt: string = '',
    modelSelection?: ModelSelection
  ): Promise<void> {
    if (!this.thread || this.thread.cursor < 0) {
      if (action === 'edit') throw new QueueEditOutcomeError('not_sent', '请先同步会话');
      throw new Error('请先同步会话');
    }
    const threadId = this.thread.threadId;
    const readOnly = this.threadReadOnlyReason(threadId);
    if (readOnly) {
      if (action === 'edit') throw new QueueEditOutcomeError('not_sent', readOnly);
      throw new PreSendMutationError(readOnly);
    }
    if (action === 'start' && this.thread.runs.some((run: Record<string, Object>) =>
      ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)))) {
      throw new Error('运行中不能立即开始排队消息，请使用立即引导或等待结束');
    }
    if (action !== 'resume' && !this.thread.runs.some((run: Record<string, Object>) => run.id === runId && run.status === 'queued')) {
      if (action === 'edit') throw new QueueEditOutcomeError('not_sent', '队列任务状态已变化，请同步后再操作');
      throw new Error('队列任务状态已变化，请同步后再操作');
    }
    const id = util.generateRandomUUID();
    // P0-11: Never auto-resend queued-run.edit after socket loss / unknown outcome.
    const resend = action === 'start' || action === 'resume';
    const command = queueCommand(id, threadId, action, runId, beforeRunId, prompt, modelSelection);
    let result: Record<string, Object> = {};
    try {
      result = await this.mutate('orchestration.dispatchCommand', command, id, 'response', false, resend);
    } catch (error) {
      if (action === 'edit') {
        if (error instanceof PreSendMutationError) {
          throw new QueueEditOutcomeError('not_sent', error.message || '未发送请求，请重新操作');
        }
        if (error instanceof RpcFailure && error.known) {
          if (modelSelection !== undefined) {
            const lower = ((error.errorMessage || '') + ' ' + (error.message || '')).toLowerCase();
            if (lower.includes('modelselection') || lower.includes('unexpected') || lower.includes('schema') || lower.includes('decode') || lower.includes('invalid')) {
              throw new QueueEditOutcomeError('rejected', '当前服务端版本不支持修改排队消息的模型或选项，仅支持编辑文本');
            }
          }
          throw new QueueEditOutcomeError('rejected', error.message || '服务端拒绝了排队编辑');
        }
        throw new QueueEditOutcomeError('unknown', '操作结果未确认，请先刷新队列核对，不会自动重试');
      }
      throw error as Error;
    }
    if (action === 'edit' && modelSelection !== undefined) {
      const resultSeq = typeof result.sequence === 'number' && Number.isFinite(result.sequence)
        ? (result.sequence as number)
        : -1;
      const waitMs = resultSeq > 0 ? 1500 : 350;
      await this.waitForQueuedEditVerification(threadId, runId, modelSelection, resultSeq, waitMs);
      if (!this.thread || this.thread.threadId !== threadId || this.thread.cursor < 0) {
        throw new Error('文本已提交，但未能确认排队消息的模型修改已生效，请同步会话后核对');
      }
      if (!this.queuedRunMatchesModelSelection(threadId, runId, modelSelection)) {
        if (resultSeq > 0 && this.thread.cursor >= resultSeq && this.hasQueuedRunRecord(threadId, runId)) {
          throw new Error('文本已更新，但当前服务端版本不支持修改排队消息的模型或选项，该任务仍保留原模型');
        }
        throw new Error('文本已提交，但未能确认排队消息的模型修改已生效，请同步会话后核对');
      }
    }
  }

  async newThread(projectId: string, instanceId: string, model: string): Promise<string> {
    const rpc = this.requireRpc();
    if (this.launching) throw new Error('新任务正在提交，请稍候');
    if (this.mutating || this.recovery?.pendingId) throw new Error('请求正在提交，请稍候');
    this.watchSeq++;
    this.watchingThreadId = '';
    this.pendingSelectedThreadId = '';
    const previousChunk = this.threadChunk;
    this.threadChunk = undefined;
    if (previousChunk) rpc.cancelStream(previousChunk);
    const threadId = util.generateRandomUUID();
    const command = createThread(util.generateRandomUUID(), threadId, projectId, instanceId, model);
    // Keep the allocated ID even if acknowledgement is lost, so the user can reconcile it.
    this.thread = new ThreadState(threadId);
    this.onUpdate();
    await this.selectRecovery(threadId);
    await this.mutate('orchestration.dispatchCommand', command, threadId, 'create');
    return threadId;
  }

  private scheduleThreadResubscribe(threadId: string, generation: number): void {
    if (this.inBackground || !this.ready || generation !== this.generation || this.lastWatchedThreadId !== threadId) return;
    if (this.threadRetryTimer) return;
    const delay = this.threadRetryDelay;
    this.threadRetryDelay = Math.min(this.threadRetryDelay * 2, 30000);
    this.threadRetryTimer = setTimeout(() => {
      this.threadRetryTimer = 0;
      if (this.inBackground || !this.ready || generation !== this.generation || this.lastWatchedThreadId !== threadId) return;
      if (this.mutating || this.launching) return;
      void this.watch(threadId).catch(() => {
        if (!this.threadChunk) this.scheduleThreadResubscribe(threadId, generation);
      });
    }, delay) as number;
  }

  async watch(threadId: string): Promise<void> {
    if (!threadId.trim()) throw new Error('请输入会话 ID');
    const rpc = this.requireRpc();
    if (this.mutating || this.launching) throw new Error('请求正在提交，请稍候');
    const normalizedId = threadId.trim();
    if (this.recovery?.pendingId && this.recovery.threadId !== normalizedId) {
      throw new Error('请先核对原会话的未知提交');
    }
    const generation = this.generation;
    const seq = ++this.watchSeq;
    clearTimeout(this.threadRetryTimer); this.threadRetryTimer = 0;
    this.lastWatchedThreadId = normalizedId;
    if (this.pendingSelectedThreadId === normalizedId) this.pendingSelectedThreadId = '';
    this.watchingThreadId = normalizedId;
    const previousChunk = this.threadChunk;
    this.threadChunk = undefined;
    if (previousChunk) rpc.cancelStream(previousChunk);
    if (this.worktreeSetupThreadId && this.worktreeSetupThreadId !== normalizedId) {
      this.clearWorktreeSetup();
    }
    this.recoveredMessageId = '';
    this.historyCommitSeq += 1;
    try {
      await this.selectRecovery(normalizedId);
    } finally {
      if (this.watchSeq === seq) this.watchingThreadId = '';
    }
    if (rpc !== this.rpc || generation !== this.generation || seq !== this.watchSeq) return;
    const hasPendingRecovery = !!this.recovery?.pendingId && this.recovery.threadId === normalizedId;
    if (this.forceThreadSnapshotId && this.forceThreadSnapshotId !== normalizedId) {
      this.forceThreadSnapshotId = '';
    }
    if (this.thread?.threadId !== normalizedId && this.preservedThread?.threadId !== normalizedId) {
      this.threadSyncError = '';
    }
    const currentReusable = !hasPendingRecovery && this.thread && this.thread.threadId === normalizedId &&
      (this.thread.cursor >= 0 || this.thread.resumeCursor >= 0) ? this.thread : undefined;
    const preservedReusable = !hasPendingRecovery && this.preservedThread && this.preservedThread.threadId === normalizedId &&
      (this.preservedThread.cursor >= 0 || this.preservedThread.resumeCursor >= 0) ? this.preservedThread : undefined;
    const reusable = currentReusable || preservedReusable;
    this.preservedThread = undefined;
    const forceSnapshot = this.forceThreadSnapshotId === normalizedId;
    let state: ThreadState;
    let afterSequence: number | undefined = undefined;
    if (reusable) {
      state = reusable;
      state.resetForReconnect();
      if (!forceSnapshot && state.resumeCursor >= 0) afterSequence = state.resumeCursor;
    } else {
      state = new ThreadState(normalizedId);
    }
    let resuming = afterSequence !== undefined;
    let receivedSnapshotOrSync = false;
    const reloadFullSnapshotNow = (): void => {
      this.forceThreadSnapshotId = state.threadId;
      this.threadSyncError = '';
      if (!this.inBackground && this.ready && generation === this.generation &&
        this.lastWatchedThreadId === state.threadId && !this.mutating && !this.launching) {
        void this.watch(state.threadId).catch(() => {
          if (!this.threadChunk) this.scheduleThreadResubscribe(state.threadId, generation);
        });
        return;
      }
      this.scheduleThreadResubscribe(state.threadId, generation);
    };
    const failThreadSync = (): void => {
      this.forceThreadSnapshotId = state.threadId;
      this.threadSyncError = '无法同步消息';
      this.status = '无法同步消息';
      this.emitUpdate();
      this.scheduleThreadResubscribe(state.threadId, generation);
    };
    this.thread = state;
    if (!this.threadSyncError) this.status = '正在同步会话';
    this.emitUpdate();
    const chunk = (value: Object): void => {
      if (rpc !== this.rpc || generation !== this.generation || this.threadChunk !== chunk) return;
      try {
        applyThreadStreamItem(state, value);
        this.notifyThreadSequenceWaiters();
      } catch (applyErr) {
        this.threadChunk = undefined;
        rpc.cancelStream(chunk);
        this.preservedThread = undefined;
        this.forceThreadSnapshotId = state.threadId;
        if (applyErr instanceof ThreadTextDeltaMismatchError) {
          const nextResyncs = (this.textDeltaResyncs.get(state.threadId) || 0) + 1;
          this.textDeltaResyncs.set(state.threadId, nextResyncs);
          resuming = false;
          reloadFullSnapshotNow();
          return;
        }
        if (resuming) {
          resuming = false;
          reloadFullSnapshotNow();
        } else {
          failThreadSync();
        }
        return;
      }
      const kind = typeof record(value).kind === 'string' ? text(record(value).kind) : '';
      if (kind === 'snapshot') {
        receivedSnapshotOrSync = true;
        resuming = false;
        if (this.forceThreadSnapshotId === state.threadId) this.forceThreadSnapshotId = '';
        this.threadSyncError = '';
        this.threadRetryDelay = 250;
      } else if (kind === 'synchronized') {
        receivedSnapshotOrSync = true;
        this.threadSyncError = '';
        this.threadRetryDelay = 250;
      }
      this.status = state.notices || '会话已同步';
      if (kind === 'snapshot' && this.recovery?.pendingId && !this.mutating &&
        this.recovery.threadId === state.threadId) {
        this.reconciled = true;
        const isComposerMessage = this.recovery.pendingKind === 'message';
        const isMcpMessage = this.recovery.pendingKind === 'mcp_message';
        const found = (isComposerMessage || isMcpMessage) && state.messages.some((m) => m.id === this.recovery?.pendingId);
        if (found && isComposerMessage) this.recoveredMessageId = this.recovery.pendingId;
        this.status = found ? '已核实上次指令已接收；请确认核对，不会重复发送' :
          '上次提交结果未知；已同步完整快照，请核对后确认，禁止自动重发';
      }
      const needsWorktreeSetup = state.runs.some((run: Record<string, Object>) =>
        String(run.status) === 'preparing' ||
        (String(run.status) === 'failed' && !this.threadWorktreePath()));
      if (needsWorktreeSetup && !this.worktreeChunk && this.worktreeSetupThreadId !== state.threadId &&
        this.thread === state) {
        this.watchWorktreeSetup(state.threadId);
      }
      this.notify();
    };
    if (this.threadChunk) rpc.cancelStream(this.threadChunk);
    this.threadChunk = chunk;
    const textDeltaResyncCount = this.textDeltaResyncs.get(state.threadId) || 0;
    const subscribePayload: SubscribeThreadPayload = {
      threadId: state.threadId,
      acceptBoundedSnapshot: true,
      requestCompletionMarker: true,
      acceptDedupedBodies: true
    };
    if (textDeltaResyncCount < MAX_TEXT_DELTA_RESYNCS) {
      subscribePayload.acceptTextDeltas = true;
    }
    if (afterSequence !== undefined) subscribePayload.afterSequence = afterSequence;
    void rpc.request('orchestration.subscribeThread', subscribePayload, chunk, STREAM_SUBSCRIBE_TIMEOUT_MS, false).then(() => {
      if (this.rpc !== rpc || generation !== this.generation || this.threadChunk !== chunk) return;
      this.threadChunk = undefined;
      if (this.recovery?.pendingId && this.recovery.threadId === state.threadId) {
        this.disconnect('会话订阅已结束，请重新连接', true, false);
        return;
      }
      if (!receivedSnapshotOrSync && resuming) {
        resuming = false;
        reloadFullSnapshotNow();
        return;
      }
      this.scheduleThreadResubscribe(state.threadId, generation);
    }).catch((error: Error) => {
      if (this.rpc !== rpc || generation !== this.generation || this.threadChunk !== chunk) return;
      this.threadChunk = undefined;
      if (this.recovery?.pendingId && this.recovery.threadId === state.threadId) {
        this.disconnect(error.message, true);
        return;
      }
      if (resuming) {
        resuming = false;
        reloadFullSnapshotNow();
        return;
      }
      if (error instanceof RpcFailure && error.known && state.cursor < 0) {
        if (this.thread === state) this.thread = undefined;
        if (this.forceThreadSnapshotId === state.threadId) this.forceThreadSnapshotId = '';
        this.threadSyncError = '';
        if (this.recovery && !this.recovery.pendingId && this.recovery.threadId === state.threadId) {
          this.recovery = undefined;
          if (this.recoveryStore) void this.recoveryStore.clear().catch(() => {});
        }
        this.status = '已连接';
        this.emitUpdate();
        return;
      }
      failThreadSync();
    });
  }

  async send(prompt: string, delivery: string = 'start', context: ComposerContextRecord[] = []): Promise<void> {
    const rpc = this.requireRpc();
    if (!this.thread || this.thread.cursor < 0) throw new Error('请先同步会话');
    const threadId = this.thread.threadId;
    const readOnly = this.threadReadOnlyReason(threadId);
    if (readOnly) throw new PreSendMutationError(readOnly);
    const messageId = util.generateRandomUUID();
    const composed = composeMessageWithContexts(prompt, context);
    const command = record(sendMessage(util.generateRandomUUID(), threadId, messageId, composed.text));
    if (!['auto', 'start', 'queue', 'steer'].includes(delivery)) throw new Error('无效发送方式');
    if (delivery === 'queue') { const mode: MessageDispatchMode = { type: 'queue_after_active' }; command.dispatchMode = mode; }
    if (delivery === 'steer' || delivery === 'auto') command.deliveryIntent = delivery;
    if (this.attachments.length) {
      if (this.attachmentThread !== threadId) throw new Error('附件属于其他会话，请重新选择');
      command.attachments = this.attachments.slice();
    }
    if (composed.context.length) command.context = contextPayload(composed.context);

    this.status = '正在提交';
    this.onUpdate();
    await this.mutate('orchestration.dispatchCommand', command, messageId, 'message', false, true);
    this.attachment = undefined; this.attachments = [];
    this.status = '指令已确认，请等待回复';
    this.onUpdate();
  }

  async sendMcpAppMessage(threadId: string, prompt: string, delivery: string = 'auto'): Promise<void> {
    this.requireRpc();
    if (!this.thread || this.thread.cursor < 0) throw new Error('请先同步会话');
    if (!threadId || !threadId.trim() || this.thread.threadId !== threadId) {
      throw new Error('目标会话已变化，未发送应用消息');
    }
    const readOnly = this.threadReadOnlyReason(threadId);
    if (readOnly) throw new PreSendMutationError(readOnly);
    if (!['auto', 'start', 'queue', 'steer'].includes(delivery)) throw new Error('无效发送方式');
    const body = prompt.trim();
    if (!body) throw new Error('请输入指令');
    const messageId = util.generateRandomUUID();
    const command = record(sendMessage(util.generateRandomUUID(), threadId, messageId, body));
    const emptyAttachments: Attachment[] = [];
    command.attachments = emptyAttachments;
    if (delivery === 'queue') { const mode: MessageDispatchMode = { type: 'queue_after_active' }; command.dispatchMode = mode; }
    if (delivery === 'steer' || delivery === 'auto') command.deliveryIntent = delivery;

    this.status = '正在提交';
    this.onUpdate();
    await this.mutate('orchestration.dispatchCommand', command, messageId, 'mcp_message', false, true);
    this.status = '指令已确认，请等待回复';
    this.onUpdate();
  }

  async listBranches(cwd: string, query: string = ''): Promise<BranchView[]> {
    const rpc = this.requireRpc();
    const value = await rpc.request('vcs.listRefs', branchListInput(cwd, query), undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载分支');
    return branches(value);
  }
  async listBranchesPage(
    cwd: string,
    query: string = '',
    cursor?: number,
    refKind: 'local' | 'all' | 'remote' = 'local',
    limit: number = 100
  ): Promise<BranchPage> {
    const rpc = this.requireRpc();
    const value = await rpc.request('vcs.listRefs', branchPageInput(cwd, query, refKind, cursor, limit), undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载分支');
    return branchesPage(value, refKind === 'local');
  }
  async refreshVcs(cwd: string): Promise<VcsView> {
    const rpc = this.requireRpc();
    const value = await rpc.request('vcs.refreshStatus', refreshStatusInput(cwd), undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return applyVcsStatus(emptyVcs(), value);
  }
  async switchBranch(cwd: string, branch: string): Promise<void> {
    const rpc = this.requireRpc();
    await rpc.request('vcs.switchRef', switchBranchInput(cwd, branch), undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载分支');
  }
  async searchEntries(cwd: string, query: string, limit: number = 20): Promise<MentionFileEntry[]> {
    const rpc = this.requireRpc();
    const payload: FileSearchPayload = {
      cwd,
      query: query.trim().slice(0, 256),
      limit: Math.max(1, Math.min(200, Math.floor(limit)))
    };
    const value = record(await rpc.request('projects.searchEntries', payload, undefined, 10000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return objects(value.entries).map((entry: Object): MentionFileEntry => {
      const row = record(entry);
      return {
        path: text(row.path),
        kind: typeof row.kind === 'string' ? row.kind : 'file'
      };
    });
  }
  async searchFiles(cwd: string, query: string, imageOnly: boolean = false): Promise<string[]> {
    const rpc = this.requireRpc();
    const payload: FileSearchPayload = { cwd, query: query.slice(0, 256), limit: 40 };
    if (imageOnly) payload.imageOnly = true;
    const value = record(await rpc.request('projects.searchEntries', payload, undefined, 10000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return objects(value.entries).map((entry: Object) => text(record(entry).path));
  }
  threadCwd(): string {
    if (this.thread && typeof this.thread.details.worktreePath === 'string' && this.thread.details.worktreePath.trim()) {
      return this.thread.details.worktreePath;
    }
    const projectId = this.thread && typeof this.thread.details.projectId === 'string' ? this.thread.details.projectId : '';
    const project = this.shell.projects.find((entry: ProjectView) => entry.id === projectId);
    if (project && project.workspaceRoot.trim()) return project.workspaceRoot;
    if (this.thread && typeof this.thread.details.workspaceRoot === 'string' && this.thread.details.workspaceRoot.trim()) {
      return this.thread.details.workspaceRoot;
    }
    return '';
  }
  threadWorktreePath(): string {
    return this.thread && typeof this.thread.details.worktreePath === 'string' && this.thread.details.worktreePath.trim()
      ? this.thread.details.worktreePath : '';
  }
  private resolveAssetExpiresAt(raw: Object | undefined, errorMessage: string = '文件链接已过期'): number {
    // Convert server expiry into local epoch using calibrated ServerClock offset; near-expiry links are not cached.
    return resolveAssetCacheExpiresAt(raw, Date.now(), errorMessage, serverClockOffset(this.activeEnvironmentId()));
  }
  private parseSignedAssetUrl(value: Record<string, Object>, expiredMessage: string = '文件链接已过期'): ParsedSignedAssetUrl {
    const relative = text(value.relativeUrl);
    const expiresAt = this.resolveAssetExpiresAt(value.expiresAt, expiredMessage);
    const url = safeAssetUrl(this.activeBase(), relative);
    return { url, expiresAt };
  }
  threadProject(): ProjectView | undefined {
    const projectId = this.thread && typeof this.thread.details.projectId === 'string' ? this.thread.details.projectId : '';
    if (!projectId) return undefined;
    return this.shell.projects.find((entry: ProjectView) => entry.id === projectId);
  }
  threadCheckpointScopes(): Record<string, Object>[] {
    return this.thread ? this.thread.checkpointScopes.slice() : [];
  }
  threadCheckpoints(): Record<string, Object>[] {
    return this.thread ? this.thread.checkpoints.slice() : [];
  }
  async listWorkspaceEntries(cwd: string, directoryPath: string): Promise<WorkspaceEntry[]> {
    const rpc = this.requireRpc();
    const value = await rpc.request('projects.listEntries', listEntriesInput(cwd, directoryPath), undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开文件');
    return workspaceEntries(value, this.platform);
  }
  async searchWorkspaceContents(cwd: string, query: string, regex: boolean = false): Promise<ContentMatch[]> {
    const rpc = this.requireRpc();
    const value = await rpc.request('projects.searchContents', contentSearchInput(cwd, query, regex), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新搜索');
    return contentMatches(value);
  }
  async readWorkspaceFile(cwd: string, relativePath: string): Promise<WorkspaceFile> {
    const rpc = this.requireRpc();
    const value = await rpc.request('projects.readFile', readFileInput(cwd, relativePath), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开文件');
    return workspaceFile(value, this.platform);
  }
  async workspaceFileUrl(cwd: string, path: string, inline: boolean = true): Promise<string> {
    const rpc = this.requireRpc();
    const resource = workspaceAssetResource(!this.draftScope && this.thread ? this.thread.threadId : '', cwd, path, !inline, this.platform);
    const payload: Record<string, Object> = {};
    payload.resource = resource;
    const value = record(await rpc.request('assets.createUrl', payload, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return this.parseSignedAssetUrl(value, '文件链接已过期').url;
  }
  async filePreviewUrl(cwd: string, path: string, inline: boolean = true): Promise<string> {
    const rpc = this.requireRpc();
    const resource = hostOrWorkspaceAssetResource(!this.draftScope && this.thread ? this.thread.threadId : '', cwd, path, !inline, this.platform);
    const payload: Record<string, Object> = {};
    payload.resource = resource;
    const value = record(await rpc.request('assets.createUrl', payload, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return this.parseSignedAssetUrl(value, '文件链接已过期').url;
  }
  async resolveProjectFaviconUrl(cwd: string, faviconPath: string = ''): Promise<ResolvedProjectFaviconUrl> {
    const rpc = this.requireRpc();
    const payload: Record<string, Object> = {};
    payload.resource = buildProjectFaviconResource(cwd, faviconPath);
    const value = record(await rpc.request('assets.createUrl', payload, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    const relative = text(value.relativeUrl);
    if (isProjectFaviconFallbackUrl(relative)) {
      return { missing: true, url: '', revision: '', expiresAt: 0 };
    }
    const parsed = this.parseSignedAssetUrl(value, '项目图标链接已过期');
    return {
      missing: false,
      url: parsed.url,
      revision: projectFaviconRevisionFromUrl(relative),
      expiresAt: parsed.expiresAt
    };
  }
  async downloadProjectFaviconBytes(url: string): Promise<DownloadedProjectFavicon> {
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET,
        usingCache: false,
        maxRedirects: 0,
        connectTimeout: 10000,
        readTimeout: 20000,
        maxLimit: PROJECT_FAVICON_MAX_SOURCE_BYTES,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      });
      const response = await request.request(url, options);
      if (response.responseCode !== 200) {
        throw new Error('项目图标下载失败（' + response.responseCode + '）');
      }
      if (!(response.result instanceof ArrayBuffer)) {
        throw new Error('项目图标响应不是二进制数据');
      }
      if (response.result.byteLength === 0 || response.result.byteLength > PROJECT_FAVICON_MAX_SOURCE_BYTES) {
        throw new Error('项目图标文件大小超出限制');
      }
      let contentType = '';
      if (response.header && typeof response.header === 'object') {
        const headerMap = response.header as Record<string, Object>;
        const keys = Object.keys(headerMap);
        for (let i = 0; i < keys.length; i += 1) {
          if (keys[i].toLowerCase() === 'content-type') {
            const raw = headerMap[keys[i]];
            if (typeof raw === 'string') contentType = raw;
            break;
          }
        }
      }
      return { bytes: response.result, contentType };
    } finally {
      request.destroy();
    }
  }
  async fileMetadata(path: string): Promise<WorkspaceFileMetadata | undefined> {
    if (!path || path.length > FILE_PATH_MAX_LENGTH) return undefined;
    try {
      const rpc = this.requireRpc();
      const payload = fileMetadataInput(path);
      const value = record(await rpc.request('filesystem.getMetadata', payload, undefined, 5000, false));
      if (rpc !== this.rpc || !Array.isArray(value.entries) || (value.entries as Object[]).length === 0) return undefined;
      const first = (value.entries as Object[])[0];
      if (first === null || first === undefined || typeof first !== 'object' || Array.isArray(first)) return undefined;
      const row = first as Record<string, Object>;
      const kind = typeof row.kind === 'string' ? row.kind : '';
      const meta: WorkspaceFileMetadata = { kind };
      if (typeof row.byteLength === 'number' && Number.isSafeInteger(row.byteLength) && row.byteLength >= 0) {
        meta.byteLength = row.byteLength;
      }
      if (typeof row.mimeType === 'string') {
        meta.mimeType = row.mimeType;
      }
      return meta;
    } catch (_) {
      return undefined;
    }
  }
  async fileMetadataKind(path: string): Promise<string> {
    const meta = await this.fileMetadata(path);
    return meta ? meta.kind : '';
  }
  async markdownMediaUrl(source: string, cwd: string = '', refresh: boolean = false): Promise<ResolvedMarkdownMedia> {
    const threadId = !this.draftScope && this.thread ? this.thread.threadId : '';
    return this.markdownMediaUrlForThread(threadId, source, cwd || this.threadCwd(), refresh);
  }
  async markdownMediaUrlForThread(threadId: string, source: string, cwd: string = '', refresh: boolean = false): Promise<ResolvedMarkdownMedia> {
    const toolImage = parseToolOutputImageSource(source);
    if (toolImage !== undefined) {
      return this.toolOutputImageUrlForThread(threadId, toolImage.itemId, toolImage.index, refresh);
    }
    const effectiveCwd = cwd || this.threadCwd();
    const classified = classifyMarkdownMediaSource(source, effectiveCwd);
    if (classified.access === 'blocked') throw new Error('不支持此图片或媒体路径');
    if (classified.access === 'direct') {
      return {
        url: classified.uri,
        kind: classified.kind,
        displayPath: classified.displayPath,
        expiresAt: 0,
        width: 0,
        height: 0
      };
    }
    const rpc = this.requireRpc();
    const generation = this.generation;
    const resource = markdownMediaAssetResource(threadId, effectiveCwd, classified, false);
    const cacheKey = this.mediaCache.key(generation, threadId, effectiveCwd, classified.path);
    return this.mediaCache.resolve(generation, cacheKey, async (): Promise<ResolvedMarkdownMedia> => {
      const payload: Record<string, Object> = {};
      payload.resource = resource;
      const value = record(await rpc.request('assets.createUrl', payload, undefined, 15000, false));
      if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
      const parsed = this.parseSignedAssetUrl(value, '文件链接已过期');
      let width = 0;
      let height = 0;
      if (value.imageDimensions && typeof value.imageDimensions === 'object') {
        const dims = record(value.imageDimensions);
        if (typeof dims.width === 'number' && dims.width > 0 && typeof dims.height === 'number' && dims.height > 0) {
          width = dims.width;
          height = dims.height;
        }
      }
      return {
        url: parsed.url,
        kind: classified.kind,
        displayPath: classified.displayPath,
        expiresAt: parsed.expiresAt,
        width,
        height
      };
    }, refresh);
  }
  async toolOutputImageUrlForThread(
    threadId: string,
    itemId: string,
    index: number,
    refresh: boolean = false
  ): Promise<ResolvedMarkdownMedia> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    const resource = toolOutputImageAssetResource(threadId, itemId, index);
    const cacheKey = this.mediaCache.key(generation, threadId, '', 'tool-output-image:' + itemId + ':' + String(index));
    return this.mediaCache.resolve(generation, cacheKey, async (): Promise<ResolvedMarkdownMedia> => {
      const payload: Record<string, Object> = {};
      payload.resource = resource;
      const value = record(await rpc.request('assets.createUrl', payload, undefined, 15000, false));
      if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
      const parsed = this.parseSignedAssetUrl(value, '图片链接已过期');
      let width = 0;
      let height = 0;
      if (value.imageDimensions && typeof value.imageDimensions === 'object') {
        const dims = record(value.imageDimensions);
        if (typeof dims.width === 'number' && dims.width > 0 && typeof dims.height === 'number' && dims.height > 0) {
          width = dims.width;
          height = dims.height;
        }
      }
      return {
        url: parsed.url,
        kind: 'image',
        displayPath: '',
        expiresAt: parsed.expiresAt,
        width,
        height
      };
    }, refresh);
  }
  evictMarkdownMediaUrl(url: string): boolean {
    return this.mediaCache.evictUrl(url);
  }
  async downloadUrlBytes(url: string, maxBytes: number = ATTACHMENT_MEMORY_CAP_BYTES): Promise<ArrayBuffer> {
    const request = http.createHttp();
    try {
      const effectiveMax = Number.isFinite(maxBytes) && maxBytes > 0
        ? Math.min(maxBytes, ATTACHMENT_MEMORY_CAP_BYTES)
        : ATTACHMENT_MEMORY_CAP_BYTES;
      const limit = Math.min(Math.max(effectiveMax, 1024 * 1024), ATTACHMENT_MEMORY_CAP_BYTES);
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET, usingCache: false,
        maxRedirects: 0, connectTimeout: 10000, readTimeout: 120000, maxLimit: limit,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      });
      const response = await request.request(url, options);
      if (response.responseCode !== 200) {
        if (response.responseCode === 401 || response.responseCode === 403 ||
          response.responseCode === 404 || response.responseCode === 410) {
          this.mediaCache.evictUrl(url);
        }
        throw new Error('媒体下载失败（' + response.responseCode + '）');
      }
      if (!(response.result instanceof ArrayBuffer)) throw new Error('媒体响应不是二进制数据');
      if (response.result.byteLength === 0 || response.result.byteLength > effectiveMax) {
        throw new Error('媒体文件大小超出预览限制');
      }
      return response.result;
    } finally { request.destroy(); }
  }
  async downloadWorkspaceFile(cwd: string, path: string): Promise<ArrayBuffer> {
    const url = await this.filePreviewUrl(cwd, path, false);
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET, usingCache: false,
        maxRedirects: 0, connectTimeout: 10000, readTimeout: 120000, maxLimit: 100 * 1024 * 1024,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      });
      const response = await request.request(url, options);
      if (response.responseCode !== 200) throw new Error('文件下载失败（' + response.responseCode + '）');
      if (response.result instanceof ArrayBuffer) return response.result;
      throw new Error('文件响应不是二进制数据');
    } finally { request.destroy(); }
  }
  private parseContentRangeHeader(headers: Object | undefined): string {
    if (!headers || typeof headers !== 'object') return '';
    const map = headers as Record<string, Object>;
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i += 1) {
      if (keys[i].toLowerCase() !== 'content-range') continue;
      const raw = map[keys[i]];
      if (typeof raw === 'string') return raw.trim();
      if (Array.isArray(raw) && raw.length === 1 && typeof raw[0] === 'string') return raw[0].trim();
    }
    return '';
  }

  private parseContentRangeTotal(headers: Object | undefined): number | undefined {
    const value = this.parseContentRangeHeader(headers);
    if (!value) return undefined;
    const match = /^bytes\s+(?:\*|\d+-\d+)\/(\d+)$/i.exec(value);
    if (!match || !match[1]) return undefined;
    const parsed = Number(match[1]);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
  }

  private isEmptyContentRangeHeader(headers: Object | undefined): boolean {
    const value = this.parseContentRangeHeader(headers);
    return /^bytes\s+\*\/0$/i.test(value);
  }

  async downloadBoundedAssetBytes(
    url: string,
    maxBytes: number,
    truncateAtLimit: boolean = false
  ): Promise<BoundedBytesResult> {
    const request = http.createHttp();
    if (typeof request.requestInStream !== 'function') {
      try {
        const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
          method: http.RequestMethod.GET, usingCache: false,
          maxRedirects: 0, connectTimeout: 10000, readTimeout: 120000,
          maxLimit: Math.min(100 * 1024 * 1024, truncateAtLimit ? Math.max(ZIP_PREVIEW_MAX_BYTES, maxBytes + 1024) : (maxBytes + 1024)),
          expectDataType: http.HttpDataType.ARRAY_BUFFER
        });
        if (truncateAtLimit) {
          const rangeHeaders: Record<string, string> = {};
          rangeHeaders['Range'] = 'bytes=0-' + maxBytes;
          options.header = rangeHeaders;
        }
        const response = await request.request(url, options);
        const rangeTotal = truncateAtLimit ? this.parseContentRangeTotal(response.header) : undefined;
        if (truncateAtLimit && response.responseCode === 416 && this.isEmptyContentRangeHeader(response.header)) {
          return { bytes: new Uint8Array(0), truncated: false };
        }
        const statusOk = response.responseCode === 200 || (truncateAtLimit && response.responseCode === 206);
        if (!statusOk) throw new Error('文件下载失败（' + response.responseCode + '）');
        if (!(response.result instanceof ArrayBuffer)) throw new Error('文件响应不是二进制数据');
        const full = new Uint8Array(response.result);
        if (full.byteLength > maxBytes) {
          if (!truncateAtLimit) throw new ZipPreviewTooLargeError(full.byteLength, maxBytes);
          return { bytes: full.slice(0, maxBytes), truncated: true };
        }
        const wasTruncated = rangeTotal !== undefined && rangeTotal > full.byteLength;
        return { bytes: full, truncated: wasTruncated };
      } finally {
        request.destroy();
      }
    }
    return new Promise<BoundedBytesResult>((resolve, reject) => {
      let settled = false;
      let exceeded = false;
      let truncated = false;
      let received = 0;
      let discardedExcess = 0;
      let contentRangeTotal: number | undefined = undefined;
      let emptyContentRange = false;
      const maxDiscardBytes = Math.max(ZIP_PREVIEW_MAX_BYTES, maxBytes);
      let chunks: Uint8Array[] = [];
      const cleanup = (): void => {
        try { request.off('headersReceive'); } catch (_) {}
        try { request.off('dataReceive'); } catch (_) {}
        try { request.off('dataEnd'); } catch (_) {}
        try { request.destroy(); } catch (_) {}
      };
      const finishResolve = (result: BoundedBytesResult): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const finishReject = (error: Error | ZipPreviewTooLargeError): void => {
        if (settled) return;
        settled = true;
        chunks = [];
        cleanup();
        reject(error);
      };
      request.on('headersReceive', (headers: Object) => {
        if (settled || exceeded) return;
        const contentLength = parseContentLengthHeader(headers);
        if (!truncateAtLimit && contentLength !== undefined && contentLength > maxBytes) {
          exceeded = true;
          finishReject(new ZipPreviewTooLargeError(contentLength, maxBytes));
          return;
        }
        if (truncateAtLimit) {
          const total = this.parseContentRangeTotal(headers);
          if (total !== undefined) contentRangeTotal = total;
          if (this.isEmptyContentRangeHeader(headers)) emptyContentRange = true;
        }
      });
      request.on('dataReceive', (data: ArrayBuffer) => {
        if (settled || exceeded) return;
        if (!(data instanceof ArrayBuffer) || data.byteLength === 0) return;
        if (!truncateAtLimit) {
          if (received + data.byteLength > maxBytes) {
            exceeded = true;
            finishReject(new ZipPreviewTooLargeError(received + data.byteLength, maxBytes));
            return;
          }
          chunks.push(new Uint8Array(data.slice(0)));
          received += data.byteLength;
          return;
        }
        const remaining = maxBytes - received;
        if (data.byteLength > remaining) {
          if (remaining > 0) {
            chunks.push(new Uint8Array(data.slice(0, remaining)));
            received += remaining;
          }
          truncated = true;
          discardedExcess += data.byteLength - Math.max(0, remaining);
          if (discardedExcess > maxDiscardBytes) {
            exceeded = true;
            finishReject(new Error('文件体积过大且服务端忽略分段预览请求，已中止下载'));
          }
          return;
        }
        chunks.push(new Uint8Array(data.slice(0)));
        received += data.byteLength;
      });
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET, usingCache: false,
        maxRedirects: 0, connectTimeout: 10000, readTimeout: 120000
      });
      if (truncateAtLimit) {
        const rangeHeaders: Record<string, string> = {};
        rangeHeaders['Range'] = 'bytes=0-' + maxBytes;
        options.header = rangeHeaders;
      }
      void request.requestInStream(url, options).then((responseCode: number) => {
        if (settled) return;
        if (truncateAtLimit && responseCode === 416 && emptyContentRange) {
          chunks = [];
          finishResolve({ bytes: new Uint8Array(0), truncated: false });
          return;
        }
        const statusOk = responseCode === 200 || (truncateAtLimit && responseCode === 206);
        if (!statusOk) {
          finishReject(new Error('文件下载失败（' + responseCode + '）'));
          return;
        }
        const combined = concatUint8Chunks(chunks, received);
        chunks = [];
        const wasTruncated = truncated || (contentRangeTotal !== undefined && contentRangeTotal > received);
        finishResolve({ bytes: combined, truncated: wasTruncated });
      }).catch((error: Error) => {
        if (settled) return;
        finishReject(error instanceof Error ? error : new Error('文件下载失败'));
      });
    });
  }
  async downloadWorkspaceZipPreview(cwd: string, path: string, knownByteLength?: number): Promise<ArrayBuffer> {
    checkZipPreviewByteLength(knownByteLength, ZIP_PREVIEW_MAX_BYTES);
    if (knownByteLength === undefined) {
      const absPath = joinHostWorkspacePath(cwd, path);
      if (absPath) {
        const meta = await this.fileMetadata(absPath);
        if (meta && meta.byteLength !== undefined) {
          checkZipPreviewByteLength(meta.byteLength, ZIP_PREVIEW_MAX_BYTES);
        }
      }
    }
    const url = await this.filePreviewUrl(cwd, path, false);
    const bounded = await this.downloadBoundedAssetBytes(url, ZIP_PREVIEW_MAX_BYTES, false);
    return bounded.bytes.buffer.slice(bounded.bytes.byteOffset, bounded.bytes.byteOffset + bounded.bytes.byteLength);
  }
  async downloadWorkspaceTextBytes(
    cwd: string,
    path: string,
    maxBytes: number = MOBILE_FULL_FILE_MAX_BYTES
  ): Promise<BoundedBytesResult | undefined> {
    const rpc = this.requireRpc();
    const tid = !this.draftScope && this.thread ? this.thread.threadId : '';
    const resource = fullFileTextAssetResource(tid, cwd, path, this.platform);
    const body: Record<string, Object> = {};
    body['resource'] = resource;
    const result = record(await rpc.request('assets.createUrl', body, undefined, 15000, false));
    if (rpc !== this.rpc) return undefined;
    const url = this.parseSignedAssetUrl(result, '文件链接已过期').url;
    return this.downloadBoundedAssetBytes(url, maxBytes, true);
  }
  async downloadFullWorkspaceTextDecoded(
    cwd: string,
    path: string,
    maxBytes: number = MOBILE_FULL_FILE_MAX_BYTES,
    encoding: TextEncodingOverride = 'auto'
  ): Promise<DecodedWorkspaceTextResult | undefined> {
    const raw = await this.downloadWorkspaceTextBytes(cwd, path, maxBytes);
    if (!raw) return undefined;
    const decoded = decodeTextPreviewBytes(raw.bytes, {
      maxBytes,
      truncated: raw.truncated,
      encoding,
      decode: harmonyStrictByteDecoder
    });
    return { decoded, rawBytes: raw.bytes, rawTruncated: raw.truncated };
  }
  async downloadFullWorkspaceText(
    cwd: string,
    path: string,
    maxBytes: number = MOBILE_FULL_FILE_MAX_BYTES,
    encoding: TextEncodingOverride = 'auto'
  ): Promise<string | undefined> {
    const rpc = this.requireRpc();
    const tid = !this.draftScope && this.thread ? this.thread.threadId : '';
    const resource = fullFileTextAssetResource(tid, cwd, path, this.platform);
    const body: Record<string, Object> = {};
    body['resource'] = resource;
    const result = record(await rpc.request('assets.createUrl', body, undefined, 15000, false));
    if (rpc !== this.rpc) return undefined;
    const url = this.parseSignedAssetUrl(result, '文件链接已过期').url;
    try {
      const raw = await this.downloadBoundedAssetBytes(url, maxBytes, true);
      if (raw.truncated) return undefined;
      return decodeTextPreviewBytes(raw.bytes, {
        maxBytes,
        truncated: false,
        encoding,
        decode: harmonyStrictByteDecoder
      }).text;
    } catch (_) {
      return undefined;
    }
  }
  async reviewDiffPreview(cwd: string, baseRef: string = '', sourceKind: string = '',
    trackedOnly: boolean = false, ignoreWhitespace: boolean = false,
    includeFileFingerprints: boolean = false, completionToken: string = '',
    completionDelta: boolean = false): Promise<ReviewPreview> {
    const rpc = this.requireRpc();
    const value = await rpc.request('review.getDiffPreview',
      reviewPreviewInput(cwd, baseRef, sourceKind, trackedOnly, ignoreWhitespace,
        includeFileFingerprints, completionToken, completionDelta), undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载 Diff');
    return reviewPreview(value);
  }
  watchVcsStatus(cwd: string, onUpdate: (value: VcsView) => void): ((value: Object) => void) {
    let current = emptyVcs();
    return this.watchRpcStream('subscribeVcsStatus', vcsWatchInput(cwd), (value: Object) => {
      current = applyVcsStatus(current, value);
      onUpdate(current);
    });
  }
  watchVcsSummary(cwd: string, onUpdate: (value: VcsView) => void): (() => void) {
    const rpc = this.requireRpc();
    const generation = this.generation;
    let current = emptyVcs();
    let active = true;
    const chunk = (value: Object): void => {
      if (!active || rpc !== this.rpc || generation !== this.generation) return;
      current = applyVcsStatus(current, value);
      onUpdate(current);
    };
    void rpc.request('subscribeVcsStatus', vcsWatchInput(cwd, false, true), chunk, 600000, false)
      .then(() => {}).catch(() => {});
    return (): void => {
      if (!active) return;
      active = false;
      if (this.rpc === rpc && generation === this.generation) {
        rpc.cancelStream(chunk);
      }
    };
  }
  private stopPullRequestRefreshSubscriptions(sendInterrupt: boolean): void {
    const stops = Array.from(this.prRefreshSubscriptions);
    this.prRefreshSubscriptions.clear();
    for (const stop of stops) {
      try { stop(sendInterrupt); } catch (_) {}
    }
  }
  watchPullRequestRefreshes(onEvent: (event: Object) => void, scoped: boolean = true): (() => void) {
    if (!this.ready || !this.rpc) return (): void => {};
    const rpc = this.rpc;
    const generation = this.generation;
    let active = true;
    const chunk = (value: Object): void => {
      if (!active || rpc !== this.rpc || generation !== this.generation) return;
      try { onEvent(value); } catch (_) {}
    };
    const stop = (sendInterrupt: boolean): void => {
      if (!active) return;
      active = false;
      this.prRefreshSubscriptions.delete(stop);
      if (sendInterrupt && this.rpc === rpc && generation === this.generation) {
        rpc.cancelStream(chunk);
      }
    };
    this.prRefreshSubscriptions.add(stop);
    const payload: PullRequestRefreshSubscribePayload = scoped ? { scoped: true } : {};
    void rpc.request('pullRequests.subscribeRefreshes', payload, chunk, STREAM_SUBSCRIBE_TIMEOUT_MS, false)
      .then(() => { stop(false); })
      .catch(() => { stop(false); });
    return (): void => { stop(true); };
  }
  async gitAction(cwd: string, action: string, commitMessage: string = '', featureBranch: boolean = false,
    filePaths: string[] = [], onProgress: (label: string) => void = () => {},
    expectedBranch: string = ''): Promise<Object> {
    if (!this.ready) throw new Error('连接尚未就绪');
    const threadId = this.thread ? this.thread.threadId : '';
    const projectId = this.thread && typeof this.thread.details.projectId === 'string' ? this.thread.details.projectId : '';
    const payload = gitActionInput(util.generateRandomUUID(), cwd, action, commitMessage, featureBranch, filePaths,
      threadId, projectId, expectedBranch);
    this.requireRpcPermission('git.runStackedAction', payload, '此连接不能修改源码管理');
    const rpc = this.requireRpc();
    const generation = this.generation;
    let result: Object | undefined = undefined;
    const chunk = (value: Object): void => {
      const row = record(value);
      const kind = typeof row.kind === 'string' ? row.kind : '';
      if (kind === 'action_started' || kind === 'phase_started') {
        onProgress(typeof row.label === 'string' ? row.label : kind);
      } else if (kind === 'hook_output' && typeof row.text === 'string' && row.text.trim()) {
        onProgress(row.text.trim().slice(0, 200));
      } else if (kind === 'action_finished' && row.result !== undefined && row.result !== null) {
        result = record(row.result);
      } else if (kind === 'action_failed') {
        onProgress('Git 操作失败');
      }
    };
    const exit = await rpc.request('git.runStackedAction', payload, chunk, 120000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更，请刷新后核对 Git 状态');
    if (result === undefined && exit !== null && exit !== undefined) result = record(exit);
    if (result === undefined) throw new Error('Git 操作已结束但未返回结果，请刷新状态核对');
    return result;
  }
  async pullRepository(cwd: string): Promise<Object> {
    if (this.canScope('source-control:write') === false) throw new Error('此连接不能拉取源码');
    return this.rpcRequest('vcs.pull', pullInput(cwd), 120000, false);
  }
  async workspaceRefs(cwd: string, query: string = ''): Promise<RefView[]> {
    const rpc = this.requireRpc();
    const value = await rpc.request('vcs.listRefs', listRefs(cwd, query), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载分支');
    return refs(value);
  }
  async workspaceRefsPage(
    cwd: string,
    query: string = '',
    cursor?: number,
    refKind: 'local' | 'all' | 'remote' = 'local',
    limit: number = 100
  ): Promise<RefPage> {
    const rpc = this.requireRpc();
    const value = await rpc.request('vcs.listRefs', listRefs(cwd, query, refKind, cursor, limit), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载分支');
    return refsPage(value, refKind === 'local');
  }
  async checkoutRef(cwd: string, refName: string): Promise<void> {
    if (!this.canWriteSourceControl()) throw new Error('此连接不能切换 checkout 分支');
    await this.rpcRequest('vcs.switchRef', switchRefInput(cwd, refName), 60000, false);
  }
  async listPullRequests(state: string, query: string, cursor: string = '',
    projectId: string = '', cursors?: Record<string, string>,
    filterOptions?: PullRequestListFilterOptions): Promise<PullRequestPage> {
    const rpc = this.requireRpc();
    const value = record(await rpc.request('pullRequests.list',
      pullRequestListInput(state, query, cursor, projectId, cursors, filterOptions), undefined, 30000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新加载拉取请求');
    const parsed = pullRequestRows(value);
    const nextCursors = parsePullRequestCursors(value.nextCursors);
    const next = firstPullRequestCursor(nextCursors);
    return { rows: parsed.rows, errors: parsed.errors, truncated: parsed.truncated, nextCursor: next, nextCursors };
  }
  async pullRequestFilesViewed(ref: Object): Promise<PullRequestFilesViewedResult> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.filesViewed', ref, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parsePullRequestFilesViewed(value);
  }
  async setPullRequestFilesViewed(ref: Object, files: PullRequestFileViewedWrite[]): Promise<void> {
    const rpc = this.requireRpc();
    await rpc.request('pullRequests.setFilesViewed', setPullRequestFilesViewedInput(ref, files), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async pullRequestDetail(ref: Object): Promise<PullRequestDetailView> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.detail', ref, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开拉取请求');
    return pullRequestDetail(value);
  }

  async pullRequestChecks(ref: Object): Promise<PullRequestChecksView | undefined> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.checks', ref, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开拉取请求');
    return pullRequestChecks(value);
  }

  async pullRequestReviewGuide(ref: Object): Promise<PullRequestGuideView> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.reviewGuide', ref, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开拉取请求');
    return pullRequestGuide(value);
  }

  async generatePullRequestReviewGuide(ref: Object): Promise<PullRequestGuideView> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.generateReviewGuide', ref, undefined, 60000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开拉取请求');
    return pullRequestGuide(value);
  }
  linkedPullRequests(): LinkedPullRequestView[] {
    return this.thread ? linkedPullRequests(this.thread.details) : [];
  }
  async watchLinkedPullRequest(link: LinkedPullRequestView, watching: boolean): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const id = util.generateRandomUUID();
    const command = linkedPullRequestCommand('thread.pull-request.watch', id, this.thread.threadId, link, watching);
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async unlinkLinkedPullRequest(link: LinkedPullRequestView): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const id = util.generateRandomUUID();
    const command = linkedPullRequestCommand('thread.pull-request.unlink', id, this.thread.threadId, link);
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async pullRequestActivity(ref: Object): Promise<PullRequestActivityView> {
    const rpc = this.requireRpc();
    const value = await rpc.request('pullRequests.activity', ref, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更，请重新打开拉取请求');
    return pullRequestActivity(value);
  }
  async pullRequestDiff(ref: Object, cursor: string = '', path: string = ''): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    if (cursor) payload.cursor = cursor;
    if (path) payload.path = path;
    return this.httpJson(this.activeBase(), '/api/pull-requests/diff', http.RequestMethod.POST,
      JSON.stringify(payload), this.saved?.token || '', true, !!this.cloud, 60000);
  }
  async pullRequestComment(ref: Object, body: string): Promise<Object> {
    return this.rpcRequest('pullRequests.comment', commentInput(ref, body), 60000, false);
  }
  async pullRequestReview(ref: Object, verdict: string, body: string, comments: Object[] = [],
    expectedHeadSha: string = ''): Promise<Object> {
    return this.rpcRequest('pullRequests.submitReview',
      reviewSubmitInput(ref, verdict, body, comments, expectedHeadSha), 60000, false);
  }
  async pullRequestAction(ref: Object, action: string, mergeMethod: string = '',
    updateMethod: string = '', extra?: PullRequestActionExtra): Promise<Object> {
    return this.rpcRequest('pullRequests.runAction', actionInput(ref, action, mergeMethod, updateMethod, extra), 120000, false);
  }
  async pullRequestStack(ref: Object): Promise<Object> {
    return this.rpcRequest('pullRequests.stack', ref, 30000, false);
  }
  async pullRequestStackLayers(ref: Object): Promise<PullRequestStackLayer[]> {
    const value = await this.pullRequestStack(ref);
    return parsePullRequestStackLayers(value);
  }
  async mcpSignInStart(threadId: string, providerThreadId: string, server: string): Promise<McpSignInStartResult> {
    const rpc = this.requireRpc();
    if (this.canScope('providers:manage') === false) throw new Error('此连接没有管理 Provider/MCP 登录的权限');
    const value = await rpc.request('provider.mcpSignIn.start',
      mcpSignInStartPayload(threadId, providerThreadId, server), undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpSignInStartResult(value);
  }
  async mcpSignInComplete(
    threadId: string,
    providerThreadId: string,
    server: string,
    callbackUrl: string
  ): Promise<McpSignInCompleteResult> {
    const rpc = this.requireRpc();
    if (this.canScope('providers:manage') === false) throw new Error('此连接没有管理 Provider/MCP 登录的权限');
    const value = await rpc.request('provider.mcpSignIn.complete',
      mcpSignInCompletePayload(threadId, providerThreadId, server, callbackUrl), undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpSignInCompleteResult(value);
  }
  async mcpGatewaySignedInServers(): Promise<string[]> {
    const rpc = this.rpc;
    if (!rpc || !this.ready) return [];
    try {
      const value = await rpc.request('mcpGateway.servers', {}, undefined, 10000, false);
      if (rpc !== this.rpc) return [];
      return parseMcpGatewaySignedInServers(value);
    } catch (_) {
      return [];
    }
  }
  async mcpGatewayServers(projectId?: string): Promise<McpGatewayServersResult> {
    const rpc = this.requireRpc();
    const payload = buildMcpGatewayServersPayload(projectId);
    const value = await rpc.request('mcpGateway.servers', payload, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpGatewayServers(value, projectId);
  }
  async mcpServerIcons(): Promise<Record<string, string>> {
    const rpc = this.rpc;
    if (!rpc || !this.ready) return {};
    try {
      const empty: EmptyPayload = {};
      const value = await rpc.request('mcpGateway.serverIcons', empty, undefined, 10000, false);
      if (rpc !== this.rpc) return {};
      return parseMcpServerIcons(value);
    } catch (_) {
      return {};
    }
  }
  async mcpGatewaySignInStart(server: string, projectId?: string): Promise<McpGatewaySignInStartResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('providers:manage', '此连接没有发起 MCP Gateway 登录的权限');
    const payload = buildMcpGatewaySignInStartPayload(server, projectId);
    this.requireGrantedRpcPermission('mcpGateway.signIn.start', payload, '此连接没有发起 MCP Gateway 登录的权限');
    const value = await rpc.request('mcpGateway.signIn.start', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpGatewaySignInStartResult(value);
  }
  async mcpGatewaySignInComplete(
    server: string,
    callbackUrl: string,
    projectId?: string
  ): Promise<McpSignInCompleteResult> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('providers:manage', '此连接没有完成 MCP Gateway 登录的权限');
    const payload = buildMcpGatewaySignInCompletePayload(server, callbackUrl, projectId);
    this.requireGrantedRpcPermission('mcpGateway.signIn.complete', payload, '此连接没有完成 MCP Gateway 登录的权限');
    const value = await rpc.request('mcpGateway.signIn.complete', payload, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpSignInCompleteResult(value);
  }
  async mcpGatewaySignOut(
    server: string,
    projectId?: string,
    removingFrom?: string | null
  ): Promise<void> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('providers:manage', '此连接没有退出 MCP Gateway 登录的权限');
    const payload = buildMcpGatewaySignOutPayload(server, projectId, removingFrom);
    this.requireGrantedRpcPermission('mcpGateway.signOut', payload as Record<string, Object>, '此连接没有退出 MCP Gateway 登录的权限');
    await rpc.request('mcpGateway.signOut', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  dismissedMcpSignInServers(): string[] {
    const settings = this.serverSettings;
    if (!settings || !Array.isArray(settings.dismissedMcpSignIns)) return [];
    const out: string[] = [];
    for (const entry of settings.dismissedMcpSignIns as Object[]) {
      if (typeof entry === 'string' && entry.trim().length > 0 && !out.includes(entry.trim())) {
        out.push(entry.trim());
      }
    }
    return out;
  }
  configuredSecretProviders(): string[] {
    const settings = this.serverSettings;
    if (!settings || !settings.secretProviders || typeof settings.secretProviders !== 'object' ||
      Array.isArray(settings.secretProviders)) {
      return [];
    }
    const providers = settings.secretProviders as Record<string, Object>;
    return Object.keys(providers).filter((slug: string) =>
      slug.trim().length > 0 && providers[slug] !== null && providers[slug] !== undefined
    );
  }
  async dismissMcpSignIn(server: string): Promise<void> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('providers:manage', '此连接没有保存忽略 MCP 登录提醒的权限');
    this.requireGrantedScope('settings:write', '此连接没有保存忽略 MCP 登录提醒的权限');
    const patch = buildDismissMcpSignInPatch(this.dismissedMcpSignInServers(), server);
    const body: Record<string, Object> = {};
    body['patch'] = patch;
    this.requireGrantedRpcPermission('server.updateSettings', body, '此连接没有保存忽略 MCP 登录提醒的权限');
    await rpc.request('server.updateSettings', body, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    if (this.serverSettings) {
      this.serverSettings['dismissedMcpSignIns'] = patch['dismissedMcpSignIns'];
    }
    this.emitUpdate();
  }
  async listAgentTools(threadId?: string, projectId?: string): Promise<AgentToolsList> {
    const rpc = this.requireRpc();
    const payload = buildAgentToolsListPayload(threadId, projectId);
    const value = await rpc.request('tools.list', payload, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseAgentToolsList(value);
  }
  async listAgentMcpServers(): Promise<AgentMcpServer[]> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('providers:manage', '此连接没有查看 Agent MCP 配置的权限');
    const empty: EmptyPayload = {};
    this.requireGrantedRpcPermission('tools.agentMcpServers', empty, '此连接没有查看 Agent MCP 配置的权限');
    const value = await rpc.request('tools.agentMcpServers', empty, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseAgentMcpServers(value);
  }
  async setThreadToolOverrides(threadId: string, overrides: ThreadToolOverrides): Promise<void> {
    const rpc = this.requireRpc();
    this.requireGrantedScope('orchestration:operate', '此连接没有修改会话工具开关的权限');
    const command = buildThreadToolOverridesCommand(threadId, overrides, util.generateRandomUUID());
    this.requireGrantedRpcPermission('orchestration.dispatchCommand', command, '此连接没有修改会话工具开关的权限');
    await rpc.request('orchestration.dispatchCommand', command, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async mcpAppAssetDocument(app: McpAppReference, documentId: string): Promise<McpAppDocumentAsset> {
    const rpc = this.requireRpc();
    const body: Record<string, Object> = {};
    body['resource'] = mcpAppAssetResource(app, documentId);
    const result = record(await rpc.request('assets.createUrl', body, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    const signed = this.parseSignedAssetUrl(result, '应用链接已过期');
    const proof = typeof result.mcpAppDocumentProof === 'string' && result.mcpAppDocumentProof.trim()
      ? result.mcpAppDocumentProof.trim() : undefined;
    const asset: McpAppDocumentAsset = { url: signed.url };
    if (proof !== undefined) asset.documentProof = proof;
    return asset;
  }
  async mcpAppAssetUrl(app: McpAppReference): Promise<string> {
    const asset = await this.mcpAppAssetDocument(app, '');
    return asset.url;
  }
  async mcpAppToolInfo(threadId: string, itemId: string, name: string): Promise<McpAppToolInfoResult> {
    const rpc = this.requireRpc();
    const payload: Record<string, Object> = {};
    payload['threadId'] = threadId;
    payload['itemId'] = itemId;
    payload['name'] = name;
    const value = await rpc.request('mcpApps.toolInfo', payload, undefined, 15000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpAppToolInfo(value);
  }
  async mcpAppCallTool(
    threadId: string,
    itemId: string,
    name: string,
    args: Record<string, Object>
  ): Promise<McpAppCallToolResult> {
    const rpc = this.requireRpc();
    const payload: Record<string, Object> = {};
    payload['threadId'] = threadId;
    payload['itemId'] = itemId;
    payload['name'] = name;
    payload['arguments'] = args;
    const value = await rpc.request('mcpApps.callTool', payload, undefined, 60000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return parseMcpAppCallToolResult(value);
  }
  async mcpAppReadResource(threadId: string, itemId: string, uri: string): Promise<Object> {
    const rpc = this.requireRpc();
    const payload: Record<string, Object> = {};
    payload['threadId'] = threadId;
    payload['itemId'] = itemId;
    payload['uri'] = uri;
    const value = await rpc.request('mcpApps.readResource', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return value;
  }
  async mcpAppUpdateModelContext(
    threadId: string,
    itemId: string,
    conversationThreadId: string,
    content?: Object[],
    structuredContent?: Record<string, Object>
  ): Promise<void> {
    const rpc = this.requireRpc();
    const payload: Record<string, Object> = {};
    payload['threadId'] = threadId;
    payload['itemId'] = itemId;
    payload['conversationThreadId'] = conversationThreadId;
    if (content !== undefined) payload['content'] = content;
    if (structuredContent !== undefined) payload['structuredContent'] = structuredContent;
    await rpc.request('mcpApps.updateModelContext', payload, undefined, 20000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
  }
  async pullRequestLinkedThreads(ref: Object): Promise<Object> {
    return this.rpcRequest('pullRequests.linkedThreads', ref, 30000, false);
  }
  async setPullRequestReaction(ref: Object, subjectId: string, reaction: string): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    if (subjectId) payload.subjectId = subjectId;
    payload.content = reaction;
    payload.reacted = true;
    return this.rpcRequest('pullRequests.setReaction', payload, 30000, false);
  }
  async pullRequestReply(ref: Object, threadId: string, body: string): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    payload.threadId = threadId;
    payload.body = body;
    return this.rpcRequest('pullRequests.replyToThread', payload, 60000, false);
  }
  async pullRequestSetThreadResolution(ref: Object, threadId: string, resolved: boolean): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    payload.threadId = threadId;
    payload.resolved = resolved;
    return this.rpcRequest('pullRequests.setThreadResolution', payload, 60000, false);
  }
  async pullRequestUpdate(ref: Object, title: string, body: string): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    if (title.trim()) payload.title = title.trim();
    if (body) payload.body = body;
    return this.rpcRequest('pullRequests.update', payload, 60000, false);
  }
  async pullRequestRequestReviewers(ref: Object, reviewers: ReviewerSelection[],
    requested: boolean): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    payload.reviewers = reviewers;
    payload.requested = requested;
    return this.rpcRequest('pullRequests.requestReviewers', payload, 60000, false);
  }
  async pullRequestReviewerCandidates(ref: Object): Promise<Object> {
    return this.rpcRequest('pullRequests.reviewerCandidates', ref, 30000, false);
  }
  async pullRequestSetLabels(ref: Object, labels: string[], applied: boolean): Promise<Object> {
    const source = record(ref);
    const payload: Record<string, Object> = {};
    for (const key of Object.keys(source)) payload[key] = source[key];
    payload.labels = labels;
    payload.applied = applied;
    return this.rpcRequest('pullRequests.setLabels', payload, 60000, false);
  }
  async pullRequestLabelCandidates(ref: Object): Promise<Object> {
    return this.rpcRequest('pullRequests.labelCandidates', ref, 30000, false);
  }

  private requireIssueScope(
    scope: 'orchestration:read' | 'source-control:write' | 'settings:write' | 'orchestration:operate'
  ): void {
    const allowed = this.canScope(scope);
    if (allowed === true) return;
    if (allowed === undefined) {
      if (scope === 'orchestration:read') throw new Error('会话权限尚未确认，暂无法访问议题');
      if (scope === 'source-control:write') throw new Error('会话权限尚未确认，暂无法修改议题');
      if (scope === 'settings:write') throw new Error('会话权限尚未确认，暂无法管理议题源');
      throw new Error('会话权限尚未确认，暂无法关联会话议题');
    }
    if (scope === 'orchestration:read') throw new Error('此连接没有查看议题的权限');
    if (scope === 'source-control:write') throw new Error('此连接没有修改议题的权限');
    if (scope === 'settings:write') throw new Error('此连接没有管理议题源的权限');
    throw new Error('此连接没有关联会话议题的权限');
  }

  async listIssues(input: IssueListRequest): Promise<IssueListResult> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueListPayload(input);
    const value = await rpc.request('issues.list', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueListResult(value);
  }

  async issueDetail(ref: IssueRef, refresh: boolean = false): Promise<IssueDetail> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueDetailPayload(ref, refresh);
    const value = await rpc.request('issues.detail', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueDetail(value);
  }

  async fetchIssueSummaries(refs: IssueSummaryRef[]): Promise<IssueSummaryEntry[]> {
    if (!Array.isArray(refs) || refs.length === 0) return [];
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const batches = chunkIssueSummaryRefs(refs, ISSUE_SUMMARY_BATCH_LIMIT);
    const merged: IssueSummaryEntry[] = [];
    for (let i = 0; i < batches.length; i++) {
      if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
      const payload = issueSummariesInput(batches[i]);
      const value = await rpc.request('issues.summaries', payload, undefined, 30000, false);
      if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
      const parsed = parseIssueSummariesResult(value);
      for (let j = 0; j < parsed.summaries.length; j++) {
        merged.push(parsed.summaries[j]);
      }
    }
    return merged;
  }

  async issueComments(ref: IssueRef, cursor: string): Promise<IssueCommentsPage> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueCommentsPagePayload(ref, cursor);
    const value = await rpc.request('issues.comments', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueCommentsPage(value);
  }

  async issueTemplates(scopeRef: IssueScopeRef): Promise<IssueTemplateList> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueTemplatesPayload(scopeRef);
    const value = await rpc.request('issues.templates', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueTemplateList(value);
  }

  async issueCandidates(scopeRef: IssueScopeRef, query?: string): Promise<IssueCandidates> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueCandidatesPayload(scopeRef, query);
    const value = await rpc.request('issues.candidates', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueCandidates(value);
  }

  async issueLinkedThreads(key: ThreadIssueKey): Promise<IssueLinkedThreadsResult> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload = issueLinkedThreadsPayload(key);
    const value = await rpc.request('issues.linkedThreads', payload, undefined, 20000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueLinkedThreadsResult(value);
  }

  async createIssue(input: IssueCreateRequest): Promise<IssueCreateResult> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('source-control:write');
    const payload = issueCreatePayload(input);
    const value = await rpc.request('issues.create', payload, undefined, 60000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueCreateResult(value);
  }

  async commentOnIssue(ref: IssueRef, body: string, audience?: IssueCommentAudience): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('source-control:write');
    const payload = issueCommentPayload(ref, body, audience);
    await rpc.request('issues.comment', payload, undefined, 60000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async updateIssue(ref: IssueRef, patch: IssueUpdatePatch): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('source-control:write');
    const payload = issueUpdatePayload(ref, patch);
    await rpc.request('issues.update', payload, undefined, 60000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async setIssueState(ref: IssueRef, state: string): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('source-control:write');
    const payload = issueSetStatePayload(ref, state);
    await rpc.request('issues.setState', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async reactToIssue(ref: IssueRef, content: string, reacted: boolean, subjectId?: string): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('source-control:write');
    const payload = issueReactPayload(ref, content, reacted, subjectId);
    await rpc.request('issues.react', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async listIssueTrackers(): Promise<IssueTrackerConnectionList> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:read');
    const payload: EmptyPayload = {};
    const value = await rpc.request('issueTrackers.list', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueTrackerConnectionList(value);
  }

  async connectIssueTracker(input: IssueTrackerConnectRequest): Promise<IssueTrackerConnection> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('settings:write');
    const payload: Object = issueTrackerConnectPayload(input);
    const value = await rpc.request('issueTrackers.connect', payload, undefined, 60000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
    return parseIssueTrackerConnection(value);
  }

  async bindIssueTrackerProject(input: IssueTrackerBindProjectRequest): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('settings:write');
    const payload: Object = issueTrackerBindProjectPayload(input);
    await rpc.request('issueTrackers.bindProject', payload, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  subscribeLinkedThreadRefreshes(
    onRefresh: (revision: number) => void,
    onError?: (error: Error) => void,
    onEnded?: () => void
  ): () => void {
    const rpc = this.requireRpc();
    this.requireIssueScope('orchestration:read');
    const generation = this.generation;
    const payload: EmptyPayload = {};
    let active = true;
    let endedNotified = false;
    let stop: (sendInterrupt: boolean, notifyError?: Error, notifyEnded?: boolean) => void = () => {};
    const stopExternal = (sendInterrupt: boolean, notifyError?: Error): void => {
      stop(sendInterrupt, notifyError, true);
    };
    const chunk = (value: Object): void => {
      if (!active) return;
      if (rpc !== this.rpc || generation !== this.generation) {
        stop(false, undefined, true);
        return;
      }
      let revision = 0;
      if (typeof value === 'number' && Number.isFinite(value)) {
        revision = value;
      } else if (typeof value === 'string' && value.trim().length > 0) {
        const parsed = Number(value);
        revision = Number.isFinite(parsed) ? parsed : 0;
      }
      try {
        onRefresh(revision);
      } catch (error) {
        if (!active) return;
        if (rpc !== this.rpc || generation !== this.generation) {
          stop(false, undefined, true);
          return;
        }
        stop(true, error instanceof Error ? error : new Error('处理关联会话刷新失败'), true);
      }
    };
    stop = (sendInterrupt: boolean, notifyError?: Error, notifyEnded: boolean = true): void => {
      if (!active) return;
      active = false;
      this.linkedThreadRefreshSubscriptions.delete(stopExternal);
      if (sendInterrupt && this.rpc === rpc && generation === this.generation) {
        rpc.cancelStream(chunk);
      }
      if (notifyEnded && !endedNotified && onEnded) {
        endedNotified = true;
        try { onEnded(); } catch (_) {}
      }
      if (notifyError && onError) {
        try { onError(notifyError); } catch (_) {}
      }
    };
    this.linkedThreadRefreshSubscriptions.add(stopExternal);
    void rpc.request(
      'pullRequests.subscribeLinkedThreadRefreshes',
      payload,
      chunk,
      STREAM_SUBSCRIBE_TIMEOUT_MS,
      false
    ).then(() => {
      if (!active) return;
      if (rpc !== this.rpc || generation !== this.generation) {
        stop(false, undefined, true);
        return;
      }
      stop(false, new Error('关联会话刷新订阅已结束'), true);
    }).catch((error: Error) => {
      if (!active) return;
      if (rpc !== this.rpc || generation !== this.generation) {
        stop(false, undefined, true);
        return;
      }
      stop(false, error instanceof Error ? error : new Error('关联会话刷新订阅失败'), true);
    });
    return (): void => { stop(true, undefined, false); };
  }

  async linkThreadIssue(threadId: string, link: ThreadIssueLinkInput): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:operate');
    const command = threadIssueLinkCommand(util.generateRandomUUID(), threadId, link);
    await rpc.request('orchestration.dispatchCommand', command, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }

  async unlinkThreadIssue(threadId: string, key: ThreadIssueKey): Promise<void> {
    const rpc = this.requireRpc();
    const generation = this.generation;
    this.requireIssueScope('orchestration:operate');
    const command = threadIssueUnlinkCommand(util.generateRandomUUID(), threadId, key);
    await rpc.request('orchestration.dispatchCommand', command, undefined, 30000, false);
    if (rpc !== this.rpc || generation !== this.generation) throw new Error('连接已变更');
  }
  providerSkills(): string[] {
    const result: string[] = [];
    for (const value of objects(this.config.providers || [])) {
      const provider = record(value);
      if (provider.enabled === false || provider.installed === false) continue;
      for (const skill of objects(provider.skills || [])) {
        const row = record(skill);
        if (row.enabled === false) continue;
        const name = typeof row.name === 'string' ? row.name : '';
        if (name && !result.includes(name)) result.push(name);
      }
    }
    return result;
  }
  providerCommands(): string[] {
    const result: string[] = [];
    for (const value of objects(this.config.providers || [])) {
      const provider = record(value);
      if (provider.enabled === false || provider.installed === false) continue;
      for (const command of objects(provider.slashCommands || [])) {
        const name = typeof record(command).name === 'string' ? text(record(command).name) : '';
        if (name && !result.includes(name)) result.push(name);
      }
    }
    return result;
  }
  async refreshProviders(instanceId: string = ''): Promise<void> {
    const rpc = this.requireRpc();
    const payload: ProviderRefreshPayload = { fresh: true, refreshModels: true };
    if (instanceId) payload.instanceId = instanceId;
    await rpc.request('server.refreshProviders', payload, undefined, 30000, false);
    if (rpc !== this.rpc) throw new Error('连接已变更');
    const config = record(await rpc.request('server.getConfig', {}));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    this.applyConfig(config); this.onUpdate();
  }
  async installProvider(instanceId: string): Promise<Record<string, Object>> {
    if (!this.canScope('providers:manage') && this.canScope('providers:manage') === false) {
      throw new Error('此连接不能管理 Provider');
    }
    const rpc = this.requireRpc();
    const payload: ProviderInstancePayload = { instanceId };
    const value = record(await rpc.request('provider.install.start', payload, undefined, 30000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return value;
  }
  async startProviderAuth(instanceId: string): Promise<Record<string, Object>> {
    const rpc = this.requireRpc();
    const payload: ProviderInstancePayload = { instanceId };
    const value = record(await rpc.request('provider.auth.start', payload, undefined, 30000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return value;
  }
  async cancelProviderAuth(instanceId: string, flowId: string): Promise<void> {
    const payload: ProviderAuthCancelPayload = { instanceId, flowId };
    await this.rpcRequest('provider.auth.cancel', payload, 15000, false);
  }
  currentUsage(): TokenUsage | undefined {
    if (!this.thread) return undefined;
    const turns = this.thread.providerTurns.filter((row: Record<string, Object>) => row.turnTokenUsage !== undefined);
    if (!turns.length) return undefined;
    const latest = turns[turns.length - 1];
    const usage = record(latest.turnTokenUsage);
    const inputTokens = typeof usage.inputTokens === 'number' ? usage.inputTokens : 0;
    const outputTokens = typeof usage.outputTokens === 'number' ? usage.outputTokens : 0;
    if (usage.usageStatus !== 'complete' && inputTokens === 0 && outputTokens === 0) return undefined;
    const usageView: TokenUsage = { usedTokens: inputTokens + outputTokens, maxTokens: 0, inputTokens, outputTokens,
      cost: '', toolUses: 0, durationMs: 0 };
    return usageView;
  }
  threadSubagents(): SubagentView[] {
    if (!this.thread) return [];
    const rows = subagents(this.thread.subagents);
    for (const row of rows) {
      row.title = formatSubagentDisplayTitle(row.title);
      const child = this.shell.threads.find((thread) => thread.id === row.childThreadId ||
        (row.remoteThreadId !== '' && thread.id === row.remoteThreadId));
      row.pendingKind = child ? child.pendingKind : '';
    }
    return rows;
  }
  threadTurnSubagents(): ThreadTurnSubagentsView | undefined {
    if (!this.thread) return undefined;
    return deriveThreadTurnSubagents(this.thread.runs, this.thread.subagents, this.shell.threads);
  }
  threadPendingBackgroundTasks(): PendingBackgroundTaskView[] {
    if (!this.thread) return [];
    const shellThread = this.shell.threads.find((thread) => thread.id === this.thread?.threadId);
    return derivePendingBackgroundWork(
      this.thread.runs,
      this.thread.providerThreads,
      this.thread.items,
      this.thread.details,
      shellThread ? shellThread.pendingBackgroundTasks : []
    );
  }
  threadPendingBackgroundWork(): PendingBackgroundWorkView | undefined {
    return presentPendingBackgroundWork(this.threadPendingBackgroundTasks());
  }
  threadBackgroundTasks(): BackgroundTaskView[] {
    return this.threadPendingBackgroundTasks().map((task: PendingBackgroundTaskView): BackgroundTaskView => ({
      id: task.taskId,
      label: task.label,
      kind: task.kind,
      childThreadId: task.childThreadId
    }));
  }
  threadGuestShare(): GuestShareView | undefined {
    return this.thread ? guestShare(this.thread.details.guestShare) : undefined;
  }
  async forceStop(runId: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    await this.forceStopThread(this.thread.threadId, runId);
  }
  async forceStopThread(threadId: string, runId: string = ''): Promise<void> {
    if (!threadId || !threadId.trim()) throw new Error('请先选择会话');
    if (!this.supports('threadForceStop')) throw new Error('服务端不支持强制停止');
    const payload = forceStopCommand(util.generateRandomUUID(), threadId.trim(), runId);
    this.requireRpcPermission('orchestration.forceStopThread', payload, '此连接没有强制停止会话的权限');
    await this.rpcRequest('orchestration.forceStopThread', payload);
  }
  async stopSubagent(subagentId: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const subagent = this.thread.subagents.find((row: Record<string, Object>) => row.id === subagentId);
    const view = this.threadSubagents().find((row: SubagentView) => row.id === subagentId);
    if (!subagent || !view?.canStop) {
      throw new Error('子任务已结束或不可停止');
    }
    if (view.isWorkflow) {
      const payload: WorkflowStopPayload = { threadId: this.thread.threadId, subagentId };
      await this.rpcRequest('orchestration.stopWorkflow', payload);
      return;
    }
    const childThreadId = typeof subagent.childThreadId === 'string' ? subagent.childThreadId : '';
    if (subagent.origin === 'app_owned' && childThreadId) {
      const id = util.generateRandomUUID();
      await this.mutate('orchestration.dispatchCommand', stopCommand(id, childThreadId), id, 'response');
      return;
    }
    const runId = typeof subagent.runId === 'string' ? subagent.runId : '';
    if (!runId) throw new Error('子任务缺少运行标识');
    const id = util.generateRandomUUID();
    const command: SubagentStopCommand = { type: 'subagent.stop', commandId: id,
      threadId: this.thread.threadId, runId, subagentId };
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async promoteQueued(runId: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const readOnly = this.threadReadOnlyReason(this.thread.threadId);
    if (readOnly) throw new PreSendMutationError(readOnly);
    const target = this.thread.runs.find((run: Record<string, Object>) =>
      ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
    if (!target) throw new Error('当前没有可引导的运行');
    const id = util.generateRandomUUID();
    await this.mutate('orchestration.dispatchCommand',
      promoteCommand(id, this.thread.threadId, runId, text(target.id)), id, 'response', false, true);
  }
  async forkThread(runId: string, sideChat: boolean = false, sourceThreadIdOverride: string = '', title: string = ''): Promise<string> {
    if (!this.thread) throw new Error('请先选择会话');
    const targetThreadId = util.generateRandomUUID();
    const sourceThreadId = sourceThreadIdOverride.trim() || this.thread.threadId;
    const id = util.generateRandomUUID();
    await this.mutate('orchestration.dispatchCommand',
      forkThreadCommand(id, sourceThreadId, targetThreadId, runId, title, sideChat), id, 'response');
    return targetThreadId;
  }
  async createGuestShare(): Promise<string> {
    if (!this.thread) throw new Error('请先选择会话');
    const payload: Record<string, Object> = {};
    payload['threadId'] = this.thread.threadId;
    this.requireRpcPermission('guestShare.create', payload, '此连接没有创建访客分享链接的权限');
    const rpc = this.requireRpc();
    const result = record(await rpc.request('guestShare.create', payload, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return text(result.url);
  }
  async closeGuestShare(): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const id = util.generateRandomUUID();
    const command: GuestCloseCommand = { type: 'thread.guest-share.close', commandId: id, threadId: this.thread.threadId };
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async resolveGuestMessage(guestMessageId: string, send: boolean): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const id = util.generateRandomUUID();
    const mode: MessageDispatchMode = { type: 'queue_after_active' };
    const command: GuestMessageCommand = send ?
      { type: 'message.dispatch', commandId: id, threadId: this.thread.threadId,
        messageId: util.generateRandomUUID(), text: '', attachments: [], guestMessageId,
        createdBy: 'user', creationSource: 'mobile', dispatchMode: mode } :
      { type: 'thread.guest-message.dismiss', commandId: id, threadId: this.thread.threadId, guestMessageId };
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async retryPreparedRun(runId: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const id = util.generateRandomUUID();
    const command: PreparedRetryCommand = { type: 'prepared-run.retry', commandId: id,
      threadId: this.thread.threadId, runId };
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  resumableRunId(): string {
    if (!this.thread) return '';
    const errorClass = typeof this.thread.details.lastErrorClass === 'string' ? this.thread.details.lastErrorClass : '';
    return deriveResumableRunId({
      runs: this.thread.runs,
      attempts: this.thread.attempts,
      providerTurns: this.thread.providerTurns,
      providerThreads: this.thread.providerThreads,
      providerSessions: this.thread.providerSessions,
      items: this.thread.items
    }, errorClass);
  }
  async resumeLatestRun(): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const threadId = this.thread.threadId;
    const readOnly = this.threadReadOnlyReason(threadId);
    if (readOnly) throw new PreSendMutationError(readOnly);
    const runs = this.thread.runs;
    const latest = latestExecutedRun(runs);
    if (!latest) throw new Error('此会话没有可恢复的运行');
    const status = text(latest.status);
    const errorClass = typeof this.thread.details.lastErrorClass === 'string' ? this.thread.details.lastErrorClass : '';
    if (status !== 'interrupted' && !(status === 'failed' && errorClass === 'usage_limit')) {
      throw new Error('最近一次运行无需恢复');
    }
    const runId = this.resumableRunId();
    if (!runId) throw new Error('当前 Provider 不支持恢复已停止的运行');
    const id = util.generateRandomUUID();
    const mode: MessageDispatchMode = { type: 'start_immediately' };
    const command: ResumeMessageCommand = { type: 'message.dispatch', commandId: id, createdBy: 'user',
      creationSource: 'mobile', threadId, messageId: util.generateRandomUUID(),
      text: manualContinuationText('', false, runId), attachments: [],
      manualContinuationOfRunId: runId, dispatchMode: mode };
    if (this.thread.details.modelSelection !== undefined && this.thread.details.modelSelection !== null) {
      command.modelSelection = record(this.thread.details.modelSelection) as Object as ModelSelection;
    }
    await this.mutate('orchestration.dispatchCommand', command, id, 'message', false, true);
    const held = runs.some((run: Record<string, Object>) => run.status === 'queued' && run.queueHeld === true);
    if (held) {
      const readOnlyBeforeQueue = this.threadReadOnlyReason(threadId);
      if (readOnlyBeforeQueue) throw new PreSendMutationError(readOnlyBeforeQueue);
      const queueId = util.generateRandomUUID();
      await this.mutate('orchestration.dispatchCommand',
        queueCommand(queueId, threadId, 'resume', ''), queueId, 'response', false, true);
    }
  }
  async writeWorkspaceFile(cwd: string, relativePath: string, contents: string): Promise<string> {
    this.requireRpcPermission('projects.writeFile', undefined, '此连接没有写入工作区文件的权限');
    const input = writeFileInput(cwd, relativePath, contents, this.platform);
    const value = record(await this.rpcRequest('projects.writeFile', input, 30000, false));
    return text(value.relativePath);
  }
  async setLimitRecovery(autoResume: boolean | undefined, snooze: boolean | undefined): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const details = this.thread.details;
    const latestRunId = typeof details.latestRunId === 'string' ? details.latestRunId : '';
    const resetAt = typeof details.usageLimitResetAt === 'string' ? details.usageLimitResetAt : '';
    if (!latestRunId || !resetAt) throw new Error('此运行没有可安排的用量恢复时间');
    const recovery: LimitRecoveryUpdate = { runId: latestRunId, resetAt };
    if (autoResume !== undefined) recovery.autoResume = autoResume;
    if (snooze !== undefined) recovery.snooze = snooze;
    const id = util.generateRandomUUID();
    const command: MetadataLimitCommand = { type: 'thread.metadata.update', commandId: id,
      threadId: this.thread.threadId, limitRecovery: recovery };
    await this.mutate('orchestration.dispatchCommand', command, id, 'response');
  }
  async turnItem(itemId: string): Promise<Record<string, Object> | undefined> {
    if (!this.thread) throw new Error('请先选择会话');
    if (!itemId || itemId.length > MAX_ENTITY_ID_LENGTH) throw new Error('会话条目标识无效');
    const payload: TurnItemPayload = { threadId: this.thread.threadId, itemId };
    const value = record(await this.rpcRequest('orchestration.getTurnItem', payload, 15000, false));
    return value.item === undefined || value.item === null ? undefined : record(value.item);
  }
  private turnItemCacheKey(threadId: string, itemId: string): string {
    return String(this.generation) + '\0' + threadId + '\0' + itemId;
  }
  peekTurnItemCached(itemId: string): Record<string, Object> | undefined {
    if (!this.thread || !itemId) return undefined;
    return this.turnItemDetailCache.get(this.turnItemCacheKey(this.thread.threadId, itemId));
  }
  async turnItemCached(itemId: string, refresh: boolean = false): Promise<Record<string, Object> | undefined> {
    if (!this.thread) throw new Error('请先选择会话');
    const threadId = this.thread.threadId;
    const generation = this.generation;
    const key = this.turnItemCacheKey(threadId, itemId);
    if (!refresh) {
      const cached = this.turnItemDetailCache.get(key);
      if (cached !== undefined) return cached;
      const pending = this.turnItemDetailInFlight.get(key);
      if (pending !== undefined) return pending;
    }
    const request = this.turnItem(itemId).then((item: Record<string, Object> | undefined): Record<string, Object> | undefined => {
      if (this.turnItemDetailInFlight.get(key) === request) this.turnItemDetailInFlight.delete(key);
      if (item !== undefined && generation === this.generation && this.thread && this.thread.threadId === threadId) {
        const status = typeof item.status === 'string' ? item.status.trim().toLowerCase() : '';
        const isActive = status === 'inprogress' || status === 'running' || status === 'pending' || status === 'waiting';
        if (!isActive) {
          this.turnItemDetailCache.delete(key);
          this.turnItemDetailCache.set(key, item);
          while (this.turnItemDetailCache.size > 100) {
            const oldest = this.turnItemDetailCache.keys().next();
            if (oldest.done) break;
            this.turnItemDetailCache.delete(oldest.value);
          }
        }
      }
      return item;
    }, (error: Error): never => {
      if (this.turnItemDetailInFlight.get(key) === request) this.turnItemDetailInFlight.delete(key);
      throw error;
    });
    if (!refresh) this.turnItemDetailInFlight.set(key, request);
    return request;
  }
  commandOutput(itemId: string, onFrame: (value: Object) => void): (value: Object) => void {
    if (!this.thread) throw new Error('请先选择会话');
    const payload: CommandOutputPayload = { threadId: this.thread.threadId, itemId };
    return this.watchRpcStream('orchestration.subscribeCommandOutput', payload, onFrame);
  }
  async loadOlderHistory(
    throughEntryId: string = '',
    shouldCommit?: () => boolean
  ): Promise<boolean> {
    if (!this.ready || !this.thread || !this.thread.historyCursor || !this.thread.hasMoreHistory) return false;
    if (shouldCommit !== undefined && !shouldCommit()) return false;
    const state = this.thread;
    const requestedThreadId = state.threadId;
    const requestedCursor = state.historyCursor;
    const startGen = this.generation;
    const startCommitSeq = this.historyCommitSeq;
    const startHistoryEpoch = state.historyEpoch;
    const targetEntryId = throughEntryId.trim();
    let path = '/api/orchestration/threads/' + encodeURIComponent(requestedThreadId) +
      '/history?cursor=' + encodeURIComponent(requestedCursor);
    if (targetEntryId.length > 0) {
      path += '&throughEntryId=' + encodeURIComponent(targetEntryId);
    }
    const protocolHeaders: Record<string, string> = { 'x-t3-orchestration-protocol': '2' };
    const value = record(await this.httpJson(this.activeBase(), path, http.RequestMethod.GET,
      '', this.saved?.token || '', false, !!this.cloud, 15000, protocolHeaders));
    if (
      !this.ready ||
      this.generation !== startGen ||
      this.historyCommitSeq !== startCommitSeq ||
      this.thread !== state ||
      state.threadId !== requestedThreadId ||
      state.historyEpoch !== startHistoryEpoch ||
      !state.hasMoreHistory ||
      state.historyCursor !== requestedCursor ||
      (shouldCommit !== undefined && !shouldCommit())
    ) {
      return false;
    }
    const items: Record<string, Object>[] = [];
    for (const projected of objects(value.items)) {
      const row = record(projected);
      if (row.item !== undefined && row.item !== null) {
        const extractedItem = record(row.item);
        if (row.visibility !== undefined) extractedItem.visibility = row.visibility;
        if (row.sourceThreadId !== undefined) extractedItem.sourceThreadId = row.sourceThreadId;
        items.push(extractedItem);
      }
    }
    this.historyCommitSeq += 1;
    state.prependHistory(items);
    state.historyCursor = typeof value.nextCursor === 'string' ? value.nextCursor : '';
    state.hasMoreHistory = value.hasMoreHistory === true;
    this.onUpdate();
    return true;
  }
  async attachmentUrl(id: string, name: string, mimeType: string, inline: boolean): Promise<string> {
    const rpc = this.requireRpc();
    const resource: AttachmentResource = { _tag: 'attachment', attachmentId: id, fileName: name,
      mimeType, disposition: inline ? 'inline' : 'attachment' };
    const input: AssetUrlInput = { resource };
    const value = record(await rpc.request('assets.createUrl', input, undefined, 15000, false));
    if (rpc !== this.rpc) throw new Error('连接已变更');
    return this.parseSignedAssetUrl(value, '附件链接已过期').url;
  }
  async htmlRenderUrl(attachmentId: string, title: string): Promise<string> {
    return this.attachmentUrl(attachmentId, htmlRenderFileName(title), 'text/html', true);
  }
  async downloadAttachment(
    id: string,
    name: string,
    mimeType: string,
    expectedSizeBytes: number = 0
  ): Promise<ArrayBuffer> {
    if (expectedSizeBytes > ATTACHMENT_MEMORY_CAP_BYTES) {
      throw new Error('附件超过 50 MiB 内存安全上限，请使用“保存到文件”流式保存或通过系统浏览器下载');
    }
    const url = await this.attachmentUrl(id, name, mimeType, false);
    const request = http.createHttp();
    try {
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET, usingCache: false,
        maxRedirects: 0, connectTimeout: 10000, readTimeout: 120000, maxLimit: ATTACHMENT_MEMORY_CAP_BYTES,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      });
      const response = await request.request(url, options);
      if (response.responseCode !== 200) throw new Error('附件下载失败（' + response.responseCode + '）');
      if (response.result instanceof ArrayBuffer) {
        if (response.result.byteLength > ATTACHMENT_MEMORY_CAP_BYTES) {
          throw new Error('附件超过 50 MiB 内存安全上限，请使用“保存到文件”流式保存或通过系统浏览器下载');
        }
        return response.result;
      }
      throw new Error('附件响应不是二进制数据');
    } finally { request.destroy(); }
  }
  async downloadAttachmentToStream(
    id: string,
    name: string,
    mimeType: string,
    onChunk: (chunk: ArrayBuffer) => void,
    maxBytes: number = ATTACHMENT_STREAM_MAX_BYTES,
    expectedSizeBytes: number = 0
  ): Promise<number> {
    const cap = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.min(maxBytes, ATTACHMENT_STREAM_MAX_BYTES) : ATTACHMENT_STREAM_MAX_BYTES;
    const expectedSize = Number.isFinite(expectedSizeBytes) && expectedSizeBytes > 0 ? Math.floor(expectedSizeBytes) : 0;
    if (expectedSize > cap) {
      throw new Error('附件大小超过流式下载上限');
    }
    const url = await this.attachmentUrl(id, name, mimeType, false);
    const rpc = this.rpc;
    const generation = this.generation;
    const request = http.createHttp();
    let totalBytes = 0;
    let contentLength: number | undefined = undefined;
    const streamErrors: Error[] = [];
    const failStream = (err: Error): void => {
      if (streamErrors.length === 0) streamErrors.push(err);
      try { request.destroy(); } catch (_) {}
    };
    try {
      request.on('headersReceive', (header: Object) => {
        if (streamErrors.length > 0) return;
        const headerRow = header && typeof header === 'object' && !Array.isArray(header)
          ? header as Record<string, Object>
          : undefined;
        if (headerRow) {
          const keys = Object.keys(headerRow);
          for (let i = 0; i < keys.length; i += 1) {
            const lower = keys[i].toLowerCase();
            const rawVal = headerRow[keys[i]];
            if (lower === ':status' || lower === 'status' || lower === 'statuscode') {
              const statusNum = Number(String(rawVal || '').trim());
              if (Number.isInteger(statusNum) && statusNum >= 100 && statusNum !== 200) {
                failStream(new Error('附件流式下载失败（' + statusNum + '）'));
                return;
              }
            } else if (lower === 'content-encoding') {
              const enc = String(rawVal || '').trim().toLowerCase();
              if (enc && enc !== 'identity') {
                failStream(new Error('附件流式下载不支持非 identity 压缩编码，无法校验完整性'));
                return;
              }
            }
          }
        }
        const length = parseContentLengthHeader(header);
        if (length !== undefined) {
          contentLength = length;
          if (length > cap) {
            failStream(new Error('附件大小超过流式下载上限'));
          }
        }
      });
      request.on('dataReceive', (chunk: ArrayBuffer) => {
        if (streamErrors.length > 0) return;
        if (rpc !== this.rpc || generation !== this.generation) {
          failStream(new Error('连接已变更，流式下载已中止'));
          return;
        }
        if (!(chunk instanceof ArrayBuffer) || chunk.byteLength <= 0) return;
        if (totalBytes + chunk.byteLength > cap) {
          failStream(new Error('附件累计字节超过流式下载上限'));
          return;
        }
        if (contentLength !== undefined && totalBytes + chunk.byteLength > contentLength) {
          failStream(new Error('附件流式下载字节数超出声明长度'));
          return;
        }
        try {
          onChunk(chunk);
          totalBytes += chunk.byteLength;
        } catch (err) {
          failStream(err instanceof Error ? err : new Error(String(err || '写入流失败')));
        }
      });
      const streamHeaders: Record<string, string> = {};
      streamHeaders['Accept-Encoding'] = 'identity';
      const options: http.HttpRequestOptions = withDirectProxyPolicy(url, {
        method: http.RequestMethod.GET,
        header: streamHeaders,
        usingCache: false,
        maxRedirects: 0,
        connectTimeout: 10000,
        readTimeout: 300000,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      });
      const code = await request.requestInStream(url, options);
      if (streamErrors.length > 0) throw streamErrors[0];
      if (rpc !== this.rpc || generation !== this.generation) {
        throw new Error('连接已变更，流式下载已中止');
      }
      if (code !== 200) throw new Error('附件流式下载失败（' + code + '）');
      if (contentLength !== undefined && totalBytes !== contentLength) {
        throw new Error('附件流式下载不完整，请重试');
      }
      if (expectedSize > 0 && totalBytes !== expectedSize) {
        throw new Error('附件流式下载字节数与声明不一致，请重试');
      }
      if (totalBytes <= 0 && (expectedSize > 0 || (contentLength !== undefined && contentLength > 0))) {
        throw new Error('附件流式下载为空，请重试');
      }
      return totalBytes;
    } catch (reason) {
      if (streamErrors.length > 0) throw streamErrors[0];
      throw reason instanceof Error ? reason : new Error(String(reason || '附件流式下载失败'));
    } finally {
      try { request.off('headersReceive'); } catch (_) {}
      try { request.off('dataReceive'); } catch (_) {}
      try { request.destroy(); } catch (_) {}
    }
  }
  clearWorktreeSetup(): void {
    const previous = this.worktreeChunk;
    this.worktreeChunk = undefined;
    this.worktreeSetup = undefined;
    this.worktreeSetupThreadId = '';
    this.worktreeSetupAttemptId = '';
    this.worktreeSetupReleased = false;
    this.worktreeSetupRetiredAttempts.clear();
    if (previous && this.rpc) this.rpc.cancelStream(previous);
  }
  async cancelWorktreeSetup(expectedThreadId: string = ''): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const target = expectedThreadId.trim() || this.thread.threadId;
    if (this.thread.threadId !== target) throw new Error('当前会话已变化，未取消工作树准备');
    const payload: ThreadIdPayload = { threadId: target };
    await this.rpcRequest('worktreeSetup.cancel', payload, 10000, false);
  }

  watchWorktreeSetup(targetThreadId: string = '', expectedAttemptId: string = ''): void {
    const threadId = targetThreadId.trim() || (this.thread ? this.thread.threadId : '');
    if (!threadId || !this.thread || this.thread.threadId !== threadId) return;
    const rpc = this.requireRpc();
    this.clearWorktreeSetup();
    this.worktreeSetupThreadId = threadId;
    this.worktreeSetupAttemptId = expectedAttemptId.trim();
    const pinnedAttemptId = this.worktreeSetupAttemptId;
    const chunk = (value: Object): void => {
      if (rpc !== this.rpc || this.worktreeChunk !== chunk || !this.thread || this.thread.threadId !== threadId) return;
      const decision = evaluateWorktreeSetupSnapshot(
        this.worktreeSetup,
        this.worktreeSetupReleased,
        value,
        threadId,
        pinnedAttemptId,
        this.worktreeSetupRetiredAttempts
      );
      if (!decision.accept) return;
      this.worktreeSetup = decision.snapshot;
      this.worktreeSetupReleased = decision.released;
      if (!pinnedAttemptId) {
        this.worktreeSetupAttemptId = decision.attemptId;
      }
      this.onUpdate();
    };
    this.worktreeChunk = chunk;
    void rpc.request('subscribeWorktreeSetup', { threadId }, chunk, 600000, false).catch(() => {
      if (rpc === this.rpc && this.worktreeChunk === chunk) {
        this.worktreeChunk = undefined;
        this.worktreeSetup = undefined;
        this.worktreeSetupThreadId = '';
        this.worktreeSetupAttemptId = '';
        this.worktreeSetupReleased = false;
        this.worktreeSetupRetiredAttempts.clear();
      }
    });
  }

  private scheduleShellResubscribe(generation: number): void {
    if (this.inBackground || !this.ready || generation !== this.generation) return;
    if (this.shellRetryTimer) return;
    const delay = this.shellRetryDelay;
    this.shellRetryDelay = Math.min(this.shellRetryDelay * 2, 30000);
    this.shellRetryTimer = setTimeout(() => {
      this.shellRetryTimer = 0;
      if (this.inBackground || !this.ready || generation !== this.generation) return;
      try {
        this.subscribeShell();
      } catch (_) {
        this.scheduleShellResubscribe(generation);
      }
    }, delay) as number;
  }

  private subscribeShell(): void {
    const rpc = this.requireRpc();
    const generation = this.generation;
    clearTimeout(this.shellRetryTimer); this.shellRetryTimer = 0;
    const previous = this.shellChunk;
    if (previous) {
      rpc.cancelStream(previous);
      this.shell.resetForReconnect();
    }
    const chunk = (value: Object): void => {
      if (rpc !== this.rpc || generation !== this.generation || this.shellChunk !== chunk) return;
      try {
        this.shell.apply(value);
        const envId = this.activeEnvironmentId();
        if (envId && value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)) {
          const frameRow = value as Record<string, Object>;
          if (typeof frameRow.serverTime === 'string') {
            observeServerIsoTime(envId, frameRow.serverTime);
          } else if (frameRow.event !== undefined && frameRow.event !== null && typeof frameRow.event === 'object' && !Array.isArray(frameRow.event)) {
            const ev = frameRow.event as Record<string, Object>;
            if (typeof ev.occurredAt === 'string') observeServerIsoTime(envId, ev.occurredAt);
          }
        }
      } catch (shellErr) {
        this.shellChunk = undefined;
        rpc.cancelStream(chunk);
        this.shell.resetForReconnect();
        this.shell.resumeCursor = -1;
        if (isShellWireDecodeError(shellErr as Object) && !isShellPatchBaseMissingError(shellErr as Object)) {
          this.shellDecodeErrors += 1;
          if (this.shellDecodeErrors >= 2) {
            this.shellCompactDegraded = true;
          }
        }
        this.scheduleShellResubscribe(generation);
        return;
      }
      if (this.shell.liveSynced) {
        this.shellRetryDelay = 250;
        if (this.onShellUpdated) this.onShellUpdated();
      }
      this.onUpdate();
    };
    this.shellChunk = chunk;
    const payload: SubscribeShellPayload = {
      requestCompletionMarker: true,
      omitIdleSubagents: true
    };
    if (!this.shellCompactDegraded) {
      payload.compactShell = true;
      payload.compactIds = true;
      payload.acceptShellDeltas = true;
    }
    if (this.shell.hasSnapshot && this.shell.resumeCursor >= 0) {
      payload.afterSequence = this.shell.resumeCursor;
    }
    void rpc.request('orchestration.subscribeShell', payload, chunk, STREAM_SUBSCRIBE_TIMEOUT_MS, false).then(() => {
      if (this.rpc !== rpc || generation !== this.generation || this.shellChunk !== chunk) return;
      this.shellChunk = undefined;
      this.shell.resetForReconnect();
      this.onUpdate();
      this.scheduleShellResubscribe(generation);
    }).catch(() => {
      if (this.rpc !== rpc || generation !== this.generation || this.shellChunk !== chunk) return;
      this.shellChunk = undefined;
      this.shell.resetForReconnect();
      this.onUpdate();
      this.scheduleShellResubscribe(generation);
    });
  }
  refreshShell(): void {
    if (this.ready) this.subscribeShell();
  }

  async forget(): Promise<void> {
    clearServerClock(this.activeEnvironmentId());
    this.disconnect('已断开；提交中的请求结果未知，请重连并同步会话', false, true);
    this.lastWatchedThreadId = '';
    this.pendingSelectedThreadId = '';
    this.resumingWatchThreadId = '';
    this.watchingThreadId = '';
    this.watchSeq++;
    this.preservedThread = undefined;
    this.forceThreadSnapshotId = '';
    this.threadSyncError = '';
    this.lastConnectionError = '';
    this.retryFailureCount = 0;
    this.saved = undefined;
    this.recovery = undefined;
    this.attachment = undefined; this.attachments = []; this.attachmentThread = ''; this.draftScope = '';
    if (this.recoveryStore) await this.recoveryStore.clear();
    if (this.store) await this.store.clear();
  }

  unconfirmedStopRunId(): string {
    if (!this.thread || !this.stopRequestedThreadId || this.stopRequestedThreadId !== this.thread.threadId) {
      return '';
    }
    const active = this.thread.runs.find((run: Record<string, Object>) =>
      ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
    const activeId = active && typeof active.id === 'string' ? active.id : '';
    if (!activeId) {
      this.stopRequestedThreadId = '';
      this.stopRequestedRunId = '';
      return '';
    }
    if (this.stopRequestedRunId && this.stopRequestedRunId !== activeId) {
      this.stopRequestedThreadId = '';
      this.stopRequestedRunId = '';
      return '';
    }
    return activeId;
  }

  async stop(): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const threadId = this.thread.threadId;
    const active = this.thread.runs.find((run: Record<string, Object>) =>
      ['preparing', 'starting', 'running', 'waiting'].includes(String(run.status)));
    const activeRunId = active && typeof active.id === 'string' ? active.id : '';
    const alreadyMarked = this.stopRequestedThreadId === threadId && this.stopRequestedRunId === activeRunId;
    const myToken = alreadyMarked ? 0 : (++this.stopRequestSeq);
    if (!alreadyMarked) {
      this.stopRequestedToken = myToken;
      this.stopRequestedThreadId = threadId;
      this.stopRequestedRunId = activeRunId;
    }
    const id = util.generateRandomUUID();
    try {
      await this.mutate('orchestration.dispatchCommand', stopCommand(id, threadId), id, 'stop');
    } catch (error) {
      const provenNotSent = error instanceof PreSendMutationError;
      const knownRefusal = error instanceof RpcFailure && error.known;
      if ((provenNotSent || knownRefusal) && myToken > 0 && this.stopRequestedToken === myToken &&
        this.stopRequestedThreadId === threadId && this.stopRequestedRunId === activeRunId) {
        this.stopRequestedToken = 0;
        this.stopRequestedThreadId = '';
        this.stopRequestedRunId = '';
      }
      throw error as Error;
    }
  }

  async respond(requestId: string, decision: string, answers: Record<string, Object>,
    attachmentsByQuestionId: Record<string, Object[]> = {}): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const request = this.thread.requests.find((row: Record<string, Object>) => row.id === requestId);
    if (!request || request.status !== 'pending' || record(request.responseCapability).type === 'not_resumable') {
      throw new Error('请求已失效，请同步状态');
    }
    const commandId = util.generateRandomUUID();
    const command = record(respondCommand(commandId, this.thread.threadId, requestId, decision, answers));
    if (Object.keys(attachmentsByQuestionId).length) command.attachmentsByQuestionId = attachmentsByQuestionId;
    await this.mutate('orchestration.dispatchCommand', command, commandId, 'response');
  }

  async dismissInput(requestId: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const request = this.thread.requests.find((row: Record<string, Object>) => row.id === requestId);
    const item = this.thread.items.find((row: Record<string, Object>) =>
      row.type === 'user_input_request' && row.requestId === requestId);
    if (!request || request.status !== 'pending' || !item ||
      !(item.responseMode === 'message' || record(request.responseCapability).type === 'message')) {
      throw new Error('此问题不能关闭');
    }
    const id = util.generateRandomUUID();
    await this.mutate('orchestration.dispatchCommand',
      dismissInputCommand(id, this.thread.threadId, requestId), id, 'response');
  }

  async secret(itemId: string, value: string, decline: boolean): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const item = this.thread.items.find((row: Record<string, Object>) => row.id === itemId);
    if (!item || item.type !== 'secret_request' || item.secretStatus !== 'pending' ||
      (item.visibility !== undefined && item.visibility !== 'local')) throw new Error('敏感输入请求已失效或需在原会话回答');
    if (!decline && item.fields !== undefined) throw new Error('此敏感输入请求需要按字段提交');
    if (!decline && !value.trim()) throw new Error('请输入敏感值');
    try {
      await this.mutate('secrets.answerRequest', secretAnswer(this.thread.threadId, itemId, decline ? value : value.trim(), decline),
        util.generateRandomUUID(), 'secret');
    } catch (error) {
      throw mapSecretRequestError(error as Object);
    }
  }
  async secretValues(itemId: string, values: Record<string, string>): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const item = this.thread.items.find((row: Record<string, Object>) => row.id === itemId);
    if (!item || item.type !== 'secret_request' || item.secretStatus !== 'pending' ||
      (item.visibility !== undefined && item.visibility !== 'local')) throw new Error('敏感输入请求已失效或需在原会话回答');
    const fields = parseSecretFields(item.fields);
    if (item.fields === undefined || fields.length === 0) throw new Error('此敏感输入请求不支持多字段提交');
    const payload = secretValuesAnswer(this.thread.threadId, itemId, values, fields);
    try {
      await this.mutate('secrets.answerRequest', payload, util.generateRandomUUID(), 'secret');
    } catch (error) {
      throw mapSecretRequestError(error as Object);
    }
  }
  async secretReference(itemId: string, provider: string, reference: string): Promise<void> {
    if (!this.thread) throw new Error('请先选择会话');
    const item = this.thread.items.find((row: Record<string, Object>) => row.id === itemId);
    if (!item || item.type !== 'secret_request' || item.secretStatus !== 'pending' ||
      (item.visibility !== undefined && item.visibility !== 'local')) throw new Error('敏感输入请求已失效或需在原会话回答');
    if (item.fields !== undefined) throw new Error('多字段敏感输入不支持秘密引用');
    if (this.canScope('providers:manage') !== true) {
      throw new Error('当前连接没有管理秘密引用的权限，请直接输入敏感值');
    }
    if (this.config.secretRequestReferences !== true) throw new Error('服务端不支持秘密引用');
    const providers = this.serverSettings.secretProviders;
    if (!providers || typeof providers !== 'object' || Array.isArray(providers) ||
      !Object.keys(providers as Record<string, Object>).includes(provider)) {
      throw new Error('请选择服务端已配置的秘密来源');
    }
    try {
      await this.mutate('secrets.answerRequest',
        secretReferenceAnswer(this.thread.threadId, itemId, provider, reference), util.generateRandomUUID(), 'secret');
    } catch (error) {
      if (error instanceof RpcFailure && error.errorTag === 'EnvironmentAuthorizationError') {
        void this.refreshSessionAccess();
      }
      throw mapSecretRequestError(error as Object);
    }
  }

  async upload(name: string, bytes: ArrayBuffer, mimeType: string = 'application/octet-stream',
    type: string = 'file', stillSelected: () => boolean = () => true): Promise<Attachment> {
    const rpc = this.requireRpc();
    if ((!this.draftScope && !this.thread) || !this.activeEnvironmentId() || this.mutationPending) throw new Error('请先同步会话并核对未知提交');
    const threadId = this.draftScope || this.thread!.threadId;
    const captured = this.captureAttachmentTarget();
    const current = (): boolean => captured() && stillSelected();
    if (!current()) throw new Error('附件目标已变化，请重新选择');
    const target = await this.uploadOne(name, bytes, mimeType, type, current);
    if (!current()) throw new Error('附件目标已变化，请重新选择');
    const next = (this.attachmentThread === threadId ? this.attachments : []).concat([target]);
    const limit = attachmentLimitError(next);
    if (limit) {
      void rpc.request('attachments.delete', { attachmentId: target.id }).catch(() => {});
      throw new Error(limit);
    }
    this.attachmentThread = threadId; this.attachments = next; this.attachment = target;
    return target;
  }

  async uploadOne(name: string, bytes: ArrayBuffer, mimeType: string = 'application/octet-stream',
    type: string = 'file', stillSelected: () => boolean = () => true): Promise<Attachment> {
    const rpc = this.requireRpc();
    if (!this.activeEnvironmentId() || this.mutationPending) throw new Error('请先连接并核对未知提交');
    const base = this.activeBase();
    // Validate local metadata before requesting an upload capability.
    attachmentRecord({ type, id: 'validation', name, mimeType, sizeBytes: bytes.byteLength });
    const result = await rpc.request('attachments.createUploadUrl', { type, name,
      mimeType, sizeBytes: bytes.byteLength }, undefined, 15000, false);
    const target = uploadAttachmentTarget(result, type, name, mimeType, bytes.byteLength);
    const request = http.createHttp();
    try {
      if (rpc !== this.rpc || !stillSelected()) throw new Error('附件目标已变化，请重新选择');
      this.uploadRequest = request;
      const targetUrl = base + target.path;
      const options: http.HttpRequestOptions = withDirectProxyPolicy(targetUrl, {
        method: http.RequestMethod.POST,
        header: { 'Content-Type': 'application/octet-stream' }, extraData: bytes,
        maxRedirects: 0, usingCache: false, connectTimeout: 10000, readTimeout: 60000
      });
      const response = await request.request(targetUrl, options);
      if (response.responseCode !== 204) throw new Error('upload rejected');
      if (rpc !== this.rpc || this.uploadRequest !== request || !stillSelected()) throw new Error('attachment target changed');
      return target.attachment;
    } catch (error) {
      throw new Error('附件上传未确认；可重新选择或手动重试，不会自动提交消息');
    }
    finally { if (this.uploadRequest === request) this.uploadRequest = undefined; request.destroy(); }
  }

  cancelUpload(): void {
    const request = this.uploadRequest;
    this.uploadRequest = undefined;
    request?.destroy();
  }

  removeAttachment(id: string): void {
    if (this.attachmentThread !== (this.draftScope || this.thread?.threadId)) return;
    this.attachments = this.attachments.filter((item: Attachment) => item.id !== id);
    this.attachment = this.attachments.length ? this.attachments[0] : undefined;
  }
  bindDraftAttachments(scope: string): void {
    if (scope && this.attachments.length) this.attachmentThread = scope;
  }

  private async selectRecovery(threadId: string): Promise<void> {
    if (!this.activeEnvironmentId()) throw new Error('请先连接服务器');
    if (this.recovery?.pendingId && this.recovery.threadId !== threadId) throw new Error('请先核对原会话的未知提交');
    if (this.recovery?.threadId === threadId) return;
    if (!this.draftScope) this.attachmentScopeRevision++;
    this.attachment = undefined; this.attachments = []; this.attachmentThread = '';
    this.clearWorktreeSetup();
    this.recovery = { base: this.recoveryBase || this.activeBase(), environmentId: this.activeEnvironmentId(), threadId,
      pendingId: '', pendingKind: '' };
    await this.saveRecovery();
  }

  private requireRpc(): RpcClient {
    if (!this.ready || !this.rpc) throw new Error('请先连接服务器');
    return this.rpc;
  }
}

const emptyClient = new T3Client();
export let client: T3Client = emptyClient;
export function bindClient(value: T3Client | undefined): void { client = value || emptyClient; }
