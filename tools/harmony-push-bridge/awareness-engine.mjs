import {
  findTopLevelThreadId,
  isListedThreadLineage,
  projectThreadAwareness,
  resolvePendingSubagentRequests
} from '../../entry/src/main/ets/protocol/Awareness.ts';
import {
  DEFAULT_CONTENT_MODE,
  formatNotificationPayload,
  normalizeContentMode
} from './notification-format.mjs';

export const COMPLETION_CONFIRM_DELAY_MS = 5000;
export const RESTART_TERMINAL_WINDOW_MS = 30 * 60 * 1000;

export class EnvironmentAwarenessEngine {
  constructor(options) {
    this.environmentId = options.environmentId;
    this.environmentLabel = options.environmentLabel || options.environmentId;
    this.shell = options.shell;
    this.stateStore = options.stateStore;
    this.events = options.events || { approval: true, input: true, completed: true, failed: true };
    this.contentMode = normalizeContentMode(options.contentMode || DEFAULT_CONTENT_MODE);
    this.startedAtMs = options.startedAtMs ?? Date.now();
    this.now = options.now || (() => Date.now());
    this.confirmDelayMs = options.confirmDelayMs ?? COMPLETION_CONFIRM_DELAY_MS;
    this.restartTerminalWindowMs = options.restartTerminalWindowMs ?? RESTART_TERMINAL_WINDOW_MS;
    this.onAlert = options.onAlert || (() => {});

    this.initialBaselineDone = false;
    this.phases = new Map();
    this.baselinedKeys = new Set();
    this.threadParentCache = new Map();
    // Map<threadId, { timer, dueAtMs, heldCompletion, runId, dedupeKey }>
    this.pendingConfirmations = new Map();
  }

  dispose() {
    for (const pending of this.pendingConfirmations.values()) {
      if (pending.timer) clearTimeout(pending.timer);
    }
    this.pendingConfirmations.clear();
  }

  // P1 #7: Pause live confirmation timers on disconnect while preserving held completion identity for post-sync verification.
  onDisconnect() {
    for (const pending of this.pendingConfirmations.values()) {
      if (pending.timer) {
        clearTimeout(pending.timer);
        pending.timer = null;
      }
    }
  }

  // P1 #15: Re-verify waiting alerts before a delayed retry sends an already-resolved approval/input.
  isAlertStillRelevant(alert) {
    if (!alert || !alert.threadId) return false;
    if (alert.kind === 'completed' || alert.kind === 'failed') return true;
    const thread = this.shell.threads.get(alert.threadId);
    if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') return false;
    const allThreads = [...this.shell.threads.values()];
    const subagentRequests = resolvePendingSubagentRequests(allThreads);
    const current = this.privateProjectTopThread(thread, subagentRequests, false);
    return current !== null && current.dedupeKey === alert.dedupeKey;
  }

  privateProjectTitle(projectId) {
    const project = this.shell.projects.get(projectId);
    return project ? project.title : '项目';
  }

  privateIsEventAllowed(alertKind) {
    return this.events[alertKind] !== false;
  }

  privateCancelConfirm(threadId) {
    const pending = this.pendingConfirmations.get(threadId);
    if (!pending) return;
    if (pending.timer) clearTimeout(pending.timer);
    this.pendingConfirmations.delete(threadId);
  }

  privateEmit(state) {
    if (!state || !state.alertKind) return;
    if (!this.privateIsEventAllowed(state.alertKind)) return;
    if (this.stateStore.hasSent(state.dedupeKey)) return;
    if (this.baselinedKeys.has(state.dedupeKey)) return;
    const meta = typeof this.shell.getThreadMeta === 'function' ? this.shell.getThreadMeta(state.threadId) : null;
    const assistantText = meta && meta.latestVisibleRole === 'assistant' ? meta.latestVisibleText : '';
    const shellSummary = state.alertKind === 'failed'
      ? (meta?.lastError || assistantText)
      : assistantText;
    const formatContext = {
      mode: this.contentMode,
      kind: state.alertKind,
      environmentLabel: this.environmentLabel,
      projectTitle: state.projectTitle,
      threadTitle: state.threadTitle,
      branch: meta?.branch || '',
      modelTitle: state.modelTitle,
      pendingRequestKind: meta?.pendingRequestKind || '',
      hasActionableProposedPlan: meta?.hasActionableProposedPlan === true,
      richSummary: shellSummary
    };
    const formatted = formatNotificationPayload(formatContext);
    const eventId = state.requestId || state.latestRunId || '';
    this.onAlert({
      environmentId: this.environmentId,
      environmentLabel: this.environmentLabel,
      threadId: state.threadId,
      kind: state.alertKind,
      eventId,
      phase: state.phase,
      dedupeKey: state.dedupeKey,
      notifyId: state.notifyId,
      title: formatted.title,
      body: formatted.body,
      style: formatted.style,
      inboxContent: formatted.inboxContent,
      richSummary: shellSummary,
      formatContext,
      state
    });
  }

  privateProjectTopThread(thread, subagentRequests, ignoreSettledOverride = false) {
    if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') return null;
    if (!isListedThreadLineage(thread)) return null;
    return projectThreadAwareness({
      environmentId: this.environmentId,
      projectTitle: this.privateProjectTitle(thread.projectId),
      thread,
      pendingSubagentRequest: subagentRequests.get(thread.id) ?? null,
      ignoreSettledOverride
    });
  }

  privateScheduleCompletionConfirm(threadId, initialState, delayOverrideMs = undefined) {
    const nowMs = this.now();
    const delayMs = delayOverrideMs !== undefined ? Math.max(0, delayOverrideMs) : this.confirmDelayMs;
    const existing = this.pendingConfirmations.get(threadId);
    if (existing && existing.runId === initialState.latestRunId && existing.dedupeKey === initialState.dedupeKey) {
      existing.heldCompletion = true;
      if (!existing.timer && this.shell.liveSynced) {
        const remaining = Math.max(0, existing.dueAtMs - nowMs);
        existing.timer = setTimeout(() => this.confirmCompletionNow(threadId), remaining);
      }
      return;
    }
    if (existing && existing.timer) clearTimeout(existing.timer);
    const dueAtMs = nowMs + delayMs;
    const timer = this.shell.liveSynced
      ? setTimeout(() => this.confirmCompletionNow(threadId), delayMs)
      : null;
    this.pendingConfirmations.set(threadId, {
      timer,
      dueAtMs,
      heldCompletion: true,
      runId: initialState.latestRunId,
      dedupeKey: initialState.dedupeKey
    });
  }

  confirmCompletionNow(threadId) {
    const pending = this.pendingConfirmations.get(threadId);
    if (!pending) return;
    if (pending.timer) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
    // P1 #7: Never emit confirmation while disconnected / unsynced! Keep pending until synchronized.
    if (!this.shell.liveSynced) return;
    this.pendingConfirmations.delete(threadId);

    const thread = this.shell.threads.get(threadId);
    if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') return;

    const allThreads = [...this.shell.threads.values()];
    const subagentRequests = resolvePendingSubagentRequests(allThreads);
    const current = this.privateProjectTopThread(thread, subagentRequests, false);

    if (current && current.phase === 'completed') {
      this.phases.set(threadId, 'completed');
      this.privateEmit(current);
      return;
    }

    // Parity with AgentAwarenessRelay.ts:660-688:
    // Settled during the hold (same run, not resumed): re-project ignoring settledOverride and still alert completion.
    if (current === null && pending.heldCompletion && thread.settledOverride === 'settled') {
      const unsettled = this.privateProjectTopThread(thread, subagentRequests, true);
      if (unsettled && unsettled.phase === 'completed' &&
        (!pending.runId || unsettled.latestRunId === pending.runId)) {
        this.phases.set(threadId, null);
        this.privateEmit(unsettled);
      }
    }
  }

  onShellApplied(applied) {
    if (!applied || applied.kind === 'ignored' || applied.kind === 'stale' || applied.kind === 'enrichment') {
      return;
    }

    // P1 #7: During reconnect replay (before synchronized), update held completion candidates without emitting yet!
    if (!this.shell.liveSynced) {
      if (this.initialBaselineDone && (applied.kind === 'thread.updated' || applied.kind === 'thread.removed')) {
        this.trackReplayTransition(applied.threadId);
      }
      return;
    }

    if (!this.initialBaselineDone) {
      this.runInitialBaseline();
      return;
    }

    if (applied.kind === 'snapshot' || applied.kind === 'synchronized') {
      this.evaluateAllActiveAfterReconnect();
      return;
    }

    if (applied.kind === 'thread.updated' || applied.kind === 'thread.removed') {
      this.evaluateChangedThread(applied.threadId);
    }
  }

  // Updates pendingConfirmations during pre-synchronized reconnect replay (e.g. running -> completed -> settled).
  trackReplayTransition(changedId) {
    if (!changedId) return;
    const thread = this.shell.threads.get(changedId);
    if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') {
      this.privateCancelConfirm(changedId);
      return;
    }
    if (!isListedThreadLineage(thread)) return;
    const allThreads = [...this.shell.threads.values()];
    const subagentRequests = resolvePendingSubagentRequests(allThreads);
    const nextState = this.privateProjectTopThread(thread, subagentRequests, false);
    const prevPhase = this.phases.get(changedId);
    if (nextState && nextState.phase === 'completed') {
      const hadActive = prevPhase === 'starting' || prevPhase === 'running' ||
        prevPhase === 'waiting_for_approval' || prevPhase === 'waiting_for_input';
      if (hadActive && !this.stateStore.hasSent(nextState.dedupeKey) && !this.baselinedKeys.has(nextState.dedupeKey)) {
        this.privateScheduleCompletionConfirm(changedId, nextState);
      }
      this.phases.set(changedId, 'completed');
    } else if (nextState === null) {
      const pending = this.pendingConfirmations.get(changedId);
      if (!(pending && pending.heldCompletion && thread.settledOverride === 'settled')) {
        this.privateCancelConfirm(changedId);
      }
      this.phases.set(changedId, null);
    } else {
      this.privateCancelConfirm(changedId);
      this.phases.set(changedId, nextState.phase);
    }
  }

  runInitialBaseline() {
    const allThreads = [...this.shell.threads.values()];
    const byId = new Map(allThreads.map((t) => [t.id, t]));
    const subagentRequests = resolvePendingSubagentRequests(allThreads);
    const nowMs = this.now();

    this.phases.clear();
    this.threadParentCache.clear();

    for (const thread of allThreads) {
      if (thread.lineageRelationship === 'subagent' || thread.lineageSideChat) {
        const topId = findTopLevelThreadId(thread, byId);
        if (topId) this.threadParentCache.set(thread.id, topId);
        continue;
      }
      if (!isListedThreadLineage(thread)) continue;
      const state = this.privateProjectTopThread(thread, subagentRequests, false);
      this.phases.set(thread.id, state ? state.phase : null);
      if (!state || !state.alertKind) continue;

      if (state.phase === 'waiting_for_approval' || state.phase === 'waiting_for_input') {
        if (!this.stateStore.hasSent(state.dedupeKey)) {
          this.privateEmit(state);
        }
        continue;
      }

      if (state.phase === 'completed' || state.phase === 'failed') {
        // P2 #18: Use provable latestRunCompletedAt (not updatedAt, which moves on rename/pin/edit).
        const terminalMs = Date.parse(thread.latestRunCompletedAt || '');
        const withinWindow = Number.isFinite(terminalMs) &&
          terminalMs >= this.startedAtMs - this.restartTerminalWindowMs &&
          terminalMs <= nowMs + 60_000;
        if (withinWindow && !this.stateStore.hasSent(state.dedupeKey)) {
          // P1 #7: If a startup completion happened within the last confirmDelayMs, hold for remaining confirmation window!
          const ageMs = nowMs - terminalMs;
          if (state.phase === 'completed' && ageMs >= 0 && ageMs < this.confirmDelayMs) {
            this.privateScheduleCompletionConfirm(thread.id, state, this.confirmDelayMs - ageMs);
          } else {
            this.privateEmit(state);
          }
        } else {
          this.baselinedKeys.add(state.dedupeKey);
        }
      }
    }

    this.initialBaselineDone = true;
  }

  evaluateAllActiveAfterReconnect() {
    const allThreads = [...this.shell.threads.values()];
    const byId = new Map(allThreads.map((t) => [t.id, t]));
    const subagentRequests = resolvePendingSubagentRequests(allThreads);
    const nowMs = this.now();

    this.threadParentCache.clear();
    for (const thread of allThreads) {
      if (thread.lineageRelationship === 'subagent' || thread.lineageSideChat) {
        const topId = findTopLevelThreadId(thread, byId);
        if (topId) this.threadParentCache.set(thread.id, topId);
      }
    }

    // Resume or confirm any paused pending confirmations first against fresh liveSynced state.
    for (const [threadId, pending] of [...this.pendingConfirmations.entries()]) {
      const thread = byId.get(threadId);
      if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') {
        this.privateCancelConfirm(threadId);
        continue;
      }
      const current = this.privateProjectTopThread(thread, subagentRequests, false);
      if (current && current.phase !== 'completed') {
        this.privateCancelConfirm(threadId);
        continue;
      }
      if (current === null && !(pending.heldCompletion && thread.settledOverride === 'settled')) {
        this.privateCancelConfirm(threadId);
        continue;
      }
      const remaining = Math.max(0, pending.dueAtMs - nowMs);
      if (remaining === 0) {
        this.confirmCompletionNow(threadId);
      } else if (!pending.timer) {
        pending.timer = setTimeout(() => this.confirmCompletionNow(threadId), remaining);
      }
    }

    for (const thread of allThreads) {
      if (!isListedThreadLineage(thread)) continue;
      this.evaluateTopThread(thread.id, byId, subagentRequests);
    }
    for (const existingId of [...this.phases.keys()]) {
      if (!byId.has(existingId)) {
        this.phases.delete(existingId);
        this.privateCancelConfirm(existingId);
      }
    }
  }

  evaluateChangedThread(changedId) {
    if (!changedId) return;
    const allThreads = [...this.shell.threads.values()];
    const byId = new Map(allThreads.map((t) => [t.id, t]));
    const subagentRequests = resolvePendingSubagentRequests(allThreads);

    const affected = new Set();
    const cachedParent = this.threadParentCache.get(changedId);
    if (cachedParent) affected.add(cachedParent);

    const current = byId.get(changedId);
    if (!current) {
      this.threadParentCache.delete(changedId);
      affected.add(changedId);
    } else if (current.lineageRelationship === 'subagent' || current.lineageSideChat) {
      const topId = findTopLevelThreadId(current, byId);
      if (topId) {
        this.threadParentCache.set(current.id, topId);
        affected.add(topId);
      } else {
        this.threadParentCache.delete(current.id);
      }
    } else if (isListedThreadLineage(current)) {
      affected.add(current.id);
    }

    for (const topId of affected) {
      this.evaluateTopThread(topId, byId, subagentRequests);
    }
  }

  evaluateTopThread(topId, byId, subagentRequests) {
    const thread = byId.get(topId);
    if (!thread || thread.archivedAt !== '' || thread.deletedAt !== '') {
      this.phases.delete(topId);
      this.privateCancelConfirm(topId);
      return;
    }

    const prevPhase = this.phases.get(topId);
    const nextState = this.privateProjectTopThread(thread, subagentRequests, false);
    const nextPhase = nextState ? nextState.phase : null;
    this.phases.set(topId, nextPhase);

    if (nextState === null) {
      const pending = this.pendingConfirmations.get(topId);
      if (pending && pending.heldCompletion && thread.settledOverride === 'settled') {
        return;
      }
      this.privateCancelConfirm(topId);
      return;
    }

    if (nextState.phase === 'starting' || nextState.phase === 'running') {
      this.privateCancelConfirm(topId);
      return;
    }

    if (nextState.phase === 'waiting_for_approval' || nextState.phase === 'waiting_for_input') {
      this.privateCancelConfirm(topId);
      this.privateEmit(nextState);
      return;
    }

    if (nextState.phase === 'failed') {
      this.privateCancelConfirm(topId);
      const hadActive = prevPhase === 'starting' || prevPhase === 'running' ||
        prevPhase === 'waiting_for_approval' || prevPhase === 'waiting_for_input';
      const terminalMs = Date.parse(thread.latestRunCompletedAt || '');
      const recentTerminal = Number.isFinite(terminalMs) && terminalMs >= this.startedAtMs;
      if (hadActive || recentTerminal) {
        this.privateEmit(nextState);
      } else {
        this.baselinedKeys.add(nextState.dedupeKey);
      }
      return;
    }

    if (nextState.phase === 'completed') {
      if (this.stateStore.hasSent(nextState.dedupeKey) || this.baselinedKeys.has(nextState.dedupeKey)) {
        return;
      }
      const hadActive = prevPhase === 'starting' || prevPhase === 'running' ||
        prevPhase === 'waiting_for_approval' || prevPhase === 'waiting_for_input';
      const terminalMs = Date.parse(thread.latestRunCompletedAt || '');
      const recentTerminal = Number.isFinite(terminalMs) && terminalMs >= this.startedAtMs;
      if (!hadActive && !recentTerminal) {
        this.baselinedKeys.add(nextState.dedupeKey);
        return;
      }
      this.privateScheduleCompletionConfirm(topId, nextState);
    }
  }
}
