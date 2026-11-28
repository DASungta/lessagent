export const HEARTBEAT_INTERVAL_MS: number = 10000;
export const HEARTBEAT_TIMEOUT_MS: number = 15000;
export const HEARTBEAT_PING_SUPPRESS_MS: number = 5000;
export const HEARTBEAT_FREEZE_GAP_MS: number = 20000;
export const HEARTBEAT_RESUME_GRACE_MS: number = 5000;

export type HeartbeatAction = 'noop' | 'ping' | 'timeout';

export interface HeartbeatState {
  lastInboundAt: number;
  lastTickAt: number;
  awaitingPong: boolean;
  freezeGraceUsed: boolean;
}

export interface HeartbeatStep {
  action: HeartbeatAction;
  state: HeartbeatState;
  freezeRecovered: boolean;
}

export function createHeartbeatState(nowMs: number): HeartbeatState {
  return {
    lastInboundAt: nowMs,
    lastTickAt: nowMs,
    awaitingPong: false,
    freezeGraceUsed: false
  };
}

export function recordHeartbeatInbound(state: HeartbeatState, nowMs: number): HeartbeatState {
  return {
    lastInboundAt: nowMs,
    lastTickAt: state.lastTickAt,
    awaitingPong: false,
    freezeGraceUsed: false
  };
}

export function stepHeartbeat(state: HeartbeatState, nowMs: number): HeartbeatStep {
  if (nowMs - state.lastTickAt > HEARTBEAT_FREEZE_GAP_MS && !state.freezeGraceUsed) {
    const minInbound = nowMs - (HEARTBEAT_TIMEOUT_MS - HEARTBEAT_RESUME_GRACE_MS);
    const clampedInbound = Math.max(state.lastInboundAt, minInbound);
    return {
      action: 'ping',
      freezeRecovered: true,
      state: {
        lastInboundAt: clampedInbound,
        lastTickAt: nowMs,
        awaitingPong: true,
        freezeGraceUsed: true
      }
    };
  }
  if (nowMs - state.lastInboundAt > HEARTBEAT_TIMEOUT_MS && state.awaitingPong) {
    return {
      action: 'timeout',
      freezeRecovered: false,
      state: {
        lastInboundAt: state.lastInboundAt,
        lastTickAt: nowMs,
        awaitingPong: true,
        freezeGraceUsed: state.freezeGraceUsed
      }
    };
  }
  if (nowMs - state.lastInboundAt < HEARTBEAT_PING_SUPPRESS_MS) {
    return {
      action: 'noop',
      freezeRecovered: false,
      state: {
        lastInboundAt: state.lastInboundAt,
        lastTickAt: nowMs,
        awaitingPong: state.awaitingPong,
        freezeGraceUsed: state.freezeGraceUsed
      }
    };
  }
  return {
    action: 'ping',
    freezeRecovered: false,
    state: {
      lastInboundAt: state.lastInboundAt,
      lastTickAt: nowMs,
      awaitingPong: true,
      freezeGraceUsed: state.freezeGraceUsed
    }
  };
}

export const LONG_BACKGROUND_AFTER_MS: number = 10000;
export const UNFREEZE_BACKGROUND_THRESHOLD_MS: number = 2500;
export const UNFREEZE_SETTLE_DELAY_MS: number = 150;
export const MAX_CONCURRENT_WAKEUPS: number = 2;
export const RETRY_BACKOFF_MAX_MS: number = 120000;

export type ForegroundWakeMode = 'skip' | 'probe' | 'long';

export function classifyForegroundWakeup(backgroundedAtMs: number, nowMs: number): ForegroundWakeMode {
  if (!Number.isFinite(backgroundedAtMs) || backgroundedAtMs <= 0) {
    return 'skip';
  }
  const durationMs = Math.max(0, nowMs - backgroundedAtMs);
  return durationMs >= LONG_BACKGROUND_AFTER_MS ? 'long' : 'probe';
}

export function foregroundSettleDelayMs(backgroundDurationMs: number): number {
  if (!Number.isFinite(backgroundDurationMs)) return 0;
  return backgroundDurationMs >= UNFREEZE_BACKGROUND_THRESHOLD_MS ? UNFREEZE_SETTLE_DELAY_MS : 0;
}

export interface WakeCandidate {
  localId: string;
  enabled: boolean;
  deleting?: boolean;
  visible: boolean;
}

export function planEnvironmentWakeups(entries: WakeCandidate[], selectedLocalId: string): string[] {
  const selected: string[] = [];
  const rest: string[] = [];
  const seen: Set<string> = new Set();
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    if (!entry.localId || !entry.enabled || entry.deleting === true || !entry.visible) continue;
    if (seen.has(entry.localId)) continue;
    seen.add(entry.localId);
    if (selectedLocalId && entry.localId === selectedLocalId) {
      selected.push(entry.localId);
    } else {
      rest.push(entry.localId);
    }
  }
  return selected.concat(rest);
}

export async function runBoundedWakeups(
  ids: string[],
  concurrency: number,
  runOne: (id: string) => Promise<void>,
  activeFirst: boolean = true
): Promise<void> {
  const queue: string[] = [];
  const seen: Set<string> = new Set();
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    queue.push(id);
  }
  if (queue.length === 0) return;
  const limit = Math.max(1, Number.isFinite(concurrency) ? Math.floor(concurrency) : 1);
  let cursor = 0;
  if (activeFirst) {
    const first = queue[0];
    cursor = 1;
    try {
      await runOne(first);
    } catch (_) {}
  }
  const remaining = queue.length - cursor;
  if (remaining <= 0) return;
  const workerCount = Math.min(limit, remaining);
  const workers: Promise<void>[] = [];
  const worker = async (): Promise<void> => {
    while (cursor < queue.length) {
      const index = cursor;
      cursor += 1;
      try {
        await runOne(queue[index]);
      } catch (_) {}
    }
  };
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(worker());
  }
  await Promise.all(workers);
}

export const CLOUD_REFRESH_MIN_INTERVAL_MS: number = 60000;
export const CLOUD_RENEWAL_LEAD_MS: number = 30000;
export const CLOUD_RENEWAL_MIN_DELAY_MS: number = 5000;
export const CLOUD_RENEWAL_UNKNOWN_EXPIRY_MS: number = 30000;
export const CLOUD_RENEWAL_FAILURE_BASE_MS: number = 30000;
export const CLOUD_RENEWAL_FAILURE_MAX_MS: number = 300000;

export function shouldRefreshCloudOnForeground(
  lastRefreshAtMs: number,
  backgroundDurationMs: number,
  hasEnvironments: boolean,
  nowMs: number
): boolean {
  if (!Number.isFinite(lastRefreshAtMs) || lastRefreshAtMs <= 0) return true;
  const sinceRefresh = Math.max(0, nowMs - lastRefreshAtMs);
  if (sinceRefresh >= CLOUD_REFRESH_MIN_INTERVAL_MS) return true;
  if (!hasEnvironments && Number.isFinite(backgroundDurationMs) && backgroundDurationMs >= LONG_BACKGROUND_AFTER_MS) {
    return true;
  }
  return false;
}

export function cloudRenewalDelayMs(
  expiresAtMs: number,
  nowMs: number,
  failureCount: number,
  inBackground: boolean
): number {
  if (inBackground) return 0;
  if (Number.isFinite(failureCount) && failureCount > 0) {
    const exp = Math.min(Math.max(0, Math.floor(failureCount) - 1), 10);
    return Math.min(CLOUD_RENEWAL_FAILURE_BASE_MS * Math.pow(2, exp), CLOUD_RENEWAL_FAILURE_MAX_MS);
  }
  if (Number.isFinite(expiresAtMs) && expiresAtMs > 0) {
    return Math.max(CLOUD_RENEWAL_MIN_DELAY_MS, expiresAtMs - nowMs - CLOUD_RENEWAL_LEAD_MS);
  }
  return CLOUD_RENEWAL_UNKNOWN_EXPIRY_MS;
}

export function shouldRenewCachedToken(
  expiresAtMs: number,
  nowMs: number,
  leadMs: number = CLOUD_RENEWAL_LEAD_MS + 5000
): boolean {
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return true;
  const safeLead = Number.isFinite(leadMs) ? Math.max(0, leadMs) : CLOUD_RENEWAL_LEAD_MS + 5000;
  return expiresAtMs - nowMs <= safeLead;
}

export function shouldHoldForegroundStream(foreground: boolean, mounted: boolean, ready: boolean): boolean {
  return foreground && mounted && ready;
}
