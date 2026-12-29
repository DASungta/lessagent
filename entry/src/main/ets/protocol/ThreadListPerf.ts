// Pure ArkTS-strict performance helpers for workspace rebuild gating and ThreadList row keys.
// Uses `import type` only so both ArkTS strict mode (API 20) and Node strip-types share one source.

import type { ProjectIconView, ScopedProject, ScopedThread, ThreadCapabilities } from './Projects';

export interface WorkspaceEnvSignatureEntry {
  localId: string;
  shellChangeSeq: number;
  shellLiveSyncEpoch: number;
  ready: boolean;
  caps?: ThreadCapabilities;
  canTurnFromScratch?: boolean;
}

export interface WorkspaceSignatureInput {
  environments: WorkspaceEnvSignatureEntry[];
  environmentFilter: string;
  projectFilterKey: string;
  projectFilterRefs: string[];
  query: string;
  searchHitsSignature: string;
  selectedKey: string;
  sortOrder: string;
  workingShelfEnabled: boolean;
  boringSidebarEnabled?: boolean;
  nowMs: number;
  nextSnoozeExpiryMs?: number;
}

export interface ThreadRowKeyOptions {
  slim: boolean;
  selected: boolean;
  keyboardFocused: boolean;
  hasQuery: boolean;
  status: string;
  snippet: string;
  snoozed?: boolean;
  settled?: boolean;
  splitMode?: boolean;
}

export function scopedEntityKey(localId: string, id: string): string {
  return localId + ':' + id;
}

/** O(M) map builder replacing O(N*M) Array.prototype.find scans across scopedProjects. */
export function buildProjectLookupMap(projects: ScopedProject[]): Map<string, ScopedProject> {
  const map: Map<string, ScopedProject> = new Map();
  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];
    const key = project.localId + ':' + project.id;
    if (!map.has(key)) {
      map.set(key, project);
    }
  }
  return map;
}

/** O(N) scratch->project eligibility computation using an O(1) project lookup map and per-env memoization. */
export function computeTurnableThreads(
  threads: ScopedThread[],
  projectMap: Map<string, ScopedProject>,
  canTurnFromScratch: (localId: string) => boolean
): Record<string, boolean> {
  const turnable: Record<string, boolean> = {};
  const envAllowed: Map<string, boolean> = new Map();
  for (let i = 0; i < threads.length; i++) {
    const thread = threads[i];
    if (!thread.worktreePath) continue;
    const project = projectMap.get(thread.localId + ':' + thread.projectId);
    if (project === undefined || !project.isScratch) continue;
    let allowed = envAllowed.get(thread.localId);
    if (allowed === undefined) {
      allowed = canTurnFromScratch(thread.localId);
      envAllowed.set(thread.localId, allowed);
    }
    if (allowed) {
      turnable[thread.localId + ':' + thread.id] = true;
    }
  }
  return turnable;
}

/** Shallow equality check for boolean maps to prevent redundant @State object churn. */
export function equalBooleanRecord(a: Record<string, boolean>, b: Record<string, boolean>): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i];
    if (a[key] !== b[key] || !Object.prototype.hasOwnProperty.call(b, key)) {
      return false;
    }
  }
  return true;
}

function encodeCapabilities(caps: ThreadCapabilities | undefined): number {
  if (caps === undefined) return 0;
  let mask = 0;
  if (caps.settlement) mask |= 1;
  if (caps.snooze) mask |= 2;
  if (caps.pinning) mask |= 4;
  if (caps.pinReorder) mask |= 8;
  if (caps.activeReorder) mask |= 16;
  if (caps.autoSettleOptOut) mask |= 32;
  if (caps.titleRegeneration) mask |= 64;
  if (caps.threadGroups) mask |= 128;
  return mask;
}

/** Deterministic, collision-free signature for thread search hit maps. */
export function computeSearchHitsSignature(searchHits: Record<string, string>): string {
  const keys = Object.keys(searchHits);
  if (keys.length === 0) return '';
  if (keys.length > 1) keys.sort();
  let out = String(keys.length);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const value = searchHits[key] || '';
    out += '\u001f' + key.length + ':' + key + '=' + value.length + ':' + value;
  }
  return out;
}

/** Earliest future snooze wake timestamp (> nowMs), or 0 when no active snooze is pending. */
export function computeNextSnoozeBoundaryMs(threads: ScopedThread[], nowMs: number): number {
  let next = 0;
  for (let i = 0; i < threads.length; i++) {
    const snoozedUntil = threads[i].snoozedUntil;
    if (!snoozedUntil) continue;
    const wake = Date.parse(snoozedUntil);
    if (Number.isFinite(wake) && wake > nowMs && (next === 0 || wake < next)) {
      next = wake;
    }
  }
  return next;
}

function framedSegment(value: string): string {
  const safe = typeof value === 'string' ? value : '';
  return safe.length + ':' + safe;
}

/**
 * Deterministic cheap signature gating Index.ets rebuildWorkspace().
 * Stays constant across high-frequency active-chat streaming ticks that do not change shell state,
 * filters, query/hits, selection, sort, working shelf setting, minute bucket, or snooze wake boundary.
 */
export function computeWorkspaceRebuildSignature(input: WorkspaceSignatureInput): string {
  const safeNow = Number.isFinite(input.nowMs) ? input.nowMs : 0;
  const minuteBucket = Math.floor(safeNow / 60000);
  const rawSnooze = input.nextSnoozeExpiryMs;
  let snoozeBoundary = '0';
  if (rawSnooze !== undefined && Number.isFinite(rawSnooze) && rawSnooze > 0) {
    snoozeBoundary = safeNow >= rawSnooze ? 'x:' + rawSnooze : 'p:' + rawSnooze;
  }

  let envPart = String(input.environments.length);
  if (input.environments.length > 0) {
    const envs = input.environments.length > 1
      ? input.environments.slice().sort((left: WorkspaceEnvSignatureEntry, right: WorkspaceEnvSignatureEntry): number =>
          left.localId < right.localId ? -1 : left.localId > right.localId ? 1 : 0)
      : input.environments;
    for (let i = 0; i < envs.length; i++) {
      const env = envs[i];
      const capMask = encodeCapabilities(env.caps);
      const flags = (env.ready ? 1 : 0) | (env.canTurnFromScratch === true ? 2 : 0);
      envPart += '\u001e' + framedSegment(env.localId) + ',' + env.shellChangeSeq + ',' +
        env.shellLiveSyncEpoch + ',' + flags + ',' + capMask;
    }
  }

  let refsPart = String(input.projectFilterRefs.length);
  if (input.projectFilterRefs.length > 0) {
    const refs = input.projectFilterRefs.length > 1
      ? input.projectFilterRefs.slice().sort()
      : input.projectFilterRefs;
    for (let i = 0; i < refs.length; i++) {
      refsPart += '\u001e' + framedSegment(refs[i]);
    }
  }

  return envPart + '\u001f' +
    framedSegment(input.environmentFilter) + '\u001f' +
    framedSegment(input.projectFilterKey) + '\u001f' +
    refsPart + '\u001f' +
    framedSegment(input.query) + '\u001f' +
    framedSegment(input.searchHitsSignature) + '\u001f' +
    framedSegment(input.selectedKey) + '\u001f' +
    framedSegment(input.sortOrder) + '\u001f' +
    (input.workingShelfEnabled ? '1' : '0') + '\u001f' +
    (input.boringSidebarEnabled === true ? '1' : '0') + '\u001f' +
    minuteBucket + '\u001f' +
    snoozeBoundary;
}

function compactProjectIconKey(icon: ProjectIconView | undefined): string {
  if (icon === undefined) return '';
  return icon.kind + ':' + icon.name + ':' + icon.color + ':' + icon.emoji + ':' + icon.text;
}

/**
 * Lean zero-array-allocation ForEach row key helper for ThreadList.ets.
 * Preserves full reactive sensitivity across status, title, selection, keyboard focus, snippet,
 * pinned, snoozed, settled, error, split selection style, and project icon updates.
 */
export function stableThreadRowKey(thread: ScopedThread, opts: ThreadRowKeyOptions): string {
  let flags = 0;
  if (opts.slim) flags |= 1;
  if (opts.selected) flags |= 2;
  if (opts.keyboardFocused) flags |= 4;
  if (opts.hasQuery) flags |= 8;
  if (opts.snoozed === true) flags |= 16;
  if (opts.settled === true) flags |= 32;
  if (opts.splitMode === true && opts.selected) flags |= 64;

  return (thread.localId || '') + '\u001f' +
    (thread.id || '') + '\u001f' +
    flags + '\u001f' +
    (opts.status || '') + '\u001f' +
    (thread.settledOverride || '') + '\u001f' +
    (thread.lastVisitedAt || '') + '\u001f' +
    (thread.latestRunCompletedAt || '') + '\u001f' +
    (thread.snoozedUntil || '') + '\u001f' +
    (thread.pinnedAt || '') + '\u001f' +
    (thread.label || '') + '\u001f' +
    (thread.projectId || '') + '\u001f' +
    (thread.projectLabel || '') + '\u001f' +
    (thread.environmentLabel || '') + '\u001f' +
    (thread.providerInstanceId || '') + '\u001f' +
    (thread.model || '') + '\u001f' +
    compactProjectIconKey(thread.projectIcon) + '\u001f' +
    (thread.projectWorkspaceRoot || '') + '\u001f' +
    (thread.projectFaviconPath || '') + '\u001f' +
    (thread.lastError || '') + '\u001f' +
    (opts.snippet || '');
}
