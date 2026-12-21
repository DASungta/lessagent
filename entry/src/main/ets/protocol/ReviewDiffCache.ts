import { DiffFile, parseDiff, ReviewFileStat, ReviewPreview, ReviewSource } from './R5';

export const DEFAULT_REVIEW_DIFF_CACHE_MAX_ENTRIES = 256;

export interface ReviewDiffCacheKey {
  cwd: string;
  mode: string;
  baseRef: string;
  headSha: string;
  path: string;
  fingerprint: string;
}

interface CachedDiffEntry {
  cwd: string;
  headSha: string;
  key: string;
  file: DiffFile;
}

function statLookupKey(path: string, previousPath: string): string {
  return previousPath ? (path + '\0' + previousPath) : path;
}

function diffFilePrimaryPath(file: DiffFile): string {
  return file.path || file.previousPath;
}

export function buildReviewDiffCacheKey(key: ReviewDiffCacheKey): string {
  return key.cwd.trim() + '\0' + key.mode + '\0' + key.baseRef.trim() + '\0' +
    key.headSha.trim() + '\0' + key.path + '\0' + key.fingerprint.trim();
}

function mergeSourceDiff(baseDiff: string, deltaDiff: string): string {
  if (!deltaDiff) return baseDiff;
  if (!baseDiff) return deltaDiff;
  const baseFiles = parseDiff(baseDiff);
  const deltaFiles = parseDiff(deltaDiff);
  if (baseFiles.length === 0) return deltaDiff;
  if (deltaFiles.length === 0) return baseDiff;
  const deltaPaths: Set<string> = new Set<string>();
  for (const file of deltaFiles) {
    deltaPaths.add(diffFilePrimaryPath(file));
  }
  let deltaContainsAllBase = true;
  for (const file of baseFiles) {
    if (!deltaPaths.has(diffFilePrimaryPath(file))) {
      deltaContainsAllBase = false;
      break;
    }
  }
  // If the server sent a full merged diff in delta, return it without duplicating tracked diffs.
  if (deltaContainsAllBase) return deltaDiff;

  const basePaths: Set<string> = new Set<string>();
  for (const file of baseFiles) {
    basePaths.add(diffFilePrimaryPath(file));
  }
  let anyOverlap = false;
  for (const file of deltaFiles) {
    if (basePaths.has(diffFilePrimaryPath(file))) {
      anyOverlap = true;
      break;
    }
  }
  if (!anyOverlap) {
    return baseDiff.endsWith('\n') ? (baseDiff + deltaDiff) : (baseDiff + '\n' + deltaDiff);
  }

  // Partial overlap: append only non-overlapping `diff --git` sections from deltaDiff.
  const sections: string[] = [];
  const lines = deltaDiff.replace(/\r\n?/g, '\n').split('\n');
  let current: string[] = [];
  for (const line of lines) {
    if (line.startsWith('diff --git ') && current.length > 0) {
      sections.push(current.join('\n'));
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length > 0) sections.push(current.join('\n'));
  const appended: string[] = [];
  for (const section of sections) {
    const parsed = parseDiff(section);
    if (parsed.length === 0) continue;
    const primary = diffFilePrimaryPath(parsed[0]);
    if (!basePaths.has(primary)) {
      basePaths.add(primary);
      appended.push(section);
    }
  }
  if (appended.length === 0) return baseDiff;
  const suffix = appended.join('\n');
  return baseDiff.endsWith('\n') ? (baseDiff + suffix) : (baseDiff + '\n' + suffix);
}

function mergeSourceFiles(baseFiles: ReviewFileStat[], deltaFiles: ReviewFileStat[]): ReviewFileStat[] {
  const merged: ReviewFileStat[] = [];
  const seenKeys: Set<string> = new Set<string>();
  const seenPaths: Set<string> = new Set<string>();
  for (const file of baseFiles) {
    merged.push(file);
    seenKeys.add(statLookupKey(file.path, file.previousPath));
    seenPaths.add(file.path);
  }
  for (const file of deltaFiles) {
    const key = statLookupKey(file.path, file.previousPath);
    if (seenKeys.has(key) || seenPaths.has(file.path)) continue;
    seenKeys.add(key);
    seenPaths.add(file.path);
    merged.push(file);
  }
  merged.sort((left: ReviewFileStat, right: ReviewFileStat): number =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
  return merged;
}

function mergeSingleSource(base: ReviewSource, delta: ReviewSource): ReviewSource {
  const merged: ReviewSource = {
    id: delta.id || base.id,
    kind: delta.kind || base.kind,
    title: delta.title || base.title,
    commitSubject: delta.commitSubject || base.commitSubject,
    baseRef: delta.baseRef || base.baseRef,
    headRef: delta.headRef || base.headRef,
    diff: mergeSourceDiff(base.diff, delta.diff),
    diffHash: delta.diffHash || base.diffHash,
    truncated: delta.truncated || base.truncated,
    files: mergeSourceFiles(base.files, delta.files)
  };
  if (delta.mergeBase) merged.mergeBase = delta.mergeBase;
  else if (base.mergeBase) merged.mergeBase = base.mergeBase;
  if (delta.patchesDeferred === true) merged.patchesDeferred = true;
  return merged;
}

/**
 * Merges a tracked-only ReviewPreview with a completionDelta follow-up response.
 * - `completionMode === 'unchanged'`: returns `base` marked complete (`incomplete: false`).
 * - `completionMode === 'append-files'`: appends untracked file stats & diffs without duplicating tracked files.
 * - Otherwise (full fallback / legacy response): returns `delta`.
 */
export function mergeCompletionDelta(base: ReviewPreview, delta: ReviewPreview): ReviewPreview {
  if (delta.completionMode === 'unchanged') {
    return {
      sources: base.sources,
      incomplete: false
    };
  }
  if (delta.completionMode === 'append-files') {
    const deltaByKind: Map<string, ReviewSource> = new Map<string, ReviewSource>();
    const deltaById: Map<string, ReviewSource> = new Map<string, ReviewSource>();
    const consumed: Set<ReviewSource> = new Set<ReviewSource>();
    for (const source of delta.sources) {
      if (source.kind) deltaByKind.set(source.kind, source);
      if (source.id) deltaById.set(source.id, source);
    }
    const sources: ReviewSource[] = [];
    for (const source of base.sources) {
      const matched = (source.kind ? deltaByKind.get(source.kind) : undefined) ||
        (source.id ? deltaById.get(source.id) : undefined);
      if (matched !== undefined) {
        consumed.add(matched);
        sources.push(mergeSingleSource(source, matched));
      } else {
        sources.push(source);
      }
    }
    for (const source of delta.sources) {
      if (!consumed.has(source)) {
        sources.push(source);
      }
    }
    return {
      sources,
      incomplete: false
    };
  }
  const fallback: ReviewPreview = {
    sources: delta.sources,
    incomplete: delta.incomplete
  };
  if (delta.completionToken) fallback.completionToken = delta.completionToken;
  if (delta.completionMode) fallback.completionMode = delta.completionMode;
  return fallback;
}

/**
 * Bounded LRU cache of parsed DiffFile entries keyed by
 * `(cwd, mode, baseRef, headSha, path, fingerprint)`.
 *
 * Invalidates all cached entries for a `cwd` immediately whenever `headSha` moves
 * (upstream fix 7ada8de34e8), even when addition/deletion totals appear unchanged.
 */
export class ReviewDiffCache {
  private readonly maxEntries: number;
  private entries: Map<string, CachedDiffEntry> = new Map<string, CachedDiffEntry>();
  private headShas: Map<string, string> = new Map<string, string>();

  constructor(maxEntries: number = DEFAULT_REVIEW_DIFF_CACHE_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  size(): number {
    return this.entries.size;
  }

  capacity(): number {
    return this.maxEntries;
  }

  headShaFor(cwd: string): string {
    return this.headShas.get(cwd.trim()) || '';
  }

  get(key: ReviewDiffCacheKey): DiffFile | undefined {
    const cwd = key.cwd.trim();
    const fingerprint = key.fingerprint.trim();
    if (!cwd || !key.path || !fingerprint) return undefined;
    const composite = buildReviewDiffCacheKey(key);
    const existing = this.entries.get(composite);
    if (existing === undefined) return undefined;
    // Refresh recency for LRU eviction.
    this.entries.delete(composite);
    this.entries.set(composite, existing);
    return existing.file;
  }

  set(key: ReviewDiffCacheKey, file: DiffFile): void {
    const cwd = key.cwd.trim();
    const fingerprint = key.fingerprint.trim();
    if (!cwd || !key.path || !fingerprint) return;
    const headSha = key.headSha.trim();
    if (headSha) {
      const currentSha = this.headShas.get(cwd);
      if (currentSha === undefined) {
        this.headShas.set(cwd, headSha);
      } else if (currentSha !== headSha) {
        this.invalidateForHeadSha(cwd, headSha);
      }
    }
    const composite = buildReviewDiffCacheKey(key);
    if (this.entries.has(composite)) {
      this.entries.delete(composite);
    }
    this.entries.set(composite, { cwd, headSha, key: composite, file });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  /**
   * Records `nextHeadSha` for `cwd`. When HEAD moves to a different SHA, immediately
   * evicts all cached entries for `cwd` and returns `true` to signal a refresh is required.
   */
  invalidateForHeadSha(cwd: string, nextHeadSha: string): boolean {
    const normalizedCwd = cwd.trim();
    const normalizedSha = nextHeadSha.trim();
    if (!normalizedCwd || !normalizedSha) return false;
    const previousSha = this.headShas.get(normalizedCwd);
    if (previousSha === normalizedSha) return false;
    this.headShas.set(normalizedCwd, normalizedSha);
    if (previousSha !== undefined) {
      this.deleteEntriesForCwd(normalizedCwd);
      return true;
    }
    // First observed SHA for this cwd: check if any existing entry belonged to a different non-empty SHA.
    let hadDifferentTaggedSha = false;
    let hadUntaggedEntries = false;
    this.entries.forEach((entry: CachedDiffEntry) => {
      if (entry.cwd !== normalizedCwd) return;
      if (entry.headSha && entry.headSha !== normalizedSha) {
        hadDifferentTaggedSha = true;
      } else if (!entry.headSha) {
        hadUntaggedEntries = true;
      }
    });
    if (hadDifferentTaggedSha) {
      this.deleteEntriesForCwd(normalizedCwd);
      return true;
    }
    if (hadUntaggedEntries) {
      this.deleteEntriesForCwd(normalizedCwd);
    }
    return false;
  }

  invalidateCwd(cwd: string): void {
    const normalizedCwd = cwd.trim();
    if (!normalizedCwd) return;
    this.deleteEntriesForCwd(normalizedCwd);
  }

  clear(): void {
    this.entries.clear();
    this.headShas.clear();
  }

  mergeCompletionDelta(base: ReviewPreview, delta: ReviewPreview): ReviewPreview {
    return mergeCompletionDelta(base, delta);
  }

  /**
   * Resolves parsed DiffFiles for a ReviewSource using per-file content fingerprints.
   * - If every file stat has a fingerprint and hits the cache, skips `parseDiff` completely.
   * - Otherwise parses `source.diff`, reuses cached DiffFile instances for unchanged fingerprints,
   *   and caches newly parsed files that carry fingerprints.
   */
  parseSourceFiles(
    cwd: string,
    mode: string,
    baseRef: string,
    headSha: string,
    source: ReviewSource
  ): DiffFile[] {
    const normalizedCwd = cwd.trim();
    const normalizedBase = baseRef.trim();
    const effectiveSha = headSha.trim() || this.headShaFor(normalizedCwd);
    const stats = source.files || [];

    // Fast path: if every file stat carries a fingerprint and hits cache, avoid reparsing source.diff.
    if (normalizedCwd && stats.length > 0) {
      const cachedFiles: DiffFile[] = [];
      let allHit = true;
      for (const stat of stats) {
        const fp = stat.fingerprint ? stat.fingerprint.trim() : '';
        if (!fp) {
          allHit = false;
          break;
        }
        const hit = this.get({
          cwd: normalizedCwd,
          mode,
          baseRef: normalizedBase,
          headSha: effectiveSha,
          path: stat.path,
          fingerprint: fp
        });
        if (hit === undefined) {
          allHit = false;
          break;
        }
        cachedFiles.push(hit);
      }
      if (allHit) {
        return cachedFiles;
      }
    }

    const fingerprintByExact: Map<string, string> = new Map<string, string>();
    const fingerprintByPath: Map<string, string> = new Map<string, string>();
    for (const stat of stats) {
      const fp = stat.fingerprint ? stat.fingerprint.trim() : '';
      if (!fp) continue;
      const exactKey = statLookupKey(stat.path, stat.previousPath);
      if (!fingerprintByExact.has(exactKey)) fingerprintByExact.set(exactKey, fp);
      if (!fingerprintByPath.has(stat.path)) fingerprintByPath.set(stat.path, fp);
    }

    const parsed = parseDiff(source.diff);
    if (!normalizedCwd || fingerprintByPath.size === 0) {
      return parsed;
    }

    const resolved: DiffFile[] = [];
    const seenPaths: Set<string> = new Set<string>();
    for (const file of parsed) {
      const primaryPath = diffFilePrimaryPath(file);
      seenPaths.add(primaryPath);
      const exactKey = statLookupKey(file.path, file.previousPath);
      const fp = fingerprintByExact.get(exactKey) || fingerprintByPath.get(primaryPath) || '';
      if (!fp) {
        resolved.push(file);
        continue;
      }
      const key: ReviewDiffCacheKey = {
        cwd: normalizedCwd,
        mode,
        baseRef: normalizedBase,
        headSha: effectiveSha,
        path: primaryPath,
        fingerprint: fp
      };
      const hit = this.get(key);
      if (hit !== undefined) {
        resolved.push(hit);
      } else {
        this.set(key, file);
        resolved.push(file);
      }
    }

    // If any fingerprinted file was omitted from source.diff (e.g. deferred) but already cached, keep it.
    for (const stat of stats) {
      if (seenPaths.has(stat.path)) continue;
      const fp = stat.fingerprint ? stat.fingerprint.trim() : '';
      if (!fp) continue;
      const hit = this.get({
        cwd: normalizedCwd,
        mode,
        baseRef: normalizedBase,
        headSha: effectiveSha,
        path: stat.path,
        fingerprint: fp
      });
      if (hit !== undefined) {
        seenPaths.add(stat.path);
        resolved.push(hit);
      }
    }

    return resolved;
  }

  private deleteEntriesForCwd(normalizedCwd: string): void {
    const keysToDelete: string[] = [];
    this.entries.forEach((entry: CachedDiffEntry, key: string) => {
      if (entry.cwd === normalizedCwd) {
        keysToDelete.push(key);
      }
    });
    for (const key of keysToDelete) {
      this.entries.delete(key);
    }
  }
}
