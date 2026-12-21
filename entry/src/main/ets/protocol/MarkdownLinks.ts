export interface ThreadLinkTarget {
  environmentId: string;
  threadId: string;
  decodedThreadId: string;
}

export interface FileLinkTarget {
  path: string;
  line: number;
  column: number;
  isAbsolute: boolean;
  isHomeRelative: boolean;
  isDirectoryHint: boolean;
}

export interface ClassifiedMarkdownLink {
  kind: 'external' | 'mailto' | 'thread' | 'file' | 'blocked';
  href: string;
  thread?: ThreadLinkTarget;
  file?: FileLinkTarget;
}

export interface ResolvedFileLink {
  path: string;
  absolutePath: string;
  line: number;
  column: number;
  isOutsideWorkspace: boolean;
  isDirectoryHint: boolean;
}

const V1_PREFIX = 't3-thread://v1/';
const V2_PREFIX = 't3-thread://v2/';
const HOSTED_PREFIX = 'https://app.t3.codes/threads/';
const HOSTED_SEGMENT = '[A-Za-z0-9_%-]+(?:\\.+[A-Za-z0-9_%-]+)*';
const HOSTED_PATH = new RegExp('^(' + HOSTED_SEGMENT + ')/(' + HOSTED_SEGMENT + ')$');
const THREAD_ID_MAX_LENGTH = 2048;
const POSIX_FILE_ROOTS: string[] = [
  '/Users/', '/home/', '/tmp/', '/var/', '/etc/', '/opt/', '/mnt/', '/Volumes/',
  '/private/', '/root/', '/usr/', '/bin/', '/sbin/', '/lib/', '/lib64/', '/srv/',
  '/dev/', '/proc/', '/sys/', '/run/', '/boot/', '/media/',
  '/workspace/', '/workspaces/'
];
const EXTENSIONLESS_NAMES: string[] = [
  'Makefile', 'makefile', 'GNUmakefile', 'Dockerfile', 'Containerfile', 'Justfile', 'justfile',
  'Rakefile', 'Gemfile', 'Procfile', 'Brewfile', 'Caddyfile', 'Vagrantfile', 'Jenkinsfile',
  'Podfile', 'Fastfile', 'BUILD', 'WORKSPACE', 'LICENSE', 'LICENCE', 'COPYING', 'NOTICE',
  'AUTHORS', 'CONTRIBUTORS', 'CHANGELOG', 'README', 'CODEOWNERS'
];
const EXTENSIONLESS_PATTERN = EXTENSIONLESS_NAMES
  .map((name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');
const POSIX_ROOT_SEGMENT_PATTERN =
  'Users|home|tmp|var|etc|opt|mnt|Volumes|private|root|usr|bin|sbin|lib|lib64|srv|dev|proc|sys|run|boot|media|workspace|workspaces';

export const ENRICHED_INLINE_FILE_LINK_REGEX = new RegExp(
  '^(?!\\S*:\\/\\/)(?:' +
    '(?:\\.{1,2}[\\\\/]|~[\\\\/]|\\/(?:' + POSIX_ROOT_SEGMENT_PATTERN + ')\\/|[A-Za-z]:[\\\\/])[^\\s\\x60]+' +
    '|(?:[\\p{L}\\p{M}\\p{N}._$+@()\\[\\]-]+[\\\\/])+(?:[\\p{L}\\p{M}\\p{N}._$+@()\\[\\]-]+\\.[A-Za-z0-9_-]+|(?:' + EXTENSIONLESS_PATTERN + '))(?::\\d+(?::\\d+|-\\d+)?)?' +
    '|[\\p{L}\\p{M}\\p{N}._$+()\\[\\]-]+\\.[A-Za-z0-9_-]+:\\d+(?::\\d+|-\\d+)?' +
  ')$',
  'u'
);

export function isInlineFileLinkCode(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length > 1024 || /[\x00-\x1f`]/.test(trimmed)) return false;
  if (/(?:^|[\\/])(?:\.{3,}|…)(?:[\\/]|$)/.test(trimmed)) return false;
  return ENRICHED_INLINE_FILE_LINK_REGEX.test(trimmed);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function normalizeDestination(raw: string): string {
  const trimmed = (raw || '').trim();
  return trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : trimmed;
}

function isWindowsDrivePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

function stripLeadingWindowsSlash(value: string): string {
  return /^\/[A-Za-z]:[\\/]/.test(value) ? value.slice(1) : value;
}

function isNetworkPath(value: string): boolean {
  return value.startsWith('//') || value.startsWith('\\\\');
}

export function parseThreadLinkHref(rawHref: string): ThreadLinkTarget | undefined {
  const href = normalizeDestination(rawHref);
  if (!href || /[\x00-\x1f\s]/.test(href)) return undefined;
  if (href.startsWith(HOSTED_PREFIX)) {
    const match = HOSTED_PATH.exec(href.slice(HOSTED_PREFIX.length));
    if (!match) return undefined;
    try {
      const environmentId = decodeURIComponent(match[1]).trim();
      const threadId = decodeURIComponent(match[2]).trim();
      if (!environmentId || !threadId || environmentId.length > 256 || threadId.length > THREAD_ID_MAX_LENGTH) {
        return undefined;
      }
      return { environmentId, threadId, decodedThreadId: threadId };
    } catch (_) {
      return undefined;
    }
  }
  if (href.startsWith(V1_PREFIX)) {
    const threadId = href.slice(V1_PREFIX.length).trim();
    if (!threadId || threadId.length > THREAD_ID_MAX_LENGTH) return undefined;
    const decoded = safeDecode(threadId).trim();
    return { environmentId: '', threadId, decodedThreadId: decoded || threadId };
  }
  if (href.startsWith(V2_PREFIX)) {
    const rest = href.slice(V2_PREFIX.length);
    const slash = rest.indexOf('/');
    if (slash <= 0 || slash === rest.length - 1) return undefined;
    const environmentId = rest.slice(0, slash).trim();
    const threadId = rest.slice(slash + 1).trim();
    if (!environmentId || !threadId || environmentId.length > 256 || threadId.length > THREAD_ID_MAX_LENGTH) return undefined;
    const decoded = safeDecode(threadId).trim();
    return { environmentId, threadId, decodedThreadId: decoded || threadId };
  }
  return undefined;
}

/**
 * Candidate thread IDs in upstream priority order: written/raw ID first, then percent-decoded
 * fallback for custom-scheme links (hosted links decode once on parse so raw === decoded).
 */
export function threadLinkCandidates(target: ThreadLinkTarget): string[] {
  const raw = (target.threadId || '').trim();
  const decoded = (target.decodedThreadId || '').trim();
  if (!raw && !decoded) return [];
  if (!raw) return [decoded];
  if (!decoded || decoded === raw) return [raw];
  return [raw, decoded];
}

function parseFileUrlPath(href: string): { path: string; hash: string } | undefined {
  const match = /^file:\/\/([^/?#]*)(\/[^?#]*)(?:\?[^#]*)?(#.*)?$/i.exec(href);
  if (!match) return undefined;
  const authority = match[1].toLowerCase();
  if (authority && authority !== 'localhost') return undefined;
  return {
    path: stripLeadingWindowsSlash(safeDecode(match[2])),
    hash: safeDecode(match[3] || '')
  };
}

function splitPathPosition(rawPath: string, hash: string): { path: string; line: number; column: number } {
  let path = rawPath;
  let line = 0;
  let column = 0;
  const lineColMatch = /^(.*?):(\d+):(\d+)$/.exec(path);
  if (lineColMatch && lineColMatch[1]) {
    path = lineColMatch[1];
    line = Number.parseInt(lineColMatch[2], 10);
    column = Number.parseInt(lineColMatch[3], 10);
  } else {
    const lineRangeMatch = /^(.*?):(\d+)(?:-\d+)?$/.exec(path);
    if (lineRangeMatch && lineRangeMatch[1]) {
      path = lineRangeMatch[1];
      line = Number.parseInt(lineRangeMatch[2], 10);
    }
  }
  if (line <= 0 && hash) {
    const hashMatch = /^#L(\d+)(?:C(\d+))?(?:-L?\d+)?$/i.exec(hash);
    if (hashMatch) {
      line = Number.parseInt(hashMatch[1], 10);
      if (hashMatch[2]) column = Number.parseInt(hashMatch[2], 10);
    }
  }
  return {
    path,
    line: Number.isSafeInteger(line) && line > 0 ? line : 0,
    column: Number.isSafeInteger(column) && column > 0 ? column : 0
  };
}

function hasDisallowedScheme(value: string): boolean {
  if (isWindowsDrivePath(value)) return false;
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):(.*)$/.exec(value);
  if (!match) return false;
  const rest = match[2] || '';
  if (rest.startsWith('//')) return true;
  return !/^\d+(?::\d+|-\d+)?$/.test(rest);
}

function looksLikeFilePath(path: string, hasLine: boolean): boolean {
  if (!path || path.length > 1024 || /[\x00-\x1f]/.test(path)) return false;
  if (isNetworkPath(path)) return false;
  if (/(?:^|[\\/])(?:\.{3,}|…)(?:[\\/]|$)/.test(path)) return false;
  if ((path.startsWith('~/') && path.length > 2) || (path.startsWith('~\\') && path.length > 2) ||
    isWindowsDrivePath(path)) {
    return true;
  }
  if (path === '.' || path.startsWith('./') || path.startsWith('../')) return true;
  if (path.startsWith('/')) {
    if (POSIX_FILE_ROOTS.some((prefix: string) => path.startsWith(prefix))) return true;
    if (hasLine || path.endsWith('/')) return true;
    const base = path.slice(path.lastIndexOf('/') + 1);
    return EXTENSIONLESS_NAMES.includes(base) || /\.[A-Za-z0-9_-]+$/.test(base.trim());
  }
  const clean = path.replace(/\\/g, '/');
  if (EXTENSIONLESS_NAMES.includes(clean)) return true;
  if (clean.includes('/')) return true;
  // Bare relative filename like `README.md`, `+page.svelte`, `posts.$id.tsx` (avoid emails).
  if (clean.includes('@')) return false;
  return /^[^/\\:*?"<>|]+\.[A-Za-z0-9_-]+$/.test(clean.trim());
}

function trimTrailingDirectorySeparators(value: string): string {
  if (/^\/+$/.test(value)) return '/';
  if (/^[A-Za-z]:[\\/]+$/.test(value)) {
    return value.slice(0, 2) + (value.includes('\\') ? '\\' : '/');
  }
  return value.replace(/[\\/]+$/, '');
}

export function parseMarkdownFileLink(rawHref: string): FileLinkTarget | undefined {
  const input = rawHref || '';
  const trimmedRaw = input.trim();
  if (!trimmedRaw || /[\x00-\x1f]/.test(input)) {
    return undefined;
  }
  const isAngle = trimmedRaw.startsWith('<') && trimmedRaw.endsWith('>');
  const href = isAngle ? trimmedRaw.slice(1, -1) : input;
  if (!href.trim() || href.startsWith('#') || href.startsWith('?') || isNetworkPath(href)) {
    return undefined;
  }
  let rawPath = '';
  let hash = '';
  if (/^file:/i.test(href)) {
    const parsed = parseFileUrlPath(href);
    if (!parsed) return undefined;
    rawPath = parsed.path;
    hash = parsed.hash;
  } else {
    // Split literal URL `#` and `?` BEFORE percent-decoding so encoded filename characters
    // (`%23` '#', `%3F` '?', `%26` '&', `%27` "'", `%2C` ',', `%25` '%', `%21` '!', `%7E` '~')
    // survive intact.
    const hashIdx = href.indexOf('#');
    const withoutHash = hashIdx >= 0 ? href.slice(0, hashIdx) : href;
    hash = hashIdx >= 0 ? safeDecode(href.slice(hashIdx)) : '';
    const queryIdx = withoutHash.indexOf('?');
    const withoutQuery = queryIdx >= 0 ? withoutHash.slice(0, queryIdx) : withoutHash;
    rawPath = stripLeadingWindowsSlash(safeDecode(withoutQuery));
  }
  if (!rawPath || hasDisallowedScheme(rawPath)) return undefined;
  const split = splitPathPosition(rawPath, hash);
  if (!looksLikeFilePath(split.path, split.line > 0)) return undefined;
  const isDirectoryHint = /[\\/]$/.test(split.path) || split.path === '.';
  const trimmedPath = isDirectoryHint
    ? trimTrailingDirectorySeparators(split.path)
    : split.path;
  const isHomeRelative = trimmedPath.startsWith('~/') || trimmedPath.startsWith('~\\');
  const isAbsolute = trimmedPath.startsWith('/') || isWindowsDrivePath(trimmedPath);
  return {
    path: trimmedPath,
    line: split.line,
    column: split.column,
    isAbsolute,
    isHomeRelative,
    isDirectoryHint
  };
}

export function classifyMarkdownLink(rawHref: string): ClassifiedMarkdownLink {
  const input = rawHref || '';
  const trimmed = input.trim();
  if (!trimmed || /[\x00-\x1f]/.test(input)) {
    return { kind: 'blocked', href: '' };
  }
  const isAngle = trimmed.startsWith('<') && trimmed.endsWith('>');
  const unwrapped = isAngle ? trimmed.slice(1, -1) : input;
  const trimmedHref = unwrapped.trim();
  if (!trimmedHref || trimmedHref.startsWith('#')) {
    return { kind: 'blocked', href: trimmedHref };
  }
  const thread = parseThreadLinkHref(trimmedHref);
  if (thread) {
    return { kind: 'thread', href: trimmedHref, thread };
  }
  if (/^https?:\/\//i.test(trimmedHref)) {
    return { kind: 'external', href: trimmedHref };
  }
  if (/^(?:mailto|tel):/i.test(trimmedHref)) {
    return { kind: 'mailto', href: trimmedHref };
  }
  const file = parseMarkdownFileLink(isAngle ? trimmed : unwrapped);
  if (file) {
    return { kind: 'file', href: unwrapped, file };
  }
  return { kind: 'blocked', href: unwrapped };
}

function normalizeRelativeSegments(value: string): string {
  const stack: string[] = [];
  for (const segment of value.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return '';
      stack.pop();
    } else {
      stack.push(segment);
    }
  }
  return stack.join('/');
}

export function inferHomeFromCwd(cwd: string): string | undefined {
  const trimmed = (cwd || '').trim();
  if (!trimmed) return undefined;
  const posixUser = /^\/Users\/([^/]+)/.exec(trimmed);
  if (posixUser && posixUser[1]) {
    return '/Users/' + posixUser[1];
  }
  const posixHome = /^\/home\/([^/]+)/.exec(trimmed);
  if (posixHome && posixHome[1]) {
    return '/home/' + posixHome[1];
  }
  const windowsUser = /^([A-Za-z]:[\\/]Users[\\/][^\\/]+)/i.exec(trimmed);
  if (windowsUser && windowsUser[1]) {
    return windowsUser[1];
  }
  return undefined;
}

function normalizeWorkspaceRoot(cwd: string): string {
  const raw = cwd || '';
  if (!raw.trim()) return '';
  return trimTrailingDirectorySeparators(raw);
}

export function resolveFileLinkForWorkspace(cwd: string, target: FileLinkTarget): ResolvedFileLink | undefined {
  const root = normalizeWorkspaceRoot(cwd);
  let effectivePath = target.path;
  let isAbsolute = target.isAbsolute;

  if (target.isHomeRelative) {
    const home = inferHomeFromCwd(root);
    if (!home) return undefined;
    const subpath = normalizeRelativeSegments(target.path.slice(2));
    if (!subpath) return undefined;
    effectivePath = joinRootPath(home, subpath);
    isAbsolute = true;
  }

  if (isAbsolute) {
    const normalizedTarget = effectivePath.replace(/\\/g, '/');
    const normalizedRoot = root.replace(/\\/g, '/');
    const caseInsensitive = isWindowsDrivePath(effectivePath) || isWindowsDrivePath(root);
    const comparableTarget = caseInsensitive ? normalizedTarget.toLowerCase() : normalizedTarget;
    const comparableRoot = caseInsensitive ? normalizedRoot.toLowerCase() : normalizedRoot;
    if (normalizedRoot && comparableTarget === comparableRoot) {
      return {
        path: '',
        absolutePath: effectivePath,
        line: target.line,
        column: target.column,
        isOutsideWorkspace: false,
        isDirectoryHint: true
      };
    }
    const rootPrefix = normalizedRoot.endsWith('/') ? normalizedRoot : (normalizedRoot + '/');
    const comparablePrefix = caseInsensitive ? rootPrefix.toLowerCase() : rootPrefix;
    if (normalizedRoot && comparableTarget.startsWith(comparablePrefix)) {
      const rel = normalizeRelativeSegments(normalizedTarget.slice(rootPrefix.length));
      if (rel) {
        return {
          path: rel,
          absolutePath: effectivePath,
          line: target.line,
          column: target.column,
          isOutsideWorkspace: false,
          isDirectoryHint: target.isDirectoryHint
        };
      }
    }
    return {
      path: effectivePath,
      absolutePath: effectivePath,
      line: target.line,
      column: target.column,
      isOutsideWorkspace: true,
      isDirectoryHint: target.isDirectoryHint
    };
  }
  const cleanRelative = effectivePath.replace(/\\/g, '/').replace(/\/+$/, '');
  if ((cleanRelative === '.' || cleanRelative === './') && root) {
    return {
      path: '',
      absolutePath: root,
      line: target.line,
      column: target.column,
      isOutsideWorkspace: false,
      isDirectoryHint: true
    };
  }
  const rel = normalizeRelativeSegments(effectivePath);
  if (!rel || !root) return undefined;
  return {
    path: rel,
    absolutePath: joinRootPath(root, rel),
    line: target.line,
    column: target.column,
    isOutsideWorkspace: false,
    isDirectoryHint: target.isDirectoryHint
  };
}

export interface ProjectFileCandidate {
  path: string;
  kind: string;
}

export interface ProjectSearchRoot {
  root: string;
  entries: ProjectFileCandidate[];
}

function basenameOf(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function joinRootPath(root: string, rel: string): string {
  const cleanRel = rel.replace(/^[\\/]+/, '');
  const sep = isWindowsDrivePath(root) ? (root.includes('\\') ? '\\' : '/') : '/';
  if (root === '/' || /^[A-Za-z]:[\\/]$/.test(root)) {
    return root + cleanRel.replace(/\//g, sep);
  }
  const cleanRoot = root.replace(/[\\/]+$/, '');
  return cleanRoot + sep + cleanRel.replace(/\//g, sep);
}

/**
 * Resolves a bare basename across candidate project roots, returning `undefined` when
 * multiple distinct files (including case-insensitive collisions across roots) make it ambiguous.
 */
export function pickProjectLinkMatch(relativePath: string, searches: ProjectSearchRoot[]): string | undefined {
  const target = (relativePath || '').trim();
  if (!target) return undefined;
  const isBasename = !target.includes('/') && !target.includes('\\');
  const folded = target.toLowerCase();
  const matches: Map<string, string> = new Map();
  let rootHits = 0;

  const addMatch = (resolved: string): void => {
    const key = resolved.replace(/\\/g, '/').toLowerCase();
    if (!matches.has(key)) matches.set(key, resolved);
  };

  for (const search of searches) {
    if (isBasename) {
      let hasAnyFolded = false;
      const exact: string[] = [];
      const ci: string[] = [];
      for (const entry of search.entries) {
        if (entry.kind !== 'file') continue;
        const base = basenameOf(entry.path);
        if (base.toLowerCase() !== folded) continue;
        hasAnyFolded = true;
        if (base === target) exact.push(entry.path);
        ci.push(entry.path);
      }
      if (!hasAnyFolded) continue;
      rootHits += 1;
      if (exact.length === 1) {
        addMatch(joinRootPath(search.root, exact[0]));
      } else if (exact.length === 0 && ci.length === 1) {
        addMatch(joinRootPath(search.root, ci[0]));
      } else {
        for (const p of ci) addMatch(joinRootPath(search.root, p));
      }
    } else {
      const normalizedTarget = target.replace(/\\/g, '/').replace(/^\.\//, '');
      for (const entry of search.entries) {
        if (entry.kind !== 'file') continue;
        const normalizedEntry = entry.path.replace(/\\/g, '/').replace(/^\.\//, '');
        if (normalizedEntry === normalizedTarget || normalizedEntry.toLowerCase() === normalizedTarget.toLowerCase()) {
          addMatch(joinRootPath(search.root, entry.path));
        }
      }
    }
  }

  if (isBasename && rootHits > 1) {
    for (const search of searches) {
      for (const entry of search.entries) {
        if (entry.kind === 'file' && basenameOf(entry.path).toLowerCase() === folded) {
          addMatch(joinRootPath(search.root, entry.path));
        }
      }
    }
  }

  if (matches.size !== 1) return undefined;
  const first = matches.values().next();
  return first.done ? undefined : first.value;
}
