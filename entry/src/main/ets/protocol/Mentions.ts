import { isModelHiddenInSettings, ModelChoice, modelOrderRankMap } from './Core';
import { isListedThread, ScopedThread } from './Projects';
import { ComposerContextRecord, environmentContext, mentionContext, skillContext, threadContext } from './R4';
import { compactObjects, record } from './Wire';

export type MentionKind = 'thread' | 'environment' | 'model' | 'file' | 'skill' | 'pr';
export type MentionCategoryFilter = 'all' | MentionKind;

export interface MentionFileEntry {
  path: string;
  kind: string;
  projectId?: string;
  repositoryPath?: string;
  repositoryName?: string;
  inCurrentProject?: boolean;
}

export interface MentionProjectPriorityOptions {
  currentProjectId?: string;
  currentProjectPath?: string;
  secondaryRepoPrefixes?: string[];
  query?: string;
}

export interface MentionEnvironmentCandidate {
  environmentId: string;
  label: string;
}

export interface MentionModelCandidate {
  instanceId: string;
  model: string;
  label: string;
  providerLabel: string;
  providerDriver: string;
  subtitle: string;
}

export interface MentionSkillCandidate {
  name: string;
  description?: string;
  source?: string;
}

export interface MentionPullRequestCandidate {
  number: number;
  title: string;
  repository?: string;
  url?: string;
  state?: string;
  branch?: string;
  projectId?: string;
  repositoryKey?: string;
}

export interface MentionItem {
  id: string;
  kind: MentionKind;
  label: string;
  description: string;
  environmentId: string;
  threadId: string;
  instanceId: string;
  model: string;
  providerDriver: string;
  path: string;
  fileKind: string;
  skillName?: string;
  prNumber?: number;
  prUrl?: string;
  prRepository?: string;
  prState?: string;
  projectId?: string;
  projectPath?: string;
  inCurrentProject?: boolean;
}

export interface ComposerInlineTrigger {
  kind: 'mention';
  query: string;
  rangeStart: number;
  rangeEnd: number;
}

export interface ParsedMentionQuery {
  category: MentionCategoryFilter;
  prefix: string;
  query: string;
  rawQuery: string;
}

export interface TextReplacementResult {
  text: string;
  cursor: number;
}

export interface ParsedComposerContextHref {
  kind: string;
  contextId: string;
}

export interface ComposedContextMessage {
  text: string;
  context: ComposerContextRecord[];
}

export interface MatchMentionThreadsInput {
  threads: ScopedThread[];
  currentEnvironmentId: string;
  currentProjectId?: string;
  linkedEnvironmentLabels: Record<string, string>;
  excludeThreadId: string;
  query: string;
  limit?: number;
  allowEmptyQuery?: boolean;
}

export interface MatchMentionEnvironmentsInput {
  environments: MentionEnvironmentCandidate[];
  linkedEnvironmentLabels: Record<string, string>;
  currentEnvironmentId: string;
  offersLinkedEnvironments: boolean;
  query: string;
  limit?: number;
  allowEmptyQuery?: boolean;
}

export interface MatchMentionPullRequestsInput {
  pullRequests: MentionPullRequestCandidate[];
  query: string;
  currentProjectId?: string;
  currentRepositoryKey?: string;
  limit?: number;
  allowEmptyQuery?: boolean;
}

const CONTEXT_HREF_PREFIX = 't3-context://v1/';
const CONTEXT_KIND_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
const CONTEXT_ID_PATTERN = /^[a-z0-9_-]{1,128}$/i;
const CONTEXT_LINK_PATTERN = /(!?)\[([^[\]\n]{0,512})\]\((t3-context:\/\/v1\/[^\s)]{1,200})\)/g;
const CONTEXT_LABEL_MAX_CHARS = 200;

/** CJK fullwidth punctuation and space boundaries that cleanly open/close inline `@` mentions. */
export const CJK_MENTION_BOUNDARY_CHARS: string = '，。！？；：（）【】《》“”‘’、\u3000「」『』〔〕〈〉';

function isWhitespaceChar(char: string): boolean {
  return char === ' ' || char === '\n' || char === '\t' || char === '\r' || char === '\u00A0' || char === '\u3000';
}

function isAsciiHardTokenDelimiter(char: string): boolean {
  return (
    char === ',' || char === ';' || char === '!' || char === '?' ||
    char === '(' || char === ')' || char === '[' || char === ']' ||
    char === '{' || char === '}' || char === '<' || char === '>' ||
    char === '"' || char === "'" || char === '`'
  );
}

/**
 * Returns true when `char` is a valid boundary immediately preceding `@` for an inline mention.
 * Supports ASCII whitespace, sentence/grouping punctuation, and CJK fullwidth punctuation.
 */
export function isMentionBoundaryChar(char: string): boolean {
  if (!char) return true;
  if (isWhitespaceChar(char)) return true;
  if (CJK_MENTION_BOUNDARY_CHARS.includes(char)) return true;
  if (char === ':') return true;
  return isAsciiHardTokenDelimiter(char);
}

function isMentionTokenStopChar(char: string): boolean {
  if (!char) return true;
  if (isWhitespaceChar(char)) return true;
  if (CJK_MENTION_BOUNDARY_CHARS.includes(char)) return true;
  return isAsciiHardTokenDelimiter(char);
}

function clampCursor(text: string, cursor: number): number {
  if (!Number.isFinite(cursor)) return text.length;
  return Math.max(0, Math.min(text.length, Math.floor(cursor)));
}

/**
 * Detects an active `@query` mention token ending at the caret, matching upstream composerTrigger
 * with CJK fullwidth punctuation and ASCII punctuation boundary support.
 */
export function detectInlineMentionTrigger(text: string, cursorInput: number): ComposerInlineTrigger | undefined {
  const cursor = clampCursor(text, cursorInput);
  let tokenIdx = cursor - 1;
  while (tokenIdx >= 0 && !isMentionTokenStopChar(text[tokenIdx] || '')) {
    tokenIdx -= 1;
  }
  const tokenStart = tokenIdx + 1;
  const token = text.slice(tokenStart, cursor);
  const atOffset = token.lastIndexOf('@');
  if (atOffset < 0) return undefined;
  const atPos = tokenStart + atOffset;
  if (atPos > 0 && !isMentionBoundaryChar(text[atPos - 1] || '')) {
    return undefined;
  }
  return {
    kind: 'mention',
    query: text.slice(atPos + 1, cursor),
    rangeStart: atPos,
    rangeEnd: cursor
  };
}

/** Parses explicit `@skill:` and `@pr:` mention category prefixes. */
export function parseMentionQuery(rawQuery: string): ParsedMentionQuery {
  const raw = rawQuery || '';
  const trimmed = raw.trim();
  const skillMatch = /^skill:(.*)$/i.exec(trimmed);
  if (skillMatch) {
    return {
      category: 'skill',
      prefix: 'skill:',
      query: skillMatch[1].trim(),
      rawQuery: raw
    };
  }
  const prMatch = /^pr:(.*)$/i.exec(trimmed);
  if (prMatch) {
    return {
      category: 'pr',
      prefix: 'pr:',
      query: prMatch[1].trim(),
      rawQuery: raw
    };
  }
  return {
    category: 'all',
    prefix: '',
    query: trimmed,
    rawQuery: raw
  };
}

export function mentionKindBadgeLabel(kind: MentionKind): string {
  if (kind === 'skill') return 'Skill';
  if (kind === 'pr') return 'PR';
  if (kind === 'thread') return '会话';
  if (kind === 'environment') return '环境';
  if (kind === 'model') return '模型';
  return '文件';
}

export function replaceTextRange(
  text: string,
  rangeStart: number,
  rangeEnd: number,
  replacement: string
): TextReplacementResult {
  const safeStart = Math.max(0, Math.min(text.length, rangeStart));
  const safeEnd = Math.max(safeStart, Math.min(text.length, rangeEnd));
  const nextText = text.slice(0, safeStart) + replacement + text.slice(safeEnd);
  return { text: nextText, cursor: safeStart + replacement.length };
}

function fnv1a64(value: string): string {
  let forward = 0x811c9dc5;
  let reverse = 0x9dc5811c;
  for (let index = 0; index < value.length; index += 1) {
    forward ^= value.charCodeAt(index);
    forward = Math.imul(forward, 0x01000193) >>> 0;
    reverse ^= value.charCodeAt(value.length - 1 - index);
    reverse = Math.imul(reverse, 0x01000193) >>> 0;
  }
  return forward.toString(16).padStart(8, '0') + reverse.toString(16).padStart(8, '0');
}

export function toComposerContextId(producerId: string): string {
  if (CONTEXT_ID_PATTERN.test(producerId)) return producerId;
  const slug = producerId
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return (slug || 'ctx') + '-' + fnv1a64(producerId);
}

export function toKindScopedComposerContextId(kind: string, producerId: string): string {
  return toComposerContextId(kind + '_' + producerId);
}

export function sanitizeComposerContextLabel(label: string, kind: string): string {
  const normalized = (label || '')
    .replace(/[[\]\\\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let end = CONTEXT_LABEL_MAX_CHARS;
  if (normalized.length > end) {
    const before = normalized.charCodeAt(end - 1);
    const after = normalized.charCodeAt(end);
    if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) end -= 1;
  }
  const cleaned = normalized.slice(0, end);
  return cleaned.length > 0 ? cleaned : kind;
}

export function formatComposerContextReference(kind: string, contextId: string, label: string): string {
  const cleanLabel = sanitizeComposerContextLabel(label, kind);
  const prefix = kind === 'image' ? '!' : '';
  return prefix + '[' + cleanLabel + '](' + CONTEXT_HREF_PREFIX + kind + '/' + contextId + ')';
}

export function parseComposerContextHref(href: string): ParsedComposerContextHref | undefined {
  if (!href || !href.startsWith(CONTEXT_HREF_PREFIX)) return undefined;
  const rest = href.slice(CONTEXT_HREF_PREFIX.length);
  const parts = rest.split('/');
  if (parts.length !== 2) return undefined;
  const kind = parts[0];
  const contextId = parts[1];
  if (!CONTEXT_KIND_PATTERN.test(kind) || !CONTEXT_ID_PATTERN.test(contextId)) return undefined;
  return { kind, contextId };
}

export function collectComposerContextIds(text: string): Set<string> {
  const ids: Set<string> = new Set();
  if (!text || !text.includes('](' + CONTEXT_HREF_PREFIX)) return ids;
  CONTEXT_LINK_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null = CONTEXT_LINK_PATTERN.exec(text);
  while (match !== null) {
    const parsed = parseComposerContextHref(match[3]);
    if (parsed) ids.add(parsed.contextId);
    match = CONTEXT_LINK_PATTERN.exec(text);
  }
  return ids;
}

/**
 * Ensures every structured context record has an inline `t3-context://v1/<kind>/<contextId>`
 * reference in the wire message text so the server's `projectComposerContextForProvider` expands
 * it into `<t3_context>` for the agent. Appends references so leading slash commands stay intact.
 */
export function composeMessageWithContexts(
  prompt: string,
  context: ComposerContextRecord[]
): ComposedContextMessage {
  if (!context || context.length === 0) {
    return { text: prompt, context: [] };
  }
  const referenced = collectComposerContextIds(prompt);
  const missing: string[] = [];
  for (const item of context) {
    if (!item || !item.contextId || referenced.has(item.contextId)) continue;
    referenced.add(item.contextId);
    missing.push(formatComposerContextReference(item.kind, item.contextId, item.label));
  }
  if (missing.length === 0) {
    return { text: prompt, context };
  }
  const suffix = missing.join(' ');
  const text = prompt.trim().length > 0 ? prompt.trimEnd() + '\n\n' + suffix : suffix;
  return { text, context };
}

export function deterministicThreadContext(
  environmentId: string,
  threadId: string,
  title: string
): ComposerContextRecord {
  const cleanTitle = sanitizeComposerContextLabel(title, 'thread');
  return threadContext(
    environmentId,
    threadId,
    cleanTitle,
    toKindScopedComposerContextId('thread', threadId)
  );
}

export function deterministicEnvironmentContext(
  environmentId: string,
  label: string
): ComposerContextRecord {
  const cleanLabel = sanitizeComposerContextLabel(label, 'environment');
  return environmentContext(
    environmentId,
    cleanLabel,
    toKindScopedComposerContextId('environment', environmentId)
  );
}

export function deterministicFileContext(path: string): ComposerContextRecord {
  return mentionContext(path, toKindScopedComposerContextId('mention', path));
}

export function deterministicSkillContext(name: string): ComposerContextRecord {
  const cleanName = sanitizeComposerContextLabel(name, 'skill');
  return skillContext(cleanName, toKindScopedComposerContextId('skill', cleanName));
}

export function deterministicPullRequestContext(pr: MentionPullRequestCandidate): ComposerContextRecord {
  const repo = (pr.repository || '').trim();
  const baseLabel = repo ? repo + '#' + String(pr.number) : '#' + String(pr.number);
  const fullLabel = pr.title && pr.title.trim() ? baseLabel + ' ' + pr.title.trim() : baseLabel;
  const cleanLabel = sanitizeComposerContextLabel(fullLabel, 'pull-request');
  const producer = (repo || 'pr') + '#' + String(pr.number);
  const payload: Record<string, Object> = {
    number: pr.number,
    title: (pr.title || '').trim()
  };
  if (repo) payload.repository = repo;
  if (pr.url && pr.url.trim()) payload.url = pr.url.trim();
  if (pr.state && pr.state.trim()) payload.state = pr.state.trim();
  return {
    version: 1,
    kind: 'pull-request',
    contextId: toKindScopedComposerContextId('pull-request', producer),
    label: cleanLabel,
    payload
  };
}

export function formatComposerModelMention(instanceId: string, model: string): string {
  return 'model:' + instanceId.trim() + '/' + model.trim();
}

export function formatComposerSkillMention(name: string): string {
  return 'skill:' + name.trim();
}

export function formatComposerPrMention(pr: MentionPullRequestCandidate): string {
  const repo = (pr.repository || '').trim();
  return repo ? 'pr:' + repo + '#' + String(pr.number) : 'pr:#' + String(pr.number);
}

export function extractMentionModelCandidates(
  config: Object | undefined,
  fallbackModels: ModelChoice[]
): MentionModelCandidate[] {
  const result: MentionModelCandidate[] = [];
  const seen: Set<string> = new Set();
  if (config !== undefined && config !== null && typeof config === 'object' && !Array.isArray(config)) {
    const root = record(config);
    const settings = root.settings !== undefined && root.settings !== null && typeof root.settings === 'object' && !Array.isArray(root.settings)
      ? root.settings as Record<string, Object> : {} as Record<string, Object>;
    for (const provider of compactObjects(root.providers)) {
      const instanceId = typeof provider.instanceId === 'string' ? provider.instanceId.trim() : '';
      if (!instanceId) continue;
      if (provider.installed === false || provider.enabled === false) continue;
      const status = typeof provider.status === 'string' ? provider.status : '';
      if (status && status !== 'ready') continue;
      const availability = typeof provider.availability === 'string' ? provider.availability : '';
      if (availability === 'unavailable') continue;
      const auth = provider.auth !== undefined && provider.auth !== null && typeof provider.auth === 'object' && !Array.isArray(provider.auth)
        ? provider.auth as Record<string, Object> : undefined;
      if (auth && auth.status === 'unauthenticated') continue;
      const driver = typeof provider.driver === 'string' && provider.driver.trim() ? provider.driver.trim() : instanceId;
      const providerLabel =
        (typeof provider.displayName === 'string' && provider.displayName.trim()) ||
        (typeof provider.label === 'string' && provider.label.trim()) ||
        (typeof provider.name === 'string' && provider.name.trim()) ||
        instanceId;
      const providerCandidates: MentionModelCandidate[] = [];
      for (const modelRow of compactObjects(provider.models)) {
        const slug = typeof modelRow.slug === 'string' ? modelRow.slug.trim() : '';
        if (!slug) continue;
        if (
          isModelHiddenInSettings(settings, instanceId, slug, modelRow) ||
          modelRow.isLegacy === true ||
          modelRow.legacy === true ||
          modelRow.unavailable === true
        ) continue;
        const key = instanceId + '\0' + slug;
        if (seen.has(key)) continue;
        seen.add(key);
        const label = typeof modelRow.name === 'string' && modelRow.name.trim() ? modelRow.name.trim() : slug;
        const subtitle =
          (typeof modelRow.subProvider === 'string' && modelRow.subProvider.trim()) ||
          (typeof modelRow.subtitle === 'string' && modelRow.subtitle.trim()) ||
          '';
        providerCandidates.push({
          instanceId,
          model: slug,
          label,
          providerLabel,
          providerDriver: driver,
          subtitle
        });
      }
      const order = modelOrderRankMap(settings, instanceId);
      if (order.size > 0) {
        providerCandidates.sort((a: MentionModelCandidate, b: MentionModelCandidate) => {
          const ra = order.has(a.model) ? order.get(a.model)! : Number.MAX_SAFE_INTEGER;
          const rb = order.has(b.model) ? order.get(b.model)! : Number.MAX_SAFE_INTEGER;
          return ra - rb;
        });
      }
      for (const candidate of providerCandidates) result.push(candidate);
    }
  }
  if (result.length > 0) return result;
  for (const choice of fallbackModels) {
    if (!choice.instanceId || !choice.model || choice.hidden === true || choice.legacy === true) continue;
    const key = choice.instanceId + '\0' + choice.model;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = choice.name && choice.name.trim() ? choice.name.trim() :
      (choice.label.includes(' / ') ? choice.label.split(' / ').slice(1).join(' / ') : choice.model);
    result.push({
      instanceId: choice.instanceId,
      model: choice.model,
      label,
      providerLabel: choice.instanceId,
      providerDriver: choice.instanceId,
      subtitle: ''
    });
  }
  return result;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseTimestampMs(iso: string): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function threadRecencyMs(thread: ScopedThread): number {
  return Math.max(
    parseTimestampMs(thread.updatedAt),
    parseTimestampMs(thread.latestUserMessageAt),
    parseTimestampMs(thread.createdAt)
  );
}

function scoreFieldMatch(field: string, token: string): number {
  const lower = field.toLowerCase();
  if (!lower) return -1;
  if (lower === token) return 0;
  if (lower.startsWith(token)) return 2;
  const idx = lower.indexOf(token);
  if (idx < 0) return -1;
  const prev = lower[idx - 1];
  if (prev === ' ' || prev === '-' || prev === '_' || prev === '/' || prev === ':' || prev === '.') {
    return 4;
  }
  return 6;
}

function normalizePathForCompare(value: string): string {
  const replaced = (value || '').replace(/\\/g, '/').replace(/\/+$/, '');
  return /^[A-Za-z]:\//.test(replaced) ? replaced.toLowerCase() : replaced;
}

function pathStartsWithRoot(candidatePath: string, rootPath: string): boolean {
  const normCandidate = normalizePathForCompare(candidatePath);
  const normRoot = normalizePathForCompare(rootPath);
  if (!normCandidate || !normRoot) return false;
  return normCandidate === normRoot || normCandidate.startsWith(normRoot + '/');
}

function isAbsolutePathLike(value: string): boolean {
  return value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value);
}

/**
 * Determines whether a mention file entry belongs to the active/current project rather than
 * a sibling or secondary tracked repository.
 */
export function isMentionInCurrentProject(
  entry: MentionFileEntry,
  options?: MentionProjectPriorityOptions
): boolean {
  if (entry.inCurrentProject !== undefined) return entry.inCurrentProject === true;
  const currentProjectId = options && options.currentProjectId ? options.currentProjectId.trim() : '';
  if (currentProjectId && entry.projectId && entry.projectId.trim()) {
    return entry.projectId.trim() === currentProjectId;
  }
  const currentProjectPath = options && options.currentProjectPath ? normalizePathForCompare(options.currentProjectPath) : '';
  if (currentProjectPath && entry.repositoryPath && entry.repositoryPath.trim()) {
    return normalizePathForCompare(entry.repositoryPath) === currentProjectPath;
  }
  if (currentProjectPath && isAbsolutePathLike(entry.path)) {
    return pathStartsWithRoot(entry.path, currentProjectPath);
  }
  if (options && Array.isArray(options.secondaryRepoPrefixes) && options.secondaryRepoPrefixes.length > 0) {
    const normEntry = entry.path.replace(/\\/g, '/');
    for (const rawPrefix of options.secondaryRepoPrefixes) {
      const prefix = rawPrefix.replace(/\\/g, '/').replace(/\/+$/, '');
      if (!prefix) continue;
      if (normEntry === prefix || normEntry.startsWith(prefix + '/')) {
        return false;
      }
    }
  }
  const normalizedPath = entry.path.replace(/\\/g, '/');
  if (normalizedPath.startsWith('../') || normalizedPath === '..') {
    return false;
  }
  return true;
}

interface RankedFileEntry {
  entry: MentionFileEntry;
  inCurrentProject: boolean;
  matchScore: number;
  originalIndex: number;
}

function scoreFileEntryMatch(pathValue: string, query: string): number {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const normalized = pathValue.replace(/\\/g, '/');
  const parts = normalized.split('/');
  const base = parts[parts.length - 1] || normalized;
  const lowerBase = base.toLowerCase();
  if (lowerBase === needle) return 0;
  const dotIdx = lowerBase.lastIndexOf('.');
  if (dotIdx > 0 && lowerBase.slice(0, dotIdx) === needle) return 1;
  const baseScore = scoreFieldMatch(base, needle);
  if (baseScore >= 0) return baseScore;
  const fullScore = scoreFieldMatch(normalized, needle);
  return fullScore >= 0 ? fullScore + 10 : 100;
}

/**
 * Ranks file mention entries so matches in the active project/repository ALWAYS rank
 * strictly above matches in sibling/secondary repositories, preserving match quality and stability.
 */
export function rankMentionFileEntries(
  entries: MentionFileEntry[],
  options?: MentionProjectPriorityOptions
): MentionFileEntry[] {
  const query = options && options.query ? options.query : '';
  const ranked: RankedFileEntry[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    ranked.push({
      entry,
      inCurrentProject: isMentionInCurrentProject(entry, options),
      matchScore: scoreFileEntryMatch(entry.path, query),
      originalIndex: index
    });
  }
  ranked.sort((left: RankedFileEntry, right: RankedFileEntry) => {
    if (left.inCurrentProject !== right.inCurrentProject) {
      return left.inCurrentProject ? -1 : 1;
    }
    if (query.trim().length > 0 && left.matchScore !== right.matchScore) {
      return left.matchScore - right.matchScore;
    }
    return left.originalIndex - right.originalIndex;
  });
  return ranked.map((row: RankedFileEntry): MentionFileEntry => row.entry);
}

interface RankedMentionCandidate {
  item: MentionItem;
  inCurrentProject: boolean;
  originalIndex: number;
}

/**
 * Re-ranks any list of mention candidates (files, threads, PRs, etc.) so candidates
 * belonging to the active project rank strictly above sibling/secondary projects.
 */
export function rankMentionCandidatesByProject(
  items: MentionItem[],
  currentProjectId?: string,
  currentProjectPath?: string
): MentionItem[] {
  const activeId = (currentProjectId || '').trim();
  const activePath = currentProjectPath ? normalizePathForCompare(currentProjectPath) : '';
  const ranked: RankedMentionCandidate[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    let inCurrent = true;
    if (item.inCurrentProject !== undefined) {
      inCurrent = item.inCurrentProject === true;
    } else if (activeId && item.projectId && item.projectId.trim()) {
      inCurrent = item.projectId.trim() === activeId;
    } else if (activePath && item.projectPath && item.projectPath.trim()) {
      inCurrent = normalizePathForCompare(item.projectPath) === activePath;
    } else if (activePath && item.path && isAbsolutePathLike(item.path)) {
      inCurrent = pathStartsWithRoot(item.path, activePath);
    }
    ranked.push({ item, inCurrentProject: inCurrent, originalIndex: index });
  }
  ranked.sort((left: RankedMentionCandidate, right: RankedMentionCandidate) => {
    if (left.inCurrentProject !== right.inCurrentProject) {
      return left.inCurrentProject ? -1 : 1;
    }
    return left.originalIndex - right.originalIndex;
  });
  return ranked.map((row: RankedMentionCandidate): MentionItem => row.item);
}

interface RankedThread {
  thread: ScopedThread;
  inCurrentProject: boolean;
  score: number;
  recency: number;
  ownSideChat: boolean;
}

export function matchMentionThreads(input: MatchMentionThreadsInput): MentionItem[] {
  const trimmed = input.query.trim().toLowerCase();
  const limit = input.limit !== undefined && input.limit > 0 ? input.limit : 5;
  if (!trimmed && input.allowEmptyQuery !== true) return [];
  const activeProjectId = input.currentProjectId ? input.currentProjectId.trim() : '';
  const tokens = trimmed ? trimmed.split(/\s+/).filter((t: string) => t.length > 0) : [];
  const seen: Set<string> = new Set();
  const ranked: RankedThread[] = [];

  for (const thread of input.threads) {
    if (!thread.id || !thread.environmentId) continue;
    const isCurrentEnv = thread.environmentId === input.currentEnvironmentId;
    const linkedLabel = input.linkedEnvironmentLabels[thread.environmentId] || '';
    if (!isCurrentEnv && !linkedLabel) continue;
    if (input.excludeThreadId && thread.id === input.excludeThreadId && isCurrentEnv) continue;
    if (thread.archivedAt || thread.deletedAt) continue;

    const ownSideChat = thread.lineageSideChat === true &&
      isCurrentEnv &&
      !!input.excludeThreadId &&
      thread.lineageParentThreadId === input.excludeThreadId &&
      !!thread.latestUserMessageAt;
    if (!isListedThread(thread) && !ownSideChat) continue;

    const dedupeKey = thread.environmentId + '\0' + thread.id;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let totalScore = 0;
    if (tokens.length > 0) {
      let matchedAll = true;
      for (const token of tokens) {
        let best = -1;
        const titleScore = scoreFieldMatch(thread.label || '', token);
        if (titleScore >= 0) best = titleScore;
        const projectScore = scoreFieldMatch(thread.projectLabel || '', token);
        if (projectScore >= 0 && (best < 0 || projectScore + 20 < best)) best = projectScore + 20;
        const branchScore = scoreFieldMatch(thread.branch || '', token);
        if (branchScore >= 0 && (best < 0 || branchScore + 30 < best)) best = branchScore + 30;
        const envName = isCurrentEnv ? (thread.environmentLabel || '') : (linkedLabel || thread.environmentLabel || '');
        const envScore = scoreFieldMatch(envName, token);
        if (envScore >= 0 && (best < 0 || envScore + 35 < best)) best = envScore + 35;
        const idScore = scoreFieldMatch(thread.id, token);
        if (idScore >= 0 && (best < 0 || idScore + 45 < best)) best = idScore + 45;
        if (best < 0) {
          matchedAll = false;
          break;
        }
        totalScore += best;
      }
      if (!matchedAll) continue;
    }

    const inCurrentProject = activeProjectId.length > 0
      ? (isCurrentEnv && thread.projectId === activeProjectId)
      : true;

    ranked.push({
      thread,
      inCurrentProject,
      score: totalScore,
      recency: threadRecencyMs(thread),
      ownSideChat
    });
  }

  ranked.sort((a: RankedThread, b: RankedThread) => {
    if (activeProjectId.length > 0 && a.inCurrentProject !== b.inCurrentProject) {
      return a.inCurrentProject ? -1 : 1;
    }
    if (a.score !== b.score) return a.score - b.score;
    if (a.recency !== b.recency) return b.recency - a.recency;
    return a.thread.id.localeCompare(b.thread.id);
  });

  return ranked.slice(0, limit).map((entry: RankedThread): MentionItem => {
    const t = entry.thread;
    const isCurrentEnv = t.environmentId === input.currentEnvironmentId;
    const remoteMachine = isCurrentEnv ? '' : (input.linkedEnvironmentLabels[t.environmentId] || t.environmentLabel || t.environmentId);
    const description = entry.ownSideChat
      ? '侧聊'
      : remoteMachine
        ? '会话 · ' + remoteMachine
        : (t.projectLabel ? '会话 · ' + t.projectLabel : '会话');
    const item: MentionItem = {
      id: 'thread:' + t.environmentId + ':' + t.id,
      kind: 'thread',
      label: t.label.trim() || '未命名会话',
      description,
      environmentId: t.environmentId,
      threadId: t.id,
      instanceId: '',
      model: '',
      providerDriver: '',
      path: '',
      fileKind: ''
    };
    if (t.projectId) item.projectId = t.projectId;
    if (activeProjectId.length > 0) item.inCurrentProject = entry.inCurrentProject;
    return item;
  });
}

export function matchMentionEnvironments(input: MatchMentionEnvironmentsInput): MentionItem[] {
  if (!input.offersLinkedEnvironments) return [];
  const query = input.query.trim().toLowerCase();
  if (!query && input.allowEmptyQuery !== true) return [];
  const limit = input.limit !== undefined && input.limit > 0 ? input.limit : 5;
  const seen: Set<string> = new Set();
  const candidates: MentionEnvironmentCandidate[] = [];

  for (const env of input.environments) {
    const envId = env.environmentId.trim();
    if (!envId || envId === input.currentEnvironmentId || seen.has(envId)) continue;
    seen.add(envId);
    candidates.push({ environmentId: envId, label: env.label.trim() || envId });
  }
  for (const envId of Object.keys(input.linkedEnvironmentLabels)) {
    const cleanId = envId.trim();
    if (!cleanId || cleanId === input.currentEnvironmentId || seen.has(cleanId)) continue;
    seen.add(cleanId);
    const label = (input.linkedEnvironmentLabels[envId] || '').trim() || cleanId;
    candidates.push({ environmentId: cleanId, label });
  }

  return candidates
    .filter((candidate: MentionEnvironmentCandidate) =>
      !query ||
      candidate.label.toLowerCase().includes(query) ||
      candidate.environmentId.toLowerCase().includes(query))
    .slice(0, limit)
    .map((candidate: MentionEnvironmentCandidate): MentionItem => ({
      id: 'environment:' + candidate.environmentId,
      kind: 'environment',
      label: candidate.label,
      description: '环境 · 机器',
      environmentId: candidate.environmentId,
      threadId: '',
      instanceId: '',
      model: '',
      providerDriver: '',
      path: '',
      fileKind: ''
    }));
}

function modelSearchQueries(query: string, requireMinQuery: boolean): string[] {
  const spaced = query.replace(/[:/]+/g, ' ').trim();
  const unhyphenated = spaced.replace(/-+/g, ' ').trim();
  if (requireMinQuery && unhyphenated.replace(/\s+/g, '').length < 2) return [];
  if (!unhyphenated) return [];
  return unhyphenated === spaced ? [spaced] : [spaced, unhyphenated];
}

interface RankedModel {
  candidate: MentionModelCandidate;
  score: number;
}

export function matchMentionModels(
  candidates: MentionModelCandidate[],
  query: string,
  limit: number = 8,
  requireMinQuery: boolean = true
): MentionItem[] {
  const variants = modelSearchQueries(query, requireMinQuery);
  if (variants.length === 0) return [];
  for (const words of variants) {
    const tokens = words.toLowerCase().split(/\s+/).filter((t: string) => t.length > 0);
    if (tokens.length === 0) continue;
    const patterns = tokens.map((token: string) => new RegExp('(?:^|[^a-z0-9\\u4e00-\\u9fff])' + escapeRegExp(token), 'i'));
    const ranked: RankedModel[] = [];
    for (const candidate of candidates) {
      const haystack = [
        candidate.label,
        candidate.model,
        candidate.subtitle,
        candidate.providerDriver,
        candidate.providerLabel
      ].join(' ').toLowerCase();
      if (!patterns.every((pattern: RegExp) => pattern.test(haystack))) continue;
      let score = 0;
      for (const token of tokens) {
        const nameScore = scoreFieldMatch(candidate.label, token);
        const slugScore = scoreFieldMatch(candidate.model, token);
        const provScore = scoreFieldMatch(candidate.providerLabel + ' ' + candidate.providerDriver, token);
        let best = 20;
        if (nameScore >= 0 && nameScore < best) best = nameScore;
        if (slugScore >= 0 && slugScore + 2 < best) best = slugScore + 2;
        if (provScore >= 0 && provScore + 8 < best) best = provScore + 8;
        score += best;
      }
      ranked.push({ candidate, score });
    }
    if (ranked.length > 0) {
      ranked.sort((a: RankedModel, b: RankedModel) =>
        a.score !== b.score ? a.score - b.score : a.candidate.label.localeCompare(b.candidate.label));
      return ranked.slice(0, limit).map((entry: RankedModel): MentionItem => {
        const c = entry.candidate;
        return {
          id: 'model:' + c.instanceId + ':' + c.model,
          kind: 'model',
          label: c.label,
          description: c.subtitle ? (c.providerLabel + ' · ' + c.subtitle) : c.providerLabel,
          environmentId: '',
          threadId: '',
          instanceId: c.instanceId,
          model: c.model,
          providerDriver: c.providerDriver,
          path: '',
          fileKind: ''
        };
      });
    }
  }
  return [];
}

interface RankedSkill {
  candidate: MentionSkillCandidate;
  score: number;
}

export function mentionSkillCandidatesFromNames(names: string[]): MentionSkillCandidate[] {
  const result: MentionSkillCandidate[] = [];
  const seen: Set<string> = new Set();
  for (const rawName of names) {
    const clean = typeof rawName === 'string' ? rawName.trim() : '';
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push({ name: clean });
  }
  return result;
}

export function matchMentionSkills(
  candidates: MentionSkillCandidate[],
  rawQuery: string,
  limit: number = 10,
  allowEmptyQuery: boolean = false
): MentionItem[] {
  const parsed = parseMentionQuery(rawQuery);
  const explicitPrefix = parsed.category === 'skill';
  if (parsed.category !== 'all' && !explicitPrefix) return [];
  const needle = parsed.query.toLowerCase();
  if (!needle && !explicitPrefix && !allowEmptyQuery) return [];
  const safeLimit = limit > 0 ? limit : 10;
  const tokens = needle ? needle.split(/\s+/).filter((t: string) => t.length > 0) : [];
  const seen: Set<string> = new Set();
  const ranked: RankedSkill[] = [];

  for (const candidate of candidates) {
    const name = (candidate.name || '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    let score = 0;
    if (tokens.length > 0) {
      let matchedAll = true;
      for (const token of tokens) {
        const nameScore = scoreFieldMatch(name, token);
        const descScore = scoreFieldMatch(candidate.description || '', token);
        let best = -1;
        if (nameScore >= 0) best = nameScore;
        if (descScore >= 0 && (best < 0 || descScore + 20 < best)) best = descScore + 20;
        if (best < 0) {
          matchedAll = false;
          break;
        }
        score += best;
      }
      if (!matchedAll) continue;
    }
    ranked.push({ candidate: { name, description: candidate.description, source: candidate.source }, score });
  }

  ranked.sort((a: RankedSkill, b: RankedSkill) =>
    a.score !== b.score ? a.score - b.score : a.candidate.name.localeCompare(b.candidate.name));

  return ranked.slice(0, safeLimit).map((entry: RankedSkill): MentionItem => {
    const c = entry.candidate;
    const desc = (c.description || '').trim() || (c.source ? 'Skill · ' + c.source.trim() : 'Skill 上下文');
    return {
      id: 'skill:' + c.name,
      kind: 'skill',
      label: c.name,
      description: desc,
      environmentId: '',
      threadId: '',
      instanceId: '',
      model: '',
      providerDriver: '',
      path: '',
      fileKind: '',
      skillName: c.name
    };
  });
}

export function matchMentionSkillNames(
  names: string[],
  rawQuery: string,
  limit: number = 10,
  allowEmptyQuery: boolean = false
): MentionItem[] {
  return matchMentionSkills(mentionSkillCandidatesFromNames(names), rawQuery, limit, allowEmptyQuery);
}

function prStateDisplay(state: string | undefined): string {
  const normalized = (state || '').trim().toLowerCase();
  if (normalized === 'open') return '进行中';
  if (normalized === 'draft') return '草稿';
  if (normalized === 'merged') return '已合并';
  if (normalized === 'closed') return '已关闭';
  return normalized;
}

interface RankedPullRequest {
  candidate: MentionPullRequestCandidate;
  inCurrentProject: boolean;
  score: number;
}

export function matchMentionPullRequests(input: MatchMentionPullRequestsInput): MentionItem[] {
  const parsed = parseMentionQuery(input.query);
  const explicitPrefix = parsed.category === 'pr';
  if (parsed.category !== 'all' && !explicitPrefix) return [];
  const needle = parsed.query.toLowerCase();
  if (!needle && !explicitPrefix && input.allowEmptyQuery !== true) return [];
  const safeLimit = input.limit !== undefined && input.limit > 0 ? input.limit : 10;
  const activeProjectId = input.currentProjectId ? input.currentProjectId.trim() : '';
  const activeRepoKey = input.currentRepositoryKey ? input.currentRepositoryKey.trim().toLowerCase() : '';
  const tokens = needle ? needle.split(/\s+/).filter((t: string) => t.length > 0) : [];
  const seen: Set<string> = new Set();
  const ranked: RankedPullRequest[] = [];

  for (const pr of input.pullRequests) {
    if (!Number.isSafeInteger(pr.number) || pr.number <= 0) continue;
    const repo = (pr.repository || '').trim();
    const dedupeKey = repo.toLowerCase() + '#' + String(pr.number);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    let score = 0;
    if (tokens.length > 0) {
      let matchedAll = true;
      const numStr = String(pr.number);
      const hashNum = '#' + numStr;
      for (const rawToken of tokens) {
        const cleanNumToken = rawToken.startsWith('#') ? rawToken.slice(1) : rawToken;
        let best = -1;
        if (cleanNumToken && numStr === cleanNumToken) best = 0;
        else if (cleanNumToken && numStr.startsWith(cleanNumToken)) best = 1;
        const hashScore = scoreFieldMatch(hashNum, rawToken);
        if (hashScore >= 0 && (best < 0 || hashScore < best)) best = hashScore;
        const titleScore = scoreFieldMatch(pr.title || '', rawToken);
        if (titleScore >= 0 && (best < 0 || titleScore + 5 < best)) best = titleScore + 5;
        const repoScore = scoreFieldMatch(repo, rawToken);
        if (repoScore >= 0 && (best < 0 || repoScore + 15 < best)) best = repoScore + 15;
        const branchScore = scoreFieldMatch(pr.branch || '', rawToken);
        if (branchScore >= 0 && (best < 0 || branchScore + 20 < best)) best = branchScore + 20;
        if (best < 0) {
          matchedAll = false;
          break;
        }
        score += best;
      }
      if (!matchedAll) continue;
    }

    let inCurrentProject = true;
    if (activeProjectId && pr.projectId && pr.projectId.trim()) {
      inCurrentProject = pr.projectId.trim() === activeProjectId;
    } else if (activeRepoKey && (pr.repositoryKey || repo)) {
      const candidateKey = (pr.repositoryKey || repo).trim().toLowerCase();
      inCurrentProject = candidateKey === activeRepoKey;
    }

    ranked.push({ candidate: pr, inCurrentProject, score });
  }

  ranked.sort((a: RankedPullRequest, b: RankedPullRequest) => {
    if ((activeProjectId.length > 0 || activeRepoKey.length > 0) && a.inCurrentProject !== b.inCurrentProject) {
      return a.inCurrentProject ? -1 : 1;
    }
    if (a.score !== b.score) return a.score - b.score;
    return b.candidate.number - a.candidate.number;
  });

  return ranked.slice(0, safeLimit).map((entry: RankedPullRequest): MentionItem => {
    const c = entry.candidate;
    const repo = (c.repository || '').trim();
    const stateText = prStateDisplay(c.state);
    const descParts: string[] = [];
    if (repo) descParts.push(repo);
    if (stateText) descParts.push(stateText);
    const title = (c.title || '').trim();
    const item: MentionItem = {
      id: 'pr:' + (repo || 'default') + ':' + String(c.number),
      kind: 'pr',
      label: title ? ('#' + String(c.number) + ' ' + title) : ('#' + String(c.number)),
      description: descParts.length > 0 ? descParts.join(' · ') : 'Pull Request',
      environmentId: '',
      threadId: '',
      instanceId: '',
      model: '',
      providerDriver: '',
      path: '',
      fileKind: '',
      prNumber: c.number,
      prUrl: (c.url || '').trim(),
      prRepository: repo,
      prState: (c.state || '').trim()
    };
    if (c.projectId) item.projectId = c.projectId;
    if (activeProjectId.length > 0 || activeRepoKey.length > 0) {
      item.inCurrentProject = entry.inCurrentProject;
    }
    return item;
  });
}

export function mentionFileItems(
  entries: MentionFileEntry[],
  limit: number = 20,
  priorityOptions?: MentionProjectPriorityOptions
): MentionItem[] {
  const hasProjectMeta = priorityOptions !== undefined ||
    entries.some((entry: MentionFileEntry) =>
      entry.inCurrentProject !== undefined ||
      (entry.projectId !== undefined && entry.projectId.length > 0) ||
      (entry.repositoryPath !== undefined && entry.repositoryPath.length > 0)
    );
  const ordered = hasProjectMeta ? rankMentionFileEntries(entries, priorityOptions) : entries;
  const result: MentionItem[] = [];
  const seen: Set<string> = new Set();
  for (const entry of ordered) {
    const path = typeof entry.path === 'string' ? entry.path : '';
    if (path.length === 0 || /[\x00-\x1f]/.test(path) || seen.has(path)) continue;
    seen.add(path);
    const parts = path.split('/');
    const base = parts[parts.length - 1] || path;
    const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
    const repoTag = entry.repositoryName && entry.repositoryName.trim() ? entry.repositoryName.trim() : '';
    const baseDesc = dir || (entry.kind === 'directory' ? '工作区目录' : '工作区文件');
    const description = repoTag ? (repoTag + ' · ' + baseDesc) : baseDesc;
    const item: MentionItem = {
      id: 'file:' + path,
      kind: 'file',
      label: base,
      description,
      environmentId: '',
      threadId: '',
      instanceId: '',
      model: '',
      providerDriver: '',
      path,
      fileKind: entry.kind === 'directory' ? 'directory' : 'file'
    };
    if (entry.projectId) item.projectId = entry.projectId;
    if (entry.repositoryPath) item.projectPath = entry.repositoryPath;
    if (hasProjectMeta) {
      item.inCurrentProject = isMentionInCurrentProject(entry, priorityOptions);
    }
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}
