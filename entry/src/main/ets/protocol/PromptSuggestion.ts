// Upstream OrchestrationV2PromptSuggestion & packages/shared/src/promptLinks.ts parity.

export const PROMPT_SUGGESTION_SUBSCRIBE_METHOD: string = 'orchestration.subscribePromptSuggestion';
export const PROMPT_LINK_MAX_PROMPT_LENGTH: number = 8000;

export interface PromptSuggestion {
  runId: string;
  text: string;
}

export interface PromptSuggestionEvent {
  valid: boolean;
  suggestion: PromptSuggestion | null;
  threadId: string;
}

export interface LinkedPrompt {
  text: string;
  hiddenCharacters: number;
}

export type PromptLinkValidationError = 'prompt-too-long' | 'prompt-only-hidden';

export interface LinkedPromptValidationResult {
  ok: boolean;
  value: LinkedPrompt | null;
  error?: PromptLinkValidationError;
}

// Hidden characters let models read instructions invisible to the person reviewing the prompt.
const HIDDEN_CHARACTERS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0D\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]/gu;

function isEmojiPart(codePoint: number | undefined): boolean {
  return (
    codePoint !== undefined &&
    ((codePoint >= 0x1f000 && codePoint <= 0x1faff) ||
      (codePoint >= 0x2190 && codePoint <= 0x2bff) ||
      codePoint === 0xfe0f)
  );
}

const SLASH_COMMAND_PATTERN = /^\/[^\s/]+(?:\s|$)/u;

function trimLinkedMessageText(value: string): string {
  const trimmed = value.replace(/^\s*\n/u, '').trimEnd();
  const body = trimmed.trimStart();
  return trimmed.includes('\n') && !SLASH_COMMAND_PATTERN.test(body) ? trimmed : body;
}

/**
 * Strips invisible/control characters (preserving valid emoji ZWJ sequences) and trims edges,
 * matching upstream `packages/shared/src/promptLinks.ts` `sanitizeLinkedPrompt`.
 */
export function sanitizeLinkedPrompt(raw: string): LinkedPrompt {
  let hiddenCharacters = 0;
  const source = typeof raw === 'string' ? raw : '';
  const stripped = source
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(HIDDEN_CHARACTERS, (): string => {
      hiddenCharacters += 1;
      return '';
    });
  const visible: string[] = Array.from(stripped);
  const kept: string[] = [];
  for (let index = 0; index < visible.length; index += 1) {
    const character = visible[index];
    if (character !== '\u200D') {
      kept.push(character);
      continue;
    }
    const prevCodePoint = index > 0 ? visible[index - 1].codePointAt(0) : undefined;
    const nextCodePoint = index + 1 < visible.length ? visible[index + 1].codePointAt(0) : undefined;
    const keepJoiner = isEmojiPart(prevCodePoint) && isEmojiPart(nextCodePoint);
    if (keepJoiner) {
      kept.push(character);
    } else {
      hiddenCharacters += 1;
    }
  }
  return {
    text: trimLinkedMessageText(kept.join('')),
    hiddenCharacters
  };
}

export function validateLinkedPrompt(raw: string): LinkedPromptValidationResult {
  if (raw.length > PROMPT_LINK_MAX_PROMPT_LENGTH) {
    return { ok: false, value: null, error: 'prompt-too-long' };
  }
  const sanitized = sanitizeLinkedPrompt(raw);
  if (sanitized.text.length === 0 && sanitized.hiddenCharacters > 0) {
    return { ok: false, value: null, error: 'prompt-only-hidden' };
  }
  return { ok: true, value: sanitized.text.length > 0 ? sanitized : null };
}

function asObject(value: Object | null | undefined): Record<string, Object> | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return value as Record<string, Object>;
}

function hasOwnField(row: Record<string, Object>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(row, key);
}

/**
 * Parses upstream `OrchestrationV2PromptSuggestion` (`null | { runId: string; text: string }`).
 */
export function parsePromptSuggestion(raw: Object | null | undefined): PromptSuggestion | null {
  const row = asObject(raw);
  if (row === undefined) return null;
  const runId = typeof row.runId === 'string' ? row.runId.trim() : '';
  const textValue = typeof row.text === 'string' ? row.text.trim() : '';
  if (!runId || !textValue) return null;
  return { runId, text: textValue };
}

function parseInnerSuggestionValue(
  inner: Object | null | undefined,
  threadId: string
): PromptSuggestionEvent {
  if (inner === null) {
    return { valid: true, suggestion: null, threadId };
  }
  const innerRow = asObject(inner);
  if (innerRow === undefined) {
    return { valid: false, suggestion: null, threadId: '' };
  }
  const hasRunId = typeof innerRow.runId === 'string' && innerRow.runId.trim().length > 0;
  const hasText = typeof innerRow.text === 'string';
  if (!hasRunId || !hasText) {
    return { valid: false, suggestion: null, threadId: '' };
  }
  const parsed = parsePromptSuggestion(innerRow);
  return { valid: true, suggestion: parsed, threadId };
}

/**
 * Parses a stream frame emitted by `orchestration.subscribePromptSuggestion`.
 * Supports both raw `OrchestrationV2PromptSuggestion` (`null | { runId, text }`)
 * and envelope forms (`{ suggestion, threadId? }`, `{ value, threadId? }`, `{ payload, threadId? }`).
 */
export function parsePromptSuggestionEvent(raw: Object | null | undefined): PromptSuggestionEvent {
  if (raw === null) {
    return { valid: true, suggestion: null, threadId: '' };
  }
  const row = asObject(raw);
  if (row === undefined) {
    return { valid: false, suggestion: null, threadId: '' };
  }
  const threadId = typeof row.threadId === 'string' ? row.threadId.trim() : '';
  if (hasOwnField(row, 'runId') || hasOwnField(row, 'text')) {
    return parseInnerSuggestionValue(row, threadId);
  }
  if (hasOwnField(row, 'suggestion')) {
    return parseInnerSuggestionValue(row.suggestion as Object | null | undefined, threadId);
  }
  if (hasOwnField(row, 'value')) {
    return parseInnerSuggestionValue(row.value as Object | null | undefined, threadId);
  }
  if (hasOwnField(row, 'payload')) {
    return parseInnerSuggestionValue(row.payload as Object | null | undefined, threadId);
  }
  return { valid: false, suggestion: null, threadId: '' };
}

/**
 * Subscribes only when prompt suggestions are enabled (default on unless `false`),
 * the app is in foreground, the environment connection is ready, and a valid thread ID is active.
 */
export function shouldSubscribePromptSuggestion(
  enabled: boolean | undefined,
  foreground: boolean,
  ready: boolean,
  threadId: string
): boolean {
  return (
    enabled !== false &&
    foreground === true &&
    ready === true &&
    typeof threadId === 'string' &&
    threadId.trim().length > 0
  );
}

/**
 * Extracts a thread ID from a composite scope key such as `localId:threadId`,
 * `localId:threadId:generation`, `envId\0threadId`, `envId|threadId`, or a bare `threadId`.
 */
export function extractThreadIdFromScopeKey(scopeKey: string): string {
  const trimmed = typeof scopeKey === 'string' ? scopeKey.trim() : '';
  if (!trimmed) return '';
  if (trimmed.includes('\u0000')) {
    const parts = trimmed.split('\u0000');
    return (parts[1] || '').trim();
  }
  if (trimmed.includes('|')) {
    const parts = trimmed.split('|');
    return (parts[1] || '').trim();
  }
  if (trimmed.includes(':')) {
    const parts = trimmed.split(':');
    if (parts.length === 2) return parts[1].trim();
    if (parts.length >= 3 && /^\d+$/.test(parts[parts.length - 1])) {
      return parts.slice(1, -1).join(':').trim();
    }
    return parts.slice(1).join(':').trim();
  }
  return trimmed;
}

/**
 * Normalizes a composite scope key (which may carry trailing connection generation /
 * `scheduledConnectionKey` segments) into a stable per-thread scope identity so
 * reconnects and remounts do not lose dismissed/accepted prompt suggestions.
 */
export function canonicalPromptSuggestionScopeKey(scopeKey: string, threadId: string): string {
  const explicitTid = typeof threadId === 'string' ? threadId.trim() : '';
  const raw = typeof scopeKey === 'string' ? scopeKey.trim() : '';
  const resolvedTid = explicitTid || extractThreadIdFromScopeKey(raw);
  if (!resolvedTid) return raw;
  if (!raw || raw === resolvedTid) return resolvedTid;
  if (raw.includes('\u0000')) {
    const prefix = (raw.split('\u0000')[0] || '').trim();
    return prefix ? prefix + ':' + resolvedTid : resolvedTid;
  }
  if (raw.includes('|')) {
    const prefix = (raw.split('|')[0] || '').trim();
    return prefix ? prefix + ':' + resolvedTid : resolvedTid;
  }
  const marker = ':' + resolvedTid;
  const markerIdx = raw.indexOf(marker);
  if (markerIdx > 0) {
    const afterIdx = markerIdx + marker.length;
    if (afterIdx === raw.length || raw.charAt(afterIdx) === ':') {
      const prefix = raw.slice(0, markerIdx).trim();
      return prefix ? prefix + ':' + resolvedTid : resolvedTid;
    }
  }
  if (raw.includes(':')) {
    const prefix = (raw.split(':')[0] || '').trim();
    return prefix ? prefix + ':' + resolvedTid : resolvedTid;
  }
  return resolvedTid;
}

const DISMISSED_PROMPT_SUGGESTIONS_MAX: number = 256;
const dismissedPromptSuggestionKeys: string[] = [];

export function promptSuggestionDismissKey(scopeKey: string, threadId: string, runId: string): string {
  const cleanRunId = typeof runId === 'string' ? runId.trim() : '';
  if (!cleanRunId) return '';
  const canonical = canonicalPromptSuggestionScopeKey(scopeKey, threadId);
  return canonical ? canonical + '\u0000' + cleanRunId : cleanRunId;
}

export function markPromptSuggestionDismissed(scopeKey: string, threadId: string, runId: string): void {
  const key = promptSuggestionDismissKey(scopeKey, threadId, runId);
  if (!key) return;
  const existingIdx = dismissedPromptSuggestionKeys.indexOf(key);
  if (existingIdx >= 0) {
    dismissedPromptSuggestionKeys.splice(existingIdx, 1);
  }
  dismissedPromptSuggestionKeys.push(key);
  while (dismissedPromptSuggestionKeys.length > DISMISSED_PROMPT_SUGGESTIONS_MAX) {
    dismissedPromptSuggestionKeys.shift();
  }
}

export function isPromptSuggestionDismissed(scopeKey: string, threadId: string, runId: string): boolean {
  const key = promptSuggestionDismissKey(scopeKey, threadId, runId);
  return key.length > 0 && dismissedPromptSuggestionKeys.includes(key);
}

export function clearDismissedPromptSuggestions(): void {
  dismissedPromptSuggestionKeys.length = 0;
}

export interface PromptSuggestionRunEligibility {
  hasRunState: boolean;
  completed: boolean;
  eligibleRunId: string;
}

const ACTIVE_RUN_STATUSES: string[] = ['preparing', 'queued', 'starting', 'running', 'waiting'];

function runStringField(run: Record<string, Object>, key: string): string {
  const value = run[key];
  return typeof value === 'string' ? value.trim() : '';
}

function isSkippedNonExecutedRun(run: Record<string, Object>): boolean {
  const status = runStringField(run, 'status');
  if (status === 'rolled_back') return true;
  if (status === 'cancelled' && runStringField(run, 'startedAt').length === 0) return true;
  return false;
}

/**
 * Mirrors upstream `offeredPromptSuggestion`: a suggestion is only eligible while its `runId`
 * matches the thread's latest kept executed run and that run is `completed` (with no active run).
 */
export function resolvePromptSuggestionRunEligibility(
  runs: Record<string, Object>[] | undefined,
  shellLatestRunId: string,
  shellStatus: string,
  hasLoadedRuns: boolean
): PromptSuggestionRunEligibility {
  const cleanShellRunId = typeof shellLatestRunId === 'string' ? shellLatestRunId.trim() : '';
  const cleanShellStatus = typeof shellStatus === 'string' ? shellStatus.trim() : '';
  const runList = Array.isArray(runs) ? runs : [];

  if (runList.length > 0) {
    for (let i = 0; i < runList.length; i += 1) {
      const status = runStringField(runList[i], 'status');
      if (ACTIVE_RUN_STATUSES.includes(status)) {
        return { hasRunState: true, completed: false, eligibleRunId: '' };
      }
    }
    let latestKept: Record<string, Object> | undefined = undefined;
    for (let i = runList.length - 1; i >= 0; i -= 1) {
      if (!isSkippedNonExecutedRun(runList[i])) {
        latestKept = runList[i];
        break;
      }
    }
    if (latestKept === undefined) {
      return { hasRunState: true, completed: false, eligibleRunId: '' };
    }
    const keptId = runStringField(latestKept, 'id');
    const keptStatus = runStringField(latestKept, 'status');
    if (cleanShellRunId.length > 0 && cleanShellRunId !== keptId) {
      let shellRunIsSkipped = false;
      for (let i = 0; i < runList.length; i += 1) {
        if (runStringField(runList[i], 'id') === cleanShellRunId && isSkippedNonExecutedRun(runList[i])) {
          shellRunIsSkipped = true;
          break;
        }
      }
      if (!shellRunIsSkipped) {
        return { hasRunState: true, completed: false, eligibleRunId: '' };
      }
    }
    if (keptStatus === 'completed' && keptId.length > 0) {
      return { hasRunState: true, completed: true, eligibleRunId: keptId };
    }
    return { hasRunState: true, completed: false, eligibleRunId: '' };
  }

  if (cleanShellRunId.length > 0) {
    if (
      ACTIVE_RUN_STATUSES.includes(cleanShellStatus) ||
      cleanShellStatus === 'failed' ||
      cleanShellStatus === 'cancelled' ||
      cleanShellStatus === 'interrupted'
    ) {
      return { hasRunState: true, completed: false, eligibleRunId: '' };
    }
    return { hasRunState: true, completed: true, eligibleRunId: cleanShellRunId };
  }

  if (hasLoadedRuns) {
    return { hasRunState: true, completed: false, eligibleRunId: '' };
  }
  return { hasRunState: false, completed: true, eligibleRunId: '' };
}
