import { awarenessThreadFromRaw } from '../../entry/src/main/ets/protocol/Awareness.ts';

function normalizePath(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('//') ? trimmed.toLowerCase() : trimmed;
}

function asObject(value) {
  return value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null;
}

function parseProject(raw) {
  const row = asObject(raw);
  if (!row || typeof row.id !== 'string' || !row.id) return null;
  return {
    id: row.id,
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : row.id,
    workspaceRoot: typeof row.workspaceRoot === 'string' ? row.workspaceRoot : '',
    repositoryIdentity: asObject(row.repositoryIdentity)
  };
}

// Replicates Core.ts ShellState semantics faithfully:
// - Enrichment snapshots (with resolvedRepositoryIdentityRoots) merge only project repositoryIdentity and NEVER clear threads.
// - thread.updated / thread.removed respect `location` (active vs archived).
// - cursor is strictly monotonic.
function extractThreadMeta(row) {
  const pending = asObject(row.pendingRuntimeRequest);
  const latestMsg = asObject(row.latestVisibleMessage);
  return {
    branch: typeof row.branch === 'string' ? row.branch.trim() : '',
    lastError: typeof row.lastError === 'string' ? row.lastError.trim() : '',
    latestVisibleRole: typeof latestMsg?.role === 'string' ? latestMsg.role.trim() : '',
    latestVisibleText: typeof latestMsg?.text === 'string' ? latestMsg.text.trim() : '',
    hasActionableProposedPlan: row.hasActionableProposedPlan === true,
    pendingRequestKind: typeof pending?.kind === 'string' ? pending.kind.trim() : ''
  };
}

export class BridgeShellState {
  constructor() {
    this.projects = new Map();
    this.threads = new Map();
    this.threadMeta = new Map();
    this.archived = new Map();
    this.cursor = -1;
    this.resumeCursor = -1;
    this.hasSnapshot = false;
    this.liveSynced = false;
    this.waitingForResume = false;
    this.receivedAuthoritativeSnapshot = false;
  }

  getThreadMeta(threadId) {
    return this.threadMeta.get(threadId) || null;
  }

  resetForReconnect() {
    if (this.cursor >= 0) this.resumeCursor = this.cursor;
    this.cursor = -1;
    this.liveSynced = false;
    this.waitingForResume = this.resumeCursor >= 0;
    this.receivedAuthoritativeSnapshot = false;
  }

  clear() {
    this.projects.clear();
    this.threads.clear();
    this.threadMeta.clear();
    this.archived.clear();
    this.cursor = -1;
    this.resumeCursor = -1;
    this.hasSnapshot = false;
    this.liveSynced = false;
    this.waitingForResume = false;
    this.receivedAuthoritativeSnapshot = false;
  }

  apply(frame) {
    const item = asObject(frame);
    if (!item || typeof item.kind !== 'string') return { kind: 'ignored' };

    if (item.kind === 'synchronized') {
      const wasWaiting = this.waitingForResume;
      this.waitingForResume = false;
      const floor = this.cursor >= 0 ? this.cursor : this.resumeCursor;
      if (this.cursor < 0 && this.resumeCursor >= 0) this.cursor = this.resumeCursor;
      if (
        wasWaiting &&
        !this.receivedAuthoritativeSnapshot &&
        typeof item.throughSequence === 'number' &&
        Number.isSafeInteger(item.throughSequence) &&
        item.throughSequence > floor
      ) {
        this.cursor = item.throughSequence;
        this.resumeCursor = item.throughSequence;
      }
      const wasSynced = this.liveSynced;
      if (this.hasSnapshot) this.liveSynced = true;
      return { kind: 'synchronized', becameLiveSynced: !wasSynced && this.liveSynced };
    }

    if (item.kind === 'snapshot') {
      // P0-2: repository identity enrichment snapshot carries threads:[] and must NEVER wipe threads.
      if (item.resolvedRepositoryIdentityRoots !== undefined) {
        const snapshot = asObject(item.snapshot);
        if (snapshot && Array.isArray(snapshot.projects)) {
          for (const rawProject of snapshot.projects) {
            const next = parseProject(rawProject);
            if (!next || !next.repositoryIdentity) continue;
            const current = this.projects.get(next.id);
            if (current && normalizePath(current.workspaceRoot) === normalizePath(next.workspaceRoot)) {
              current.repositoryIdentity = next.repositoryIdentity;
            }
          }
        }
        return { kind: 'enrichment' };
      }

      const snapshot = asObject(item.snapshot);
      if (!snapshot) return { kind: 'ignored' };
      const seq = snapshot.snapshotSequence;
      if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) {
        throw new Error('Invalid snapshotSequence in shell snapshot');
      }
      if (seq < this.cursor) return { kind: 'stale' };

      this.projects.clear();
      if (Array.isArray(snapshot.projects)) {
        for (const rawProject of snapshot.projects) {
          const parsed = parseProject(rawProject);
          if (parsed) this.projects.set(parsed.id, parsed);
        }
      }
      this.threads.clear();
      this.threadMeta.clear();
      if (Array.isArray(snapshot.threads)) {
        for (const rawThread of snapshot.threads) {
          const row = asObject(rawThread);
          if (!row || typeof row.id !== 'string' || !row.id) continue;
          this.threads.set(row.id, awarenessThreadFromRaw(row));
          this.threadMeta.set(row.id, extractThreadMeta(row));
        }
      }
      this.archived.clear();
      if (Array.isArray(snapshot.archivedThreads)) {
        for (const rawThread of snapshot.archivedThreads) {
          const row = asObject(rawThread);
          if (!row || typeof row.id !== 'string' || !row.id) continue;
          this.archived.set(row.id, awarenessThreadFromRaw(row));
        }
      }
      this.cursor = seq;
      this.resumeCursor = seq;
      this.waitingForResume = false;
      this.receivedAuthoritativeSnapshot = true;
      this.hasSnapshot = true;
      this.liveSynced = true;
      return { kind: 'snapshot', sequence: seq };
    }

    if (
      item.kind !== 'project.updated' &&
      item.kind !== 'project.removed' &&
      item.kind !== 'thread.updated' &&
      item.kind !== 'thread.removed'
    ) {
      return { kind: 'ignored' };
    }

    const seq = item.sequence;
    if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 0) {
      throw new Error(`Invalid sequence on ${item.kind}`);
    }
    const floor = this.cursor >= 0 ? this.cursor : this.resumeCursor;
    if (seq <= floor) return { kind: 'stale' };

    let affectedThreadId = '';
    if (item.kind === 'project.updated') {
      const next = parseProject(item.project);
      if (next) this.projects.set(next.id, next);
    } else if (item.kind === 'project.removed') {
      if (typeof item.projectId === 'string') this.projects.delete(item.projectId);
    } else if (item.kind === 'thread.updated') {
      const row = asObject(item.thread);
      if (row && typeof row.id === 'string' && row.id) {
        const parsed = awarenessThreadFromRaw(row);
        affectedThreadId = parsed.id;
        this.threads.delete(parsed.id);
        this.threadMeta.delete(parsed.id);
        this.archived.delete(parsed.id);
        if (item.location === 'active') {
          this.threads.set(parsed.id, parsed);
          this.threadMeta.set(parsed.id, extractThreadMeta(row));
        } else {
          this.archived.set(parsed.id, parsed);
        }
      }
    } else if (item.kind === 'thread.removed') {
      if (typeof item.threadId === 'string' && item.threadId) {
        affectedThreadId = item.threadId;
        if (item.location === 'active') {
          this.threads.delete(item.threadId);
          this.threadMeta.delete(item.threadId);
        } else {
          this.archived.delete(item.threadId);
        }
      }
    }

    this.cursor = seq;
    this.resumeCursor = seq;
    return { kind: item.kind, threadId: affectedThreadId, sequence: seq };
  }
}
