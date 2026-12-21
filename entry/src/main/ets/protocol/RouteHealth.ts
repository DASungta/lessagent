// Pure ArkTS-strict route health, exponential backoff, reconnect ordering, and probe debounce tracker.
// Self-contained (zero relative imports) so both ArkTS strict mode (API 20) and Node strip-types share one source.

export const ROUTE_FAILURE_BASE_BACKOFF_MS: number = 2000;
export const ROUTE_FAILURE_MAX_BACKOFF_MS: number = 60000;
export const PROBE_DEBOUNCE_MS: number = 3000;

const MAX_PERSISTED_ENVIRONMENTS: number = 128;
const MAX_PERSISTED_ROUTES_PER_ENV: number = 64;
const MAX_CONSECUTIVE_FAILURES: number = 1000;
const MAX_ERROR_LENGTH: number = 512;

export interface RouteBaseLike {
  base: string;
}

export interface RouteHealthRecord {
  base: string;
  consecutiveFailures: number;
  nextRetryAt: number;
  lastSuccessAt: number;
  lastFailureAt: number;
  lastError: string;
}

export interface RouteHealthSnapshot {
  version: number;
  environments: Record<string, RouteHealthRecord[]>;
}

interface RankedRoute<T extends RouteBaseLike> {
  route: T;
  index: number;
  record: RouteHealthRecord | undefined;
}

function validNow(nowMs?: number): number {
  return nowMs !== undefined && Number.isFinite(nowMs) ? nowMs : Date.now();
}

function normalizeLocalId(localId: string): string {
  return localId.trim();
}

function normalizeBase(base: string): string {
  return base.trim().replace(/\/+$/, '');
}

function sanitizeError(error: string): string {
  const cleaned = error.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return cleaned.length > MAX_ERROR_LENGTH ? cleaned.slice(0, MAX_ERROR_LENGTH) : cleaned;
}

function cloneRecord(record: RouteHealthRecord): RouteHealthRecord {
  return {
    base: record.base,
    consecutiveFailures: record.consecutiveFailures,
    nextRetryAt: record.nextRetryAt,
    lastSuccessAt: record.lastSuccessAt,
    lastFailureAt: record.lastFailureAt,
    lastError: record.lastError
  };
}

function isHealthyRecord(record: RouteHealthRecord | undefined): boolean {
  return record !== undefined && record.consecutiveFailures === 0 && record.lastSuccessAt > 0;
}

function isBackedOffRecord(record: RouteHealthRecord | undefined, nowMs: number): boolean {
  return record !== undefined && record.consecutiveFailures > 0 && record.nextRetryAt > nowMs;
}

function findBestHealthyIndex<T extends RouteBaseLike>(items: RankedRoute<T>[]): number {
  let bestPos = -1;
  let bestSuccessAt = 0;
  for (let i = 0; i < items.length; i++) {
    const rec = items[i].record;
    if (isHealthyRecord(rec) && rec !== undefined && rec.lastSuccessAt > bestSuccessAt) {
      bestSuccessAt = rec.lastSuccessAt;
      bestPos = i;
    }
  }
  return bestPos;
}

function promoteHealthyFirst<T extends RouteBaseLike>(items: RankedRoute<T>[]): T[] {
  const result: T[] = [];
  const bestPos = findBestHealthyIndex(items);
  if (bestPos >= 0) {
    result.push(items[bestPos].route);
  }
  for (let i = 0; i < items.length; i++) {
    if (i !== bestPos) {
      result.push(items[i].route);
    }
  }
  return result;
}

function sortByEarliestRetry<T extends RouteBaseLike>(items: RankedRoute<T>[]): RankedRoute<T>[] {
  return items.slice().sort((left: RankedRoute<T>, right: RankedRoute<T>): number => {
    const leftRetry = left.record !== undefined ? left.record.nextRetryAt : 0;
    const rightRetry = right.record !== undefined ? right.record.nextRetryAt : 0;
    if (leftRetry !== rightRetry) return leftRetry - rightRetry;
    return left.index - right.index;
  });
}

function nonNegativeFinite(value: Object | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return value as number;
}

export class RouteHealthTracker {
  static readonly ROUTE_FAILURE_BASE_BACKOFF_MS: number = ROUTE_FAILURE_BASE_BACKOFF_MS;
  static readonly ROUTE_FAILURE_MAX_BACKOFF_MS: number = ROUTE_FAILURE_MAX_BACKOFF_MS;
  static readonly PROBE_DEBOUNCE_MS: number = PROBE_DEBOUNCE_MS;

  private records: Map<string, Map<string, RouteHealthRecord>> = new Map();
  private recentProbes: Map<string, Map<string, number>> = new Map();

  private envRecords(localId: string, create: boolean): Map<string, RouteHealthRecord> | undefined {
    let envMap = this.records.get(localId);
    if (envMap === undefined && create) {
      envMap = new Map();
      this.records.set(localId, envMap);
    }
    return envMap;
  }

  private envProbes(localId: string, create: boolean): Map<string, number> | undefined {
    let probeMap = this.recentProbes.get(localId);
    if (probeMap === undefined && create) {
      probeMap = new Map();
      this.recentProbes.set(localId, probeMap);
    }
    return probeMap;
  }

  getRecord(localId: string, base: string): RouteHealthRecord | undefined {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return undefined;
    const envMap = this.records.get(envId);
    if (envMap === undefined) return undefined;
    const existing = envMap.get(normBase);
    return existing !== undefined ? cloneRecord(existing) : undefined;
  }

  isBackedOff(localId: string, base: string, nowMs?: number): boolean {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return false;
    const envMap = this.records.get(envId);
    if (envMap === undefined) return false;
    return isBackedOffRecord(envMap.get(normBase), validNow(nowMs));
  }

  recordSuccess(localId: string, base: string, nowMs?: number): void {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return;
    const ts = validNow(nowMs);
    const envMap = this.envRecords(envId, true) as Map<string, RouteHealthRecord>;
    const existing = envMap.get(normBase);
    const updated: RouteHealthRecord = {
      base: normBase,
      consecutiveFailures: 0,
      nextRetryAt: 0,
      lastSuccessAt: ts,
      lastFailureAt: existing !== undefined ? existing.lastFailureAt : 0,
      lastError: ''
    };
    envMap.set(normBase, updated);
  }

  recordFailure(localId: string, base: string, error: string, nowMs?: number): number {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return 0;
    const ts = validNow(nowMs);
    const envMap = this.envRecords(envId, true) as Map<string, RouteHealthRecord>;
    const existing = envMap.get(normBase);
    const failures = Math.min(MAX_CONSECUTIVE_FAILURES, (existing !== undefined ? existing.consecutiveFailures : 0) + 1);
    const exponent = Math.min(30, Math.max(0, failures - 1));
    const delay = Math.min(ROUTE_FAILURE_MAX_BACKOFF_MS, ROUTE_FAILURE_BASE_BACKOFF_MS * Math.pow(2, exponent));
    const updated: RouteHealthRecord = {
      base: normBase,
      consecutiveFailures: failures,
      nextRetryAt: ts + delay,
      lastSuccessAt: existing !== undefined ? existing.lastSuccessAt : 0,
      lastFailureAt: ts,
      lastError: sanitizeError(error)
    };
    envMap.set(normBase, updated);
    const probeMap = this.recentProbes.get(envId);
    if (probeMap !== undefined) {
      probeMap.delete(normBase);
      if (probeMap.size === 0) this.recentProbes.delete(envId);
    }
    return delay;
  }

  clearForEnvironment(localId: string): void {
    const envId = normalizeLocalId(localId);
    if (!envId) return;
    this.records.delete(envId);
    this.recentProbes.delete(envId);
  }

  clearRoute(localId: string, base: string): void {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return;
    const envMap = this.records.get(envId);
    if (envMap !== undefined) {
      envMap.delete(normBase);
      if (envMap.size === 0) this.records.delete(envId);
    }
    const probeMap = this.recentProbes.get(envId);
    if (probeMap !== undefined) {
      probeMap.delete(normBase);
      if (probeMap.size === 0) this.recentProbes.delete(envId);
    }
  }

  pruneEnvironments(activeLocalIds: string[]): void {
    const keep: Set<string> = new Set();
    for (let i = 0; i < activeLocalIds.length; i++) {
      const envId = normalizeLocalId(activeLocalIds[i]);
      if (envId) keep.add(envId);
    }
    for (const envId of Array.from(this.records.keys())) {
      if (!keep.has(envId)) this.records.delete(envId);
    }
    for (const envId of Array.from(this.recentProbes.keys())) {
      if (!keep.has(envId)) this.recentProbes.delete(envId);
    }
  }

  orderRoutesForReconnect<T extends RouteBaseLike>(
    localId: string,
    routes: T[],
    nowMs?: number,
    manualRetry: boolean = false
  ): T[] {
    if (routes.length <= 1) return routes.slice();
    const envId = normalizeLocalId(localId);
    const envMap = envId ? this.records.get(envId) : undefined;
    if (envMap === undefined || envMap.size === 0) return routes.slice();

    const ts = validNow(nowMs);
    const ranked: RankedRoute<T>[] = [];
    for (let i = 0; i < routes.length; i++) {
      const route = routes[i];
      const normBase = normalizeBase(route.base);
      ranked.push({
        route,
        index: i,
        record: normBase ? envMap.get(normBase) : undefined
      });
    }

    if (manualRetry) {
      // Keep preferred/healthy route first without skipping or demoting backed-off routes.
      return promoteHealthyFirst(ranked);
    }

    const eligible: RankedRoute<T>[] = [];
    const backedOff: RankedRoute<T>[] = [];
    for (let i = 0; i < ranked.length; i++) {
      const item = ranked[i];
      if (isBackedOffRecord(item.record, ts)) {
        backedOff.push(item);
      } else {
        eligible.push(item);
      }
    }

    if (eligible.length === 0) {
      // Never permanently deadlock when every route is backed off: order by earliest nextRetryAt.
      const orderedBackedOff = sortByEarliestRetry(backedOff);
      const fallback: T[] = [];
      for (let i = 0; i < orderedBackedOff.length; i++) {
        fallback.push(orderedBackedOff[i].route);
      }
      return fallback;
    }

    const ordered = promoteHealthyFirst(eligible);
    if (backedOff.length > 0) {
      const orderedBackedOff = sortByEarliestRetry(backedOff);
      for (let i = 0; i < orderedBackedOff.length; i++) {
        ordered.push(orderedBackedOff[i].route);
      }
    }
    return ordered;
  }

  shouldSkipRecentProbe(localId: string, base: string, nowMs?: number, manualRetry: boolean = false): boolean {
    if (manualRetry) return false;
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return false;
    const probeMap = this.recentProbes.get(envId);
    if (probeMap === undefined) return false;
    const lastProbeAt = probeMap.get(normBase);
    if (lastProbeAt === undefined) return false;
    const elapsed = validNow(nowMs) - lastProbeAt;
    return elapsed >= 0 && elapsed < PROBE_DEBOUNCE_MS;
  }

  recordProbeSuccess(localId: string, base: string, nowMs?: number): void {
    const envId = normalizeLocalId(localId);
    const normBase = normalizeBase(base);
    if (!envId || !normBase) return;
    const probeMap = this.envProbes(envId, true) as Map<string, number>;
    probeMap.set(normBase, validNow(nowMs));
  }

  exportState(): RouteHealthSnapshot {
    const environments: Record<string, RouteHealthRecord[]> = {};
    this.records.forEach((envMap: Map<string, RouteHealthRecord>, envId: string) => {
      if (envMap.size === 0) return;
      const list: RouteHealthRecord[] = [];
      envMap.forEach((rec: RouteHealthRecord) => {
        list.push(cloneRecord(rec));
      });
      if (list.length > 0) {
        environments[envId] = list;
      }
    });
    return {
      version: 1,
      environments
    };
  }

  hydrateState(raw: Object | undefined | null, nowMs?: number): void {
    if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return;
    }
    const root = raw as Record<string, Object>;
    if (root.version !== undefined && root.version !== 1) {
      return;
    }
    const rawEnvs = root.environments;
    if (rawEnvs === undefined || rawEnvs === null || typeof rawEnvs !== 'object' || Array.isArray(rawEnvs)) {
      return;
    }

    const ts = validNow(nowMs);
    const maxNextRetryAt = ts + ROUTE_FAILURE_MAX_BACKOFF_MS;
    const envsObj = rawEnvs as Record<string, Object>;
    const envKeys = Object.keys(envsObj);
    const nextRecords: Map<string, Map<string, RouteHealthRecord>> = new Map();

    const envLimit = Math.min(envKeys.length, MAX_PERSISTED_ENVIRONMENTS);
    for (let i = 0; i < envLimit; i++) {
      const envId = normalizeLocalId(envKeys[i]);
      if (!envId || envId.length > 128) continue;
      const rawList = envsObj[envKeys[i]];
      if (!Array.isArray(rawList)) continue;
      const items = rawList as Object[];
      const envMap: Map<string, RouteHealthRecord> = new Map();
      const routeLimit = Math.min(items.length, MAX_PERSISTED_ROUTES_PER_ENV);
      for (let j = 0; j < routeLimit; j++) {
        const entry = items[j];
        if (entry === undefined || entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
          continue;
        }
        const row = entry as Record<string, Object>;
        if (typeof row.base !== 'string') continue;
        const normBase = normalizeBase(row.base);
        if (!normBase || normBase.length > 2048) continue;

        const rawFailures = typeof row.consecutiveFailures === 'number' && Number.isFinite(row.consecutiveFailures)
          ? Math.floor(row.consecutiveFailures as number)
          : 0;
        const consecutiveFailures = Math.min(MAX_CONSECUTIVE_FAILURES, Math.max(0, rawFailures));

        const rawNextRetryAt = nonNegativeFinite(row.nextRetryAt);
        const nextRetryAt = consecutiveFailures === 0
          ? 0
          : Math.min(rawNextRetryAt, maxNextRetryAt);

        const lastSuccessAt = Math.min(nonNegativeFinite(row.lastSuccessAt), ts);
        const lastFailureAt = Math.min(nonNegativeFinite(row.lastFailureAt), ts);
        const lastError = typeof row.lastError === 'string' ? sanitizeError(row.lastError) : '';

        envMap.set(normBase, {
          base: normBase,
          consecutiveFailures,
          nextRetryAt,
          lastSuccessAt,
          lastFailureAt,
          lastError
        });
      }
      if (envMap.size > 0) {
        nextRecords.set(envId, envMap);
      }
    }

    this.records = nextRecords;
    this.recentProbes.clear();
  }
}
