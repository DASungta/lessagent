import { TopBar } from './ui/TopBar';
import { GroupCard } from './ui/GroupCard';
import { FormRow } from './ui/FormRow';
import { AppButton } from './ui/AppButton';
import { BadgeTone, StatusBadge } from './ui/StatusBadge';
import { FontSize, LineHeight, Opacity, Radius, Sizes, Space, Weight } from '../common/Theme';
import { EnvironmentEntry } from '../protocol/Environment';
import { ScopedProject } from '../protocol/Projects';
import {
  IssueTrackerBindProjectRequest,
  IssueTrackerConnection,
  IssueTrackerConnectionList,
  IssueTrackerConnectRequest,
  IssueTrackerCredentialField,
  IssueTrackerProjectBinding,
  IssueTrackerScopeOption,
  isIssueAuthorizationError,
  isIssueUnavailableError,
  issueErrorMessage,
  issueSafeWebUrl,
  issueSessionIdentityKey,
  issueTrackerAccountKey,
  issueTrackerAllBindings,
  issueTrackerBindingFor,
  issueTrackerBoundScopes,
  issueTrackerFlatAccounts,
  issueTrackerScopeOptions,
  issueTrackerSummaryText
} from '../protocol/Issues';
import { T3Client } from '../services/T3Client';

interface EnvTrackerSnapshot {
  localId: string;
  environmentId: string;
  label: string;
  ready: boolean;
  supportsIssues: boolean;
  supportsAccounts: boolean;
  canRead: boolean;
  canWrite: boolean;
  loading: boolean;
  error: string;
  list: IssueTrackerConnectionList | undefined;
  revision: number;
}

interface EnvSnapshotOwner {
  ownerClient: T3Client | undefined;
  ownerGen: number;
  ownerEnvId: string;
  ownerSessionRef: Object | undefined;
  ownerSessionSig: string;
}

interface ObservedEnvState {
  signature: string;
  client: T3Client | undefined;
  sessionRef: Object | undefined;
}

interface TrackerAddKindOption {
  tracker: string;
  displayName: string;
  base: IssueTrackerConnection;
}

@Component
export struct IssueTrackerSettingsPanel {
  @Prop @Watch('onEnvironmentsChanged') environments: EnvironmentEntry[] = [];
  @Prop projects: ScopedProject[] = [];
  connectionFor: (localId: string) => T3Client | undefined = () => undefined;
  onOpenExternalLink: (url: string) => void = () => {};
  onBack: () => void = () => {};

  @State envSnapshots: EnvTrackerSnapshot[] = [];
  @State refreshing: boolean = false;
  @State notice: string = '';
  @State selectedLocalId: string = '';
  @State selectedTracker: string = '';
  @State selectedAccountId: string = '';
  @State addingAccount: boolean = false;
  @State tokenDraft: string = '';
  @State fieldDrafts: Record<string, string> = {};
  @State draftSession: number = 0;
  @State saving: boolean = false;
  @State detailError: string = '';
  @State detailNotice: string = '';
  @State expandedProjectId: string = '';
  @State savingProjectIds: Record<string, boolean> = {};
  @State savingEnvLocalIds: Record<string, boolean> = {};

  private alive: boolean = false;
  private pageEpoch: number = 0;
  private detailEpoch: number = 0;
  private detailOwnerClient: T3Client | undefined = undefined;
  private detailOwnerGen: number = -1;
  private detailOwnerEnvId: string = '';
  private detailOwnerSessionRef: Object | undefined = undefined;
  private detailOwnerSessionSig: string = '';
  private refreshingCount: number = 0;
  private bindSeqCounter: number = 0;
  private projectBindSeq: Record<string, number> = {};
  private envSnapshotSeq: Map<string, number> = new Map();
  private envSnapshotOwners: Map<string, EnvSnapshotOwner> = new Map();
  private envWriteQueues: Map<string, Promise<void>> = new Map();
  private envWriteCount: Map<string, number> = new Map();
  private pendingReloadLocalIds: Set<string> = new Set();
  private lastObservedEnvs: Map<string, ObservedEnvState> = new Map();
  private lastEnvSignature: string = '';

  aboutToAppear(): void {
    this.alive = true;
    this.recordObservedEnvs();
    void this.refreshAll();
  }

  aboutToDisappear(): void {
    this.alive = false;
    this.pageEpoch = (this.pageEpoch || 0) + 1;
    this.detailEpoch = (this.detailEpoch || 0) + 1;
    this.pendingReloadLocalIds.clear();
  }

  private onEnvironmentsChanged(): void {
    if (!this.alive) {
      return;
    }
    this.pruneChangedOwnersNow();
    const enabled = this.enabledEnvironments();
    const enabledIds: Set<string> = new Set();
    const toReload: EnvironmentEntry[] = [];
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      enabledIds.add(entry.localId);
      const conn = this.connectionFor(entry.localId);
      const sig = this.computeEnvEntrySignature(entry, conn);
      const sessionRef: Object | undefined = conn !== undefined ? conn.sessionAccess : undefined;
      const prev = this.lastObservedEnvs.get(entry.localId);
      const changed =
        prev === undefined ||
        prev.signature !== sig ||
        prev.client !== conn ||
        prev.sessionRef !== sessionRef;
      if (changed) {
        this.lastObservedEnvs.set(entry.localId, {
          signature: sig,
          client: conn,
          sessionRef
        });
        toReload.push(entry);
      }
    }
    const prevKeys: string[] = Array.from(this.lastObservedEnvs.keys());
    for (let i = 0; i < prevKeys.length; i += 1) {
      if (!enabledIds.has(prevKeys[i])) {
        this.lastObservedEnvs.delete(prevKeys[i]);
      }
    }
    this.lastEnvSignature = this.computeEnvSignature();
    const opPageEpoch = this.pageEpoch || 0;
    for (let i = 0; i < toReload.length; i += 1) {
      const entry = toReload[i];
      if (this.isEnvWriteBusy(entry.localId)) {
        this.pendingReloadLocalIds.add(entry.localId);
      } else {
        this.pendingReloadLocalIds.delete(entry.localId);
        void this.loadEnvironment(entry, opPageEpoch);
      }
    }
  }

  private enabledEnvironments(): EnvironmentEntry[] {
    const result: EnvironmentEntry[] = [];
    for (let i = 0; i < this.environments.length; i += 1) {
      const entry = this.environments[i];
      if (!entry.deleting && entry.enabled !== false) {
        result.push(entry);
      }
    }
    return result;
  }

  private findEnabledEnvironment(localId: string): EnvironmentEntry | undefined {
    const enabled = this.enabledEnvironments();
    for (let i = 0; i < enabled.length; i += 1) {
      if (enabled[i].localId === localId) {
        return enabled[i];
      }
    }
    return undefined;
  }

  private computeEnvEntrySignature(entry: EnvironmentEntry, conn: T3Client | undefined): string {
    return (
      entry.localId +
      '|' +
      entry.environmentId +
      '|' +
      this.clientEnvironmentId(conn) +
      '|' +
      entry.label +
      '|' +
      (conn !== undefined && conn.ready ? '1' : '0') +
      '|' +
      (conn !== undefined && conn.supportsIssues() ? '1' : '0') +
      '|' +
      (conn !== undefined && conn.supportsIssueTrackerAccounts() ? '1' : '0') +
      '|' +
      (conn !== undefined ? String(conn.generationValue()) : '-1') +
      '|' +
      (conn !== undefined ? issueSessionIdentityKey(conn.sessionAccess) : '') +
      '|' +
      (conn !== undefined ? String(conn.canScope('orchestration:read')) : 'u') +
      '|' +
      (conn !== undefined ? String(conn.canScope('settings:write')) : 'u')
    );
  }

  private computeEnvSignature(): string {
    const enabled = this.enabledEnvironments();
    const parts: string[] = [];
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      const conn = this.connectionFor(entry.localId);
      parts.push(this.computeEnvEntrySignature(entry, conn));
    }
    return parts.join(';');
  }

  private recordObservedEnvs(): void {
    const enabled = this.enabledEnvironments();
    const nextObserved: Map<string, ObservedEnvState> = new Map();
    const parts: string[] = [];
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      const conn = this.connectionFor(entry.localId);
      const sig = this.computeEnvEntrySignature(entry, conn);
      nextObserved.set(entry.localId, {
        signature: sig,
        client: conn,
        sessionRef: conn !== undefined ? conn.sessionAccess : undefined
      });
      parts.push(sig);
    }
    this.lastObservedEnvs = nextObserved;
    this.lastEnvSignature = parts.join(';');
  }

  private clientEnvironmentId(conn: T3Client | undefined): string {
    if (conn === undefined) return '';
    return (conn.currentEnvironmentId() || '').trim();
  }

  private snapshotOwnersMap(): Map<string, EnvSnapshotOwner> {
    if (this.envSnapshotOwners === undefined) {
      this.envSnapshotOwners = new Map();
    }
    return this.envSnapshotOwners;
  }

  private setSnapshotOwner(
    localId: string,
    conn: T3Client,
    generation: number,
    envId: string,
    sessionRef: Object | undefined,
    sessionSig: string
  ): void {
    const owners = this.snapshotOwnersMap();
    if (sessionRef === undefined || sessionSig.length === 0) {
      owners.delete(localId);
      return;
    }
    owners.set(localId, {
      ownerClient: conn,
      ownerGen: generation,
      ownerEnvId: envId,
      ownerSessionRef: sessionRef,
      ownerSessionSig: sessionSig
    });
  }

  private clearSnapshotOwner(localId: string): void {
    this.snapshotOwnersMap().delete(localId);
  }

  private snapshotOwnerMatches(
    localId: string,
    conn: T3Client,
    gen: number,
    envId: string,
    sessionRef: Object | undefined,
    sessionSig: string
  ): boolean {
    if (sessionRef === undefined || sessionSig.length === 0) return false;
    const owner = this.snapshotOwnersMap().get(localId);
    if (owner === undefined) return false;
    return (
      owner.ownerClient === conn &&
      owner.ownerGen === gen &&
      owner.ownerEnvId === envId &&
      owner.ownerSessionRef === sessionRef &&
      owner.ownerSessionSig === sessionSig
    );
  }

  private isPageCurrent(
    localId: string,
    conn: T3Client,
    generation: number,
    expectedEnvId: string,
    expectedSessionRef: Object | undefined,
    expectedSessionSig: string,
    opPageEpoch: number
  ): boolean {
    return (
      this.alive &&
      (this.pageEpoch || 0) === opPageEpoch &&
      this.connectionFor(localId) === conn &&
      conn.generationValue() === generation &&
      this.clientEnvironmentId(conn) === expectedEnvId &&
      expectedSessionRef !== undefined &&
      expectedSessionSig.length > 0 &&
      conn.sessionAccess === expectedSessionRef &&
      issueSessionIdentityKey(conn.sessionAccess) === expectedSessionSig
    );
  }

  private isDetailCurrent(
    localId: string,
    conn: T3Client,
    generation: number,
    expectedEnvId: string,
    expectedSessionRef: Object | undefined,
    expectedSessionSig: string,
    opPageEpoch: number,
    opDetailEpoch: number
  ): boolean {
    return (
      this.isPageCurrent(
        localId,
        conn,
        generation,
        expectedEnvId,
        expectedSessionRef,
        expectedSessionSig,
        opPageEpoch
      ) &&
      (this.detailEpoch || 0) === opDetailEpoch
    );
  }

  private nextEnvSnapshotSeq(localId: string): number {
    const next = (this.envSnapshotSeq.get(localId) || 0) + 1;
    this.envSnapshotSeq.set(localId, next);
    return next;
  }

  private isCurrentEnvSnapshotSeq(localId: string, seq: number): boolean {
    return this.envSnapshotSeq.get(localId) === seq;
  }

  private isEnvWriteBusy(localId: string): boolean {
    return localId.length > 0 && ((this.envWriteCount.get(localId) || 0) > 0 || this.savingEnvLocalIds[localId] === true);
  }

  private hasAnyEnvWriteBusy(): boolean {
    return this.envWriteCount.size > 0 || Object.keys(this.savingEnvLocalIds).length > 0;
  }

  private adjustEnvWriteCount(localId: string, delta: number): number {
    const nextCount = Math.max(0, (this.envWriteCount.get(localId) || 0) + delta);
    if (nextCount === 0) {
      this.envWriteCount.delete(localId);
    } else {
      this.envWriteCount.set(localId, nextCount);
    }
    if (!this.alive) return nextCount;
    const nextMap: Record<string, boolean> = {};
    const keys = Object.keys(this.savingEnvLocalIds);
    for (let i = 0; i < keys.length; i += 1) {
      if (this.savingEnvLocalIds[keys[i]] === true && keys[i] !== localId) {
        nextMap[keys[i]] = true;
      }
    }
    if (nextCount > 0) {
      nextMap[localId] = true;
    }
    this.savingEnvLocalIds = nextMap;
    return nextCount;
  }

  private enqueueEnvWrite(localId: string, task: () => Promise<void>): Promise<void> {
    this.adjustEnvWriteCount(localId, 1);
    const previous = this.envWriteQueues.get(localId) || Promise.resolve();
    const run = previous.catch(() => {}).then(async () => {
      try {
        await task();
      } finally {
        const remaining = this.adjustEnvWriteCount(localId, -1);
        if (remaining === 0 && this.pendingReloadLocalIds.delete(localId) && this.alive) {
          const entry = this.findEnabledEnvironment(localId);
          if (entry !== undefined) {
            void this.loadEnvironment(entry, this.pageEpoch || 0);
          }
        }
      }
    });
    const tracked = run.catch(() => {});
    this.envWriteQueues.set(localId, tracked);
    void tracked.then(() => {
      if (this.envWriteQueues.get(localId) === tracked) {
        this.envWriteQueues.delete(localId);
      }
    });
    return run;
  }

  private resetDetailModeState(): void {
    this.detailEpoch = (this.detailEpoch || 0) + 1;
    this.detailOwnerClient = undefined;
    this.detailOwnerGen = -1;
    this.detailOwnerEnvId = '';
    this.detailOwnerSessionRef = undefined;
    this.detailOwnerSessionSig = '';
    this.saving = false;
    this.selectedLocalId = '';
    this.selectedTracker = '';
    this.selectedAccountId = '';
    this.addingAccount = false;
    this.expandedProjectId = '';
    this.tokenDraft = '';
    this.fieldDrafts = {};
    this.detailError = '';
    this.detailNotice = '';
    this.savingProjectIds = {};
    this.draftSession += 1;
  }

  private handleAccessOrUnavailableError(
    localId: string,
    conn: T3Client,
    generation: number,
    errorObj: Object,
    fallbackLabel: string,
    fallbackEnvId: string,
    expectedSeq?: number,
    expectedSessionRef?: Object
  ): boolean {
    const authErr = isIssueAuthorizationError(errorObj);
    const unavailErr = isIssueUnavailableError(errorObj);
    if (!authErr && !unavailErr) {
      return false;
    }
    const sessionMatches = expectedSessionRef === undefined || conn.sessionAccess === expectedSessionRef;
    if (authErr && this.connectionFor(localId) === conn && conn.generationValue() === generation && sessionMatches) {
      void conn.refreshSessionAccess().catch(() => {});
    }
    if (
      !this.alive ||
      this.connectionFor(localId) !== conn ||
      conn.generationValue() !== generation ||
      !sessionMatches
    ) {
      return true;
    }
    if (expectedSeq !== undefined && !this.isCurrentEnvSnapshotSeq(localId, expectedSeq)) {
      return true;
    }
    this.nextEnvSnapshotSeq(localId);
    this.clearSnapshotOwner(localId);
    const prior = this.snapshotFor(localId);
    const label = prior !== undefined ? prior.label : (fallbackLabel || fallbackEnvId || localId);
    const envId = prior !== undefined ? prior.environmentId : fallbackEnvId;
    this.replaceSnapshot({
      localId,
      environmentId: envId,
      label,
      ready: conn.ready,
      supportsIssues: conn.supportsIssues(),
      supportsAccounts: false,
      canRead: false,
      canWrite: false,
      loading: false,
      error: issueErrorMessage(errorObj, '读取议题追踪器失败，请稍后重试。'),
      list: undefined,
      revision: (prior !== undefined ? prior.revision : 0) + 1
    });
    if (this.selectedLocalId === localId) {
      this.resetDetailModeState();
    }
    return true;
  }

  private snapshotFor(localId: string): EnvTrackerSnapshot | undefined {
    for (let i = 0; i < this.envSnapshots.length; i += 1) {
      if (this.envSnapshots[i].localId === localId) {
        return this.envSnapshots[i];
      }
    }
    return undefined;
  }

  private replaceSnapshot(nextSnap: EnvTrackerSnapshot): void {
    const updated: EnvTrackerSnapshot[] = [];
    let replaced = false;
    for (let i = 0; i < this.envSnapshots.length; i += 1) {
      if (this.envSnapshots[i].localId === nextSnap.localId) {
        updated.push(nextSnap);
        replaced = true;
      } else {
        updated.push(this.envSnapshots[i]);
      }
    }
    if (!replaced) {
      updated.push(nextSnap);
    }
    this.envSnapshots = updated;
  }

  private buildInitialSnapshot(entry: EnvironmentEntry, prior: EnvTrackerSnapshot | undefined): EnvTrackerSnapshot {
    const conn = this.connectionFor(entry.localId);
    const ready = conn !== undefined && conn.ready === true;
    const supportsIssues = ready && conn !== undefined && conn.supportsIssues();
    const supportsAccounts = supportsIssues && conn !== undefined && conn.supportsIssueTrackerAccounts();
    const canRead = supportsIssues && conn !== undefined && conn.canScope('orchestration:read') === true;
    const canWrite = supportsIssues && conn !== undefined && conn.canScope('settings:write') === true;
    const generation = conn !== undefined ? conn.generationValue() : -1;
    const liveEnvId = this.clientEnvironmentId(conn);
    const sessionRef: Object | undefined = conn !== undefined ? conn.sessionAccess : undefined;
    const sessionSig = conn !== undefined ? issueSessionIdentityKey(sessionRef) : '';
    const ownerMatches =
      conn !== undefined &&
      ready &&
      supportsIssues &&
      canRead &&
      this.snapshotOwnerMatches(entry.localId, conn, generation, liveEnvId, sessionRef, sessionSig);
    const keepList = ownerMatches && prior !== undefined ? prior.list : undefined;
    if (!ownerMatches) {
      this.clearSnapshotOwner(entry.localId);
      if (this.selectedLocalId === entry.localId) {
        this.resetDetailModeState();
      }
    }
    return {
      localId: entry.localId,
      environmentId: liveEnvId || entry.environmentId,
      label: entry.label || entry.environmentId || entry.localId,
      ready,
      supportsIssues,
      supportsAccounts,
      canRead,
      canWrite,
      loading: ready && supportsIssues && !this.isEnvWriteBusy(entry.localId),
      error: '',
      list: keepList,
      revision: (prior !== undefined ? prior.revision : 0) + 1
    };
  }

  private pruneChangedOwnersNow(): void {
    const enabled = this.enabledEnvironments();
    const enabledById: Map<string, EnvironmentEntry> = new Map();
    for (let i = 0; i < enabled.length; i += 1) {
      enabledById.set(enabled[i].localId, enabled[i]);
    }

    const priorById: Map<string, EnvTrackerSnapshot> = new Map();
    let changed = false;
    for (let i = 0; i < this.envSnapshots.length; i += 1) {
      const snap = this.envSnapshots[i];
      if (!enabledById.has(snap.localId)) {
        this.nextEnvSnapshotSeq(snap.localId);
        this.clearSnapshotOwner(snap.localId);
        this.pendingReloadLocalIds.delete(snap.localId);
        if (this.selectedLocalId === snap.localId) {
          this.resetDetailModeState();
        }
        changed = true;
      } else {
        priorById.set(snap.localId, snap);
      }
    }

    const owners = this.snapshotOwnersMap();
    const ownerKeys: string[] = Array.from(owners.keys());
    for (let i = 0; i < ownerKeys.length; i += 1) {
      const key = ownerKeys[i];
      if (!enabledById.has(key)) {
        this.nextEnvSnapshotSeq(key);
        owners.delete(key);
        this.pendingReloadLocalIds.delete(key);
        if (this.selectedLocalId === key) {
          this.resetDetailModeState();
        }
      }
    }

    if (this.selectedLocalId.length > 0 && !enabledById.has(this.selectedLocalId)) {
      this.resetDetailModeState();
    }

    const nextSnapshots: EnvTrackerSnapshot[] = [];
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      const localId = entry.localId;
      const prior = priorById.get(localId);
      const conn = this.connectionFor(localId);
      const ready = conn !== undefined && conn.ready === true;
      const supportsIssues = ready && conn !== undefined && conn.supportsIssues();
      const supportsAccounts = supportsIssues && conn !== undefined && conn.supportsIssueTrackerAccounts();
      const canRead = supportsIssues && conn !== undefined && conn.canScope('orchestration:read') === true;
      const canWrite = supportsIssues && conn !== undefined && conn.canScope('settings:write') === true;
      const generation = conn !== undefined ? conn.generationValue() : -1;
      const liveEnvId = this.clientEnvironmentId(conn);
      const resolvedEnvId = liveEnvId || entry.environmentId;
      const label = entry.label || entry.environmentId || localId;
      const sessionRef: Object | undefined = conn !== undefined ? conn.sessionAccess : undefined;
      const sessionSig = conn !== undefined ? issueSessionIdentityKey(sessionRef) : '';
      const hasOwner = owners.has(localId);
      const ownerMatches =
        conn !== undefined &&
        ready &&
        supportsIssues &&
        canRead &&
        this.snapshotOwnerMatches(localId, conn, generation, liveEnvId, sessionRef, sessionSig);

      if (prior === undefined) {
        this.clearSnapshotOwner(localId);
        nextSnapshots.push({
          localId,
          environmentId: resolvedEnvId,
          label,
          ready,
          supportsIssues,
          supportsAccounts,
          canRead,
          canWrite,
          loading: ready && supportsIssues && !this.isEnvWriteBusy(localId),
          error: '',
          list: undefined,
          revision: 1
        });
        changed = true;
        continue;
      }

      if (!ownerMatches) {
        const prevObserved = this.lastObservedEnvs.get(localId);
        const currentSig = this.computeEnvEntrySignature(entry, conn);
        const observedChanged =
          prevObserved !== undefined &&
          (prevObserved.signature !== currentSig ||
            prevObserved.client !== conn ||
            prevObserved.sessionRef !== sessionRef);
        const hadDataOrOwner = prior.list !== undefined || hasOwner;
        const lostAccess = !ready || !supportsIssues || !canRead;
        const newlyLostAccess =
          (prior.ready && !ready) ||
          (prior.supportsIssues && !supportsIssues) ||
          (prior.canRead && !canRead);
        if (this.selectedLocalId === localId) {
          this.resetDetailModeState();
        }
        if (hadDataOrOwner || observedChanged || newlyLostAccess) {
          this.clearSnapshotOwner(localId);
          this.nextEnvSnapshotSeq(localId);
        }
        const stateChanged =
          hadDataOrOwner ||
          observedChanged ||
          newlyLostAccess ||
          prior.environmentId !== resolvedEnvId ||
          prior.label !== label ||
          prior.ready !== ready ||
          prior.supportsIssues !== supportsIssues ||
          prior.supportsAccounts !== supportsAccounts ||
          prior.canRead !== canRead ||
          prior.canWrite !== canWrite ||
          (lostAccess && prior.loading && newlyLostAccess);
        if (stateChanged) {
          nextSnapshots.push({
            localId,
            environmentId: resolvedEnvId,
            label,
            ready,
            supportsIssues,
            supportsAccounts,
            canRead,
            canWrite,
            loading: lostAccess || hadDataOrOwner || observedChanged ? false : prior.loading,
            error: hadDataOrOwner || observedChanged || newlyLostAccess ? '' : prior.error,
            list: undefined,
            revision: prior.revision + 1
          });
          changed = true;
        } else {
          nextSnapshots.push(prior);
        }
        continue;
      }

      if (
        prior.environmentId !== resolvedEnvId ||
        prior.label !== label ||
        prior.ready !== ready ||
        prior.supportsIssues !== supportsIssues ||
        prior.supportsAccounts !== supportsAccounts ||
        prior.canRead !== canRead ||
        prior.canWrite !== canWrite
      ) {
        nextSnapshots.push({
          localId,
          environmentId: resolvedEnvId,
          label,
          ready,
          supportsIssues,
          supportsAccounts,
          canRead,
          canWrite,
          loading: prior.loading,
          error: prior.error,
          list: prior.list,
          revision: prior.revision + 1
        });
        changed = true;
      } else {
        nextSnapshots.push(prior);
      }
    }

    if (!changed && nextSnapshots.length === this.envSnapshots.length) {
      for (let i = 0; i < nextSnapshots.length; i += 1) {
        if (nextSnapshots[i].localId !== this.envSnapshots[i].localId) {
          changed = true;
          break;
        }
      }
    } else if (nextSnapshots.length !== this.envSnapshots.length) {
      changed = true;
    }

    if (changed) {
      this.envSnapshots = nextSnapshots;
    }
  }

  private async refreshAll(): Promise<void> {
    this.pageEpoch = (this.pageEpoch || 0) + 1;
    const opPageEpoch = this.pageEpoch;
    this.refreshingCount += 1;
    this.refreshing = true;
    this.notice = '';
    this.pruneChangedOwnersNow();
    const enabled = this.enabledEnvironments();
    const initial: EnvTrackerSnapshot[] = [];
    for (let i = 0; i < enabled.length; i += 1) {
      const entry = enabled[i];
      initial.push(this.buildInitialSnapshot(entry, this.snapshotFor(entry.localId)));
    }
    this.envSnapshots = initial;
    this.recordObservedEnvs();
    try {
      const tasks: Promise<void>[] = [];
      for (let i = 0; i < enabled.length; i += 1) {
        const entry = enabled[i];
        if (this.isEnvWriteBusy(entry.localId)) {
          this.pendingReloadLocalIds.add(entry.localId);
        } else {
          this.pendingReloadLocalIds.delete(entry.localId);
          tasks.push(this.loadEnvironment(entry, opPageEpoch));
        }
      }
      await Promise.all(tasks);
    } finally {
      this.refreshingCount = Math.max(0, this.refreshingCount - 1);
      if (this.alive) {
        this.refreshing = this.refreshingCount > 0;
      }
    }
  }

  private async refreshEnvironment(localId: string): Promise<void> {
    if (this.isEnvWriteBusy(localId)) {
      this.pendingReloadLocalIds.add(localId);
      return;
    }
    const target = this.findEnabledEnvironment(localId);
    if (target === undefined) {
      await this.refreshAll();
      return;
    }
    const opPageEpoch = this.pageEpoch || 0;
    this.refreshingCount += 1;
    this.refreshing = true;
    this.detailError = '';
    this.detailNotice = '';
    this.pendingReloadLocalIds.delete(localId);
    this.replaceSnapshot(this.buildInitialSnapshot(target, this.snapshotFor(localId)));
    try {
      await this.loadEnvironment(target, opPageEpoch);
    } finally {
      this.refreshingCount = Math.max(0, this.refreshingCount - 1);
      if (this.alive) {
        this.refreshing = this.refreshingCount > 0;
      }
    }
  }

  private async loadEnvironment(entry: EnvironmentEntry, opPageEpoch: number = this.pageEpoch || 0): Promise<void> {
    if (!this.alive || (this.pageEpoch || 0) !== opPageEpoch) {
      return;
    }
    const localId = entry.localId;
    const label = entry.label || entry.environmentId || localId;
    const seq = this.nextEnvSnapshotSeq(localId);
    const conn = this.connectionFor(localId);
    const prior = this.snapshotFor(localId);
    const nextRev = (prior !== undefined ? prior.revision : 0) + 1;
    if (conn === undefined || !conn.ready) {
      this.clearSnapshotOwner(localId);
      this.replaceSnapshot({
        localId,
        environmentId: entry.environmentId,
        label,
        ready: false,
        supportsIssues: false,
        supportsAccounts: false,
        canRead: false,
        canWrite: false,
        loading: false,
        error: '',
        list: undefined,
        revision: nextRev
      });
      if (this.selectedLocalId === localId) {
        this.resetDetailModeState();
      }
      return;
    }
    const generation = conn.generationValue();
    if (!conn.supportsIssues()) {
      this.clearSnapshotOwner(localId);
      this.replaceSnapshot({
        localId,
        environmentId: this.clientEnvironmentId(conn) || entry.environmentId,
        label,
        ready: true,
        supportsIssues: false,
        supportsAccounts: false,
        canRead: false,
        canWrite: false,
        loading: false,
        error: '',
        list: undefined,
        revision: nextRev
      });
      if (this.selectedLocalId === localId) {
        this.resetDetailModeState();
      }
      return;
    }
    if (conn.canScope('orchestration:read') === undefined || conn.canScope('settings:write') === undefined) {
      try {
        await conn.refreshSessionAccess();
      } catch (_) {
        // Scope checks below fail closed if access refresh did not confirm scopes.
      }
      if (
        !this.alive ||
        (this.pageEpoch || 0) !== opPageEpoch ||
        this.connectionFor(localId) !== conn ||
        conn.generationValue() !== generation ||
        !this.isCurrentEnvSnapshotSeq(localId, seq)
      ) {
        return;
      }
    }
    const liveEnvId = this.clientEnvironmentId(conn);
    const sessionRef: Object | undefined = conn.sessionAccess;
    const sessionSig = issueSessionIdentityKey(sessionRef);
    const supportsIssues = conn.supportsIssues();
    const supportsAccounts = supportsIssues && conn.supportsIssueTrackerAccounts();
    const canRead = supportsIssues && conn.canScope('orchestration:read') === true;
    const canWrite = supportsIssues && conn.canScope('settings:write') === true;
    if (!supportsIssues || !canRead || sessionRef === undefined || sessionSig.length === 0) {
      this.clearSnapshotOwner(localId);
      this.replaceSnapshot({
        localId,
        environmentId: liveEnvId || entry.environmentId,
        label,
        ready: true,
        supportsIssues,
        supportsAccounts,
        canRead: false,
        canWrite: false,
        loading: false,
        error: '',
        list: undefined,
        revision: nextRev + 1
      });
      if (this.selectedLocalId === localId) {
        this.resetDetailModeState();
      }
      return;
    }
    const latestBeforeFetch = this.snapshotFor(localId);
    const ownerMatchesBeforeFetch = this.snapshotOwnerMatches(
      localId,
      conn,
      generation,
      liveEnvId,
      sessionRef,
      sessionSig
    );
    const keepListBeforeFetch =
      ownerMatchesBeforeFetch && latestBeforeFetch !== undefined ? latestBeforeFetch.list : undefined;
    if (!ownerMatchesBeforeFetch) {
      this.clearSnapshotOwner(localId);
      if (this.selectedLocalId === localId) {
        this.resetDetailModeState();
      }
    }
    this.replaceSnapshot({
      localId,
      environmentId: liveEnvId || entry.environmentId,
      label,
      ready: true,
      supportsIssues: true,
      supportsAccounts,
      canRead: true,
      canWrite,
      loading: true,
      error: '',
      list: keepListBeforeFetch,
      revision: (latestBeforeFetch !== undefined ? latestBeforeFetch.revision : nextRev) + 1
    });
    try {
      const list = await conn.listIssueTrackers();
      if (
        !this.alive ||
        (this.pageEpoch || 0) !== opPageEpoch ||
        this.connectionFor(localId) !== conn ||
        !conn.ready ||
        conn.generationValue() !== generation ||
        this.clientEnvironmentId(conn) !== liveEnvId ||
        conn.sessionAccess !== sessionRef ||
        issueSessionIdentityKey(conn.sessionAccess) !== sessionSig ||
        !conn.supportsIssues() ||
        conn.canScope('orchestration:read') !== true ||
        !this.isCurrentEnvSnapshotSeq(localId, seq)
      ) {
        return;
      }
      this.setSnapshotOwner(localId, conn, generation, liveEnvId, sessionRef, sessionSig);
      const liveEntry = this.findEnabledEnvironment(localId);
      if (liveEntry !== undefined) {
        this.lastObservedEnvs.set(localId, {
          signature: this.computeEnvEntrySignature(liveEntry, conn),
          client: conn,
          sessionRef
        });
      }
      const latestSnap = this.snapshotFor(localId);
      this.replaceSnapshot({
        localId,
        environmentId: liveEnvId || entry.environmentId,
        label,
        ready: conn.ready,
        supportsIssues: conn.supportsIssues(),
        supportsAccounts: conn.supportsIssueTrackerAccounts(),
        canRead: conn.canScope('orchestration:read') === true,
        canWrite: conn.canScope('settings:write') === true,
        loading: false,
        error: '',
        list,
        revision: (latestSnap !== undefined ? latestSnap.revision : nextRev) + 1
      });
    } catch (reason) {
      const errorObj = reason as Object;
      if (
        this.handleAccessOrUnavailableError(
          localId,
          conn,
          generation,
          errorObj,
          label,
          liveEnvId || entry.environmentId,
          seq,
          sessionRef
        )
      ) {
        return;
      }
      if (
        !this.alive ||
        (this.pageEpoch || 0) !== opPageEpoch ||
        this.connectionFor(localId) !== conn ||
        conn.generationValue() !== generation ||
        conn.sessionAccess !== sessionRef ||
        !this.isCurrentEnvSnapshotSeq(localId, seq)
      ) {
        return;
      }
      const errEnvId = this.clientEnvironmentId(conn);
      const errSessionRef: Object | undefined = conn.sessionAccess;
      const errSessionSig = issueSessionIdentityKey(errSessionRef);
      const errCanRead = conn.ready && conn.supportsIssues() && conn.canScope('orchestration:read') === true;
      const errOwnerMatches =
        errCanRead &&
        this.snapshotOwnerMatches(localId, conn, generation, errEnvId, errSessionRef, errSessionSig);
      if (!errOwnerMatches) {
        this.clearSnapshotOwner(localId);
        if (this.selectedLocalId === localId) {
          this.resetDetailModeState();
        }
      }
      const latestSnap = this.snapshotFor(localId);
      this.replaceSnapshot({
        localId,
        environmentId: errEnvId || entry.environmentId,
        label,
        ready: conn.ready,
        supportsIssues: conn.supportsIssues(),
        supportsAccounts: conn.supportsIssues() && conn.supportsIssueTrackerAccounts(),
        canRead: errCanRead,
        canWrite: conn.ready && conn.supportsIssues() && conn.canScope('settings:write') === true,
        loading: false,
        error: issueErrorMessage(errorObj, '读取议题追踪器失败，请稍后重试。'),
        list: errOwnerMatches && latestSnap !== undefined ? latestSnap.list : undefined,
        revision: (latestSnap !== undefined ? latestSnap.revision : nextRev) + 1
      });
    }
  }

  private flatAccountsFor(envSnap: EnvTrackerSnapshot): IssueTrackerConnection[] {
    if (envSnap.list === undefined) return [];
    return issueTrackerFlatAccounts(envSnap.list);
  }

  private boundProjectCount(envSnap: EnvTrackerSnapshot, tracker: IssueTrackerConnection): number {
    if (envSnap.list === undefined) return 0;
    const allBindings = issueTrackerAllBindings(envSnap.list);
    const projectIds = Object.keys(allBindings);
    let count = 0;
    for (let i = 0; i < projectIds.length; i += 1) {
      const scopes = issueTrackerBoundScopes(tracker, allBindings[projectIds[i]]);
      if (scopes.length > 0) {
        count += 1;
      }
    }
    return count;
  }

  private addAccountKindsFor(envSnap: EnvTrackerSnapshot): TrackerAddKindOption[] {
    if (!envSnap.supportsAccounts || !envSnap.canWrite || envSnap.list === undefined) return [];
    const result: TrackerAddKindOption[] = [];
    const seen: Set<string> = new Set();
    const primaryTrackers = envSnap.list.trackers;
    const extraAccounts = envSnap.list.accounts;
    for (let i = 0; i < primaryTrackers.length; i += 1) {
      const tracker = primaryTrackers[i];
      if (seen.has(tracker.tracker)) continue;
      let hasConnected = tracker.connected;
      if (!hasConnected) {
        for (let j = 0; j < extraAccounts.length; j += 1) {
          if (extraAccounts[j].tracker === tracker.tracker && extraAccounts[j].connected) {
            hasConnected = true;
            break;
          }
        }
      }
      if (hasConnected) {
        seen.add(tracker.tracker);
        result.push({
          tracker: tracker.tracker,
          displayName: tracker.displayName,
          base: tracker
        });
      }
    }
    return result;
  }

  private trackerRowTitle(tracker: IssueTrackerConnection): string {
    return tracker.workspace !== undefined && tracker.workspace.length > 0
      ? tracker.displayName + ' · ' + tracker.workspace
      : tracker.displayName;
  }

  private trackerStatusText(tracker: IssueTrackerConnection): string {
    if (!tracker.connected) return '未连接';
    return tracker.account !== null ? '已连接' : '需检查';
  }

  private trackerStatusTone(tracker: IssueTrackerConnection): BadgeTone {
    if (!tracker.connected) return 'neutral';
    return tracker.account !== null ? 'success' : 'warning';
  }

  private isDetailMode(): boolean {
    return this.selectedLocalId.length > 0 && this.selectedTracker.length > 0;
  }

  private selectedEnvSnapshot(): EnvTrackerSnapshot | undefined {
    if (!this.selectedLocalId) return undefined;
    return this.snapshotFor(this.selectedLocalId);
  }

  private isSelectedDetailLiveReadable(): boolean {
    const localId = this.selectedLocalId;
    if (localId.length === 0) return false;
    const conn = this.connectionFor(localId);
    if (
      conn === undefined ||
      conn.ready !== true ||
      !conn.supportsIssues() ||
      conn.canScope('orchestration:read') !== true ||
      conn !== this.detailOwnerClient ||
      conn.generationValue() !== this.detailOwnerGen
    ) {
      return false;
    }
    const liveEnv = this.clientEnvironmentId(conn);
    const liveSessionRef: Object | undefined = conn.sessionAccess;
    const liveSig = issueSessionIdentityKey(liveSessionRef);
    return (
      liveEnv.length > 0 &&
      liveEnv === this.detailOwnerEnvId &&
      liveSessionRef !== undefined &&
      liveSessionRef === this.detailOwnerSessionRef &&
      liveSig.length > 0 &&
      liveSig === this.detailOwnerSessionSig &&
      this.snapshotOwnerMatches(
        localId,
        conn,
        conn.generationValue(),
        liveEnv,
        liveSessionRef,
        liveSig
      )
    );
  }

  private selectedTrackerConnection(): IssueTrackerConnection | undefined {
    const envSnap = this.selectedEnvSnapshot();
    if (envSnap === undefined || envSnap.list === undefined) return undefined;
    if (!this.isSelectedDetailLiveReadable()) return undefined;
    if (this.addingAccount) {
      for (let i = 0; i < envSnap.list.trackers.length; i += 1) {
        if (envSnap.list.trackers[i].tracker === this.selectedTracker) {
          return envSnap.list.trackers[i];
        }
      }
      return undefined;
    }
    const flat = issueTrackerFlatAccounts(envSnap.list);
    for (let i = 0; i < flat.length; i += 1) {
      const item = flat[i];
      const itemAccount = item.accountId !== undefined ? item.accountId : '';
      if (item.tracker === this.selectedTracker && itemAccount === this.selectedAccountId) {
        return item;
      }
    }
    return undefined;
  }

  private detailCanWrite(): boolean {
    const envSnap = this.selectedEnvSnapshot();
    if (envSnap === undefined || !envSnap.ready || !envSnap.supportsIssues || !envSnap.canWrite) return false;
    const conn = this.connectionFor(envSnap.localId);
    return (
      conn !== undefined &&
      conn.ready &&
      conn.supportsIssues() &&
      conn.canScope('settings:write') === true
    );
  }

  private emptyFieldDrafts(fields: IssueTrackerCredentialField[]): Record<string, string> {
    const result: Record<string, string> = {};
    for (let i = 0; i < fields.length; i += 1) {
      result[fields[i].key] = '';
    }
    return result;
  }

  private initialFieldDrafts(tracker: IssueTrackerConnection): Record<string, string> {
    const result: Record<string, string> = {};
    for (let i = 0; i < tracker.credential.fields.length; i += 1) {
      const key = tracker.credential.fields[i].key;
      const savedVal = tracker.fields[key];
      result[key] = typeof savedVal === 'string' ? savedVal : '';
    }
    return result;
  }

  private fieldDraftValue(key: string): string {
    const val = this.fieldDrafts[key];
    return typeof val === 'string' ? val : '';
  }

  private setFieldDraft(key: string, value: string): void {
    const next: Record<string, string> = {};
    const keys = Object.keys(this.fieldDrafts);
    for (let i = 0; i < keys.length; i += 1) {
      next[keys[i]] = this.fieldDrafts[keys[i]];
    }
    next[key] = value;
    this.fieldDrafts = next;
  }

  private setProjectSaving(projectId: string, active: boolean): void {
    const next: Record<string, boolean> = {};
    const keys = Object.keys(this.savingProjectIds);
    for (let i = 0; i < keys.length; i += 1) {
      if (this.savingProjectIds[keys[i]] === true && keys[i] !== projectId) {
        next[keys[i]] = true;
      }
    }
    if (active) {
      next[projectId] = true;
    }
    this.savingProjectIds = next;
  }

  private isProjectSaving(projectId: string): boolean {
    return this.savingProjectIds[projectId] === true;
  }

  private verifyDetailFormOwnerOrReset(localId: string, conn: T3Client | undefined): boolean {
    if (
      localId.length > 0 &&
      this.selectedLocalId === localId &&
      conn !== undefined &&
      this.connectionFor(localId) === conn &&
      conn.ready === true &&
      conn.supportsIssues() &&
      conn === this.detailOwnerClient &&
      conn.generationValue() === this.detailOwnerGen
    ) {
      const liveEnv = this.clientEnvironmentId(conn);
      const liveSessionRef: Object | undefined = conn.sessionAccess;
      const liveSig = issueSessionIdentityKey(liveSessionRef);
      if (
        liveEnv.length > 0 &&
        liveEnv === this.detailOwnerEnvId &&
        liveSessionRef !== undefined &&
        liveSessionRef === this.detailOwnerSessionRef &&
        liveSig.length > 0 &&
        liveSig === this.detailOwnerSessionSig &&
        this.snapshotOwnerMatches(
          localId,
          conn,
          conn.generationValue(),
          liveEnv,
          liveSessionRef,
          liveSig
        )
      ) {
        return true;
      }
    }
    this.pruneChangedOwnersNow();
    if (this.isDetailMode() && (localId.length === 0 || this.selectedLocalId === localId)) {
      this.resetDetailModeState();
    }
    return false;
  }

  private openTrackerDetail(localId: string, tracker: IssueTrackerConnection, addAccount: boolean): void {
    const conn = this.connectionFor(localId);
    if (
      conn === undefined ||
      conn.ready !== true ||
      !conn.supportsIssues() ||
      conn.canScope('orchestration:read') !== true
    ) {
      this.pruneChangedOwnersNow();
      return;
    }
    const generation = conn.generationValue();
    const liveEnv = this.clientEnvironmentId(conn);
    const sessionRef: Object | undefined = conn.sessionAccess;
    const sessionSig = issueSessionIdentityKey(sessionRef);
    if (
      liveEnv.length === 0 ||
      sessionRef === undefined ||
      sessionSig.length === 0 ||
      !this.snapshotOwnerMatches(localId, conn, generation, liveEnv, sessionRef, sessionSig)
    ) {
      this.pruneChangedOwnersNow();
      return;
    }
    this.detailEpoch = (this.detailEpoch || 0) + 1;
    this.detailOwnerClient = conn;
    this.detailOwnerGen = generation;
    this.detailOwnerEnvId = liveEnv;
    this.detailOwnerSessionRef = sessionRef;
    this.detailOwnerSessionSig = sessionSig;
    this.selectedLocalId = localId;
    this.selectedTracker = tracker.tracker;
    this.selectedAccountId = addAccount ? '' : (tracker.accountId !== undefined ? tracker.accountId : '');
    this.addingAccount = addAccount;
    this.expandedProjectId = '';
    this.tokenDraft = '';
    this.detailError = '';
    this.detailNotice = '';
    this.savingProjectIds = {};
    this.fieldDrafts = addAccount
      ? this.emptyFieldDrafts(tracker.credential.fields)
      : this.initialFieldDrafts(tracker);
    this.draftSession += 1;
  }

  private closeDetail(): void {
    this.detailEpoch = (this.detailEpoch || 0) + 1;
    this.detailOwnerClient = undefined;
    this.detailOwnerGen = -1;
    this.detailOwnerEnvId = '';
    this.detailOwnerSessionRef = undefined;
    this.detailOwnerSessionSig = '';
    this.saving = false;
    this.resetDetailModeState();
  }

  private canSubmitCredential(): boolean {
    if (this.saving || this.isEnvWriteBusy(this.selectedLocalId) || !this.detailCanWrite()) return false;
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined) return false;
    if (this.tokenDraft.trim().length === 0) return false;
    for (let i = 0; i < tracker.credential.fields.length; i += 1) {
      const key = tracker.credential.fields[i].key;
      if (this.fieldDraftValue(key).trim().length === 0) {
        return false;
      }
    }
    return true;
  }

  private applyRefreshedList(
    localId: string,
    conn: T3Client,
    generation: number,
    envId: string,
    sessionRef: Object | undefined,
    sessionSig: string,
    list: IssueTrackerConnectionList
  ): void {
    const prior = this.snapshotFor(localId);
    const label = prior !== undefined ? prior.label : localId;
    const resolvedEnvId = envId || (prior !== undefined ? prior.environmentId : '');
    this.setSnapshotOwner(localId, conn, generation, envId, sessionRef, sessionSig);
    this.replaceSnapshot({
      localId,
      environmentId: resolvedEnvId,
      label,
      ready: conn.ready,
      supportsIssues: conn.supportsIssues(),
      supportsAccounts: conn.supportsIssueTrackerAccounts(),
      canRead: conn.canScope('orchestration:read') === true,
      canWrite: conn.canScope('settings:write') === true,
      loading: false,
      error: '',
      list,
      revision: (prior !== undefined ? prior.revision : 0) + 1
    });
  }

  private async submitCredential(): Promise<void> {
    const localId = this.selectedLocalId;
    if (!this.alive || !localId) return;
    const conn = this.connectionFor(localId);
    if (!this.verifyDetailFormOwnerOrReset(localId, conn)) return;
    if (!this.canSubmitCredential()) return;
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined || conn === undefined || !conn.ready || !conn.supportsIssues()) return;
    if (conn.canScope('settings:write') !== true) {
      this.detailError = '当前连接仅可查看，需要 settings:write 权限';
      return;
    }
    const capturedSessionRef: Object | undefined = conn.sessionAccess;
    const expectedSessionSig = issueSessionIdentityKey(capturedSessionRef);
    if (capturedSessionRef === undefined || expectedSessionSig.length === 0) {
      return;
    }
    const token = this.tokenDraft.trim();
    const req: IssueTrackerConnectRequest = {
      tracker: tracker.tracker,
      token
    };
    const wasAdding = this.addingAccount;
    if (wasAdding) {
      req.addAccount = true;
    } else if (tracker.accountId !== undefined && tracker.accountId.length > 0) {
      req.accountId = tracker.accountId;
    }
    if (tracker.credential.fields.length > 0) {
      const fields: Record<string, string> = {};
      for (let i = 0; i < tracker.credential.fields.length; i += 1) {
        const key = tracker.credential.fields[i].key;
        fields[key] = this.fieldDraftValue(key).trim();
      }
      req.fields = fields;
    }
    const priorSnap = this.snapshotFor(localId);
    const fallbackLabel = priorSnap !== undefined ? priorSnap.label : localId;
    const expectedEnvId = this.clientEnvironmentId(conn);
    const fallbackEnvId = expectedEnvId || (priorSnap !== undefined ? priorSnap.environmentId : '');
    const opPageEpoch = this.pageEpoch || 0;
    const opDetailEpoch = this.detailEpoch || 0;
    const generation = conn.generationValue();
    this.saving = true;
    this.savingProjectIds = {};
    this.detailError = '';
    this.detailNotice = '';
    try {
      await this.enqueueEnvWrite(localId, async () => {
        if (
          !this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          ) ||
          this.selectedLocalId !== localId ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('settings:write') !== true
        ) {
          return;
        }
        this.nextEnvSnapshotSeq(localId);
        const saved = await conn.connectIssueTracker(req);
        if (
          this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          )
        ) {
          this.tokenDraft = '';
        }
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true
        ) {
          return;
        }
        const reloadSeq = this.nextEnvSnapshotSeq(localId);
        const refreshed = await conn.listIssueTrackers();
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true ||
          !this.isCurrentEnvSnapshotSeq(localId, reloadSeq)
        ) {
          return;
        }
        this.applyRefreshedList(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          refreshed
        );
        if (
          !this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          )
        ) {
          return;
        }
        const flat = issueTrackerFlatAccounts(refreshed);
        const savedAccountId = saved.accountId !== undefined ? saved.accountId : '';
        let matched: IssueTrackerConnection | undefined = undefined;
        for (let i = 0; i < flat.length; i += 1) {
          const item = flat[i];
          const itemAccount = item.accountId !== undefined ? item.accountId : '';
          if (item.tracker === saved.tracker && itemAccount === savedAccountId) {
            matched = item;
            break;
          }
        }
        if (wasAdding) {
          if (matched !== undefined) {
            this.selectedAccountId = savedAccountId;
            this.addingAccount = false;
            this.fieldDrafts = this.initialFieldDrafts(matched);
            this.draftSession += 1;
            this.detailNotice = '已添加并连接账号';
          } else {
            this.closeDetail();
            this.notice = '已添加并连接账号';
          }
        } else {
          const synced = matched !== undefined ? matched : saved;
          this.fieldDrafts = this.initialFieldDrafts(synced);
          this.draftSession += 1;
          this.detailNotice = '凭证已保存并连接';
        }
      });
    } catch (reason) {
      const errorObj = reason as Object;
      if (
        this.handleAccessOrUnavailableError(
          localId,
          conn,
          generation,
          errorObj,
          fallbackLabel,
          fallbackEnvId,
          undefined,
          capturedSessionRef
        )
      ) {
        return;
      }
      if (
        !this.isDetailCurrent(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          opPageEpoch,
          opDetailEpoch
        )
      ) {
        return;
      }
      this.detailError = issueErrorMessage(errorObj, '连接议题追踪器失败，请检查凭证后重试。');
    } finally {
      if (this.alive && (this.detailEpoch || 0) === opDetailEpoch) {
        this.saving = false;
      }
    }
  }

  private isPinnedDisconnectValid(
    localId: string,
    pinnedClient: T3Client,
    pinnedGen: number,
    pinnedEnvId: string,
    pinnedSessionRef: Object | undefined,
    pinnedSessionSig: string,
    pinnedDetailEpoch: number
  ): boolean {
    return (
      this.alive &&
      (this.detailEpoch || 0) === pinnedDetailEpoch &&
      this.selectedLocalId === localId &&
      this.connectionFor(localId) === pinnedClient &&
      pinnedClient === this.detailOwnerClient &&
      pinnedGen === this.detailOwnerGen &&
      pinnedEnvId === this.detailOwnerEnvId &&
      pinnedSessionRef === this.detailOwnerSessionRef &&
      pinnedSessionSig === this.detailOwnerSessionSig &&
      pinnedClient.ready === true &&
      pinnedClient.supportsIssues() &&
      pinnedClient.generationValue() === pinnedGen &&
      this.clientEnvironmentId(pinnedClient) === pinnedEnvId &&
      pinnedSessionRef !== undefined &&
      pinnedSessionSig.length > 0 &&
      pinnedClient.sessionAccess === pinnedSessionRef &&
      issueSessionIdentityKey(pinnedClient.sessionAccess) === pinnedSessionSig &&
      this.snapshotOwnerMatches(localId, pinnedClient, pinnedGen, pinnedEnvId, pinnedSessionRef, pinnedSessionSig) &&
      pinnedClient.canScope('settings:write') === true
    );
  }

  private confirmDisconnect(): void {
    const localId = this.selectedLocalId;
    if (!this.alive || !localId) {
      return;
    }
    const conn = this.connectionFor(localId);
    if (!this.verifyDetailFormOwnerOrReset(localId, conn)) {
      return;
    }
    const tracker = this.selectedTrackerConnection();
    if (
      this.saving ||
      this.isEnvWriteBusy(localId) ||
      this.addingAccount ||
      tracker === undefined ||
      !tracker.connected
    ) {
      return;
    }
    if (!this.detailCanWrite()) return;
    if (
      conn === undefined ||
      conn.ready !== true ||
      !conn.supportsIssues() ||
      conn.canScope('settings:write') !== true
    ) {
      return;
    }
    const pinnedLocalId = localId;
    const pinnedTracker = tracker.tracker;
    const pinnedAccountId = tracker.accountId;
    const pinnedName = this.trackerRowTitle(tracker);
    const pinnedClient: T3Client = conn;
    const pinnedGen: number = conn.generationValue();
    const pinnedEnvId: string = this.clientEnvironmentId(conn);
    const pinnedSessionRef: Object | undefined = conn.sessionAccess;
    const pinnedSessionSig: string = issueSessionIdentityKey(conn.sessionAccess);
    const pinnedDetailEpoch: number = this.detailEpoch || 0;
    if (pinnedSessionRef === undefined || pinnedSessionSig.length === 0) {
      return;
    }
    AlertDialog.show({
      title: '断开连接？',
      message: '将从服务端移除「' + pinnedName + '」已保存的凭证，之后不再通过该账号拉取议题。',
      primaryButton: { value: '取消', action: () => {} },
      secondaryButton: {
        value: '断开连接',
        fontColor: $r('app.color.danger'),
        action: () => {
          if (
            !this.isPinnedDisconnectValid(
              pinnedLocalId,
              pinnedClient,
              pinnedGen,
              pinnedEnvId,
              pinnedSessionRef,
              pinnedSessionSig,
              pinnedDetailEpoch
            )
          ) {
            return;
          }
          void this.disconnectTracker(
            pinnedLocalId,
            pinnedTracker,
            pinnedAccountId,
            pinnedClient,
            pinnedGen,
            pinnedEnvId,
            pinnedSessionRef,
            pinnedSessionSig,
            pinnedDetailEpoch
          );
        }
      }
    });
  }

  private async disconnectTracker(
    localId: string,
    trackerKind: string,
    accountId: string | undefined,
    pinnedClient: T3Client,
    pinnedGen: number,
    pinnedEnvId: string,
    pinnedSessionRef: Object | undefined,
    pinnedSessionSig: string,
    pinnedDetailEpoch: number
  ): Promise<void> {
    if (!this.alive || !this.verifyDetailFormOwnerOrReset(localId, pinnedClient)) {
      return;
    }
    if (
      this.saving ||
      this.isEnvWriteBusy(localId) ||
      !this.isPinnedDisconnectValid(
        localId,
        pinnedClient,
        pinnedGen,
        pinnedEnvId,
        pinnedSessionRef,
        pinnedSessionSig,
        pinnedDetailEpoch
      )
    ) {
      return;
    }
    const conn = pinnedClient;
    const req: IssueTrackerConnectRequest = {
      tracker: trackerKind,
      token: null
    };
    if (accountId !== undefined && accountId.length > 0) {
      req.accountId = accountId;
    }
    const priorSnap = this.snapshotFor(localId);
    const fallbackLabel = priorSnap !== undefined ? priorSnap.label : localId;
    const expectedEnvId = pinnedEnvId;
    const fallbackEnvId = expectedEnvId || (priorSnap !== undefined ? priorSnap.environmentId : '');
    const capturedSessionRef: Object | undefined = pinnedSessionRef;
    const expectedSessionSig = pinnedSessionSig;
    const opPageEpoch = this.pageEpoch || 0;
    const opDetailEpoch = pinnedDetailEpoch;
    const generation = pinnedGen;
    this.saving = true;
    this.savingProjectIds = {};
    this.detailError = '';
    this.detailNotice = '';
    try {
      await this.enqueueEnvWrite(localId, async () => {
        if (
          !this.isPinnedDisconnectValid(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opDetailEpoch
          ) ||
          (this.pageEpoch || 0) !== opPageEpoch
        ) {
          return;
        }
        this.nextEnvSnapshotSeq(localId);
        await conn.connectIssueTracker(req);
        if (
          this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          )
        ) {
          this.tokenDraft = '';
        }
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true
        ) {
          return;
        }
        const reloadSeq = this.nextEnvSnapshotSeq(localId);
        const refreshed = await conn.listIssueTrackers();
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true ||
          !this.isCurrentEnvSnapshotSeq(localId, reloadSeq)
        ) {
          return;
        }
        this.applyRefreshedList(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          refreshed
        );
        if (
          !this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          )
        ) {
          return;
        }
        const flat = issueTrackerFlatAccounts(refreshed);
        const targetAccount = accountId !== undefined ? accountId : '';
        let stillPresent: IssueTrackerConnection | undefined = undefined;
        for (let i = 0; i < flat.length; i += 1) {
          const item = flat[i];
          const itemAccount = item.accountId !== undefined ? item.accountId : '';
          if (item.tracker === trackerKind && itemAccount === targetAccount) {
            stillPresent = item;
            break;
          }
        }
        if (stillPresent === undefined) {
          this.closeDetail();
          this.notice = '已断开账号连接';
        } else {
          this.expandedProjectId = '';
          this.fieldDrafts = this.initialFieldDrafts(stillPresent);
          this.draftSession += 1;
          this.detailNotice = '已断开连接';
        }
      });
    } catch (reason) {
      const errorObj = reason as Object;
      if (
        this.handleAccessOrUnavailableError(
          localId,
          conn,
          generation,
          errorObj,
          fallbackLabel,
          fallbackEnvId,
          undefined,
          capturedSessionRef
        )
      ) {
        return;
      }
      if (
        !this.isDetailCurrent(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          opPageEpoch,
          opDetailEpoch
        )
      ) {
        return;
      }
      this.detailError = issueErrorMessage(errorObj, '断开连接失败，请稍后重试。');
    } finally {
      if (this.alive && (this.detailEpoch || 0) === opDetailEpoch) {
        this.saving = false;
      }
    }
  }

  private selectedEnvProjects(): ScopedProject[] {
    if (!this.selectedLocalId) return [];
    const tracker = this.selectedTrackerConnection();
    const result: ScopedProject[] = [];
    for (let i = 0; i < this.projects.length; i += 1) {
      const project = this.projects[i];
      if (project.localId !== this.selectedLocalId || project.isScratch) continue;
      if (project.archivedAt && (tracker === undefined || this.boundScopesFor(tracker, project.id).length === 0)) {
        continue;
      }
      result.push(project);
    }
    return result;
  }

  private boundScopesFor(tracker: IssueTrackerConnection, projectId: string): string[] {
    const envSnap = this.selectedEnvSnapshot();
    if (envSnap === undefined || envSnap.list === undefined) return [];
    const allBindings = issueTrackerAllBindings(envSnap.list);
    return issueTrackerBoundScopes(tracker, allBindings[projectId]);
  }

  private boundScopesSummary(tracker: IssueTrackerConnection, boundScopes: string[]): string {
    if (boundScopes.length === 0) return '未绑定';
    const names: string[] = [];
    for (let i = 0; i < boundScopes.length; i += 1) {
      const key = boundScopes[i];
      let label = key;
      for (let j = 0; j < tracker.scopes.length; j += 1) {
        if (tracker.scopes[j].key === key) {
          label = tracker.scopes[j].name;
          break;
        }
      }
      names.push(label);
    }
    return names.join('、');
  }

  private toggleScopeValue(boundScopes: string[], scopeKey: string): string[] {
    const next: string[] = [];
    let removed = false;
    for (let i = 0; i < boundScopes.length; i += 1) {
      if (boundScopes[i] === scopeKey) {
        removed = true;
      } else {
        next.push(boundScopes[i]);
      }
    }
    if (!removed) {
      next.push(scopeKey);
    }
    return next;
  }

  private async updateProjectScopes(projectId: string, nextScopes: string[]): Promise<void> {
    const localId = this.selectedLocalId;
    if (!this.alive || !localId) return;
    const conn = this.connectionFor(localId);
    if (!this.verifyDetailFormOwnerOrReset(localId, conn)) return;
    if (this.saving || this.isProjectSaving(projectId) || this.isEnvWriteBusy(localId)) return;
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined || conn === undefined || !conn.ready || !conn.supportsIssues()) return;
    if (conn.canScope('settings:write') !== true) {
      this.detailError = '当前连接仅可查看，需要 settings:write 权限';
      return;
    }
    const capturedSessionRef: Object | undefined = conn.sessionAccess;
    const expectedSessionSig = issueSessionIdentityKey(capturedSessionRef);
    if (capturedSessionRef === undefined || expectedSessionSig.length === 0) {
      return;
    }
    const currentScopes = this.boundScopesFor(tracker, projectId);
    const binding: IssueTrackerProjectBinding | null = issueTrackerBindingFor(tracker, currentScopes, nextScopes);
    const req: IssueTrackerBindProjectRequest = {
      projectId,
      binding
    };
    if (tracker.accountId !== undefined && tracker.accountId.length > 0) {
      req.accountId = tracker.accountId;
    }
    const priorSnap = this.snapshotFor(localId);
    const fallbackLabel = priorSnap !== undefined ? priorSnap.label : localId;
    const expectedEnvId = this.clientEnvironmentId(conn);
    const fallbackEnvId = expectedEnvId || (priorSnap !== undefined ? priorSnap.environmentId : '');
    const opPageEpoch = this.pageEpoch || 0;
    const opDetailEpoch = this.detailEpoch || 0;
    const generation = conn.generationValue();
    const bindSeq = ++this.bindSeqCounter;
    this.projectBindSeq[projectId] = bindSeq;
    this.setProjectSaving(projectId, true);
    this.detailError = '';
    this.detailNotice = '';
    try {
      await this.enqueueEnvWrite(localId, async () => {
        if (
          !this.isDetailCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch,
            opDetailEpoch
          ) ||
          this.selectedLocalId !== localId ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('settings:write') !== true
        ) {
          return;
        }
        this.nextEnvSnapshotSeq(localId);
        await conn.bindIssueTrackerProject(req);
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true
        ) {
          return;
        }
        const reloadSeq = this.nextEnvSnapshotSeq(localId);
        const refreshed = await conn.listIssueTrackers();
        if (
          !this.isPageCurrent(
            localId,
            conn,
            generation,
            expectedEnvId,
            capturedSessionRef,
            expectedSessionSig,
            opPageEpoch
          ) ||
          conn.sessionAccess !== capturedSessionRef ||
          !conn.ready ||
          !conn.supportsIssues() ||
          conn.canScope('orchestration:read') !== true ||
          !this.isCurrentEnvSnapshotSeq(localId, reloadSeq)
        ) {
          return;
        }
        this.applyRefreshedList(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          refreshed
        );
      });
    } catch (reason) {
      const errorObj = reason as Object;
      if (
        this.handleAccessOrUnavailableError(
          localId,
          conn,
          generation,
          errorObj,
          fallbackLabel,
          fallbackEnvId,
          undefined,
          capturedSessionRef
        )
      ) {
        return;
      }
      if (
        !this.isDetailCurrent(
          localId,
          conn,
          generation,
          expectedEnvId,
          capturedSessionRef,
          expectedSessionSig,
          opPageEpoch,
          opDetailEpoch
        )
      ) {
        return;
      }
      this.detailError = issueErrorMessage(errorObj, '更新项目绑定失败，请稍后重试。');
    } finally {
      if (this.alive && this.projectBindSeq[projectId] === bindSeq) {
        this.setProjectSaving(projectId, false);
      }
    }
  }

  @Builder
  overviewBody() {
    Column({ space: 0 }) {
      TopBar({
        title: '议题追踪器',
        showBack: true,
        backLabel: '返回设置',
        onBack: () => this.onBack()
      }) {
        AppButton({
          label: '刷新',
          kind: 'text',
          compact: true,
          disabled: this.refreshing || this.hasAnyEnvWriteBusy(),
          onTap: () => { void this.refreshAll(); }
        })
      }
      Scroll() {
        Column({ space: 0 }) {
          if (this.notice.length > 0) {
            Text(this.notice)
              .fontSize(FontSize.callout)
              .lineHeight(LineHeight.callout)
              .fontColor($r('app.color.primary_text'))
              .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
              .width('100%')
          }
          if (this.envSnapshots.length === 0) {
            GroupCard() {
              FormRow({
                kind: 'value',
                label: '暂无已启用的环境',
                subtitle: '请先在环境设置中连接并启用服务端。',
                value: '',
                valueMuted: true,
                chevron: false,
                isFirst: true
              })
            }
          } else {
            ForEach(
              this.envSnapshots,
              (envSnap: EnvTrackerSnapshot) => {
                GroupCard({ title: envSnap.label }) {
                  if (!envSnap.ready) {
                    FormRow({
                      kind: 'value',
                      label: '环境未连接',
                      subtitle: '连接该环境后即可查看与配置议题追踪器。',
                      value: '',
                      valueMuted: true,
                      chevron: false,
                      isFirst: true
                    })
                  } else if (!envSnap.supportsIssues) {
                    FormRow({
                      kind: 'value',
                      label: '当前服务端未启用议题能力',
                      value: '',
                      valueMuted: true,
                      chevron: false,
                      isFirst: true
                    })
                  } else if (!envSnap.canRead) {
                    if (envSnap.error.length > 0) {
                      Column({ space: Space.xs }) {
                        Text(envSnap.error)
                          .fontSize(FontSize.callout)
                          .lineHeight(LineHeight.callout)
                          .fontColor($r('app.color.danger'))
                          .width('100%')
                        Row() {
                          AppButton({
                            label: '重试',
                            kind: 'secondary',
                            compact: true,
                            disabled: this.refreshing || this.isEnvWriteBusy(envSnap.localId),
                            onTap: () => { void this.refreshEnvironment(envSnap.localId); }
                          })
                        }.width('100%')
                      }
                      .width('100%')
                      .alignItems(HorizontalAlign.Start)
                      .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                    } else {
                      FormRow({
                        kind: 'value',
                        label: '当前连接无查看议题权限',
                        value: '',
                        valueMuted: true,
                        chevron: false,
                        isFirst: true
                      })
                    }
                  } else if (envSnap.loading && envSnap.list === undefined) {
                    Row({ space: Space.xs }) {
                      LoadingProgress()
                        .width(18)
                        .height(18)
                        .color($r('app.color.muted'))
                      Text('正在读取议题追踪器…')
                        .fontSize(FontSize.body)
                        .lineHeight(LineHeight.body)
                        .fontColor($r('app.color.muted'))
                    }
                    .width('100%')
                    .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                    .constraintSize({ minHeight: Sizes.formRowMin })
                    .alignItems(VerticalAlign.Center)
                  } else if (envSnap.error.length > 0 && envSnap.list === undefined) {
                    Column({ space: Space.xs }) {
                      Text(envSnap.error)
                        .fontSize(FontSize.callout)
                        .lineHeight(LineHeight.callout)
                        .fontColor($r('app.color.danger'))
                        .width('100%')
                      Row() {
                        AppButton({
                          label: '重试',
                          kind: 'secondary',
                          compact: true,
                          disabled: this.refreshing || this.isEnvWriteBusy(envSnap.localId),
                          onTap: () => { void this.refreshEnvironment(envSnap.localId); }
                        })
                      }.width('100%')
                    }
                    .width('100%')
                    .alignItems(HorizontalAlign.Start)
                    .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
                  } else {
                    if (envSnap.error.length > 0) {
                      Text(envSnap.error)
                        .fontSize(FontSize.caption)
                        .lineHeight(LineHeight.caption)
                        .fontColor($r('app.color.danger'))
                        .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xxs })
                        .width('100%')
                    }
                    if (this.flatAccountsFor(envSnap).length === 0) {
                      FormRow({
                        kind: 'value',
                        label: '当前服务端未提供独立议题追踪器',
                        value: '',
                        valueMuted: true,
                        chevron: false,
                        isFirst: true
                      })
                    } else {
                      ForEach(
                        this.flatAccountsFor(envSnap),
                        (item: IssueTrackerConnection, index: number) => {
                          Button({ type: ButtonType.Normal }) {
                            Column({ space: 4 }) {
                              Row({ space: Space.xs }) {
                                Text(this.trackerRowTitle(item))
                                  .fontSize(FontSize.body)
                                  .lineHeight(LineHeight.body)
                                  .fontWeight(Weight.medium)
                                  .fontColor($r('app.color.ink'))
                                  .maxLines(1)
                                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                                  .flexShrink(1)
                                  .layoutWeight(1)
                                Row({ space: Space.xs }) {
                                  StatusBadge({
                                    text: this.trackerStatusText(item),
                                    tone: this.trackerStatusTone(item)
                                  })
                                  Image($r('app.media.ui_chevron_right'))
                                    .width(Sizes.chevron)
                                    .height(Sizes.chevron)
                                    .opacity(0.6)
                                    .accessibilityLevel('no')
                                }
                                .flexShrink(0)
                                .alignItems(VerticalAlign.Center)
                              }
                              .width('100%')
                              .constraintSize({ maxWidth: '100%' })
                              .clip(true)
                              .alignItems(VerticalAlign.Center)
                              Text(issueTrackerSummaryText(item, this.boundProjectCount(envSnap, item)))
                                .fontSize(FontSize.caption)
                                .lineHeight(LineHeight.caption)
                                .fontColor($r('app.color.muted'))
                                .maxLines(2)
                                .textOverflow({ overflow: TextOverflow.Ellipsis })
                                .width('100%')
                            }
                            .width('100%')
                            .alignItems(HorizontalAlign.Start)
                            .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                            .constraintSize({ minHeight: Sizes.listRowMin, maxWidth: '100%' })
                            .clip(true)
                          }
                          .width('100%')
                          .backgroundColor(Color.Transparent)
                          .fontColor($r('app.color.ink'))
                          .border({
                            width: { top: index === 0 ? 0 : Sizes.hairline },
                            color: { top: $r('app.color.separator') }
                          })
                          .accessibilityText(
                            this.trackerRowTitle(item) + '，' + this.trackerStatusText(item)
                          )
                          .onClick(() => this.openTrackerDetail(envSnap.localId, item, false))
                        },
                        (item: IssueTrackerConnection) => JSON.stringify([
                          envSnap.localId,
                          issueTrackerAccountKey(item.tracker, item.accountId),
                          item.displayName,
                          item.workspace || '',
                          item.connected,
                          item.account || '',
                          item.detail || '',
                          this.boundProjectCount(envSnap, item),
                          envSnap.revision
                        ])
                      )
                    }
                    if (this.addAccountKindsFor(envSnap).length > 0) {
                      ForEach(
                        this.addAccountKindsFor(envSnap),
                        (kindOpt: TrackerAddKindOption) => {
                          FormRow({
                            kind: 'value',
                            label: '添加额外账号',
                            subtitle: '连接另一个 ' + kindOpt.displayName + ' 工作区或账号',
                            value: kindOpt.displayName,
                            valueMuted: true,
                            chevron: true,
                            isFirst: false,
                            onTap: () => this.openTrackerDetail(envSnap.localId, kindOpt.base, true)
                          })
                        },
                        (kindOpt: TrackerAddKindOption) => JSON.stringify([
                          'add-account',
                          envSnap.localId,
                          kindOpt.tracker,
                          kindOpt.displayName,
                          envSnap.canWrite,
                          envSnap.revision
                        ])
                      )
                    }
                  }
                }
              },
              (envSnap: EnvTrackerSnapshot) => JSON.stringify([
                envSnap.localId,
                envSnap.environmentId,
                envSnap.label,
                envSnap.ready,
                envSnap.supportsIssues,
                envSnap.supportsAccounts,
                envSnap.canRead,
                envSnap.canWrite,
                envSnap.loading,
                envSnap.error,
                envSnap.revision
              ])
            )
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }

  private detailEnvReady(): boolean {
    const envSnap = this.selectedEnvSnapshot();
    return envSnap !== undefined && envSnap.ready;
  }

  private detailEnvSupportsIssues(): boolean {
    const envSnap = this.selectedEnvSnapshot();
    return envSnap !== undefined && envSnap.supportsIssues;
  }

  private detailEnvCanRead(): boolean {
    const envSnap = this.selectedEnvSnapshot();
    return envSnap !== undefined && envSnap.canRead && this.isSelectedDetailLiveReadable();
  }

  private detailEnvLabel(): string {
    const envSnap = this.selectedEnvSnapshot();
    return envSnap !== undefined ? envSnap.label : '';
  }

  private detailEnvRevision(): number {
    const envSnap = this.selectedEnvSnapshot();
    return envSnap !== undefined ? envSnap.revision : 0;
  }

  private detailTitle(): string {
    const tracker = this.selectedTrackerConnection();
    const base = tracker !== undefined ? tracker.displayName : this.selectedTracker;
    return this.addingAccount ? base + ' · 添加账号' : base;
  }

  private detailHeaderTitle(): string {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? this.trackerRowTitle(tracker) : this.selectedTracker;
  }

  private detailStatusText(): string {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? this.trackerStatusText(tracker) : '未连接';
  }

  private detailStatusTone(): BadgeTone {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? this.trackerStatusTone(tracker) : 'neutral';
  }

  private detailSummaryText(): string {
    const envSnap = this.selectedEnvSnapshot();
    const tracker = this.selectedTrackerConnection();
    if (envSnap === undefined || tracker === undefined) return '';
    return issueTrackerSummaryText(tracker, this.boundProjectCount(envSnap, tracker));
  }

  private detailCredentialFields(): IssueTrackerCredentialField[] {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? tracker.credential.fields : [];
  }

  private detailCredentialLabel(): string {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? tracker.credential.label : 'API Token';
  }

  private detailCredentialHelpUrl(): string | null {
    const tracker = this.selectedTrackerConnection();
    return tracker !== undefined ? issueSafeWebUrl(tracker.credential.helpUrl) : null;
  }

  private detailIsReplacing(): boolean {
    const tracker = this.selectedTrackerConnection();
    return !this.addingAccount && tracker !== undefined && tracker.connected;
  }

  private detailShowProjectBindings(): boolean {
    const tracker = this.selectedTrackerConnection();
    return (
      !this.addingAccount &&
      tracker !== undefined &&
      tracker.connected &&
      tracker.account !== null &&
      tracker.scopes.length > 0
    );
  }

  private detailBindingFootnote(): string {
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined) return '';
    return (
      '为每个项目选择一个或多个 ' +
      tracker.displayName +
      ' ' +
      tracker.scopeNoun +
      '；智能体默认向第一个范围新建议题。'
    );
  }

  private detailBoundScopesFor(projectId: string): string[] {
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined) return [];
    return this.boundScopesFor(tracker, projectId);
  }

  private detailBoundScopesSummary(projectId: string): string {
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined) return '未绑定';
    return this.boundScopesSummary(tracker, this.boundScopesFor(tracker, projectId));
  }

  private detailScopeOptionsFor(projectId: string): IssueTrackerScopeOption[] {
    if (!this.isSelectedDetailLiveReadable()) return [];
    const tracker = this.selectedTrackerConnection();
    if (tracker === undefined) return [];
    return issueTrackerScopeOptions(tracker, this.boundScopesFor(tracker, projectId));
  }

  private toggleExpandedProject(projectId: string): void {
    if (!this.isSelectedDetailLiveReadable()) {
      this.expandedProjectId = '';
      this.pruneChangedOwnersNow();
      if (this.isDetailMode()) {
        this.resetDetailModeState();
      }
      return;
    }
    this.expandedProjectId = this.expandedProjectId === projectId ? '' : projectId;
  }

  private openCredentialHelpLink(rawUrl: string): void {
    if (!this.isSelectedDetailLiveReadable()) {
      this.pruneChangedOwnersNow();
      if (this.isDetailMode()) {
        this.resetDetailModeState();
      }
      return;
    }
    const safeUrl = issueSafeWebUrl(rawUrl);
    if (safeUrl !== null) {
      this.onOpenExternalLink(safeUrl);
    }
  }

  private detailIsPrimaryScope(projectId: string, scopeKey: string): boolean {
    const bound = this.detailBoundScopesFor(projectId);
    return bound.length > 0 && bound[0] === scopeKey;
  }

  @Builder
  detailBody() {
    Column({ space: 0 }) {
      TopBar({
        title: this.detailTitle(),
        subtitle: this.detailEnvLabel(),
        showBack: true,
        backLabel: '返回议题追踪器',
        onBack: () => this.closeDetail()
      }) {
        AppButton({
          label: '刷新',
          kind: 'text',
          compact: true,
          disabled: this.saving || this.refreshing || this.isEnvWriteBusy(this.selectedLocalId),
          onTap: () => { void this.refreshEnvironment(this.selectedLocalId); }
        })
      }
      Scroll() {
        Column({ space: 0 }) {
          if (!this.detailEnvReady()) {
            GroupCard() {
              FormRow({
                kind: 'value',
                label: '环境未连接',
                subtitle: '请先连接该环境后再配置议题追踪器。',
                value: '',
                valueMuted: true,
                chevron: false,
                isFirst: true
              })
            }
          } else if (!this.detailEnvSupportsIssues()) {
            GroupCard() {
              FormRow({
                kind: 'value',
                label: '当前服务端未启用议题能力',
                value: '',
                valueMuted: true,
                chevron: false,
                isFirst: true
              })
            }
          } else if (!this.detailEnvCanRead()) {
            GroupCard() {
              FormRow({
                kind: 'value',
                label: '当前连接无查看议题权限',
                value: '',
                valueMuted: true,
                chevron: false,
                isFirst: true
              })
            }
          } else if (this.selectedTrackerConnection() === undefined) {
            GroupCard() {
              FormRow({
                kind: 'value',
                label: '未找到该议题追踪器',
                subtitle: '可能已断开或服务端配置已变更，请刷新或返回。',
                value: '',
                valueMuted: true,
                chevron: false,
                isFirst: true
              })
            }
          } else {
            if (!this.addingAccount) {
              GroupCard() {
                Column({ space: Space.xxs }) {
                  Row({ space: Space.xs }) {
                    Text(this.detailHeaderTitle())
                      .fontSize(FontSize.body)
                      .lineHeight(LineHeight.body)
                      .fontWeight(Weight.semibold)
                      .fontColor($r('app.color.ink'))
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                      .flexShrink(1)
                      .layoutWeight(1)
                    Row() {
                      StatusBadge({
                        text: this.detailStatusText(),
                        tone: this.detailStatusTone()
                      })
                    }
                    .flexShrink(0)
                  }
                  .width('100%')
                  .constraintSize({ maxWidth: '100%' })
                  .clip(true)
                  .alignItems(VerticalAlign.Center)
                  Text(this.detailSummaryText())
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)
                .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
              }
            }

            if (!this.detailCanWrite()) {
              Text('当前连接仅可查看，需要 settings:write 权限')
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.muted'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
                .width('100%')
            }

            if (this.detailError.length > 0) {
              Text(this.detailError)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.danger'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
                .width('100%')
            }

            if (this.detailNotice.length > 0) {
              Text(this.detailNotice)
                .fontSize(FontSize.callout)
                .lineHeight(LineHeight.callout)
                .fontColor($r('app.color.primary_text'))
                .padding({ left: Space.xxs, right: Space.xxs, top: Space.xs })
                .width('100%')
            }

            GroupCard({
              title: '凭证配置',
              footnote: '凭证仅保存于所选服务端，本机不持久化明文密钥。'
            }) {
              Column({ space: Space.sm }) {
                if (this.detailCredentialFields().length > 0) {
                  ForEach(
                    this.detailCredentialFields(),
                    (field: IssueTrackerCredentialField) => {
                      Column({ space: 4 }) {
                        Text(field.label)
                          .fontSize(FontSize.caption)
                          .lineHeight(LineHeight.caption)
                          .fontColor($r('app.color.muted'))
                          .width('100%')
                        TextInput({
                          text: this.fieldDraftValue(field.key),
                          placeholder: field.placeholder !== null ? field.placeholder : field.label
                        })
                          .width('100%')
                          .constraintSize({ minHeight: 40 })
                          .fontSize(FontSize.body)
                          .fontColor($r('app.color.ink'))
                          .placeholderColor($r('app.color.placeholder'))
                          .backgroundColor($r('app.color.control'))
                          .borderRadius(Radius.tool)
                          .padding({ left: 10, right: 10 })
                          .enabled(this.detailCanWrite() && !this.saving)
                          .opacity(this.detailCanWrite() ? 1 : Opacity.disabled)
                          .accessibilityText(field.label)
                          .onChange((value: string) => {
                            this.setFieldDraft(field.key, value);
                          })
                      }
                      .width('100%')
                      .alignItems(HorizontalAlign.Start)
                    },
                    (field: IssueTrackerCredentialField) => JSON.stringify([
                      this.selectedLocalId,
                      this.selectedTracker,
                      this.selectedAccountId,
                      this.addingAccount,
                      this.draftSession,
                      field.key,
                      field.label,
                      field.placeholder || ''
                    ])
                  )
                }

                Column({ space: 4 }) {
                  Text(this.detailCredentialLabel())
                    .fontSize(FontSize.caption)
                    .lineHeight(LineHeight.caption)
                    .fontColor($r('app.color.muted'))
                    .width('100%')
                  TextInput({
                    text: this.tokenDraft,
                    placeholder: this.detailIsReplacing()
                      ? '已保存，输入新凭证以替换'
                      : ('请输入 ' + this.detailCredentialLabel())
                  })
                    .type(InputType.Password)
                    .enableAutoFill(false)
                    .width('100%')
                    .constraintSize({ minHeight: 40 })
                    .fontSize(FontSize.body)
                    .fontColor($r('app.color.ink'))
                    .placeholderColor($r('app.color.placeholder'))
                    .backgroundColor($r('app.color.control'))
                    .borderRadius(Radius.tool)
                    .padding({ left: 10, right: 10 })
                    .enabled(this.detailCanWrite() && !this.saving)
                    .opacity(this.detailCanWrite() ? 1 : Opacity.disabled)
                    .accessibilityText(this.detailCredentialLabel())
                    .onChange((value: string) => {
                      this.tokenDraft = value;
                    })
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)

                Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.End, alignItems: ItemAlign.Center }) {
                  if (this.detailCredentialHelpUrl() !== null) {
                    Row() {
                      AppButton({
                        label: '获取凭证',
                        kind: 'text',
                        compact: true,
                        onTap: () => {
                          const safeUrl = this.detailCredentialHelpUrl();
                          if (safeUrl !== null) {
                            this.openCredentialHelpLink(safeUrl);
                          }
                        }
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                  }
                  if (this.detailIsReplacing()) {
                    Row() {
                      AppButton({
                        label: '断开连接',
                        kind: 'danger',
                        compact: true,
                        disabled: !this.detailCanWrite() || this.saving || this.isEnvWriteBusy(this.selectedLocalId),
                        onTap: () => this.confirmDisconnect()
                      })
                    }.margin({ right: Space.xs, top: Space.xxs })
                  }
                  Row() {
                    AppButton({
                      label: this.detailIsReplacing() ? '更新凭证' : '连接',
                      kind: 'primary',
                      compact: true,
                      loading: this.saving,
                      disabled: !this.canSubmitCredential(),
                      onTap: () => { void this.submitCredential(); }
                    })
                  }.margin({ top: Space.xxs })
                }.width('100%')
              }
              .width('100%')
              .alignItems(HorizontalAlign.Start)
              .padding({ left: 14, right: 14, top: Space.sm, bottom: Space.sm })
            }

            if (this.detailShowProjectBindings()) {
              GroupCard({
                title: '项目绑定',
                footnote: this.detailBindingFootnote()
              }) {
                if (this.selectedEnvProjects().length === 0) {
                  FormRow({
                    kind: 'value',
                    label: '当前环境暂无可绑定的项目',
                    value: '',
                    valueMuted: true,
                    chevron: false,
                    isFirst: true
                  })
                } else {
                  ForEach(
                    this.selectedEnvProjects(),
                    (project: ScopedProject, index: number) => {
                      Column({ space: 0 }) {
                        Button({ type: ButtonType.Normal }) {
                          Row({ space: Space.xs }) {
                            Column({ space: 2 }) {
                              Text(project.label)
                                .fontSize(FontSize.body)
                                .lineHeight(LineHeight.body)
                                .fontWeight(Weight.medium)
                                .fontColor($r('app.color.ink'))
                                .maxLines(1)
                                .textOverflow({ overflow: TextOverflow.Ellipsis })
                                .width('100%')
                              Text(this.detailBoundScopesSummary(project.id))
                                .fontSize(FontSize.caption)
                                .lineHeight(LineHeight.caption)
                                .fontColor(
                                  this.detailBoundScopesFor(project.id).length > 0
                                    ? $r('app.color.primary_text')
                                    : $r('app.color.muted')
                                )
                                .maxLines(1)
                                .textOverflow({ overflow: TextOverflow.Ellipsis })
                                .width('100%')
                            }
                            .layoutWeight(1)
                            .flexShrink(1)
                            .alignItems(HorizontalAlign.Start)

                            Row({ space: Space.xs }) {
                              if (this.isProjectSaving(project.id)) {
                                LoadingProgress()
                                  .width(16)
                                  .height(16)
                                  .color($r('app.color.muted'))
                              }
                              Image(
                                this.expandedProjectId === project.id
                                  ? $r('app.media.ui_chevron_down')
                                  : $r('app.media.ui_chevron_right')
                              )
                                .width(Sizes.chevron)
                                .height(Sizes.chevron)
                                .opacity(0.6)
                                .accessibilityLevel('no')
                            }
                            .flexShrink(0)
                            .alignItems(VerticalAlign.Center)
                          }
                          .width('100%')
                          .constraintSize({ minHeight: Sizes.formRowMin, maxWidth: '100%' })
                          .clip(true)
                          .padding({ left: 14, right: 14, top: Space.xs, bottom: Space.xs })
                          .alignItems(VerticalAlign.Center)
                        }
                        .width('100%')
                        .backgroundColor(Color.Transparent)
                        .fontColor($r('app.color.ink'))
                        .border({
                          width: { top: index === 0 ? 0 : Sizes.hairline },
                          color: { top: $r('app.color.separator') }
                        })
                        .accessibilityText(project.label + '，' + this.detailBoundScopesSummary(project.id))
                        .onClick(() => {
                          this.toggleExpandedProject(project.id);
                        })

                        if (this.expandedProjectId === project.id) {
                          Column({ space: 0 }) {
                            Button({ type: ButtonType.Normal }) {
                              Row({ space: Space.xs }) {
                                Text('未绑定')
                                  .fontSize(FontSize.callout)
                                  .lineHeight(LineHeight.callout)
                                  .fontColor($r('app.color.ink'))
                                  .maxLines(1)
                                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                                  .flexShrink(1)
                                  .layoutWeight(1)
                                Text(this.detailBoundScopesFor(project.id).length === 0 ? '✓' : '')
                                  .fontSize(FontSize.body)
                                  .fontWeight(Weight.semibold)
                                  .fontColor($r('app.color.primary_text'))
                                  .width(20)
                                  .textAlign(TextAlign.End)
                                  .flexShrink(0)
                                  .accessibilityLevel('no')
                              }
                              .width('100%')
                              .constraintSize({ minHeight: 42, maxWidth: '100%' })
                              .clip(true)
                              .padding({ left: 24, right: 14, top: 6, bottom: 6 })
                              .alignItems(VerticalAlign.Center)
                            }
                            .width('100%')
                            .backgroundColor($r('app.color.control'))
                            .fontColor($r('app.color.ink'))
                            .enabled(
                              this.detailCanWrite() &&
                                !this.saving &&
                                !this.isProjectSaving(project.id) &&
                                !this.isEnvWriteBusy(this.selectedLocalId)
                            )
                            .opacity(
                              this.detailCanWrite() &&
                                !this.isProjectSaving(project.id) &&
                                !this.isEnvWriteBusy(this.selectedLocalId)
                                ? 1
                                : Opacity.disabled
                            )
                            .border({
                              width: { top: Sizes.hairline },
                              color: { top: $r('app.color.separator') }
                            })
                            .accessibilityText(
                              '未绑定' + (this.detailBoundScopesFor(project.id).length === 0 ? '，已选中' : '')
                            )
                            .onClick(() => {
                              if (this.detailBoundScopesFor(project.id).length > 0) {
                                void this.updateProjectScopes(project.id, []);
                              }
                            })

                            ForEach(
                              this.detailScopeOptionsFor(project.id),
                              (opt: IssueTrackerScopeOption) => {
                                Button({ type: ButtonType.Normal }) {
                                  Row({ space: Space.xs }) {
                                    Text(opt.name === opt.key ? opt.name : (opt.name + ' (' + opt.key + ')'))
                                      .fontSize(FontSize.callout)
                                      .lineHeight(LineHeight.callout)
                                      .fontColor($r('app.color.ink'))
                                      .maxLines(1)
                                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                                      .flexShrink(1)
                                      .layoutWeight(1)
                                    Row({ space: Space.xs }) {
                                      if (this.detailIsPrimaryScope(project.id, opt.key)) {
                                        StatusBadge({ text: '主范围', tone: 'info' })
                                      }
                                      Text(this.detailBoundScopesFor(project.id).includes(opt.key) ? '✓' : '')
                                        .fontSize(FontSize.body)
                                        .fontWeight(Weight.semibold)
                                        .fontColor($r('app.color.primary_text'))
                                        .width(20)
                                        .textAlign(TextAlign.End)
                                        .accessibilityLevel('no')
                                    }
                                    .flexShrink(0)
                                    .alignItems(VerticalAlign.Center)
                                  }
                                  .width('100%')
                                  .constraintSize({ minHeight: 42, maxWidth: '100%' })
                                  .clip(true)
                                  .padding({ left: 24, right: 14, top: 6, bottom: 6 })
                                  .alignItems(VerticalAlign.Center)
                                }
                                .width('100%')
                                .backgroundColor($r('app.color.control'))
                                .fontColor($r('app.color.ink'))
                                .enabled(
                                  this.detailCanWrite() &&
                                    !this.saving &&
                                    !this.isProjectSaving(project.id) &&
                                    !this.isEnvWriteBusy(this.selectedLocalId) &&
                                    opt.addable
                                )
                                .opacity(
                                  this.detailCanWrite() &&
                                    !this.isProjectSaving(project.id) &&
                                    !this.isEnvWriteBusy(this.selectedLocalId) &&
                                    opt.addable
                                    ? 1
                                    : Opacity.disabled
                                )
                                .border({
                                  width: { top: Sizes.hairline },
                                  color: { top: $r('app.color.separator') }
                                })
                                .accessibilityText(
                                  (opt.name === opt.key ? opt.name : (opt.name + ' ' + opt.key)) +
                                    (this.detailBoundScopesFor(project.id).includes(opt.key) ? '，已选中' : '')
                                )
                                .onClick(() => {
                                  const current = this.detailBoundScopesFor(project.id);
                                  const next = this.toggleScopeValue(current, opt.key);
                                  void this.updateProjectScopes(project.id, next);
                                })
                              },
                              (opt: IssueTrackerScopeOption) => JSON.stringify([
                                this.selectedLocalId,
                                this.selectedTracker,
                                this.selectedAccountId,
                                project.id,
                                opt.key,
                                opt.name,
                                opt.addable,
                                this.detailBoundScopesFor(project.id),
                                this.isProjectSaving(project.id),
                                this.isEnvWriteBusy(this.selectedLocalId),
                                this.detailCanWrite(),
                                this.detailEnvRevision()
                              ])
                            )
                          }
                          .width('100%')
                        }
                      }
                      .width('100%')
                    },
                    (project: ScopedProject) => JSON.stringify([
                      this.selectedLocalId,
                      this.selectedTracker,
                      this.selectedAccountId,
                      project.id,
                      project.label,
                      this.expandedProjectId === project.id,
                      this.isProjectSaving(project.id),
                      this.isEnvWriteBusy(this.selectedLocalId),
                      this.detailBoundScopesFor(project.id),
                      this.detailCanWrite(),
                      this.detailEnvRevision()
                    ])
                  )
                }
              }
            }
          }
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .padding({ left: Space.sm, right: Space.sm, bottom: Space.lg })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.TopStart)
      .edgeEffect(EdgeEffect.Spring, { alwaysEnabled: true })
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.group'))
    .foregroundColor($r('app.color.ink'))
  }

  build() {
    if (this.isDetailMode()) {
      this.detailBody()
    } else {
      this.overviewBody()
    }
  }
}
