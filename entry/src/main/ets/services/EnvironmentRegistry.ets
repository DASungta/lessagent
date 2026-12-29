import { util, url } from '@kit.ArkTS';
import { directHostKind } from '../protocol/Hosts';
import { T3Client, CloudTransport, ConnectOutcome, RouteProbeResult } from './T3Client';
import { pruneIssueSavedViewsForRemovedEnvironment } from './WorkspacePrefs';
import { SessionStore } from '../storage/SessionStore';
import { EnvironmentStore, ProtectedEnvironmentAssets } from '../storage/EnvironmentStore';
import { ShellCacheStore, ShellCacheStorage } from '../storage/ShellCacheStore';
import { EnvironmentDirectory, EnvironmentEntry, EnvironmentAssets, RecoveryReference, DirectRoute, ValueStore, canRemoveRoute, environmentRoutes, environmentDirectory, isConnectPairedRoute, migrateLegacy, routeMatchesConnectAccount, savedSession, pullRequestRoutingAllowed } from '../protocol/Environment';
import { CachedShellEntry, RecoveryState, RecoveryStorage, SessionStorage, recoveryState, SavedSession } from '../protocol/Core';
import { pairingTarget } from '../protocol/Pairing';
import { NotificationEnvironmentCandidate, NotificationTarget, NOTIFICATION_TARGET_TTL_MS, resolveNotificationEnvironment } from '../protocol/LocalNotifications';
import { classifyForegroundWakeup, foregroundSettleDelayMs, MAX_CONCURRENT_WAKEUPS, planEnvironmentWakeups, runBoundedWakeups, WakeCandidate } from '../protocol/PowerPolicy';
import { RouteHealthTracker } from '../protocol/RouteHealth';
import { supportsDirectPairing } from '../protocol/ThreadHandoff';

const ROUTE_PROBE_TIMEOUT_MS = 2500;
const ROUTE_HEAD_START_MS = 500;
const SHELL_CACHE_SAVE_DEBOUNCE_MS = 400;

class ScopedSession implements SessionStorage {
  private registry: EnvironmentRegistry;
  private localId: string;
  constructor(registry: EnvironmentRegistry, localId: string) { this.registry = registry; this.localId = localId; }
  async load(base?: string): Promise<SavedSession | undefined> {
    const entry = this.registry.entry(this.localId);
    const route = environmentRoutes(entry).find((route: DirectRoute) => route.base === (base || entry.base));
    if (!route) throw new Error('连接路径已移除');
    const value = await this.registry.assets.session(route.credentialRef).load();
    if (value && (value.base !== route.base || value.environmentId !== entry.environmentId)) throw new Error('路径凭据身份不一致');
    return value;
  }
  async save(value: SavedSession): Promise<void> {
    const entry = this.registry.entry(this.localId);
    const route = environmentRoutes(entry).find((route: DirectRoute) => route.base === value.base);
    if (!route || value.environmentId !== entry.environmentId) throw new Error('路径凭据身份不一致');
    const routeRef = route.credentialRef;
    await this.registry.withSessionLock(routeRef, async (): Promise<void> => {
      const liveEntry = this.registry.entry(this.localId);
      const liveRoute = environmentRoutes(liveEntry).find((r: DirectRoute) => r.base === value.base);
      if (!liveRoute || liveRoute.credentialRef !== routeRef || value.environmentId !== liveEntry.environmentId) {
        throw new Error('路径凭据已轮换或移除，已放弃过期写入');
      }
      await this.registry.assets.session(routeRef).save(value);
    });
  }
  async clear(): Promise<void> { throw new Error('请通过环境管理移除连接'); }
}

class LockedProbeSession implements SessionStorage {
  private registry: EnvironmentRegistry;
  private alias: string;
  private active: boolean = true;
  constructor(registry: EnvironmentRegistry, alias: string) {
    this.registry = registry;
    this.alias = alias;
  }
  seal(): void { this.active = false; }
  async load(): Promise<SavedSession | undefined> {
    return this.registry.withSessionLock(this.alias, async (): Promise<SavedSession | undefined> => {
      if (!this.active) return undefined;
      return this.registry.assets.session(this.alias).load();
    });
  }
  async save(value: SavedSession): Promise<void> {
    await this.registry.withSessionLock(this.alias, async (): Promise<void> => {
      if (!this.active) throw new Error('探测会话已结束，已放弃过期写入');
      await this.registry.assets.session(this.alias).save(value);
    });
  }
  async clear(): Promise<void> {
    await this.registry.withSessionLock(this.alias, async (): Promise<void> => {
      await this.registry.assets.session(this.alias).clear();
    });
  }
}

class ScopedRecovery implements RecoveryStorage {
  private registry: EnvironmentRegistry;
  private localId: string;
  constructor(registry: EnvironmentRegistry, localId: string) { this.registry = registry; this.localId = localId; }
  async load(): Promise<RecoveryState | undefined> {
    const entry = this.registry.entry(this.localId);
    const ref = entry.recovery[0];
    return ref ? this.registry.assets.recovery(ref.alias).load() : undefined;
  }
  async save(value: RecoveryState): Promise<void> { await this.registry.saveRecovery(this.localId, value); }
  async clear(): Promise<void> { throw new Error('恢复记录仅能随已核对的环境移除'); }
}

class ProbeHandle {
  route: DirectRoute;
  done: boolean = false;
  result: RouteProbeResult | undefined = undefined;
  promise: Promise<RouteProbeResult>;
  constructor(route: DirectRoute, promise: Promise<RouteProbeResult>) {
    this.route = route;
    this.promise = promise.then((value: RouteProbeResult): RouteProbeResult => {
      this.done = true;
      this.result = value;
      return value;
    });
  }
}

interface WakeInFlightEntry {
  epoch: number;
  kind: 'resume' | 'network';
  generation: number;
  promise: Promise<void>;
}

interface ManualRouteReplacement {
  credentialRef: string;
  store: ValueStore<SavedSession>;
  saved: SavedSession;
}

export class EnvironmentRegistry {
  directory: EnvironmentDirectory = { schemaVersion: 2, generation: 0, selectedLocalId: '', entries: [] };
  clients: Map<string, T3Client> = new Map();
  onEnvironmentShellUpdated: ((localId: string, generation: number) => void) | undefined = undefined;
  onEnvironmentRemoved: ((environmentId: string) => void) | undefined = undefined;
  assets: EnvironmentAssets;
  cloudAccountId: string = '';
  private cloudSessionGeneration: number = 0;
  private cloudFactory: ((entry: EnvironmentEntry) => CloudTransport) | undefined = undefined;
  private legacySession: SessionStorage;
  private legacyRecovery: RecoveryStorage;
  onUpdate: () => void = () => {};
  initialized: boolean = false;
  private initializing: Promise<void> | undefined = undefined;
  private store: EnvironmentStore;
  private shellCache: ShellCacheStorage;
  private cachedShells: Record<string, CachedShellEntry> = {};
  private cacheSaveTimer: number = 0;
  private cacheDirty: boolean = false;
  private backgroundedAt: number = 0;
  private suspendEpoch: number = 0;
  private wakeGeneration: number = 0;
  private settlePending: boolean = false;
  private wakeInFlight: Map<string, WakeInFlightEntry> = new Map();
  private priorityTarget: NotificationTarget | undefined = undefined;
  private priorityTargetAt: number = 0;
  private routeHealth: RouteHealthTracker = new RouteHealthTracker();
  private filesDir: string;
  private writes: Promise<void> = Promise.resolve();
  private sessionOps: Map<string, Promise<void>> = new Map();
  withSessionLock<T>(alias: string, action: () => Promise<T>): Promise<T> {
    const prev = this.sessionOps.get(alias) || Promise.resolve();
    const run = prev.then(action, action);
    const tail = run.then((): void => {}, (): void => {});
    this.sessionOps.set(alias, tail);
    void tail.finally(() => {
      if (this.sessionOps.get(alias) === tail) {
        this.sessionOps.delete(alias);
      }
    });
    return run;
  }
  constructor(filesDir: string, assets: EnvironmentAssets = new ProtectedEnvironmentAssets(),
    legacySession: SessionStorage = new SessionStore(),
    legacyRecovery: RecoveryStorage = new SessionStore<RecoveryState>('t3-harmony-recovery-v1'),
    shellCache: ShellCacheStorage = new ShellCacheStore(filesDir)) {
    this.filesDir = filesDir;
    this.store = new EnvironmentStore(filesDir); this.assets = assets;
    this.legacySession = legacySession; this.legacyRecovery = legacyRecovery;
    this.shellCache = shellCache;
  }
  private write(action: () => Promise<void>): Promise<void> {
    const result = this.writes.then(action);
    this.writes = result.catch(() => {});
    return result;
  }
  private notify(): void {
    // UI failures must never turn a committed directory into a credential rollback.
    try { this.onUpdate(); } catch (_) {}
  }
  private copy(): EnvironmentDirectory { return environmentDirectory(JSON.parse(JSON.stringify(this.directory)) as Object); }
  private async commit(next: EnvironmentDirectory): Promise<void> {
    next.generation = this.directory.generation + 1;
    await this.store.save(next);
    this.directory = next;
    this.notify();
  }
  entry(localId: string): EnvironmentEntry {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry || entry.deleting || entry.pendingBase || entry.credentialCleared === true) throw new Error('环境不存在或正在移除');
    return entry;
  }
  async initialize(): Promise<void> {
    await this.runInitialize(false);
  }
  async reload(): Promise<void> {
    this.suspendEpoch += 1;
    this.wakeGeneration += 1;
    this.clients.forEach((client: T3Client) => client.disconnect('正在重新读取环境目录'));
    this.clients.clear();
    this.wakeInFlight.clear();
    this.initialized = false;
    await this.runInitialize(true);
  }
  private async runInitialize(force: boolean): Promise<void> {
    if (this.initialized && !force) return;
    if (this.initializing) return this.initializing;
    this.initializing = this.initializeOnce();
    try { await this.initializing; }
    finally { this.initializing = undefined; }
  }
  private async initializeOnce(): Promise<void> {
    this.directory = await migrateLegacy(this.store, this.assets, this.legacySession, this.legacyRecovery);
    try { this.cachedShells = await this.shellCache.loadAll(); }
    catch (_) { this.cachedShells = {}; }
    for (const entry of this.directory.entries.slice()) {
      if (entry.deleting) await this.finishRemoval(entry.localId);
      else {
        if (entry.pendingBase) await this.finishEdit(entry.localId);
        if (entry.credentialCleared === true) {
          try { await this.clearIsolatedCredentialsLocked(entry.localId); } catch (_) {}
          continue;
        }
        if (entry.retiredCredentialRefs?.length) await this.finishRetiredCredentials(entry.localId);
        const current = this.entry(entry.localId);
        const client = this.bind(current);
        this.hydrateClientShellCache(current, client);
      }
    }
    this.initialized = true;
  }
  private hydrateClientShellCache(entry: EnvironmentEntry, client: T3Client): void {
    if (!entry.enabled || entry.deleting || entry.pendingBase || !this.entryVisible(entry)) return;
    const cached = this.cachedShells[entry.localId];
    if (cached && cached.environmentId === entry.environmentId) {
      client.hydrateShellCache(cached);
    }
  }
  private scheduleShellCacheSave(): void {
    this.cacheDirty = true;
    if (this.cacheSaveTimer) return;
    this.cacheSaveTimer = setTimeout(() => {
      this.cacheSaveTimer = 0;
      void this.flushShellCache();
    }, SHELL_CACHE_SAVE_DEBOUNCE_MS);
  }
  async flushShellCache(): Promise<void> {
    clearTimeout(this.cacheSaveTimer);
    this.cacheSaveTimer = 0;
    this.cacheDirty = false;
    const next: Record<string, CachedShellEntry> = {};
    for (const entry of this.directory.entries) {
      if (!entry.enabled || entry.deleting || entry.pendingBase || !this.entryVisible(entry)) continue;
      const client = this.clients.get(entry.localId);
      const live = client?.exportShellCache();
      if (live && live.environmentId === entry.environmentId) {
        next[entry.localId] = live;
      } else {
        const prior = this.cachedShells[entry.localId];
        if (prior && prior.environmentId === entry.environmentId) next[entry.localId] = prior;
      }
    }
    this.cachedShells = next;
    try { await this.shellCache.saveAll(next); } catch (_) {}
  }
  invalidateCloudPairing(): void {
    this.cloudSessionGeneration += 1;
  }
  entryVisible(entry: EnvironmentEntry): boolean {
    if (entry.credentialCleared === true) return false;
    if (entry.kind === 'cloud') {
      return !!this.cloudAccountId && entry.cloudAccountId === this.cloudAccountId;
    }
    const routes = environmentRoutes(entry);
    if (routes.length > 0 && routes.every((route: DirectRoute) => isConnectPairedRoute(route))) {
      return !!this.cloudAccountId &&
        routes.some((route: DirectRoute) => !route.pairedAccountId || route.pairedAccountId === this.cloudAccountId);
    }
    return true;
  }
  findEnvironment(environmentId: string): EnvironmentEntry | undefined {
    return this.directory.entries.find((entry: EnvironmentEntry) =>
      entry.environmentId === environmentId && !entry.deleting && entry.credentialCleared !== true);
  }
  findEnvironmentOfKind(environmentId: string, kind: string): EnvironmentEntry | undefined {
    return this.directory.entries.find((entry: EnvironmentEntry) =>
      entry.environmentId === environmentId && entry.kind === kind && !entry.deleting && entry.credentialCleared !== true);
  }
  private async hasUnresolvedRecoveryLocked(entry: EnvironmentEntry): Promise<boolean> {
    for (const ref of entry.recovery) {
      const state = await this.assets.recovery(ref.alias).load();
      if (!state || recoveryState(state, entry.recoveryBase || entry.base, entry.environmentId).pendingId) {
        return true;
      }
    }
    return false;
  }
  private async clearIsolatedCredentialsLocked(localId: string): Promise<void> {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry || entry.deleting || entry.credentialCleared !== true) return;
    for (const route of environmentRoutes(entry)) {
      try {
        await this.withSessionLock(route.credentialRef, async (): Promise<void> => {
          await this.assets.session(route.credentialRef).clear();
        });
      } catch (_) {}
    }
    const existingRetired = entry.retiredCredentialRefs || [];
    if (existingRetired.length === 0) return;
    const cleared: string[] = [];
    for (const ref of existingRetired) {
      try {
        await this.withSessionLock(ref, async (): Promise<void> => {
          await this.assets.session(ref).clear();
        });
        cleared.push(ref);
      } catch (_) {}
    }
    if (cleared.length > 0) {
      const next = this.copy();
      const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      const remaining = (edited.retiredCredentialRefs || []).filter((ref: string) => !cleared.includes(ref));
      edited.retiredCredentialRefs = remaining.length > 0 ? remaining : undefined;
      try { await this.commit(next); } catch (_) {}
    }
  }
  private async isolateConnectEntryPreservingRecoveryLocked(entry: EnvironmentEntry, reason: string): Promise<void> {
    this.clients.get(entry.localId)?.disconnect(reason, false, true);
    this.clients.delete(entry.localId);
    this.wakeInFlight.delete(entry.localId);
    this.routeHealth.clearForEnvironment(entry.localId);
    // Two-phase crash-safe isolation: persist `credentialCleared: true, enabled: false` FIRST
    // so a directory write failure never leaves an active entry referencing deleted credentials.
    if (entry.credentialCleared !== true || entry.enabled || entry.prRouting !== undefined ||
      this.directory.selectedLocalId === entry.localId) {
      const next = this.copy();
      const edited = next.entries.find((e: EnvironmentEntry) => e.localId === entry.localId) as EnvironmentEntry;
      edited.enabled = false;
      edited.credentialCleared = true;
      edited.prRouting = undefined;
      if (next.selectedLocalId === entry.localId) {
        next.selectedLocalId = next.entries.find((e: EnvironmentEntry) =>
          e.localId !== entry.localId && !e.deleting && e.credentialCleared !== true && this.entryVisible(e))?.localId || '';
      }
      await this.commit(next);
      this.scheduleShellCacheSave();
    }
    await this.clearIsolatedCredentialsLocked(entry.localId);
  }
  private async forceRemoveEntryLocked(localId: string, reason: string): Promise<void> {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry) return;
    this.clients.get(localId)?.disconnect(reason, false, true);
    if (!entry.deleting) {
      const next = this.copy();
      const target = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      target.enabled = false;
      target.deleting = true;
      await this.commit(next);
    }
    await this.finishRemoval(localId);
  }
  private async cleanupConnectPairedRoutesLocked(
    activeAccountId: string,
    active: boolean,
    targetAccountId: string = ''
  ): Promise<boolean> {
    let preservedUnresolvedRecovery = false;
    for (const entry of this.directory.entries.slice()) {
      if (entry.deleting || entry.kind !== 'bearer') continue;
      const routes = environmentRoutes(entry);
      if (entry.credentialCleared === true) {
        await this.clearIsolatedCredentialsLocked(entry.localId);
        const matchesCleanupTarget = targetAccountId
          ? routes.some((route: DirectRoute) => routeMatchesConnectAccount(route, targetAccountId))
          : true;
        if (matchesCleanupTarget) {
          if (await this.hasUnresolvedRecoveryLocked(entry)) {
            preservedUnresolvedRecovery = true;
          } else {
            await this.forceRemoveEntryLocked(entry.localId, 'T3 Connect 账号已退出');
          }
        }
        continue;
      }
      const removed: DirectRoute[] = [];
      const kept: DirectRoute[] = [];
      for (const route of routes) {
        const shouldRemove = isConnectPairedRoute(route) && (
          targetAccountId
            ? routeMatchesConnectAccount(route, targetAccountId)
            : (!active || !activeAccountId || !route.pairedAccountId || route.pairedAccountId !== activeAccountId)
        );
        if (shouldRemove) removed.push(route);
        else kept.push(route);
      }
      if (removed.length === 0) continue;
      if (kept.length === 0) {
        if (await this.hasUnresolvedRecoveryLocked(entry)) {
          await this.isolateConnectEntryPreservingRecoveryLocked(entry, 'T3 Connect 账号已退出（已保留未核对恢复记录）');
          preservedUnresolvedRecovery = true;
          continue;
        }
        await this.forceRemoveEntryLocked(entry.localId, 'T3 Connect 账号已退出');
        continue;
      }
      const client = this.clients.get(entry.localId);
      const removedBases = removed.map((route: DirectRoute) => route.base);
      const removedRefs = removed.map((route: DirectRoute) => route.credentialRef);
      for (const base of removedBases) {
        this.routeHealth.clearRoute(entry.localId, base);
      }
      if (client && removedBases.includes(client.connectedBase)) {
        if (typeof client.clearCachedSession === 'function') client.clearCachedSession();
        client.disconnect('T3 Connect 配对路径已移除', false, false);
      }
      const next = this.copy();
      const edited = next.entries.find((e: EnvironmentEntry) => e.localId === entry.localId) as EnvironmentEntry;
      this.replaceRoutes(edited, kept);
      edited.retiredCredentialRefs = (edited.retiredCredentialRefs || []).concat(removedRefs);
      edited.prRouting = undefined;
      await this.commit(next);
      try { await this.finishRetiredCredentials(entry.localId); } catch (_) {}
    }
    return preservedUnresolvedRecovery;
  }
  async setCloudAccount(accountId: string, factory: ((entry: EnvironmentEntry) => CloudTransport) | undefined): Promise<void> {
    // Synchronously invalidate any in-flight Connect direct pairing BEFORE queuing behind `this.write()`.
    this.cloudSessionGeneration += 1;
    await this.write(async () => {
      this.cloudAccountId = accountId;
      this.cloudFactory = factory;
      const cloudActive = !!accountId && !!factory;
      for (const entry of this.directory.entries.filter((row: EnvironmentEntry) => row.kind === 'cloud')) {
        const active = cloudActive && entry.cloudAccountId === accountId;
        const existing = this.clients.get(entry.localId);
        if (!active) {
          existing?.disconnect('T3 Connect 账号已退出', false, true);
          this.clients.delete(entry.localId);
        } else if (existing) {
          existing.disconnect('T3 Connect 账号凭证已更新', false, false);
          existing.cloud = factory?.(entry);
          existing.status = existing.cloud ? '未连接' : 'T3 Connect 未登录';
          this.hydrateClientShellCache(entry, existing);
        } else {
          const bound = this.bind(entry);
          this.hydrateClientShellCache(entry, bound);
        }
      }
      await this.cleanupConnectPairedRoutesLocked(accountId, cloudActive);
      const selected = this.directory.entries.find((entry: EnvironmentEntry) => entry.localId === this.directory.selectedLocalId);
      if (selected && !selected.deleting && this.entryVisible(selected)) return;
      const next = this.copy();
      next.selectedLocalId = next.entries.find((entry: EnvironmentEntry) => !entry.deleting && this.entryVisible(entry))?.localId || '';
      await this.commit(next);
    });
  }
  async addCloud(environmentId: string, label: string, base: string, accountId: string): Promise<string> {
    let localId = '';
    await this.write(async () => {
      if (!this.cloudAccountId || accountId !== this.cloudAccountId || !this.cloudFactory) {
        throw new Error('T3 Connect 账号未激活');
      }
      if (!base.startsWith('https://')) throw new Error('T3 Connect 环境地址必须是 HTTPS');
      const existing = this.findEnvironmentOfKind(environmentId, 'cloud');
      if (existing) {
        if (existing.cloudAccountId === accountId) { localId = existing.localId; return; }
        throw new Error('该环境已属于另一个 T3 Connect 账号');
      }
      localId = util.generateRandomUUID();
      const entry: EnvironmentEntry = { localId, environmentId, base, label,
        enabled: true, kind: 'cloud', cloudAccountId: accountId,
        credentialRef: 't3-cloud-' + localId, recovery: [] };
      const client = this.bind(entry);
      const next = this.copy(); next.entries.push(entry); next.selectedLocalId = localId;
      try { await this.commit(next); }
      catch (error) { client.disconnect('环境目录保存失败'); this.clients.delete(localId); throw error as Error; }
    });
    return localId;
  }
  async syncCloudEndpoint(environmentId: string, accountId: string, label: string, base: string): Promise<void> {
    await this.write(async () => {
      const entry = this.directory.entries.find((row: EnvironmentEntry) => row.kind === 'cloud' &&
        row.cloudAccountId === accountId && row.environmentId === environmentId && !row.deleting);
      if (!entry || (entry.base === base && entry.label === label)) return;
      const next = this.copy();
      const target = next.entries.find((row: EnvironmentEntry) => row.localId === entry.localId) as EnvironmentEntry;
      const anchor = target.recoveryBase || target.base;
      target.base = base; target.label = label;
      target.recoveryBase = anchor === base ? undefined : anchor;
      const client = this.clients.get(entry.localId);
      if (client) client.recoveryBase = anchor;
      await this.commit(next);
    });
  }
  async removeCloudAccount(accountId: string, allowPreservedDirectRecovery: boolean = false): Promise<void> {
    this.cloudSessionGeneration += 1;
    const entries = this.directory.entries.filter((entry: EnvironmentEntry) =>
      entry.kind === 'cloud' && entry.cloudAccountId === accountId && !entry.deleting);
    for (const entry of entries) await this.remove(entry.localId);
    let preservedRecovery = false;
    await this.write(async () => {
      preservedRecovery = await this.cleanupConnectPairedRoutesLocked(
        this.cloudAccountId,
        !!this.cloudAccountId && !!this.cloudFactory,
        accountId
      );
      const selected = this.directory.entries.find((entry: EnvironmentEntry) => entry.localId === this.directory.selectedLocalId);
      if (!selected || selected.deleting || !this.entryVisible(selected)) {
        const next = this.copy();
        next.selectedLocalId = next.entries.find((entry: EnvironmentEntry) => !entry.deleting && this.entryVisible(entry))?.localId || '';
        await this.commit(next);
      }
    });
    if (preservedRecovery && !allowPreservedDirectRecovery) {
      throw new Error('请先同步原会话并核对未知提交，已清理过期直连凭据并保留恢复记录');
    }
  }
  private bind(entry: EnvironmentEntry): T3Client {
    const client = new T3Client();
    client.expectedEnvironmentId = entry.environmentId;
    client.recoveryBase = entry.recoveryBase || entry.base;
    client.reconnectSavedRoutes = () => this.reconnect(entry.localId, '', false);
    client.recoveryStore = new ScopedRecovery(this, entry.localId);
    client.onUpdate = () => this.notify();
    client.onShellUpdated = () => {
      this.scheduleShellCacheSave();
      this.onEnvironmentShellUpdated?.(entry.localId, client.sessionGeneration);
    };
    if (entry.kind === 'cloud') {
      client.cloud = this.cloudFactory && entry.cloudAccountId === this.cloudAccountId ? this.cloudFactory(entry) : undefined;
      client.status = client.cloud ? '未连接' : 'T3 Connect 未登录';
    } else client.store = new ScopedSession(this, entry.localId);
    this.clients.set(entry.localId, client);
    return client;
  }
  async saveRecovery(localId: string, value: RecoveryState): Promise<void> {
    await this.write(async () => {
      const entry = this.entry(localId);
      const checked = recoveryState(value, entry.recoveryBase || entry.base, entry.environmentId);
      if (!checked.threadId) throw new Error('恢复会话标识无效');
      const ref = entry.recovery.find((r) => r.threadId === checked.threadId);
      const alias = ref?.alias || 't3-v2-' + localId + '-recovery-' + util.generateRandomUUID();
      await this.assets.recovery(alias).save(checked);
      const next = this.copy();
      const target = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      const reference: RecoveryReference = { threadId: checked.threadId, alias };
      target.recovery = [reference].concat(target.recovery.filter((r) => r.threadId !== checked.threadId));
      await this.commit(next);
    });
  }
  private didPersistManualCredential(
    outcome: ConnectOutcome,
    expectedBase: string
  ): boolean {
    return outcome.credentialPersisted && outcome.persistedBase === expectedBase;
  }
  private async probeManualReplacementRoute(
    localId: string,
    environmentId: string,
    targetBase: string,
    manualCode: string,
    requireDpop: boolean = false
  ): Promise<ManualRouteReplacement> {
    const manualRef = 't3-v2-' + localId + '-route-' + util.generateRandomUUID() + '-session';
    const manualStore = this.assets.session(manualRef);
    const probeStore = new LockedProbeSession(this, manualRef);
    const probe = new T3Client();
    probe.expectedEnvironmentId = environmentId;
    probe.store = probeStore;
    const outcome: ConnectOutcome = { credentialPersisted: false, persistedBase: '' };
    let ok = false;
    try {
      await probe.connect(targetBase, manualCode, undefined, requireDpop, outcome);
      if (!probe.ready) throw new Error(probe.status);
      if (!this.didPersistManualCredential(outcome, targetBase)) {
        throw new Error('配对连接已被其他连接中断，未更换凭据，请重试');
      }
      const saved = savedSession(await probeStore.load() as SavedSession);
      if (saved.base !== targetBase || saved.environmentId !== environmentId) {
        throw new Error('路径凭据回读身份不一致');
      }
      if (requireDpop && saved.kind !== 'dpop') {
        throw new Error('直连配对未返回 DPoP 密钥绑定凭据');
      }
      ok = true;
      return { credentialRef: manualRef, store: manualStore, saved };
    } finally {
      probeStore.seal();
      probe.disconnect('手动配对校验完成', false, true);
      if (!ok) {
        try { await probeStore.clear(); } catch (_) {}
      }
    }
  }
  private replaceRouteWithManualRefLocked(
    edited: EnvironmentEntry,
    oldRef: string,
    targetBase: string,
    manualRef: string,
    requireConnectOnly: boolean = true
  ): boolean {
    const routes = environmentRoutes(edited);
    let replaced = false;
    const updated = routes.map((route: DirectRoute): DirectRoute => {
      if (route.base === targetBase && route.credentialRef === oldRef &&
        (!requireConnectOnly || isConnectPairedRoute(route))) {
        replaced = true;
        return { base: targetBase, credentialRef: manualRef };
      }
      return route;
    });
    if (!replaced) return false;
    this.replaceRoutes(edited, updated);
    edited.retiredCredentialRefs = (edited.retiredCredentialRefs || []).concat([oldRef]);
    return true;
  }
  async add(input: string, code: string, expectedEnvironmentId: string = ''): Promise<string> {
    let added = '';
    let promotedBase = '';
    const pinnedEnvId = expectedEnvironmentId.trim();
    await this.write(async () => {
      const target = pairingTarget(input, code);
      const manualCodeProvided = target.code.trim().length > 0;
      const knownEntries = this.directory.entries.filter((e: EnvironmentEntry) =>
        !e.deleting && e.credentialCleared !== true &&
        environmentRoutes(e).some((route: DirectRoute) => route.base === target.base));
      if (knownEntries.length > 1) throw new Error('此地址对应多个环境，请先核对连接记录');
      const known = knownEntries[0];
      if (known) {
        if (pinnedEnvId && known.environmentId !== pinnedEnvId) {
          throw new Error('服务器身份与链接环境不一致，未发送配对凭据');
        }
        const entry = this.entry(known.localId);
        const client = this.clients.get(entry.localId) || this.bind(entry);
        const matchedBefore = environmentRoutes(entry).find((route: DirectRoute) => route.base === target.base);
        if (manualCodeProvided && matchedBefore && isConnectPairedRoute(matchedBefore)) {
          if (client.submitting) {
            throw new Error('请求正在提交，请稍候再重连');
          }
          // Rotate to a brand-new credentialRef via an isolated probe so old Connect credentials,
          // in-flight DPoP renewals, and sign-out cleanup can NEVER race with manual ownership takeover.
          const oldConnectRef = matchedBefore.credentialRef;
          const replacement = await this.probeManualReplacementRoute(
            entry.localId, entry.environmentId, target.base, target.code, false
          );
          let committed = false;
          try {
            if (client.submitting) {
              throw new Error('请求正在提交，请稍候再重连');
            }
            const next = this.copy();
            const restored = next.entries.find((e: EnvironmentEntry) => e.localId === entry.localId) as EnvironmentEntry;
            if (!this.replaceRouteWithManualRefLocked(restored, oldConnectRef, target.base, replacement.credentialRef)) {
              throw new Error('连接路径状态已变更，请重试');
            }
            restored.enabled = true;
            next.selectedLocalId = entry.localId;
            await this.commit(next);
            committed = true;
          } finally {
            if (!committed) {
              try {
                await this.withSessionLock(replacement.credentialRef, async (): Promise<void> => {
                  await replacement.store.clear();
                });
              } catch (_) {}
            }
          }
          if (typeof client.clearCachedSession === 'function') client.clearCachedSession();
          client.disconnect('正在切换至手动直连凭据', false, false);
          try { await this.finishRetiredCredentials(entry.localId); } catch (_) {}
          added = entry.localId;
          promotedBase = target.base;
          return;
        }
        const outcome: ConnectOutcome = { credentialPersisted: false, persistedBase: '' };
        // Existing manual route or empty-code reconnect keeps its pinned credentialRef & recovery aliases.
        await client.connect(target.base, target.code, undefined, false, outcome);
        if (!client.ready) throw new Error(client.status);
        if (manualCodeProvided && !this.didPersistManualCredential(outcome, target.base)) {
          throw new Error('配对连接已被其他连接中断，未更换凭据，请重试');
        }
        const liveEntry = this.entry(entry.localId);
        if (!liveEntry.enabled || this.directory.selectedLocalId !== liveEntry.localId) {
          const next = this.copy();
          const restored = next.entries.find((e: EnvironmentEntry) => e.localId === liveEntry.localId) as EnvironmentEntry;
          restored.enabled = true; next.selectedLocalId = liveEntry.localId;
          try { await this.commit(next); } catch (error) { client.disconnect('连接记录保存失败，请重试'); throw error as Error; }
        }
        added = liveEntry.localId; return;
      }
      const localId = util.generateRandomUUID();
      const client = new T3Client();
      const credentialRef = 't3-v2-' + localId + '-session';
      const store = new LockedProbeSession(this, credentialRef);
      client.store = store;
      client.validateIdentity = (environmentId: string) => {
        if (pinnedEnvId && environmentId !== pinnedEnvId) {
          throw new Error('服务器身份与链接环境不一致，未发送配对凭据');
        }
        if (this.directory.entries.some((e: EnvironmentEntry) =>
          !e.deleting && e.credentialCleared !== true && e.environmentId === environmentId)) {
          throw new Error('该环境已添加，请使用已有地址更新配对；更改地址须从已有环境设置操作');
        }
      };
      try {
        await client.connect(target.base, target.code);
        if (!client.ready) throw new Error(client.status);
        const saved = savedSession(await store.load() as SavedSession);
        const entry: EnvironmentEntry = { localId, environmentId: saved.environmentId, base: saved.base,
          label: client.environmentLabel || client.server, enabled: true, kind: 'bearer', credentialRef, recovery: [] };
        const next = this.copy(); next.entries.push(entry); next.selectedLocalId = localId;
        this.clients.set(localId, client);
        await this.commit(next);
        client.validateIdentity = () => {};
        client.expectedEnvironmentId = entry.environmentId;
        client.recoveryBase = entry.base;
        client.store = new ScopedSession(this, localId);
        store.seal();
        client.reconnectSavedRoutes = () => this.reconnect(localId, '', false);
        client.recoveryStore = new ScopedRecovery(this, localId);
        client.onUpdate = () => this.notify();
        client.onShellUpdated = () => {
          this.scheduleShellCacheSave();
          this.onEnvironmentShellUpdated?.(localId, client.sessionGeneration);
        };
        this.clients.set(localId, client);
        if (client.shellSynced) {
          this.scheduleShellCacheSave();
          this.onEnvironmentShellUpdated?.(localId, client.sessionGeneration);
        }
        added = localId;
      } catch (error) {
        store.seal();
        client.disconnect('添加环境已中止', false, true); this.clients.delete(localId); await store.clear(); throw error as Error;
      }
    });
    if (promotedBase) {
      const liveClient = this.clients.get(added);
      if (liveClient) {
        await liveClient.connect(promotedBase, '');
        if (!liveClient.ready) throw new Error(liveClient.status);
        this.routeHealth.recordSuccess(added, promotedBase);
      }
    }
    this.notify();
    return added;
  }
  async select(localId: string): Promise<void> {
    await this.write(async () => {
      this.entry(localId);
      if (this.directory.selectedLocalId === localId) return;
      const next = this.copy(); next.selectedLocalId = localId; await this.commit(next);
    });
  }
  private async raceHeadStart(handle: ProbeHandle,
    headStart: Promise<void>): Promise<RouteProbeResult | undefined> {
    if (handle.done) return handle.result;
    return new Promise<RouteProbeResult | undefined>((resolve) => {
      let settled = false;
      void handle.promise.then((result: RouteProbeResult) => {
        if (!settled) { settled = true; resolve(result); }
      });
      void headStart.then(() => {
        if (!settled) { settled = true; resolve(undefined); }
      });
    });
  }
  async setEnabled(localId: string, enabled: boolean): Promise<void> {
    await this.write(async () => {
      this.entry(localId);
      const next = this.copy();
      const entry = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      entry.enabled = enabled; await this.commit(next);
      if (!enabled) {
        this.clients.get(localId)?.disconnect('环境已停用，服务端任务继续', false, true);
        this.scheduleShellCacheSave();
      }
    });
    if (enabled) await this.reconnect(localId);
  }
  async reconnect(localId: string, code: string = '', manualRetry: boolean = true): Promise<void> {
    const entry = this.entry(localId);
    if (!entry.enabled) throw new Error('请先启用环境');
    const client = this.clients.get(localId);
    if (!client) throw new Error('环境尚未初始化');
    if (manualRetry || !!code) {
      this.routeHealth.clearForEnvironment(localId);
    }
    if (entry.kind === 'cloud') {
      if (!client.cloud) throw new Error('T3 Connect 未登录或账号不匹配');
      await client.connect(entry.base);
      if (client.ready) return;
      throw new Error(client.status);
    }
    const rawRoutes = code ? environmentRoutes(entry).slice(0, 1) : environmentRoutes(entry);
    const routes = !code && rawRoutes.length > 1
      ? this.routeHealth.orderRoutesForReconnect(localId, rawRoutes, Date.now(), manualRetry)
      : rawRoutes;
    if (!code && routes.length > 1) {
      const handles: ProbeHandle[] = routes.map((route: DirectRoute) =>
        new ProbeHandle(route, client.probeRoute(route.base, entry.environmentId, ROUTE_PROBE_TIMEOUT_MS)));
      const headStart = new Promise<void>((resolve) => { setTimeout(resolve, ROUTE_HEAD_START_MS); });
      const deferred: ProbeHandle[] = [];
      let lastError = '';
      for (const handle of handles) {
        const result = await this.raceHeadStart(handle, headStart);
        if (result === undefined) {
          deferred.push(handle);
          continue;
        }
        if (!result.ok) {
          this.routeHealth.recordFailure(localId, handle.route.base, result.error || '路径探测失败');
          if (result.error && !lastError) lastError = result.error;
          continue;
        }
        this.routeHealth.recordProbeSuccess(localId, handle.route.base);
        await client.connect(handle.route.base, '', result);
        if (client.ready) {
          this.routeHealth.recordSuccess(localId, handle.route.base);
          return;
        }
        this.routeHealth.recordFailure(localId, handle.route.base, client.status || '连接失败');
        if (client.status) lastError = client.status;
      }
      for (const handle of deferred) {
        const result = await handle.promise;
        if (!result.ok) {
          this.routeHealth.recordFailure(localId, handle.route.base, result.error || '路径探测失败');
          if (result.error && !lastError) lastError = result.error;
          continue;
        }
        this.routeHealth.recordProbeSuccess(localId, handle.route.base);
        await client.connect(handle.route.base, '', result);
        if (client.ready) {
          this.routeHealth.recordSuccess(localId, handle.route.base);
          return;
        }
        this.routeHealth.recordFailure(localId, handle.route.base, client.status || '连接失败');
        if (client.status) lastError = client.status;
      }
      const message = lastError || '所有已保存的连接路径当前均不可达';
      const nonRecoverable = message.includes('服务器身份') || message.includes('不兼容') ||
        message.includes('没有此服务器的有效会话') || message.includes('DPoP');
      client.disconnect(message, !nonRecoverable, false);
      throw new Error(client.status || message);
    }
    const manualCodeProvided = code.trim().length > 0;
    for (const route of routes) {
      if (manualCodeProvided && isConnectPairedRoute(route)) {
        if (client.submitting) {
          throw new Error('请求正在提交，请稍候再重连');
        }
        // Atomically rotate Connect-paired route to a fresh manual credentialRef BEFORE connecting live client,
        // eliminating all sign-out, recovery-load, and in-flight DPoP renewal races.
        const oldConnectRef = route.credentialRef;
        const replacement = await this.probeManualReplacementRoute(
          localId, entry.environmentId, route.base, code, false
        );
        let committed = false;
        try {
          await this.write(async () => {
            if (client.submitting) {
              throw new Error('请求正在提交，请稍候再重连');
            }
            const liveEntry = this.entry(localId);
            const next = this.copy();
            const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
            if (!this.replaceRouteWithManualRefLocked(edited, oldConnectRef, route.base, replacement.credentialRef)) {
              throw new Error('连接路径状态已变更，请重试');
            }
            await this.commit(next);
            committed = true;
            if (typeof client.clearCachedSession === 'function') client.clearCachedSession();
            client.disconnect('正在切换至手动直连凭据', false, false);
            try { await this.finishRetiredCredentials(localId); } catch (_) {}
          });
        } finally {
          if (!committed) {
            try {
              await this.withSessionLock(replacement.credentialRef, async (): Promise<void> => {
                await replacement.store.clear();
              });
            } catch (_) {}
          }
        }
        await client.connect(route.base, '');
        if (client.ready) {
          this.routeHealth.recordSuccess(localId, route.base);
          return;
        }
        this.routeHealth.recordFailure(localId, route.base, client.status || '连接失败');
        throw new Error(client.status);
      }
      const outcome: ConnectOutcome = { credentialPersisted: false, persistedBase: '' };
      await client.connect(route.base, code, undefined, false, outcome);
      if (client.ready) {
        if (manualCodeProvided && !this.didPersistManualCredential(outcome, route.base)) {
          throw new Error('配对连接已被其他连接中断，未更换凭据，请重试');
        }
        this.routeHealth.recordSuccess(localId, route.base);
        return;
      }
      this.routeHealth.recordFailure(localId, route.base, client.status || '连接失败');
    }
    throw new Error(client.status);
  }
  private replaceRoutes(entry: EnvironmentEntry, routes: DirectRoute[]): void {
    if (!routes.length) throw new Error('环境至少需要一条连接路径');
    const anchor = entry.recoveryBase || entry.base;
    entry.base = routes[0].base; entry.credentialRef = routes[0].credentialRef;
    entry.pairedOver = routes[0].pairedOver;
    entry.pairedAccountId = routes[0].pairedAccountId;
    entry.alternateRoutes = routes.length > 1
      ? routes.slice(1).map((route: DirectRoute): DirectRoute => {
        const copy: DirectRoute = { base: route.base, credentialRef: route.credentialRef };
        if (route.pairedOver !== undefined) copy.pairedOver = route.pairedOver;
        if (route.pairedAccountId !== undefined) copy.pairedAccountId = route.pairedAccountId;
        return copy;
      })
      : undefined;
    entry.recoveryBase = anchor === entry.base ? undefined : anchor;
  }
  private insertRoute(routes: DirectRoute[], route: DirectRoute): DirectRoute[] {
    const kind = directHostKind(new url.URL(route.base).hostname);
    const rank = (kind: string): number => kind === 'loopback' ? 0 : kind === 'lan' ? 1 : ['tailnet', 'vpn'].includes(kind) ? 2 : 3;
    const index = routes.findIndex((existing: DirectRoute) => {
      const existingKind = directHostKind(new url.URL(existing.base).hostname);
      return rank(existingKind) > rank(kind) || existingKind === kind;
    });
    const result = routes.slice(); result.splice(index < 0 ? result.length : index, 0, route); return result;
  }
  async addRoute(localId: string, input: string, code: string, requireDpop: boolean = false): Promise<void> {
    let promotedBase = '';
    await this.write(async () => {
      const entry = this.entry(localId);
      if (entry.kind !== 'bearer') throw new Error('T3 Connect 环境不接受直连路径');
      const target = pairingTarget(input, code);
      const manualCodeProvided = target.code.trim().length > 0;
      const owner = this.clients.get(localId);
      if (owner?.connectionPending || owner?.submitting) throw new Error('正在连接或提交，请稍候添加路径');
      const existing = environmentRoutes(entry).find((route: DirectRoute) => route.base === target.base);
      if (existing && manualCodeProvided) {
        const oldRouteRef = existing.credentialRef;
        const requireConnectOnly = isConnectPairedRoute(existing);
        const replacement = await this.probeManualReplacementRoute(
          localId, entry.environmentId, target.base, target.code, requireDpop
        );
        let committed = false;
        try {
          if (owner?.submitting) {
            throw new Error('请求正在提交，请稍候再重连');
          }
          const next = this.copy();
          const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
          if (!this.replaceRouteWithManualRefLocked(edited, oldRouteRef, target.base, replacement.credentialRef, requireConnectOnly)) {
            throw new Error('连接路径状态已变更，请重试');
          }
          edited.enabled = true;
          await this.commit(next);
          committed = true;
        } finally {
          if (!committed) {
            try {
              await this.withSessionLock(replacement.credentialRef, async (): Promise<void> => {
                await replacement.store.clear();
              });
            } catch (_) {}
          }
        }
        if (owner && typeof owner.clearCachedSession === 'function') owner.clearCachedSession();
        owner?.disconnect('正在切换至手动直连凭据', false, false);
        try { await this.finishRetiredCredentials(localId); } catch (_) {}
        promotedBase = target.base;
        return;
      }
      const reference = existing?.credentialRef || 't3-v2-' + localId + '-route-' + util.generateRandomUUID() + '-session';
      const probeStore = new LockedProbeSession(this, reference); const probe = new T3Client();
      probe.expectedEnvironmentId = entry.environmentId; probe.store = probeStore;
      let committed = false;
      try {
        const outcome: ConnectOutcome = { credentialPersisted: false, persistedBase: '' };
        await probe.connect(target.base, target.code, undefined, requireDpop, outcome);
        if (!probe.ready) throw new Error(probe.status);
        if (manualCodeProvided && !this.didPersistManualCredential(outcome, target.base)) {
          throw new Error('配对连接已被其他连接中断，未更换凭据，请重试');
        }
        const saved = savedSession(await probeStore.load() as SavedSession);
        if (saved.base !== target.base || saved.environmentId !== entry.environmentId) throw new Error('路径凭据回读身份不一致');
        if (requireDpop && saved.kind !== 'dpop') throw new Error('直连配对未返回 DPoP 密钥绑定凭据');
        if (owner?.submitting) {
          throw new Error('正在提交，请稍候添加路径');
        }
        if (!existing || !entry.enabled) {
          const next = this.copy(); const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
          if (!existing) {
            this.replaceRoutes(edited, this.insertRoute(environmentRoutes(entry), { base: target.base, credentialRef: reference }));
            edited.prRouting = undefined;
          }
          edited.enabled = true; await this.commit(next);
        }
        committed = true;
      } finally {
        probeStore.seal();
        probe.disconnect('路径校验完成', false, true);
        if (!committed && !existing) await probeStore.clear();
      }
    });
    if (!this.clients.get(localId)?.submitting) {
      if (promotedBase) {
        const liveClient = this.clients.get(localId);
        if (liveClient) {
          await liveClient.connect(promotedBase, '');
          if (!liveClient.ready) throw new Error(liveClient.status);
          this.routeHealth.recordSuccess(localId, promotedBase);
        }
      } else {
        await this.reconnect(localId);
      }
    }
  }
  private checkDirectRouteConflict(expectedEnvironmentId: string, normalizedTarget: string): void {
    for (const entry of this.directory.entries) {
      if (entry.deleting || entry.kind !== 'bearer' || entry.credentialCleared === true) continue;
      const existingRoute = environmentRoutes(entry).find((route: DirectRoute) => route.base === normalizedTarget);
      if (!existingRoute) continue;
      if (entry.environmentId !== expectedEnvironmentId) {
        throw new Error('此地址已关联其他环境，未自动配对');
      }
      if (!isConnectPairedRoute(existingRoute)) {
        throw new Error('此地址已有手动直连配对，未自动覆盖');
      }
    }
  }
  async pairDirectFromConnect(cloudLocalId: string, endpointUrl: string): Promise<string> {
    const pairGen = this.cloudSessionGeneration;
    const expectedAccountId = this.cloudAccountId;
    const isPairingStillCurrent = (): boolean =>
      this.cloudSessionGeneration === pairGen &&
      this.cloudAccountId === expectedAccountId &&
      !!expectedAccountId &&
      !!this.cloudFactory;
    const cloudEntry = this.entry(cloudLocalId);
    if (cloudEntry.kind !== 'cloud') {
      throw new Error('仅支持从已连接的 T3 Connect 环境发起直连配对');
    }
    const cloudClient = this.clients.get(cloudLocalId);
    if (!cloudClient || !cloudClient.ready) {
      throw new Error('请先通过 T3 Connect 连接到此环境后再直连配对');
    }
    if (!cloudClient.canDirectPairFromConnect()) {
      throw new Error('当前环境不支持安全直连配对（需同时具备 sessionKeyPairing 与 accessTokenRenewal 能力）');
    }
    const expectedEnvironmentId = cloudEntry.environmentId;
    if (!isPairingStillCurrent() || cloudEntry.cloudAccountId !== expectedAccountId) {
      throw new Error('T3 Connect 账号状态已变化，请重试');
    }
    const normalizedTarget = pairingTarget(endpointUrl).base;
    const advertised = cloudClient.directEndpointCandidates.some(
      (candidate) => candidate.httpBaseUrl === normalizedTarget
    );
    if (!advertised) {
      throw new Error('仅支持对 T3 Connect 发现的直连地址发起自动配对');
    }
    // Pre-mint manual route collision check: refuse BEFORE minting any one-time pairing credential.
    this.checkDirectRouteConflict(expectedEnvironmentId, normalizedTarget);
    // Pre-mint probe: verify the LAN/tailnet address answers as this exact environment and supports DPoP pairing
    // BEFORE minting any one-time pairing credential.
    const probeClient = new T3Client();
    const probe = await probeClient.probeRoute(normalizedTarget, expectedEnvironmentId, 6000);
    if (!isPairingStillCurrent()) {
      throw new Error('配对过程中已退出 T3 Connect 账号');
    }
    if (!probe.ok || !probe.descriptor) {
      throw new Error(probe.error || '目标直连地址当前不可达，未签发配对码');
    }
    if (!supportsDirectPairing(probe.descriptor)) {
      throw new Error('目标直连地址不支持 DPoP 密钥绑定配对，未签发配对码');
    }
    this.checkDirectRouteConflict(expectedEnvironmentId, normalizedTarget);
    const issued = await cloudClient.mintSessionKeyPairingCredential(cloudEntry.label);
    const issuedId = issued['id'];
    const issuedCode = issued['credential'];
    const revokeUnused = async (): Promise<void> => {
      try { await cloudClient.revokePairingCredential(issuedId); } catch (_) {}
    };
    const tempLocalId = util.generateRandomUUID();
    const tempCredentialRef = 't3-v2-' + tempLocalId + '-session';
    const tempStore = new LockedProbeSession(this, tempCredentialRef);
    const extraStoresToClear: ValueStore<SavedSession>[] = [];
    const candidateClient = new T3Client();
    candidateClient.store = tempStore;
    candidateClient.expectedEnvironmentId = expectedEnvironmentId;
    candidateClient.validateIdentity = (envId: string) => {
      if (envId !== expectedEnvironmentId) {
        throw new Error('服务器身份与 T3 Connect 环境不一致，未发送配对凭据');
      }
    };
    let committed = false;
    let resultLocalId = '';
    let shouldReconnectExisting = false;
    try {
      if (!isPairingStillCurrent()) {
        throw new Error('配对过程中已退出 T3 Connect 账号');
      }
      // Perform redemption network I/O OUTSIDE `this.write()` so sign-out / account switches
      // immediately advance `cloudSessionGeneration` and are never blocked behind pairing I/O.
      await candidateClient.connect(normalizedTarget, issuedCode, undefined, true);
      if (!candidateClient.ready) throw new Error(candidateClient.status);
      const saved = savedSession(await tempStore.load() as SavedSession);
      if (saved.base !== normalizedTarget || saved.environmentId !== expectedEnvironmentId) {
        throw new Error('直连配对凭据回读身份不一致');
      }
      if (saved.kind !== 'dpop') {
        throw new Error('直连配对未返回 DPoP 密钥绑定凭据');
      }
      if (!isPairingStillCurrent()) {
        throw new Error('配对过程中已退出 T3 Connect 账号');
      }
      await this.write(async () => {
        if (!isPairingStillCurrent()) {
          throw new Error('配对过程中已退出 T3 Connect 账号');
        }
        const liveCloud = this.directory.entries.find(
          (row: EnvironmentEntry) => row.localId === cloudLocalId && !row.deleting &&
            row.kind === 'cloud' && row.cloudAccountId === expectedAccountId
        );
        if (!liveCloud) {
          throw new Error('配对过程中已退出 T3 Connect 账号');
        }
        this.checkDirectRouteConflict(expectedEnvironmentId, normalizedTarget);
        const existingBearer = this.findEnvironmentOfKind(expectedEnvironmentId, 'bearer');
        if (existingBearer) {
          const existingClient = this.clients.get(existingBearer.localId);
          const existingTargetRoute = environmentRoutes(existingBearer).find((r: DirectRoute) => r.base === normalizedTarget);
          if (existingTargetRoute && existingClient && existingClient.connectedBase === normalizedTarget &&
            existingClient.submitting) {
            throw new Error('当前路径有请求正在提交，请稍候再重新配对');
          }
          const finalRef = 't3-v2-' + existingBearer.localId + '-route-' + util.generateRandomUUID() + '-session';
          const finalStore = this.assets.session(finalRef);
          extraStoresToClear.push(finalStore);
          await finalStore.save(saved);
          const readBack = savedSession(await finalStore.load() as SavedSession);
          if (readBack.base !== saved.base || readBack.environmentId !== saved.environmentId || readBack.kind !== 'dpop') {
            throw new Error('路径凭据回读身份不一致');
          }
          if (existingTargetRoute && existingClient && existingClient.connectedBase === normalizedTarget &&
            existingClient.submitting) {
            throw new Error('当前路径有请求正在提交，请稍候再重新配对');
          }
          const next = this.copy();
          const edited = next.entries.find((e: EnvironmentEntry) => e.localId === existingBearer.localId) as EnvironmentEntry;
          const priorRoutes = environmentRoutes(edited);
          const replacedConnectRoute = priorRoutes.find((r: DirectRoute) => r.base === normalizedTarget);
          const remaining = priorRoutes.filter((r: DirectRoute) => r.base !== normalizedTarget);
          const newRoute: DirectRoute = {
            base: saved.base,
            credentialRef: finalRef,
            pairedOver: 't3-connect',
            pairedAccountId: expectedAccountId
          };
          this.replaceRoutes(edited, this.insertRoute(remaining, newRoute));
          if (replacedConnectRoute) {
            edited.retiredCredentialRefs = (edited.retiredCredentialRefs || []).concat([replacedConnectRoute.credentialRef]);
          }
          edited.prRouting = undefined;
          edited.enabled = true;
          await this.commit(next);
          committed = true;
          extraStoresToClear.length = 0;
          resultLocalId = existingBearer.localId;
          shouldReconnectExisting = true;
          candidateClient.disconnect('已合并至已有直连环境', false, true);
          tempStore.seal();
          if (replacedConnectRoute && existingClient && existingClient.connectedBase === normalizedTarget) {
            if (typeof existingClient.clearCachedSession === 'function') {
              existingClient.clearCachedSession();
            }
            existingClient.disconnect('正在更新直连配对凭据', false, false);
          }
          try { await tempStore.clear(); } catch (_) {}
          if (edited.retiredCredentialRefs?.length) {
            try { await this.finishRetiredCredentials(existingBearer.localId); } catch (_) {}
          }
          return;
        }
        const entry: EnvironmentEntry = {
          localId: tempLocalId,
          environmentId: saved.environmentId,
          base: saved.base,
          label: candidateClient.environmentLabel || cloudEntry.label || candidateClient.server,
          enabled: true,
          kind: 'bearer',
          credentialRef: tempCredentialRef,
          pairedOver: 't3-connect',
          pairedAccountId: expectedAccountId,
          recovery: []
        };
        const next = this.copy();
        next.entries.push(entry);
        next.selectedLocalId = tempLocalId;
        this.clients.set(tempLocalId, candidateClient);
        await this.commit(next);
        committed = true;
        resultLocalId = tempLocalId;
        candidateClient.validateIdentity = () => {};
        candidateClient.expectedEnvironmentId = entry.environmentId;
        candidateClient.recoveryBase = entry.base;
        candidateClient.store = new ScopedSession(this, tempLocalId);
        tempStore.seal();
        candidateClient.reconnectSavedRoutes = () => this.reconnect(tempLocalId, '', false);
        candidateClient.recoveryStore = new ScopedRecovery(this, tempLocalId);
        candidateClient.onUpdate = () => this.notify();
        candidateClient.onShellUpdated = () => {
          this.scheduleShellCacheSave();
          this.onEnvironmentShellUpdated?.(tempLocalId, candidateClient.sessionGeneration);
        };
        if (candidateClient.shellSynced) {
          this.scheduleShellCacheSave();
          this.onEnvironmentShellUpdated?.(tempLocalId, candidateClient.sessionGeneration);
        }
      });
      this.notify();
      if (shouldReconnectExisting && isPairingStillCurrent() && !this.clients.get(resultLocalId)?.submitting) {
        await this.reconnect(resultLocalId);
      }
      return resultLocalId;
    } catch (error) {
      if (!committed) {
        tempStore.seal();
        candidateClient.disconnect('直连配对已中止', false, true);
        this.clients.delete(tempLocalId);
        try { await tempStore.clear(); } catch (_) {}
        for (const extraStore of extraStoresToClear) {
          try { await extraStore.clear(); } catch (_) {}
        }
        await revokeUnused();
      }
      throw error as Error;
    }
  }
  async reorderRoutes(localId: string, references: string[]): Promise<void> {
    await this.write(async () => {
      const entry = this.entry(localId); const routes = environmentRoutes(entry);
      if (references.length !== routes.length || new Set(references).size !== routes.length ||
        references.some((ref: string) => !routes.some((route: DirectRoute) => route.credentialRef === ref))) throw new Error('路径排序必须包含每条路径一次');
      if (references.every((ref: string, index: number) => ref === routes[index].credentialRef)) return;
      const ordered = references.map((ref: string): DirectRoute => routes.find((route: DirectRoute) => route.credentialRef === ref) as DirectRoute);
      const next = this.copy(); this.replaceRoutes(next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry, ordered);
      await this.commit(next);
    });
  }
  async removeRoute(localId: string, reference: string): Promise<void> {
    let reconnect = false;
    await this.write(async () => {
      const entry = this.entry(localId); const routes = environmentRoutes(entry);
      const removed = routes.find((route: DirectRoute) => route.credentialRef === reference);
      if (!removed) return;
      if (!canRemoveRoute(routes, reference)) {
        throw new Error('至少需要保留一条连接路径；如需删除整个环境，请使用“删除环境”并确认。');
      }
      const client = this.clients.get(localId);
      // An unresolved marker is environment-scoped recovery state, not an in-flight request.
      // Removing one direct route may reconnect elsewhere; whole-environment removal still blocks it.
      if (client?.connectionPending || client?.submitting) throw new Error('请先核对正在连接或提交的请求');
      const next = this.copy(); const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      this.replaceRoutes(edited, routes.filter((route: DirectRoute) => route.credentialRef !== reference));
      edited.retiredCredentialRefs = (edited.retiredCredentialRefs || []).concat([reference]); edited.prRouting = undefined;
      reconnect = !!client?.ready && client.connectedBase === removed.base && entry.enabled;
      this.routeHealth.clearRoute(localId, removed.base);
      if (reconnect) client?.disconnect('正在切换已保存的连接路径');
      await this.commit(next); await this.finishRetiredCredentials(localId);
    });
    if (reconnect) await this.reconnect(localId);
  }
  private async finishRetiredCredentials(localId: string): Promise<void> {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry || entry.deleting || !entry.retiredCredentialRefs?.length) return;
    const toClear = entry.retiredCredentialRefs.slice();
    const cleared: string[] = [];
    let firstError: Error | undefined = undefined;
    for (const reference of toClear) {
      try {
        await this.withSessionLock(reference, async (): Promise<void> => {
          await this.assets.session(reference).clear();
        });
        cleared.push(reference);
      } catch (error) {
        if (!firstError) firstError = error as Error;
      }
    }
    if (cleared.length > 0) {
      const next = this.copy();
      const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId);
      if (edited && !edited.deleting) {
        const remaining = (edited.retiredCredentialRefs || []).filter((ref: string) => !cleared.includes(ref));
        edited.retiredCredentialRefs = remaining.length > 0 ? remaining : undefined;
        await this.commit(next);
      }
    }
    if (firstError) throw firstError;
  }
  async edit(localId: string, label: string, address: string): Promise<void> {
    let reconnect = false;
    await this.write(async () => {
      const entry = this.entry(localId);
      if (entry.kind !== 'bearer') throw new Error('T3 Connect 环境地址由中继管理，不能手动编辑');
      const target = pairingTarget(address);
      if (target.code || !label.trim() || label.trim().length > 256) throw new Error('名称或 URL 无效；URL 不应包含配对码');
      const client = this.clients.get(localId);
      if (!client || client.connectionPending || client.mutationPending) throw new Error('请先核对正在连接、提交或结果未知的请求');
      if (target.base !== entry.base) {
        client.disconnect('正在验证环境地址');
        for (const ref of entry.recovery) {
          const value = await this.assets.recovery(ref.alias).load();
          if (!value || recoveryState(value, entry.recoveryBase || entry.base, entry.environmentId).pendingId) throw new Error('请先核对所有未知提交');
        }
        await client.verifyIdentity(target.base);
      }
      const next = this.copy();
      const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      edited.label = label.trim();
      if (target.base !== entry.base) {
        if (environmentRoutes(entry).some((route: DirectRoute) => route.base === target.base)) throw new Error('此路径已存在，请调整路径排序');
        edited.pendingBase = target.base;
        edited.prRouting = undefined; // A changed endpoint revokes client-side PR trust before credentials move.
      }
      await this.commit(next);
      if (edited.pendingBase) { await this.finishEdit(localId); reconnect = edited.enabled; }
    });
    if (reconnect) await this.reconnect(localId);
  }
  private async finishEdit(localId: string): Promise<void> {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry?.pendingBase) throw new Error('没有待完成的地址更新');
    const session = await this.assets.session(entry.credentialRef).load();
    if (!session || session.environmentId !== entry.environmentId || (session.base !== entry.base && session.base !== entry.pendingBase)) {
      throw new Error('地址更新凭据身份不一致');
    }
    const checked = savedSession(session); checked.base = entry.pendingBase;
    await this.assets.session(entry.credentialRef).save(checked);
    const anchor = entry.recoveryBase || entry.base;
    for (const ref of entry.recovery) {
      const value = await this.assets.recovery(ref.alias).load();
      if (!value || (value.base !== anchor && value.base !== entry.pendingBase)) throw new Error('地址更新恢复记录不一致');
      const state = recoveryState(value, value.base, entry.environmentId);
      if (state.threadId !== ref.threadId) throw new Error('地址更新恢复会话不一致');
      if (state.base !== anchor) { state.base = anchor; await this.assets.recovery(ref.alias).save(state); }
    }
    const next = this.copy();
    const edited = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
    edited.base = entry.pendingBase; edited.pendingBase = undefined;
    edited.recoveryBase = anchor;
    await this.commit(next);
  }
  async setPullRequestRouting(localId: string, permission: string): Promise<void> {
    await this.write(async () => {
      if (!this.initialized || !['off', 'read', 'read-write'].includes(permission)) throw new Error('PR 路由设置无效或环境目录未就绪');
      const checked = this.entry(localId);
      if (checked.kind !== 'bearer') throw new Error('T3 Connect 环境暂不支持 PR 路由');
      const next = this.copy();
      const entry = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
      entry.prRouting = permission === 'off' ? undefined : permission;
      await this.commit(next);
    });
  }
  canRoutePullRequest(originId: string, targetId: string, write: boolean): boolean {
    return this.initialized && pullRequestRoutingAllowed(this.directory, originId, targetId, write);
  }
  async remove(localId: string): Promise<void> {
    await this.write(() => this.beginRemoval(localId));
  }
  private async beginRemoval(localId: string): Promise<void> {
    const entry = this.entry(localId);
    const client = this.clients.get(localId);
    if (client?.connectionPending || client?.mutationPending) throw new Error('请先核对正在连接、提交或结果未知的请求');
    client?.disconnect('正在核对本机环境移除条件');
    // Read every thread, including a non-selected unknown submission, before any destructive step.
    for (const ref of entry.recovery) {
      const state = await this.assets.recovery(ref.alias).load();
      if (!state || recoveryState(state, entry.recoveryBase || entry.base, entry.environmentId).pendingId) {
        throw new Error('请先同步原会话并核对未知提交，未移除环境');
      }
    }
    this.clients.get(localId)?.disconnect('正在移除本机环境');
    const next = this.copy();
    const target = next.entries.find((e: EnvironmentEntry) => e.localId === localId) as EnvironmentEntry;
    target.enabled = false; target.deleting = true;
    await this.commit(next); await this.finishRemoval(localId);
  }
  private async finishRemoval(localId: string): Promise<void> {
    const entry = this.directory.entries.find((e: EnvironmentEntry) => e.localId === localId);
    if (!entry?.deleting) throw new Error('环境未进入移除状态');
    for (const ref of entry.recovery) await this.assets.recovery(ref.alias).clear();
    for (const route of environmentRoutes(entry)) {
      await this.withSessionLock(route.credentialRef, async (): Promise<void> => {
        await this.assets.session(route.credentialRef).clear();
      });
    }
    for (const ref of entry.retiredCredentialRefs || []) {
      await this.withSessionLock(ref, async (): Promise<void> => {
        await this.assets.session(ref).clear();
      });
    }
    if (localId === 'legacy-v1') {
      await this.legacySession.clear();
      await this.legacyRecovery.clear();
    }
    this.clients.delete(localId);
    this.wakeInFlight.delete(localId);
    this.routeHealth.clearForEnvironment(localId);
    const next = this.copy(); next.entries = next.entries.filter((e: EnvironmentEntry) => e.localId !== localId);
    if (next.selectedLocalId === localId) next.selectedLocalId = next.entries.find((e: EnvironmentEntry) => !e.deleting && this.entryVisible(e))?.localId || '';
    const remainingLocalIds = next.entries
      .filter((e: EnvironmentEntry) => !e.deleting)
      .map((e: EnvironmentEntry) => e.localId);
    await pruneIssueSavedViewsForRemovedEnvironment(localId, remainingLocalIds, this.filesDir);
    if (entry.environmentId) {
      this.onEnvironmentRemoved?.(entry.environmentId);
    }
    await this.commit(next);
    this.scheduleShellCacheSave();
  }
  suspend(): void {
    this.backgroundedAt = Date.now();
    this.settlePending = false;
    this.suspendEpoch += 1;
    this.wakeGeneration += 1;
    if (this.cacheDirty) void this.flushShellCache();
    this.clients.forEach((client: T3Client) => { try { client.enterBackground(); } catch (_) {} });
  }
  shutdown(): void {
    this.settlePending = false;
    this.suspendEpoch += 1;
    this.wakeGeneration += 1;
    clearTimeout(this.cacheSaveTimer);
    this.cacheSaveTimer = 0;
    if (this.cacheDirty) void this.flushShellCache();
    this.clients.forEach((client: T3Client) => { try { client.suspend(); } catch (_) {} });
  }
  handleNetworkStatus(offline: boolean): void {
    for (const entry of this.directory.entries) {
      if (!entry.enabled || entry.deleting || !this.entryVisible(entry)) continue;
      try { this.clients.get(entry.localId)?.handleNetworkStatus(offline); } catch (_) {}
    }
  }
  prioritizeNotificationTarget(target: NotificationTarget | undefined): void {
    this.priorityTarget = target;
    this.priorityTargetAt = target ? Date.now() : 0;
  }
  resolvePriorityWakeLocalId(nowMs: number = Date.now()): string {
    if (!this.priorityTarget) return '';
    const elapsed = nowMs - this.priorityTargetAt;
    if (elapsed < 0 || elapsed >= NOTIFICATION_TARGET_TTL_MS) {
      this.priorityTarget = undefined;
      this.priorityTargetAt = 0;
      return '';
    }
    const candidates: NotificationEnvironmentCandidate[] = this.directory.entries.map((entry: EnvironmentEntry): NotificationEnvironmentCandidate => {
      const owner = this.clients.get(entry.localId);
      return {
        localId: entry.localId,
        environmentId: entry.environmentId,
        kind: entry.kind,
        enabled: entry.enabled,
        deleting: entry.deleting === true,
        visible: this.entryVisible(entry),
        selected: entry.localId === this.directory.selectedLocalId,
        ready: owner?.ready === true,
        liveSynced: owner?.shell.liveSynced === true
      };
    });
    const resolution = resolveNotificationEnvironment(this.priorityTarget, candidates);
    return resolution.status === 'resolved' ? resolution.localId : '';
  }
  private wakeIds(): string[] {
    const candidates: WakeCandidate[] = this.directory.entries.map((entry: EnvironmentEntry): WakeCandidate => ({
      localId: entry.localId,
      enabled: entry.enabled,
      deleting: entry.deleting,
      visible: this.entryVisible(entry)
    }));
    const priorityId = this.resolvePriorityWakeLocalId();
    const planned = planEnvironmentWakeups(candidates, this.directory.selectedLocalId);
    if (!priorityId || planned.length <= 1 || planned[0] === priorityId) return planned;
    const index = planned.indexOf(priorityId);
    if (index < 0) return planned;
    const reordered = planned.slice();
    reordered.splice(index, 1);
    reordered.unshift(priorityId);
    return reordered;
  }
  private canWake(wakeGen: number): boolean {
    return this.backgroundedAt <= 0 && wakeGen === this.wakeGeneration;
  }
  private wakeClient(
    localId: string,
    kind: 'resume' | 'network',
    run: (client: T3Client) => Promise<void>,
    reportError: boolean,
    wakeGen: number
  ): Promise<void> {
    if (!this.canWake(wakeGen)) return Promise.resolve();
    const epoch = this.suspendEpoch;
    const existing = this.wakeInFlight.get(localId);
    if (existing && existing.epoch === epoch && (existing.kind === 'resume' || existing.kind === kind)) {
      existing.generation = wakeGen;
      return existing.promise;
    }
    if (!this.clients.has(localId)) return Promise.resolve();
    const entry: WakeInFlightEntry = { epoch, kind, generation: wakeGen, promise: Promise.resolve() };
    let done = false;
    const task = (async (): Promise<void> => {
      if (existing) {
        await existing.promise.catch(() => {});
      }
      try {
        if (!this.canWake(entry.generation)) return;
        const currentClient = this.clients.get(localId);
        if (!currentClient) return;
        await run(currentClient);
      } catch (error) {
        if (reportError) {
          const currentClient = this.clients.get(localId);
          if (currentClient) {
            currentClient.status = (error as Error).message || '该环境连接恢复失败';
            this.notify();
          }
        }
      } finally {
        done = true;
        if (this.wakeInFlight.get(localId) === entry) {
          this.wakeInFlight.delete(localId);
        }
      }
    })();
    entry.promise = task;
    if (!done && this.wakeInFlight.get(localId) === existing) {
      this.wakeInFlight.set(localId, entry);
    }
    return task;
  }
  private wakeOne(localId: string, backgroundDurationMs: number, wakeGen: number): Promise<void> {
    return this.wakeClient(localId, 'resume', (client: T3Client) => client.resume(backgroundDurationMs), true, wakeGen);
  }
  handleNetworkPathChange(): void {
    if (this.backgroundedAt > 0 || this.settlePending) return;
    const wakeGen = this.wakeGeneration;
    const ids = this.wakeIds();
    void runBoundedWakeups(
      ids,
      MAX_CONCURRENT_WAKEUPS,
      async (id: string) => {
        if (!this.canWake(wakeGen)) return;
        await this.wakeClient(id, 'network', (client: T3Client) => client.handleNetworkPathChange(), false, wakeGen);
      },
      true
    );
  }
  async resume(onlyIfBackgrounded: boolean = false): Promise<void> {
    const now = Date.now();
    const mode = classifyForegroundWakeup(this.backgroundedAt, now);
    if (onlyIfBackgrounded && mode === 'skip') return;
    const wakeGen = ++this.wakeGeneration;
    const backgroundDurationMs = this.backgroundedAt > 0 ? Math.max(0, now - this.backgroundedAt) : 0;
    this.backgroundedAt = 0;
    const settleDelayMs = foregroundSettleDelayMs(backgroundDurationMs);
    if (settleDelayMs > 0) {
      this.settlePending = true;
      try {
        await new Promise<void>((resolve) => { setTimeout(resolve, settleDelayMs); });
      } finally {
        if (wakeGen === this.wakeGeneration) this.settlePending = false;
      }
      if (!this.canWake(wakeGen)) return;
    }
    const ids = this.wakeIds();
    await runBoundedWakeups(
      ids,
      MAX_CONCURRENT_WAKEUPS,
      async (id: string) => {
        if (!this.canWake(wakeGen)) return;
        await this.wakeOne(id, backgroundDurationMs, wakeGen);
      },
      true
    );
  }
}

export let environments: EnvironmentRegistry | undefined = undefined;
export function prepareEnvironments(filesDir: string): void {
  environments?.shutdown();
  environments = new EnvironmentRegistry(filesDir);
}
