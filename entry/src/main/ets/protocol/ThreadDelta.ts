// Upstream alignment: t3code 73cfeaa6d59
// - packages/contracts/src/orchestrationV2.ts (OrchestrationV2ThreadTextDelta)
// - packages/contracts/src/orchestrationV2Projection.ts (applyTurnItemTextDelta, applyOrchestrationV2ThreadTextDelta)
// - packages/client-runtime/src/state/environmentThreads.ts (canCoalesceTextDeltas, coalescing)
// - packages/client-runtime/src/state/threadStream.ts (MAX_TEXT_DELTA_RESYNCS)

export const MAX_TEXT_DELTA_RESYNCS: number = 2;

export class ThreadTextDeltaMismatchError extends Error {
  reason: string;
  constructor(reason: string) {
    super('文本增量与本地会话状态不一致：' + reason);
    this.name = 'ThreadTextDeltaMismatchError';
    this.reason = reason;
  }
}

export interface ThreadStateLike {
  cursor: number;
  resumeCursor: number;
  details: Record<string, Object>;
  messageRecords: Record<string, Object>[];
  items: Record<string, Object>[];
  plans: Record<string, Object>[];
  apply(value: Object): void;
  syncVisibleAfterTextDelta(updatedMessageRecord?: Record<string, Object>, updatedItem?: Record<string, Object>): void;
}

export type ThreadTextDeltaTarget = 'message' | 'turn-item' | 'plan';

export interface ThreadDeltaStateView {
  messageRecords: Record<string, Object>[];
  items: Record<string, Object>[];
  plans: Record<string, Object>[];
}

export interface ThreadDeltaApplyResult {
  applied: boolean;
  reason: string;
  updatedMessageRecord?: Record<string, Object>;
  updatedItem?: Record<string, Object>;
  updatedPlan?: Record<string, Object>;
}

type ExpectedTurnItemType = 'any' | 'assistant_message' | 'proposed_plan';

interface TurnItemDeltaPlan {
  ok: boolean;
  reason: string;
  index: number;
  nextItem?: Record<string, Object>;
}

const OMITTED_DEDUP_KEYS: string[] = ['textOmitted', 'bodyDeduped'];

function failDelta(reason: string): ThreadDeltaApplyResult {
  return { applied: false, reason };
}

function isNonEmptyString(value: Object | undefined): boolean {
  return typeof value === 'string' && (value as string).trim().length > 0;
}

function isNonNegativeSafeInt(value: Object | undefined): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && (value as number) >= 0;
}

function optionalTimestamp(value: Object | undefined, fallback: string): string {
  return typeof value === 'string' && (value as string).length > 0 ? (value as string) : fallback;
}

function findLatestIndexById(rows: Record<string, Object>[], id: string): number {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (rows[index].id === id) return index;
  }
  return -1;
}

function cloneRecord(source: Record<string, Object>, omitKeys?: string[]): Record<string, Object> {
  const next: Record<string, Object> = {};
  const keys = Object.keys(source);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (omitKeys !== undefined && omitKeys.includes(key)) continue;
    next[key] = source[key];
  }
  return next;
}

function prepareTurnItemDelta(
  items: Record<string, Object>[],
  id: string,
  expectedType: ExpectedTurnItemType,
  expectedRecordId: string | undefined,
  offset: number,
  chunk: string,
  updatedAt: string,
  done: boolean
): TurnItemDeltaPlan {
  const index = findLatestIndexById(items, id);
  if (index < 0) {
    return { ok: false, reason: 'turn-item-not-found', index: -1 };
  }
  const existing = items[index];
  const itemType = typeof existing.type === 'string' ? (existing.type as string) : '';
  if (itemType !== 'assistant_message' && itemType !== 'reasoning' && itemType !== 'proposed_plan') {
    return { ok: false, reason: 'turn-item-unsupported-type', index: -1 };
  }
  if (expectedType !== 'any' && itemType !== expectedType) {
    return { ok: false, reason: 'mirror-item-type-mismatch', index: -1 };
  }
  if (expectedType === 'assistant_message' && existing.messageId !== expectedRecordId) {
    return { ok: false, reason: 'mirror-item-message-id-mismatch', index: -1 };
  }
  if (expectedType === 'proposed_plan' && existing.planId !== expectedRecordId) {
    return { ok: false, reason: 'mirror-item-plan-id-mismatch', index: -1 };
  }
  if (existing.streaming !== true || existing.status !== 'running') {
    return { ok: false, reason: 'turn-item-not-streaming', index: -1 };
  }

  const isPlan = itemType === 'proposed_plan';
  const rawPrevious = isPlan ? existing.markdown : existing.text;
  if (typeof rawPrevious !== 'string') {
    return { ok: false, reason: isPlan ? 'turn-item-missing-markdown' : 'turn-item-missing-text', index: -1 };
  }
  const previousText = rawPrevious as string;
  if (previousText.length !== offset) {
    return { ok: false, reason: 'turn-item-offset-mismatch', index: -1 };
  }

  const nextItem = cloneRecord(existing, OMITTED_DEDUP_KEYS);
  if (isPlan) {
    nextItem.markdown = previousText + chunk;
  } else {
    nextItem.text = previousText + chunk;
  }
  nextItem.updatedAt = updatedAt;
  if (done) {
    nextItem.streaming = false;
    nextItem.status = 'completed';
    nextItem.completedAt = updatedAt;
  }

  return { ok: true, reason: 'applied', index, nextItem };
}

export function applyThreadTextDelta(
  state: ThreadDeltaStateView,
  delta: Record<string, Object>
): ThreadDeltaApplyResult {
  if (delta.kind !== 'text-delta') {
    return failDelta('invalid-kind');
  }
  const target = typeof delta.target === 'string' ? (delta.target as string) : '';
  if (target !== 'message' && target !== 'turn-item' && target !== 'plan') {
    return failDelta('invalid-target');
  }
  if (!isNonEmptyString(delta.id)) {
    return failDelta('invalid-id');
  }
  if (!isNonNegativeSafeInt(delta.offset)) {
    return failDelta('invalid-offset');
  }
  if (typeof delta.chunk !== 'string') {
    return failDelta('invalid-chunk');
  }
  if (!isNonEmptyString(delta.occurredAt)) {
    return failDelta('invalid-occurred-at');
  }

  const id = delta.id as string;
  const offset = delta.offset as number;
  const chunk = delta.chunk as string;
  const occurredAt = delta.occurredAt as string;

  if (target === 'message') {
    const messageIndex = findLatestIndexById(state.messageRecords, id);
    if (messageIndex < 0) {
      return failDelta('message-not-found');
    }
    const existing = state.messageRecords[messageIndex];
    if (existing.streaming !== true) {
      return failDelta('message-not-streaming');
    }
    if (typeof existing.text !== 'string') {
      return failDelta('message-missing-text');
    }
    const previousText = existing.text as string;
    if (previousText.length !== offset) {
      return failDelta('message-offset-mismatch');
    }

    const messageUpdatedAt = optionalTimestamp(delta.updatedAt, occurredAt);
    const done = delta.done === true;

    let mirrorPlan: TurnItemDeltaPlan | undefined = undefined;
    if (delta.mirrorItemId !== undefined) {
      if (!isNonEmptyString(delta.mirrorItemId)) {
        return failDelta('invalid-mirror-item-id');
      }
      const mirrorItemId = delta.mirrorItemId as string;
      const mirrorUpdatedAt = optionalTimestamp(delta.mirrorUpdatedAt, messageUpdatedAt);
      mirrorPlan = prepareTurnItemDelta(
        state.items,
        mirrorItemId,
        'assistant_message',
        id,
        offset,
        chunk,
        mirrorUpdatedAt,
        done
      );
      if (!mirrorPlan.ok || mirrorPlan.nextItem === undefined) {
        return failDelta(mirrorPlan.reason);
      }
    }

    const nextMessage = cloneRecord(existing);
    nextMessage.text = previousText + chunk;
    nextMessage.updatedAt = messageUpdatedAt;
    if (done) {
      nextMessage.streaming = false;
    }

    state.messageRecords[messageIndex] = nextMessage;
    if (mirrorPlan !== undefined && mirrorPlan.nextItem !== undefined) {
      state.items[mirrorPlan.index] = mirrorPlan.nextItem;
      return {
        applied: true,
        reason: 'applied',
        updatedMessageRecord: nextMessage,
        updatedItem: mirrorPlan.nextItem
      };
    }
    return {
      applied: true,
      reason: 'applied',
      updatedMessageRecord: nextMessage
    };
  }

  if (target === 'turn-item') {
    const itemUpdatedAt = optionalTimestamp(delta.updatedAt, occurredAt);
    const done = delta.done === true;
    const itemPlan = prepareTurnItemDelta(
      state.items,
      id,
      'any',
      undefined,
      offset,
      chunk,
      itemUpdatedAt,
      done
    );
    if (!itemPlan.ok || itemPlan.nextItem === undefined) {
      return failDelta(itemPlan.reason);
    }
    state.items[itemPlan.index] = itemPlan.nextItem;
    return {
      applied: true,
      reason: 'applied',
      updatedItem: itemPlan.nextItem
    };
  }

  // target === 'plan'
  const planIndex = findLatestIndexById(state.plans, id);
  if (planIndex < 0) {
    return failDelta('plan-not-found');
  }
  const existingPlan = state.plans[planIndex];
  if (existingPlan.kind !== 'proposed_plan') {
    return failDelta('plan-invalid-kind');
  }
  if (existingPlan.status !== 'draft' && existingPlan.status !== 'active') {
    return failDelta('plan-invalid-status');
  }
  if (typeof existingPlan.markdown !== 'string') {
    return failDelta('plan-missing-markdown');
  }
  const previousMarkdown = existingPlan.markdown as string;
  if (previousMarkdown.length !== offset) {
    return failDelta('plan-offset-mismatch');
  }

  let planMirror: TurnItemDeltaPlan | undefined = undefined;
  if (delta.mirrorItemId !== undefined) {
    if (!isNonEmptyString(delta.mirrorItemId)) {
      return failDelta('invalid-mirror-item-id');
    }
    const mirrorItemId = delta.mirrorItemId as string;
    const mirrorUpdatedAt = optionalTimestamp(delta.mirrorUpdatedAt, occurredAt);
    planMirror = prepareTurnItemDelta(
      state.items,
      mirrorItemId,
      'proposed_plan',
      id,
      offset,
      chunk,
      mirrorUpdatedAt,
      false
    );
    if (!planMirror.ok || planMirror.nextItem === undefined) {
      return failDelta(planMirror.reason);
    }
  }

  const nextPlan = cloneRecord(existingPlan);
  nextPlan.markdown = previousMarkdown + chunk;

  state.plans[planIndex] = nextPlan;
  if (planMirror !== undefined && planMirror.nextItem !== undefined) {
    state.items[planMirror.index] = planMirror.nextItem;
    return {
      applied: true,
      reason: 'applied',
      updatedPlan: nextPlan,
      updatedItem: planMirror.nextItem
    };
  }
  return {
    applied: true,
    reason: 'applied',
    updatedPlan: nextPlan
  };
}

export function canCoalesceThreadTextDeltas(
  prev: Record<string, Object>,
  expectedOffset: number,
  next: Record<string, Object>
): boolean {
  if (prev.kind !== 'text-delta' || next.kind !== 'text-delta') return false;
  if (typeof prev.target !== 'string' || prev.target !== next.target) return false;
  if (!isNonEmptyString(prev.id) || prev.id !== next.id) return false;
  if (!isNonNegativeSafeInt(expectedOffset)) return false;
  if (typeof next.offset !== 'number' || next.offset !== expectedOffset) return false;
  if (typeof next.chunk !== 'string') return false;

  if (prev.target === 'plan') {
    return next.target === 'plan' && prev.mirrorItemId === next.mirrorItemId;
  }
  if (prev.done === true) return false;
  if (prev.target === 'message') {
    return next.target === 'message' && prev.mirrorItemId === next.mirrorItemId;
  }
  return prev.target === 'turn-item' && next.target === 'turn-item';
}

export function coalesceThreadTextDeltas(items: Record<string, Object>[]): Record<string, Object>[] {
  if (items.length <= 1) return items;
  let out: Record<string, Object>[] | undefined = undefined;
  for (let i = 0; i < items.length; i += 1) {
    const first = items[i];
    if (
      first.kind === 'text-delta' &&
      isNonEmptyString(first.id) &&
      isNonNegativeSafeInt(first.offset) &&
      typeof first.chunk === 'string'
    ) {
      let runEnd = i;
      let prevDelta = first;
      let expectedOffset = (first.offset as number) + (first.chunk as string).length;
      while (runEnd + 1 < items.length) {
        const candidate = items[runEnd + 1];
        if (!canCoalesceThreadTextDeltas(prevDelta, expectedOffset, candidate)) break;
        runEnd += 1;
        prevDelta = candidate;
        expectedOffset += (candidate.chunk as string).length;
      }
      if (runEnd > i) {
        let chunk = first.chunk as string;
        for (let k = i + 1; k <= runEnd; k += 1) {
          chunk += items[k].chunk as string;
        }
        const merged = cloneRecord(prevDelta);
        merged.offset = first.offset;
        merged.chunk = chunk;
        if (i === 0 && runEnd === items.length - 1) return [merged];
        if (out === undefined) out = items.slice(0, i);
        out.push(merged);
        i = runEnd;
        continue;
      }
    }
    if (out !== undefined) out.push(first);
  }
  return out !== undefined ? out : items;
}

export function applyThreadStreamItem(thread: ThreadStateLike, value: Object): void {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    thread.apply(value);
    return;
  }
  const item = value as Record<string, Object>;
  if (item.kind !== 'text-delta') {
    thread.apply(value);
    return;
  }
  const rawSeq = item.sequence;
  if (typeof rawSeq !== 'number' || !Number.isSafeInteger(rawSeq) || rawSeq < 0) {
    throw new Error('协议格式错误：无效序列号');
  }
  const seq = rawSeq as number;
  const floor = thread.cursor >= 0 ? thread.cursor : thread.resumeCursor;
  if (seq <= floor) return;
  const deletedAt = thread.details.deletedAt;
  if (deletedAt !== undefined && deletedAt !== null && deletedAt !== '') {
    thread.cursor = seq;
    thread.resumeCursor = seq;
    return;
  }
  const view: ThreadDeltaStateView = {
    messageRecords: thread.messageRecords,
    items: thread.items,
    plans: thread.plans
  };
  const result = applyThreadTextDelta(view, item);
  if (!result.applied) {
    throw new ThreadTextDeltaMismatchError(result.reason);
  }
  thread.syncVisibleAfterTextDelta(result.updatedMessageRecord, result.updatedItem);
  thread.cursor = seq;
  thread.resumeCursor = seq;
}
