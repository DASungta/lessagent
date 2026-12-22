import { compactArray, objects, record, RpcFailure, text } from './Wire';

export function isProjectReadFileBinaryError(reason: Object | undefined): boolean {
  if (reason === undefined || reason === null || typeof reason !== 'object' || Array.isArray(reason)) {
    return false;
  }
  if (reason instanceof RpcFailure) {
    return reason.errorTag === 'ProjectReadFileError' && reason.errorFailure === 'binary_file';
  }
  const row = reason as Record<string, Object>;
  if (row.errorTag === 'ProjectReadFileError' && row.errorFailure === 'binary_file') {
    return true;
  }
  return row._tag === 'ProjectReadFileError' && row.failure === 'binary_file';
}

export interface WorkspaceEntry {
  path: string;
  name: string;
  kind: string;
  ignored: boolean;
  depth: number;
}

export interface WorkspaceFile {
  relativePath: string;
  contents: string;
  byteLength: number;
  truncated: boolean;
  exists: boolean;
}

export interface ContentMatch {
  path: string;
  lineNumber: number;
  lineContent: string;
  ranges: Array<{ start: number; end: number }>;
}

export interface FileLine {
  number: number;
  text: string;
}

export function matchesContentSearchLine(line: string, excerpt: string, query: string): boolean {
  if (line === excerpt) return true;
  // Upstream git grep caps excerpts at 512 UTF-16 units. Ambiguous shorter excerpts are not trusted.
  if (excerpt.length !== 512 || /[\uD800-\uDBFF]$/.test(excerpt) || !line.startsWith(excerpt) || !query) return false;
  const foldAscii = (value: string): string => value.replace(/[A-Z]/g, (letter: string) => letter.toLowerCase());
  return foldAscii(line).includes(foldAscii(query));
}

const MAX_DISPLAY_LINE = 4000;
export const FILE_PATH_MAX_LENGTH = 4096;
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

function isWindowsPlatform(platform: string): boolean {
  return platform.toLowerCase().startsWith('win');
}

function normalizePlatformPath(path: string, platform: string = ''): string {
  if (isWindowsPlatform(platform)) {
    return path.replace(/\\/g, '/');
  }
  // When platform is unspecified, normalize obvious Windows drive/UNC paths while preserving
  // legal POSIX filename backslashes.
  if (!platform && (/^[A-Za-z]:\\/.test(path) || path.startsWith('\\\\'))) {
    return path.replace(/\\/g, '/');
  }
  return path;
}

export function workspaceEntries(value: Object, platform: string = ''): WorkspaceEntry[] {
  return compactArray(objects(record(value).entries), (entry: Object): WorkspaceEntry => {
    const row = record(entry);
    const rawPath = text(row.path);
    if (!rawPath || CONTROL_CHARS.test(rawPath)) {
      throw new Error('工作区条目路径无效');
    }
    const path = normalizePlatformPath(rawPath, platform).replace(/^\.\//, '');
    const kind = text(row.kind);
    if (!path || path.length > FILE_PATH_MAX_LENGTH || path.startsWith('/') ||
      isAbsoluteFilePath(path) ||
      path.split('/').some((part: string) => part === '..' || part === '.')) {
      throw new Error('工作区条目路径无效');
    }
    if (kind !== 'file' && kind !== 'directory') throw new Error('工作区条目类型无效');
    const parts = path.split('/').filter((part: string) => part);
    return { path, name: parts[parts.length - 1] || path, kind,
      ignored: row.ignored === true, depth: Math.max(0, parts.length - 1) };
  });
}

/** The server may return the whole subtree; a browser pane shows only one level. */
export function directEntries(entries: WorkspaceEntry[], directoryPath: string): WorkspaceEntry[] {
  const prefix = directoryPath ? directoryPath.replace(/\/+$/, '') + '/' : '';
  return entries.filter((entry: WorkspaceEntry) => {
    if (prefix && !entry.path.startsWith(prefix)) return false;
    const rest = prefix ? entry.path.slice(prefix.length) : entry.path;
    return !!rest && rest.indexOf('/') < 0;
  }).map((entry: WorkspaceEntry): WorkspaceEntry => ({
    path: entry.path, name: entry.name, kind: entry.kind, ignored: entry.ignored, depth: 0
  }));
}

export function workspaceFile(value: Object, platform: string = ''): WorkspaceFile {
  const row = record(value);
  const rawRelativePath = text(row.relativePath);
  const relativePath = normalizePlatformPath(rawRelativePath, platform);
  const contents = text(row.contents);
  const byteLength = row.byteLength;
  if (!relativePath || relativePath.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(relativePath) ||
    typeof byteLength !== 'number' || !Number.isSafeInteger(byteLength) || byteLength < 0) {
    throw new Error('文件读取结果无效');
  }
  return { relativePath, contents, byteLength, truncated: row.truncated === true, exists: row.exists !== false };
}

export function contentMatches(value: Object): ContentMatch[] {
  return compactArray(objects(record(value).matches), (match: Object): ContentMatch => {
    const row = record(match);
    return {
      path: text(row.path), lineNumber: Number(row.lineNumber), lineContent: text(row.lineContent),
      ranges: compactArray(row.matchRanges, (range: Object) => {
        const item = record(range);
        return { start: Number(item.start), end: Number(item.end) };
      })
    };
  }).filter((match: ContentMatch) => match.path && match.lineNumber > 0 && match.lineContent.length <= 100000);
}

export function contentSearchInput(cwd: string, query: string, regex: boolean = false): Object {
  const value = query.slice(0, 256);
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd) || !value) {
    throw new Error('请输入搜索内容');
  }
  return { cwd, query: value, limit: 100, caseSensitive: false, wholeWord: false, useRegex: regex };
}

export function readFileInput(cwd: string, relativePath: string): Object {
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd) ||
    relativePath.length === 0 || relativePath.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(relativePath)) {
    throw new Error('文件路径无效');
  }
  return { cwd, relativePath };
}

export function writeFileInput(cwd: string, relativePath: string, contents: string, platform: string = ''): Object {
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd) ||
    relativePath.length === 0 || relativePath.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(relativePath)) {
    throw new Error('文件路径无效');
  }
  const normalized = normalizePlatformPath(relativePath, platform);
  if (normalized.startsWith('/') || isAbsoluteFilePath(normalized) || isHomeFilePath(normalized) ||
    normalized.split('/').some((part: string) => part === '..' || part === '.')) {
    throw new Error('文件路径无效');
  }
  return { cwd, relativePath, contents };
}

export function fileMetadataInput(path: string): Object {
  if (!path || !path.trim() || path.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(path)) {
    throw new Error('文件路径无效');
  }
  return { paths: [path] };
}

export function listEntriesInput(cwd: string, directoryPath: string): Object {
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd)) {
    throw new Error('缺少工作目录');
  }
  if (directoryPath.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(directoryPath)) {
    throw new Error('文件路径无效');
  }
  return directoryPath ? { cwd, directoryPath } : { cwd };
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', apng: 'image/apng', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
  svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', tif: 'image/tiff', tiff: 'image/tiff',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/x-m4v',
  mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac', aiff: 'audio/aiff', weba: 'audio/webm',
  pdf: 'application/pdf', epub: 'application/epub+zip', zip: 'application/zip', gz: 'application/gzip',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  ipynb: 'application/x-ipynb+json',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  csv: 'text/csv', tsv: 'text/tab-separated-values', rtf: 'application/rtf',
  md: 'text/markdown', markdown: 'text/markdown', mdx: 'text/markdown',
  mmd: 'text/vnd.mermaid', mermaid: 'text/vnd.mermaid',
  json: 'application/json', jsonc: 'application/json',
  ts: 'text/typescript', tsx: 'text/typescript', js: 'text/javascript', jsx: 'text/javascript',
  css: 'text/css', html: 'text/html', htm: 'text/html', xml: 'text/xml', yaml: 'text/yaml', yml: 'text/yaml',
  toml: 'text/toml', sh: 'text/x-sh', py: 'text/x-python', go: 'text/x-go', rs: 'text/x-rust',
  java: 'text/x-java', kt: 'text/x-kotlin', swift: 'text/x-swift', c: 'text/x-c', h: 'text/x-c',
  cpp: 'text/x-c++', hpp: 'text/x-c++', sql: 'text/x-sql', ets: 'text/typescript'
};

export function mimeType(path: string): string {
  const name = path.split('/').pop() || path;
  const dot = name.lastIndexOf('.');
  const extension = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  return MIME[extension] || 'application/octet-stream';
}

export function isImage(path: string): boolean { return mimeType(path).startsWith('image/'); }
export function isVideo(path: string): boolean { return mimeType(path).startsWith('video/'); }
export function isAudio(path: string): boolean { return mimeType(path).startsWith('audio/'); }
export function isPdf(path: string): boolean { return mimeType(path) === 'application/pdf'; }
export function isEpub(path: string): boolean { return mimeType(path) === 'application/epub+zip'; }
export function isZip(path: string): boolean { return mimeType(path) === 'application/zip'; }
export function isDelimited(path: string): boolean {
  const mime = mimeType(path);
  return mime === 'text/csv' || mime === 'text/tab-separated-values';
}
export function isRtf(path: string): boolean { return mimeType(path) === 'application/rtf'; }
export function isHtml(path: string): boolean { return mimeType(path) === 'text/html'; }
export function isMarkdown(path: string): boolean { return mimeType(path) === 'text/markdown'; }
export function isAbsoluteFilePath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}
export function isHomeFilePath(path: string): boolean {
  return path.startsWith('~/') || path.startsWith('~\\');
}
export function isBinary(path: string): boolean {
  const mime = mimeType(path);
  return !(mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml' ||
    mime === 'application/javascript');
}

export function fileLines(contents: string, limit: number = 100000): FileLine[] {
  const lines = contents.replace(/\r\n?/g, '\n').split('\n');
  const count = Math.min(lines.length, Math.max(0, limit));
  const result: FileLine[] = [];
  for (let index = 0; index < count; index += 1) {
    result.push({ number: index + 1, text: lines[index].replace(/\t/g, '    ').slice(0, MAX_DISPLAY_LINE) });
  }
  return result;
}

export function relativePath(cwd: string, absolutePath: string): string {
  const root = cwd.replace(/\/+$/, '');
  if (!absolutePath.startsWith(root + '/')) throw new Error('文件不在当前工作区');
  return absolutePath.slice(root.length + 1);
}

export function joinPath(cwd: string, path: string): string {
  const clean = path.replace(/^\/+/, '');
  return cwd.replace(/\/+$/, '') + '/' + clean;
}

export function workspaceAssetResource(
  threadId: string,
  cwd: string,
  path: string,
  download: boolean = false,
  platform: string = ''
): Object {
  const relative = normalizePlatformPath(path, platform);
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd) ||
    relative.length === 0 || relative.length > FILE_PATH_MAX_LENGTH || relative.startsWith('/') ||
    /^[a-z]+:/i.test(relative) || CONTROL_CHARS.test(relative) ||
    relative.split('/').some((part: string) => part === '..' || part === '.')) {
    throw new Error('工作区路径无效');
  }
  const absolute = joinPath(cwd, relative);
  if (absolute.length > FILE_PATH_MAX_LENGTH) throw new Error('文件路径过长');
  if (threadId.trim()) {
    if (download) return { _tag: 'media-file', threadId, path: absolute, disposition: 'attachment', hostOnly: true };
    if (isVideo(relative) || isAudio(relative)) return { _tag: 'media-file', threadId, path: absolute, hostOnly: true };
    return { _tag: 'workspace-file', threadId, path: absolute };
  }
  return { _tag: 'draft-workspace-file', cwd, path: relative };
}

/**
 * Builds an upstream `assets.createUrl` resource payload for either a workspace-relative path
 * or an explicit host absolute/`~/` path (such as an HTML report written outside the repo).
 */
export function hostOrWorkspaceAssetResource(
  threadId: string,
  cwd: string,
  path: string,
  download: boolean = false,
  platform: string = ''
): Object {
  const literal = path || '';
  if (literal.length === 0 || literal.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(literal)) {
    throw new Error('文件路径无效');
  }
  if (literal.startsWith('//') || literal.startsWith('\\\\')) {
    throw new Error('不支持网络路径');
  }
  if (isAbsoluteFilePath(literal) || isHomeFilePath(literal)) {
    if (threadId.trim()) {
      if (download) return { _tag: 'media-file', threadId: threadId.trim(), path: literal, disposition: 'attachment' };
      return { _tag: 'media-file', threadId: threadId.trim(), path: literal };
    }
    if (cwd && cwd.trim() && cwd.length <= FILE_PATH_MAX_LENGTH && !CONTROL_CHARS.test(cwd)) {
      return { _tag: 'draft-workspace-file', cwd, path: literal };
    }
    throw new Error('缺少会话或工作目录');
  }
  return workspaceAssetResource(threadId, cwd, literal, download, platform);
}

export function pathAncestors(path: string): string[] {
  const parts = path.split('/').filter((part: string) => part);
  const result: string[] = [];
  for (let index = 1; index < parts.length; index += 1) result.push(parts.slice(0, index).join('/'));
  return result;
}

export function fileIcon(kind: string, path: string): string {
  if (kind === 'directory') return '▸';
  if (isImage(path)) return '▣';
  if (isVideo(path) || isAudio(path)) return '▶';
  if (isMarkdown(path)) return '¶';
  if (isZip(path)) return '▤';
  return '·';
}

/**
 * Builds an upstream `assets.createUrl` resource payload to download a text file in full
 * past the 1 MB RPC preview limit (matches `useFullFileText.ts`).
 */
export function fullFileTextAssetResource(
  threadId: string,
  cwd: string,
  path: string,
  platform: string = ''
): Object {
  const literal = path || '';
  if (literal.length === 0 || literal.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(literal)) {
    throw new Error('文件路径无效');
  }
  if (literal.startsWith('//') || literal.startsWith('\\\\')) {
    throw new Error('不支持网络路径');
  }
  if (isAbsoluteFilePath(literal) || isHomeFilePath(literal)) {
    if (!threadId.trim()) throw new Error('缺少会话标识');
    return { _tag: 'media-file', threadId: threadId.trim(), path: literal, disposition: 'attachment' };
  }
  const relative = normalizePlatformPath(literal, platform);
  if (!cwd || !cwd.trim() || cwd.length > FILE_PATH_MAX_LENGTH || CONTROL_CHARS.test(cwd) ||
    relative.startsWith('/') || relative.split('/').some((part: string) => part === '..' || part === '.')) {
    throw new Error('工作区路径无效');
  }
  const absolute = joinPath(cwd, relative);
  if (absolute.length > FILE_PATH_MAX_LENGTH) throw new Error('文件路径过长');
  if (threadId.trim()) {
    return { _tag: 'media-file', threadId: threadId.trim(), path: absolute, disposition: 'attachment' };
  }
  return { _tag: 'draft-workspace-file', cwd, path: relative };
}
