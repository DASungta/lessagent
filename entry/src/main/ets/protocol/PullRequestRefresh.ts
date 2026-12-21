import { optionalRecord } from './Wire';

export type PullRequestRefreshKind = 'all' | 'list' | 'pull-request';

export interface PullRequestRefreshRepository {
  host: string;
  repository: string;
}

export interface PullRequestRefreshTarget {
  host?: string;
  repository: string;
  number: number;
  projectId?: string;
}

export interface PullRequestRefreshEvent {
  kind: PullRequestRefreshKind;
  revision?: number;
  streamId?: string;
  provider?: string;
  host?: string;
  repository?: string;
  number?: number;
  projectId?: string;
  projectIds?: string[];
  repositories?: PullRequestRefreshRepository[];
  reason?: string;
}

function trimmedString(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  return value.trim();
}

function positiveInt(value: Object | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return undefined;
  return value;
}

function nonNegativeInt(value: Object | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return undefined;
  return value;
}

function parseStringList(value: Object | undefined): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  for (const item of value as Object[]) {
    if (typeof item === 'string') {
      const cleaned = item.trim();
      if (cleaned) out.push(cleaned);
    }
  }
  return out;
}

function parseRepositories(value: Object | undefined): PullRequestRefreshRepository[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: PullRequestRefreshRepository[] = [];
  for (const item of value as Object[]) {
    const row = optionalRecord(item);
    if (!row) continue;
    const host = trimmedString(row.host);
    const repository = trimmedString(row.repository);
    if (host && repository) {
      out.push({ host, repository });
    }
  }
  return out;
}

export function normalizePullRequestHost(host?: string): string {
  if (!host) return '';
  return host
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
}

export function normalizePullRequestRepository(repository?: string): string {
  if (!repository) return '';
  return repository
    .trim()
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
}

function samePullRequestRepository(
  leftHost: string | undefined,
  leftRepo: string | undefined,
  rightHost: string | undefined,
  rightRepo: string | undefined
): boolean {
  const normalizedLeftRepo = normalizePullRequestRepository(leftRepo);
  const normalizedRightRepo = normalizePullRequestRepository(rightRepo);
  if (!normalizedLeftRepo || !normalizedRightRepo || normalizedLeftRepo !== normalizedRightRepo) {
    return false;
  }
  const normalizedLeftHost = normalizePullRequestHost(leftHost);
  const normalizedRightHost = normalizePullRequestHost(rightHost);
  if (normalizedLeftHost && normalizedRightHost && normalizedLeftHost !== normalizedRightHost) {
    return false;
  }
  return true;
}

/**
 * Parses a pullRequests.subscribeRefreshes payload into a normalized PullRequestRefreshEvent.
 *
 * Accepts:
 * - Legacy bare revision integers (e.g. `0`, `1`, `42`)
 * - Legacy unscoped `{}` or `{ kind: 'all' }`
 * - Explicit scoped `{ kind: 'list' | 'pull-request', ... }`
 * - Upstream exact wire shape `{ revision, streamId?, reason?, scope?: { projectId?, projectIds?, repositories?, reference? } }`
 */
export function parsePullRequestRefreshEvent(raw: Object): PullRequestRefreshEvent | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    const revision = nonNegativeInt(raw);
    if (revision === undefined) return undefined;
    return { kind: 'all', revision };
  }
  const row = optionalRecord(raw);
  if (!row) return undefined;

  const revision = nonNegativeInt(row.revision);
  const streamId = trimmedString(row.streamId);
  const provider = trimmedString(row.provider);
  const reason = trimmedString(row.reason);
  const scope = optionalRecord(row.scope);
  const scopeRef = scope ? optionalRecord(scope.reference) : undefined;

  const projectId = trimmedString(row.projectId) ||
    (scopeRef ? trimmedString(scopeRef.projectId) : '') ||
    (scope ? trimmedString(scope.projectId) : '');
  const projectIds = parseStringList(row.projectIds) ||
    (scope ? parseStringList(scope.projectIds) : undefined);
  const repositories = parseRepositories(row.repositories) ||
    (scope ? parseRepositories(scope.repositories) : undefined);

  const singleRepo = repositories && repositories.length === 1 ? repositories[0] : undefined;
  const host = trimmedString(row.host) ||
    (scopeRef ? trimmedString(scopeRef.host) : '') ||
    (singleRepo ? singleRepo.host : '');
  const repository = trimmedString(row.repository) ||
    (scopeRef ? trimmedString(scopeRef.repository) : '') ||
    (singleRepo ? singleRepo.repository : '');
  const number = positiveInt(row.number) || (scopeRef ? positiveInt(scopeRef.number) : undefined);

  let kind: PullRequestRefreshKind;
  if (row.kind !== undefined) {
    if (row.kind !== 'all' && row.kind !== 'list' && row.kind !== 'pull-request') {
      return undefined;
    }
    kind = row.kind as PullRequestRefreshKind;
  } else if (scopeRef && trimmedString(scopeRef.repository) && positiveInt(scopeRef.number) !== undefined) {
    kind = 'pull-request';
  } else if (trimmedString(row.repository) && positiveInt(row.number) !== undefined) {
    kind = 'pull-request';
  } else if (
    projectId ||
    (projectIds !== undefined && projectIds.length > 0) ||
    (repositories !== undefined && repositories.length > 0) ||
    host ||
    repository
  ) {
    kind = 'list';
  } else {
    kind = 'all';
  }

  const event: PullRequestRefreshEvent = { kind };
  if (revision !== undefined) event.revision = revision;
  if (streamId) event.streamId = streamId;
  if (provider) event.provider = provider;
  if (host) event.host = host;
  if (repository) event.repository = repository;
  if (number !== undefined) event.number = number;
  if (projectId) event.projectId = projectId;
  if (projectIds !== undefined && projectIds.length > 0) event.projectIds = projectIds;
  if (repositories !== undefined && repositories.length > 0) event.repositories = repositories;
  if (reason) event.reason = reason;
  return event;
}

/**
 * Returns true if `event` should trigger a refresh for the open pull request `target`.
 * Uses case-insensitive normalized host and repository matching.
 */
export function pullRequestRefreshMatchesTarget(
  event: PullRequestRefreshEvent,
  target: PullRequestRefreshTarget
): boolean {
  if (event.kind === 'all') return true;

  if (event.kind === 'pull-request') {
    if (event.number !== undefined && event.number !== target.number) {
      return false;
    }
    if (event.repository) {
      if (samePullRequestRepository(event.host, event.repository, target.host, target.repository)) {
        return true;
      }
      if (event.repositories && event.repositories.some((entry: PullRequestRefreshRepository) =>
        samePullRequestRepository(entry.host, entry.repository, target.host, target.repository))) {
        return true;
      }
      return false;
    }
    if (event.repositories && event.repositories.length > 0) {
      return event.repositories.some((entry: PullRequestRefreshRepository) =>
        samePullRequestRepository(entry.host, entry.repository, target.host, target.repository));
    }
    if (event.projectIds && event.projectIds.length > 0) {
      return !!target.projectId && event.projectIds.includes(target.projectId);
    }
    if (event.projectId) {
      return !!target.projectId && event.projectId === target.projectId;
    }
    if (event.host && target.host) {
      return normalizePullRequestHost(event.host) === normalizePullRequestHost(target.host);
    }
    return true;
  }

  // `kind === 'list'`: matches open detail only if it carries explicit matching repo/project scope
  // (e.g., upstream repo-scoped `turn-pushed` event). A bare unscoped `{ kind: 'list' }` affects only lists.
  if (event.repositories && event.repositories.length > 0) {
    if (event.repositories.some((entry: PullRequestRefreshRepository) =>
      samePullRequestRepository(entry.host, entry.repository, target.host, target.repository))) {
      return true;
    }
  }
  if (event.repository) {
    if (samePullRequestRepository(event.host, event.repository, target.host, target.repository)) {
      return true;
    }
    if (!event.projectId && (!event.projectIds || event.projectIds.length === 0)) {
      return false;
    }
  }
  if (event.projectIds && event.projectIds.length > 0) {
    return !!target.projectId && event.projectIds.includes(target.projectId);
  }
  if (event.projectId) {
    return !!target.projectId && event.projectId === target.projectId;
  }
  if (event.repositories && event.repositories.length > 0) {
    return false;
  }
  if (event.host) {
    return !!target.host && normalizePullRequestHost(event.host) === normalizePullRequestHost(target.host);
  }
  return false;
}

/**
 * Returns true if `event` affects pull request listings.
 * Mirrors upstream `pullRequestRefreshMatchesList`: plain non-push `turn` events
 * leave listing epochs untouched and do not require refetching the list.
 */
export function pullRequestRefreshAffectsList(
  event: PullRequestRefreshEvent,
  filterProjectId?: string
): boolean {
  if (event.reason === 'turn') return false;
  if (event.kind === 'all') return true;
  const projectFilter = filterProjectId ? filterProjectId.trim() : '';
  if (projectFilter) {
    if (event.projectIds && event.projectIds.length > 0) {
      return event.projectIds.includes(projectFilter);
    }
    if (event.kind === 'list' && event.projectId) {
      return event.projectId === projectFilter;
    }
  }
  return true;
}

function eventScopeSignature(event: PullRequestRefreshEvent): string {
  const repos = event.repositories
    ? event.repositories.map((entry: PullRequestRefreshRepository) =>
      normalizePullRequestHost(entry.host) + '/' + normalizePullRequestRepository(entry.repository)).join(',')
    : '';
  const projectIds = event.projectIds ? event.projectIds.join(',') : '';
  return [
    event.kind,
    event.streamId || '',
    event.reason || '',
    event.projectId || '',
    projectIds,
    normalizePullRequestHost(event.host),
    normalizePullRequestRepository(event.repository),
    event.number !== undefined ? String(event.number) : '',
    repos
  ].join('\0');
}

/**
 * Tracks revision continuity per refresh stream (mirroring upstream `appendPullRequestRefreshLog`):
 * - Ignores initial baseline `revision === 0` before any real refresh.
 * - Ignores identical replayed signals after quiet reconnect.
 * - Upgrades to `kind: 'all'` when a stream restart, revision gap, or reset may have skipped scopes.
 */
export class PullRequestRefreshTracker {
  private lastRevision: number | undefined = undefined;
  private lastStreamId: string | undefined = undefined;
  private lastSignature: string = '';

  accept(event: PullRequestRefreshEvent): PullRequestRefreshEvent | undefined {
    const signature = eventScopeSignature(event);
    if (event.revision === undefined) {
      return event;
    }
    if (event.revision === 0 && this.lastRevision === undefined) {
      return undefined;
    }
    if (
      this.lastRevision !== undefined &&
      event.revision === this.lastRevision &&
      event.streamId === this.lastStreamId &&
      signature === this.lastSignature
    ) {
      return undefined;
    }
    const missedIntermediate = this.lastRevision !== undefined && (
      event.streamId !== this.lastStreamId ||
      event.revision <= this.lastRevision ||
      event.revision > this.lastRevision + 1
    );
    this.lastRevision = event.revision;
    this.lastStreamId = event.streamId;
    this.lastSignature = signature;
    if (missedIntermediate) {
      const widened: PullRequestRefreshEvent = {
        kind: 'all',
        revision: event.revision
      };
      if (event.streamId) widened.streamId = event.streamId;
      return widened;
    }
    return event;
  }

  reset(): void {
    this.lastRevision = undefined;
    this.lastStreamId = undefined;
    this.lastSignature = '';
  }
}
