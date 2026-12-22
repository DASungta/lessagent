import { ThreadView } from './Projects';

export type SideThreadOpenTarget = 'panel' | 'main';
export const DEFAULT_SIDE_THREAD_OPEN_TARGET: SideThreadOpenTarget = 'panel';

export type SideThreadKind = 'side-chat' | 'subagent' | 'provider-subagent' | 'linked';
export type SideThreadComposer = 'composer' | 'read-only' | 'read-only-connect';
export type SideThreadOpenIntent = 'primary' | 'alternate' | SideThreadOpenTarget;
export type ForkProvenanceKind = 'run' | 'node' | 'provider_thread' | 'message' | 'thread';

export interface ForkProvenanceView {
  kind: ForkProvenanceKind;
  sourceThreadId: string;
  sourceThreadTitle: string;
  sourceRunId: string;
  sourceNodeId: string;
  sourceMessageId: string;
  sourceProviderThreadId: string;
  sourceProviderTurnId: string;
  sourceCheckpointId: string;
  sourceEnvironmentId: string;
  sourceEnvironmentLabel: string;
  canOpenSource: boolean;
  label: string;
  detail: string;
}

export interface ForkProvenanceResolveOptions {
  knownThreads?: ThreadView[];
  fallbackEnvironmentId?: string;
  fallbackEnvironmentLabel?: string;
  lineageParentThreadId?: string;
  lineageRelationship?: string;
}

export function parseSideThreadOpenTarget(value: Object | undefined): SideThreadOpenTarget {
  if (value === 'main') return 'main';
  return DEFAULT_SIDE_THREAD_OPEN_TARGET;
}

export function validSideThreadOpenTarget(value: Object | undefined): boolean {
  return value === 'panel' || value === 'main';
}

export interface ThreadLineageLike {
  lineageSideChat: boolean;
  lineageParentThreadId: string;
  lineageRelationship: string;
  creationSource?: string;
}

export function sideThreadKindOf(thread: ThreadLineageLike | undefined): 'side-chat' | 'subagent' | 'provider-subagent' | undefined {
  if (!thread) return undefined;
  if (thread.lineageSideChat && thread.lineageParentThreadId) return 'side-chat';
  if (thread.lineageRelationship !== 'subagent') return undefined;
  return thread.creationSource === 'provider' ? 'provider-subagent' : 'subagent';
}

export function sideThreadComposer(kind: SideThreadKind): SideThreadComposer {
  if (kind === 'linked') return 'read-only-connect';
  if (kind === 'provider-subagent') return 'read-only';
  return 'composer';
}

export function resolveSideThreadOpenTarget(
  preference: SideThreadOpenTarget,
  intent: SideThreadOpenIntent = 'primary',
  panelAvailable: boolean = true
): SideThreadOpenTarget {
  if (!panelAvailable) return 'main';
  if (intent === 'primary') return preference;
  if (intent === 'alternate') return preference === 'panel' ? 'main' : 'panel';
  return intent;
}

export interface SideThreadTarget {
  kind: 'side-chat' | 'subagent' | 'provider-subagent';
  localId: string;
  environmentId: string;
  environmentLabel: string;
  threadId: string;
  title: string;
  forkedFrom?: ForkProvenanceView;
}

export interface SideThreadReturnPoint {
  localId: string;
  threadId: string;
  scrollY: number;
  scrollIndex: number;
}

const MAX_RETURN_STACK = 20;

export function pushSideThreadReturn(
  stack: SideThreadReturnPoint[],
  point: SideThreadReturnPoint
): SideThreadReturnPoint[] {
  if (!point.localId || !point.threadId) return stack.slice();
  const next = stack.slice();
  const top = next.length > 0 ? next[next.length - 1] : undefined;
  if (top && top.localId === point.localId && top.threadId === point.threadId) {
    next[next.length - 1] = point;
    return next;
  }
  next.push(point);
  if (next.length > MAX_RETURN_STACK) {
    return next.slice(next.length - MAX_RETURN_STACK);
  }
  return next;
}

export interface PopSideThreadReturnResult {
  point: SideThreadReturnPoint | undefined;
  rest: SideThreadReturnPoint[];
}

export function popSideThreadReturn(stack: SideThreadReturnPoint[]): PopSideThreadReturnResult {
  if (stack.length === 0) return { point: undefined, rest: [] };
  const point = stack[stack.length - 1];
  return { point, rest: stack.slice(0, stack.length - 1) };
}

export function sideChatsForThread(threads: ThreadView[], parentThreadId: string): ThreadView[] {
  const parentId = parentThreadId.trim();
  if (!parentId) return [];
  return threads
    .filter((t: ThreadView) => !t.archivedAt && !t.deletedAt && t.lineageSideChat && t.lineageParentThreadId === parentId)
    .sort((a: ThreadView, b: ThreadView) => Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || ''));
}

export function sideThreadKindLabel(kind: SideThreadKind): string {
  if (kind === 'side-chat') return '侧聊';
  if (kind === 'provider-subagent') return 'Provider 子智能体';
  if (kind === 'subagent') return '子智能体';
  return '链接环境会话';
}

function asForkRecord(value: Object | null | undefined): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

function optForkString(value: Object | null | undefined): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

function shortProvenanceId(id: string): string {
  const clean = id.trim();
  if (clean.length <= 14) return clean;
  return clean.slice(0, 12) + '…';
}

function lookupThreadTitle(threadId: string, knownThreads?: ThreadView[]): string {
  if (!threadId || !Array.isArray(knownThreads)) return '';
  for (const thread of knownThreads) {
    if (thread && thread.id === threadId && typeof thread.label === 'string' && thread.label.trim()) {
      return thread.label.trim();
    }
  }
  return '';
}

/**
 * Parses upstream `OrchestrationV2AppThread.forkedFrom` (`run` | `node` | `provider_thread`)
 * as well as enriched thread/message/environment fork provenance metadata.
 */
export function parseForkedFrom(
  raw: Object | null | undefined,
  options?: ForkProvenanceResolveOptions
): ForkProvenanceView | undefined {
  const row = asForkRecord(raw);
  if (row === undefined) return undefined;

  const rawType = optForkString(row.type).toLowerCase();
  const explicitThreadId = optForkString(row.threadId) || optForkString(row.sourceThreadId);
  const lineageParent = options && options.lineageParentThreadId ? options.lineageParentThreadId.trim() : '';
  const sourceThreadId = explicitThreadId || lineageParent;
  const sourceRunId = optForkString(row.runId) || optForkString(row.sourceRunId);
  const sourceNodeId = optForkString(row.nodeId) || optForkString(row.sourceNodeId);
  const sourceMessageId = optForkString(row.messageId) || optForkString(row.sourceMessageId);
  const sourceProviderThreadId = optForkString(row.providerThreadId);
  const sourceProviderTurnId = optForkString(row.providerTurnId);
  const sourceCheckpointId = optForkString(row.checkpointId);

  let kind: ForkProvenanceKind | undefined = undefined;
  if (rawType === 'run' && (sourceThreadId || sourceRunId)) {
    kind = 'run';
  } else if (rawType === 'node' && sourceNodeId) {
    kind = 'node';
  } else if (rawType === 'provider_thread' && sourceProviderThreadId) {
    kind = 'provider_thread';
  } else if (rawType === 'message' && (sourceThreadId || sourceMessageId)) {
    kind = 'message';
  } else if (rawType === 'thread' && sourceThreadId) {
    kind = 'thread';
  } else if (!rawType) {
    if (sourceProviderThreadId) kind = 'provider_thread';
    else if (sourceRunId && sourceThreadId) kind = 'run';
    else if (sourceNodeId) kind = 'node';
    else if (sourceMessageId && sourceThreadId) kind = 'message';
    else if (sourceThreadId) kind = 'thread';
  }
  if (kind === undefined) return undefined;

  const rawTitle =
    optForkString(row.title) ||
    optForkString(row.threadTitle) ||
    optForkString(row.sourceTitle) ||
    optForkString(row.sourceThreadTitle);
  const sourceThreadTitle = rawTitle || lookupThreadTitle(sourceThreadId, options ? options.knownThreads : undefined);

  const envObj = asForkRecord(row.environment);
  const sourceEnvironmentId =
    optForkString(row.environmentId) ||
    optForkString(row.sourceEnvironmentId) ||
    (envObj ? optForkString(envObj.environmentId) || optForkString(envObj.id) : '') ||
    (options && options.fallbackEnvironmentId ? options.fallbackEnvironmentId.trim() : '');
  const sourceEnvironmentLabel =
    optForkString(row.environmentLabel) ||
    optForkString(row.sourceEnvironmentLabel) ||
    (envObj ? optForkString(envObj.label) : '') ||
    (options && options.fallbackEnvironmentLabel ? options.fallbackEnvironmentLabel.trim() : '');

  let label = '';
  if (sourceThreadTitle) {
    label = '分支自「' + sourceThreadTitle + '」';
  } else if (kind === 'provider_thread') {
    label = '分支自 Provider 会话';
  } else if (kind === 'node') {
    label = '分支自节点 ' + shortProvenanceId(sourceNodeId);
  } else if (sourceThreadId) {
    label = '分支自源会话 ' + shortProvenanceId(sourceThreadId);
  } else {
    label = '分支会话';
  }

  const detailParts: string[] = [];
  if (sourceEnvironmentLabel) {
    detailParts.push('环境 ' + sourceEnvironmentLabel);
  } else if (sourceEnvironmentId) {
    detailParts.push('环境 ' + shortProvenanceId(sourceEnvironmentId));
  }
  if (sourceMessageId) {
    detailParts.push('消息 ' + shortProvenanceId(sourceMessageId));
  } else if (sourceRunId) {
    detailParts.push('运行 ' + shortProvenanceId(sourceRunId));
  } else if (sourceProviderTurnId) {
    detailParts.push('轮次 ' + shortProvenanceId(sourceProviderTurnId));
  } else if (sourceNodeId) {
    detailParts.push('节点 ' + shortProvenanceId(sourceNodeId));
  } else if (sourceProviderThreadId) {
    detailParts.push('Provider ' + shortProvenanceId(sourceProviderThreadId));
  }

  return {
    kind,
    sourceThreadId,
    sourceThreadTitle,
    sourceRunId,
    sourceNodeId,
    sourceMessageId,
    sourceProviderThreadId,
    sourceProviderTurnId,
    sourceCheckpointId,
    sourceEnvironmentId,
    sourceEnvironmentLabel,
    canOpenSource: sourceThreadId.length > 0,
    label,
    detail: detailParts.join(' · ')
  };
}

interface ThreadForkFallbackRef {
  type: string;
  threadId: string;
}

/**
 * Extracts fork provenance from a thread detail/projection object (`details.forkedFrom`,
 * enriched with `details.lineage` and known shell threads).
 */
export function parseThreadForkProvenance(
  details: Object | null | undefined,
  knownThreads?: ThreadView[],
  fallbackEnvironmentId?: string,
  fallbackEnvironmentLabel?: string
): ForkProvenanceView | undefined {
  const row = asForkRecord(details);
  if (row === undefined) return undefined;
  const lineage = asForkRecord(row.lineage);
  const lineageParentThreadId = lineage ? optForkString(lineage.parentThreadId) : '';
  const lineageRelationship = lineage ? optForkString(lineage.relationshipToParent) : '';
  const parsed = parseForkedFrom(row.forkedFrom as Object | null | undefined, {
    knownThreads,
    fallbackEnvironmentId,
    fallbackEnvironmentLabel,
    lineageParentThreadId,
    lineageRelationship
  });
  if (parsed !== undefined) return parsed;
  if (lineageRelationship === 'fork' && lineageParentThreadId) {
    const fallbackRef: ThreadForkFallbackRef = { type: 'thread', threadId: lineageParentThreadId };
    return parseForkedFrom(fallbackRef, {
      knownThreads,
      fallbackEnvironmentId,
      fallbackEnvironmentLabel,
      lineageParentThreadId,
      lineageRelationship
    });
  }
  return undefined;
}
