import { compactArray, compactObjects, objects, record, RpcFailure, text } from './Wire';
import { computeWordDiff, WordDiffSegment } from './FilePreview';

function textList(value: Object | undefined): string[] {
  if (value === undefined || !Array.isArray(value)) return [];
  return (value as Object[]).filter((item: Object) => typeof item === 'string') as string[];
}

export interface DiffRow {
  kind: string;
  text: string;
  oldLine: number;
  newLine: number;
}

export interface DiffHunk {
  header: string;
  rows: DiffRow[];
  lastOldLine: number;
  lastNewLine: number;
}

export interface DiffFile {
  path: string;
  previousPath: string;
  changeType: string;
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: DiffHunk[];
}

export interface ReviewSource {
  id: string;
  kind: string;
  title: string;
  commitSubject: string;
  baseRef: string;
  headRef: string;
  mergeBase?: string;
  diff: string;
  diffHash: string;
  truncated: boolean;
  patchesDeferred?: boolean;
  files: ReviewFileStat[];
}

export interface ReviewFileStat {
  path: string;
  previousPath: string;
  changeType: string;
  additions: number;
  deletions: number;
  fingerprint?: string;
}

export interface ReviewPreview {
  sources: ReviewSource[];
  incomplete: boolean;
  completionToken?: string;
  completionMode?: string;
}

const LONE_FILE_HEADER =
  /^(--- "?a\/|\+\+\+ "?b\/|(---|\+\+\+) (\/dev\/null(\t|$)|[^\t]+\t\d{4}-\d\d-\d\d \d\d:\d\d:\d\d))/;

function decodeUtf8Bytes(bytes: number[]): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      const b1 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++];
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const cp = (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    } else {
      out += String.fromCharCode(b0);
    }
  }
  return out;
}

function unescapeGitQuotedPath(inner: string): string {
  let out = '';
  let i = 0;
  while (i < inner.length) {
    if (inner[i] !== '\\' || i + 1 >= inner.length) {
      out += inner[i++];
      continue;
    }
    if (/^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
      const bytes: number[] = [];
      while (i < inner.length && inner[i] === '\\' && /^[0-7]{3}/.test(inner.slice(i + 1, i + 4))) {
        bytes.push(parseInt(inner.slice(i + 1, i + 4), 8));
        i += 4;
      }
      out += decodeUtf8Bytes(bytes);
      continue;
    }
    const next = inner[i + 1];
    i += 2;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else out += next;
  }
  return out;
}

function stripGitPathDecorations(value: string): string {
  let raw = value.endsWith('\r') ? value.slice(0, -1) : value;
  if (raw.startsWith('"')) {
    let end = 1;
    while (end < raw.length) {
      if (raw[end] === '\\' && end + 1 < raw.length) {
        end += 2;
        continue;
      }
      if (raw[end] === '"') break;
      end += 1;
    }
    if (end < raw.length && raw[end] === '"' && (end === raw.length - 1 || raw[end + 1] === '\t')) {
      return unescapeGitQuotedPath(raw.slice(1, end));
    }
  }
  const tab = raw.indexOf('\t');
  if (tab >= 0) raw = raw.slice(0, tab);
  return raw;
}

export function headerPath(value: string): string {
  let path = stripGitPathDecorations(value);
  if (path.startsWith('a/') || path.startsWith('b/')) path = path.slice(2);
  return path;
}

function parseDiffGitHeader(line: string): string[] {
  const rest = line.slice('diff --git '.length);
  if (rest.startsWith('"')) {
    let end = 1;
    while (end < rest.length) {
      if (rest[end] === '\\' && end + 1 < rest.length) {
        end += 2;
        continue;
      }
      if (rest[end] === '"') break;
      end += 1;
    }
    if (end < rest.length && rest[end] === '"' && rest[end + 1] === ' ') {
      return [headerPath(rest.slice(0, end + 1)), headerPath(rest.slice(end + 2))];
    }
  }
  if (rest.startsWith('a/')) {
    const mid = (rest.length - 1) / 2;
    if (Number.isInteger(mid) && rest[mid] === ' ' && rest.slice(mid + 1, mid + 3) === 'b/' &&
      rest.slice(2, mid) === rest.slice(mid + 3)) {
      const p = rest.slice(2, mid);
      return [p, p];
    }
    const sep = rest.indexOf(' b/');
    if (sep > 2) {
      return [headerPath(rest.slice(0, sep)), headerPath(rest.slice(sep + 1))];
    }
    const qSep = rest.indexOf(' "b/');
    if (qSep > 2) {
      return [headerPath(rest.slice(0, qSep)), headerPath(rest.slice(qSep + 1))];
    }
  }
  const match = /^(.+?) (.+)$/.exec(rest);
  return match ? [headerPath(match[1]), headerPath(match[2])] : ['', ''];
}

export function parseDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | undefined = undefined;
  let hunk: DiffHunk | undefined = undefined;
  let oldLine = 0;
  let newLine = 0;
  let remainingOld = 0;
  let remainingNew = 0;
  let justSawMinusHeader = false;
  const lines = patch.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (file && hunk && (remainingOld > 0 || remainingNew > 0)) {
      if (line.startsWith('\\ No newline')) continue;
      if (line.startsWith('+') && remainingNew > 0) {
        hunk.rows.push({ kind: 'add', text: line.slice(1), oldLine: 0, newLine });
        hunk.lastNewLine = newLine;
        newLine += 1;
        remainingNew -= 1;
        file.additions += 1;
        continue;
      }
      if (line.startsWith('-') && remainingOld > 0) {
        hunk.rows.push({ kind: 'del', text: line.slice(1), oldLine, newLine: 0 });
        hunk.lastOldLine = oldLine;
        oldLine += 1;
        remainingOld -= 1;
        file.deletions += 1;
        continue;
      }
      if (line.startsWith(' ') && (remainingOld > 0 || remainingNew > 0)) {
        hunk.rows.push({ kind: 'context', text: line.slice(1), oldLine, newLine });
        hunk.lastOldLine = oldLine;
        hunk.lastNewLine = newLine;
        oldLine += 1;
        newLine += 1;
        if (remainingOld > 0) remainingOld -= 1;
        if (remainingNew > 0) remainingNew -= 1;
        continue;
      }
    }
    if (line.startsWith('diff --git ')) {
      const pair = parseDiffGitHeader(line);
      file = { path: pair[1], previousPath: pair[0],
        changeType: 'change', additions: 0, deletions: 0, binary: false, hunks: [] };
      files.push(file);
      hunk = undefined;
      remainingOld = 0;
      remainingNew = 0;
      justSawMinusHeader = false;
      continue;
    }
    const isMinusFileHeader = line.startsWith('--- ') && (
      LONE_FILE_HEADER.test(line) ||
      (i + 1 < lines.length && lines[i + 1].startsWith('+++ ')) ||
      (file !== undefined && file.hunks.length === 0)
    );
    const isPlusFileHeader = line.startsWith('+++ ') && (
      LONE_FILE_HEADER.test(line) ||
      justSawMinusHeader ||
      (file !== undefined && file.hunks.length === 0)
    );
    if (!file) {
      if (!isMinusFileHeader && !line.startsWith('@@')) continue;
      file = { path: '', previousPath: '', changeType: 'change', additions: 0, deletions: 0, binary: false, hunks: [] };
      files.push(file);
    }
    if (isMinusFileHeader) {
      if (file.hunks.length > 0) {
        file = { path: '', previousPath: '', changeType: 'change', additions: 0, deletions: 0, binary: false, hunks: [] };
        files.push(file);
        hunk = undefined;
        remainingOld = 0;
        remainingNew = 0;
      }
      const path = headerPath(line.slice(4));
      if (path !== '/dev/null') file.previousPath = path;
      justSawMinusHeader = true;
      continue;
    }
    if (isPlusFileHeader) {
      const path = headerPath(line.slice(4));
      if (path !== '/dev/null') file.path = path;
      justSawMinusHeader = false;
      continue;
    }
    justSawMinusHeader = false;
    if (line.startsWith('new file mode')) { file.changeType = 'new'; continue; }
    if (line.startsWith('deleted file mode')) { file.changeType = 'deleted'; continue; }
    if (line.startsWith('rename from ')) { file.previousPath = stripGitPathDecorations(line.slice(12)); file.changeType = 'rename-pure'; continue; }
    if (line.startsWith('rename to ')) { file.path = stripGitPathDecorations(line.slice(10)); file.changeType = 'rename-pure'; continue; }
    if (line.startsWith('similarity index')) continue;
    if (line.startsWith('index ')) continue;
    if (/^Binary files .* differ$/.test(line) || line === 'GIT binary patch') { file.binary = true; continue; }
    const hunkHeader = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (hunkHeader) {
      oldLine = Number(hunkHeader[1]);
      remainingOld = hunkHeader[2] !== undefined ? Number(hunkHeader[2]) : 1;
      newLine = Number(hunkHeader[3]);
      remainingNew = hunkHeader[4] !== undefined ? Number(hunkHeader[4]) : 1;
      hunk = { header: line, rows: [], lastOldLine: 0, lastNewLine: 0 };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;
    if (line.startsWith('\\ No newline')) continue;
    if (line.startsWith('+')) {
      hunk.rows.push({ kind: 'add', text: line.slice(1), oldLine: 0, newLine });
      hunk.lastNewLine = newLine;
      newLine += 1; file.additions += 1; continue;
    }
    if (line.startsWith('-')) {
      hunk.rows.push({ kind: 'del', text: line.slice(1), oldLine, newLine: 0 });
      hunk.lastOldLine = oldLine;
      oldLine += 1; file.deletions += 1; continue;
    }
    if (line.startsWith(' ')) {
      hunk.rows.push({ kind: 'context', text: line.slice(1), oldLine, newLine });
      hunk.lastOldLine = oldLine; hunk.lastNewLine = newLine;
      oldLine += 1; newLine += 1;
    }
  }
  return files.filter((entry: DiffFile) => entry.path.length > 0 || entry.previousPath.length > 0);
}

export function diffStats(files: DiffFile[]): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const file of files) { additions += file.additions; deletions += file.deletions; }
  return { additions, deletions };
}

export type ChangedFileKind = 'code' | 'tests' | 'mocks' | 'generated' | 'docs';

const CHANGED_GENERATED_FILES: Set<string> = new Set([
  '.terraform.lock.hcl', 'bun.lock', 'bun.lockb', 'cargo.lock', 'composer.lock', 'deno.lock',
  'flake.lock', 'gemfile.lock', 'go.sum', 'go.work.sum', 'gradle.lockfile', 'mix.lock',
  'module.bazel.lock', 'npm-shrinkwrap.json', 'package-lock.json', 'package.resolved',
  'packages.lock.json', 'pdm.lock', 'pipfile.lock', 'pixi.lock', 'pnpm-lock.yaml',
  'podfile.lock', 'poetry.lock', 'pubspec.lock', 'uv.lock', 'yarn.lock'
]);
const CHANGED_GENERATED_NAME =
  /(^zz_generated\.|\.generated\.|\.gen\.|\.(g|freezed)\.dart$|\.designer\.cs$|\.g(\.i)?\.cs$|\.pb\.(gw\.)?go$|\.(pb|grpc)\.swift$|\.pb(grpc|enum|json|server)?\.dart$|_pb2(_grpc)?\.pyi?$|_pb\.(js|ts|d\.ts)$|\.pb\.(cc|h)$|\.min\.(js|css)$|\.([cm]?js|jsx|d\.[cm]?ts|css)\.map$)/i;
const CHANGED_GENERATED_DIRS: Set<string> = new Set(['__generated__', '_generated', 'generated']);

const CHANGED_MOCK_NAME = /(\.snap$|\.(mocks?|fixtures?|stubs?|fakes?)\.[^.]+$)/i;
// Case-sensitive after the prefix: `MockClock.ts` is a mock, `Mockup.ts` is not.
const CHANGED_MOCK_PREFIX = /^([Mm]ocks?|[Ff]ixtures?|[Ss]tubs?|[Ff]akes?)([-_.A-Z]|$)/;
const CHANGED_MOCK_DIRS: Set<string> = new Set([
  '__fixtures__', '__mocks__', '__snapshots__', 'fakes', 'fixture',
  'fixtures', 'mock', 'mocks', 'stubs', 'testdata'
]);

const CHANGED_TEST_NAME =
  /(\.(test|spec|e2e|eval|stories)\.[^.]+$|\.(test|spec)-d\.[cm]?[jt]sx?$|\.cy\.[cm]?[jt]sx?$|_(tests?|spec)\.[^.]+$|^test_.+\.py$|^tests\.py$|^conftest\.py$|^(vitest|jest)\.setup\.[^.]+$)/i;
// Case-sensitive: `FooTest.java` is a test class, `Latest.java` is not.
const CHANGED_CLASS_TEST_NAME = /(Tests?|Spec)\.(java|kt|kts|scala|groovy|cs|php|swift|m)$/;
const CHANGED_STANDALONE_JS_TEST = /^(test|spec)\.([cm]?[jt]s|[jt]sx)$/i;
const CHANGED_TEST_DIRS: Set<string> = new Set([
  '__tests__', '__test__', 'cypress', 'e2e', 'evals', 'spec', 'specs', 'test', 'tests'
]);

const CHANGED_DOCS_NAME =
  /^(?:readme|changelog|contributing|authors|contributors|license|licence|copying|notice)$|\.(md|mdx|markdown|rst|adoc|txt)$/i;
// Plain-text files that tools read as config or input, not prose.
const CHANGED_NOT_DOCS_NAME =
  /^(requirements.*|(dev|test)-requirements|constraints.*|CMakeLists|robots|llms)\.txt$/i;
const CHANGED_REQUIREMENTS_PATH = /(^|\/)requirements\/[^/]+\.txt$/i;

// Paths come from Git, where `/` is the only separator and `\` is a legal filename character.
export function classifyChangedFile(path: string): ChangedFileKind {
  const segments = path.split('/');
  const name = segments.pop() ?? '';
  const dirs = segments.map((segment: string) => segment.toLowerCase());
  const inDir = (set: Set<string>): boolean => dirs.some((dir: string) => set.has(dir));
  if (CHANGED_GENERATED_FILES.has(name.toLowerCase()) || CHANGED_GENERATED_NAME.test(name) || inDir(CHANGED_GENERATED_DIRS)) {
    return 'generated';
  }
  if (CHANGED_MOCK_NAME.test(name) || CHANGED_MOCK_PREFIX.test(name) || inDir(CHANGED_MOCK_DIRS)) return 'mocks';
  if (
    CHANGED_TEST_NAME.test(name) ||
    CHANGED_CLASS_TEST_NAME.test(name) ||
    CHANGED_STANDALONE_JS_TEST.test(name) ||
    inDir(CHANGED_TEST_DIRS)
  ) {
    return 'tests';
  }
  if (CHANGED_DOCS_NAME.test(name) && !CHANGED_NOT_DOCS_NAME.test(name) && !CHANGED_REQUIREMENTS_PATH.test(path)) {
    return 'docs';
  }
  return 'code';
}

export function isTestChangedFile(path: string): boolean {
  const kind = classifyChangedFile(path);
  return kind === 'tests' || kind === 'mocks';
}

export interface ChangedFileSummaryInput {
  path: string;
  additions: number;
  deletions: number;
}

export interface ChangedFileBucket {
  additions: number;
  deletions: number;
}

export interface ChangedFilesSummary {
  code: ChangedFileBucket;
  tests: ChangedFileBucket;
  mocks: ChangedFileBucket;
  generated: ChangedFileBucket;
  docs: ChangedFileBucket;
}

function emptyChangedFileBucket(): ChangedFileBucket {
  return { additions: 0, deletions: 0 };
}

export function summarizeChangedFiles(files: readonly ChangedFileSummaryInput[]): ChangedFilesSummary {
  const summary: ChangedFilesSummary = {
    code: emptyChangedFileBucket(),
    tests: emptyChangedFileBucket(),
    mocks: emptyChangedFileBucket(),
    generated: emptyChangedFileBucket(),
    docs: emptyChangedFileBucket()
  };
  for (const file of files) {
    const kind: ChangedFileKind = classifyChangedFile(file.path);
    let bucket: ChangedFileBucket = summary.code;
    if (kind === 'tests') bucket = summary.tests;
    else if (kind === 'mocks') bucket = summary.mocks;
    else if (kind === 'generated') bucket = summary.generated;
    else if (kind === 'docs') bucket = summary.docs;
    bucket.additions += file.additions;
    bucket.deletions += file.deletions;
  }
  return summary;
}

export interface FilteredDiffFiles {
  files: DiffFile[];
  hiddenCount: number;
}

export function filterDiffTestFiles(files: DiffFile[], hideTestFiles: boolean): FilteredDiffFiles {
  if (!hideTestFiles) return { files, hiddenCount: 0 };
  const visible: DiffFile[] = [];
  let hiddenCount = 0;
  for (const file of files) {
    if (isTestChangedFile(file.path || file.previousPath)) hiddenCount += 1;
    else visible.push(file);
  }
  return { files: visible, hiddenCount };
}

export interface OrderableDiffFile {
  additionLines: string[];
  deletionLines: string[];
}

type DiffFileTier = 'source' | 'test' | 'generated';

const ORDER_GENERATED_FILE_NAMES: Set<string> = new Set([
  'pnpm-lock.yaml', 'yarn.lock', 'package-lock.json', 'bun.lockb',
  'Cargo.lock', 'go.sum', 'composer.lock', 'Gemfile.lock'
]);
const ORDER_GENERATED_DIRECTORIES: Set<string> = new Set([
  '__snapshots__', '__generated__', 'dist', 'build', 'vendor'
]);
const ORDER_TEST_DIRECTORIES: Set<string> = new Set(['__tests__', 'tests', 'test']);
const ORDER_MODULE_EXTENSIONS: string[] = ['.mts', '.cts', '.mjs', '.cjs', '.tsx', '.jsx', '.ts', '.js'];
const ORDER_IMPORT_SPECIFIER = /(?:\bfrom|\bimport|\brequire\s*\()\s*\(?\s*["']([^"']+)["']/g;

function lastPathSegment(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash >= 0 ? path.slice(slash + 1) : path;
}

function diffFileTier(path: string): DiffFileTier {
  const segments = path.split('/');
  const name = segments.length > 0 ? segments[segments.length - 1] : '';
  const dirs = segments.slice(0, -1);
  if (
    ORDER_GENERATED_FILE_NAMES.has(name) ||
    name.endsWith('.snap') ||
    name.endsWith('.min.js') ||
    name.endsWith('.min.css') ||
    /\.generated\./.test(name) ||
    dirs.some((segment: string) => ORDER_GENERATED_DIRECTORIES.has(segment))
  ) {
    return 'generated';
  }
  if (
    /\.(?:test|spec)\./.test(name) ||
    dirs.some((segment: string) => ORDER_TEST_DIRECTORIES.has(segment))
  ) {
    return 'test';
  }
  return 'source';
}

function stripExtension(path: string): string {
  const dot = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  return dot > slash ? path.slice(0, dot) : path;
}

function fileBaseName(path: string): string {
  return stripExtension(lastPathSegment(path));
}

function stripModuleExtension(path: string): string {
  const extension = ORDER_MODULE_EXTENSIONS.find((candidate: string) => path.endsWith(candidate));
  return extension === undefined ? path : path.slice(0, -extension.length);
}

function fileModuleName(path: string): string {
  return stripModuleExtension(lastPathSegment(path));
}

function resolveRelativePath(fromPath: string, specifier: string): string {
  const segments = fromPath.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') segments.pop();
    else segments.push(part);
  }
  return segments.join('/');
}

function collectImportedPaths(
  path: string,
  lines: string[],
  byModulePath: Map<string, string>,
  byModuleName: Map<string, string>
): Set<string> {
  const imported: Set<string> = new Set();
  for (const line of lines) {
    ORDER_IMPORT_SPECIFIER.lastIndex = 0;
    let match = ORDER_IMPORT_SPECIFIER.exec(line);
    while (match !== null) {
      const specifier = (match[1] ?? '').replace(/\?.*$/, '');
      const resolved = stripModuleExtension(
        specifier.startsWith('.') ? resolveRelativePath(path, specifier) : specifier
      );
      const target =
        byModulePath.get(resolved) ??
        byModulePath.get(resolved + '/index') ??
        byModuleName.get(fileModuleName(resolved));
      if (target !== undefined && target !== path) imported.add(target);
      match = ORDER_IMPORT_SPECIFIER.exec(line);
    }
  }
  return imported;
}

function orderPathsByImports(paths: string[], imports: Map<string, Set<string>>): string[] {
  const remaining: Set<string> = new Set(paths);
  const ordered: string[] = [];
  const sorted = paths.slice().sort((left: string, right: string) => left.localeCompare(right));
  while (remaining.size > 0) {
    const candidates = sorted.filter((path: string) => remaining.has(path));
    let next: string | undefined = undefined;
    for (const candidate of candidates) {
      const deps = imports.get(candidate);
      let ready = true;
      if (deps !== undefined) {
        for (const dep of Array.from(deps)) {
          if (remaining.has(dep)) {
            ready = false;
            break;
          }
        }
      }
      if (ready) {
        next = candidate;
        break;
      }
    }
    const chosen = next !== undefined ? next : candidates[0];
    remaining.delete(chosen);
    ordered.push(chosen);
  }
  return ordered;
}

function testedSourcePosition(path: string, sourcePositions: Map<string, number>): number {
  let name = lastPathSegment(path).replace(/\.(?:test|spec)\..*$/, '');
  while (true) {
    const position = sourcePositions.get(name);
    if (position !== undefined) return position;
    const dot = name.lastIndexOf('.');
    if (dot <= 0) return Number.MAX_SAFE_INTEGER;
    name = name.slice(0, dot);
  }
}

function orderByImportsAndTier<F extends OrderableDiffFile>(files: F[], pathOf: (file: F) => string): F[] {
  const byPath: Map<string, F[]> = new Map();
  for (const file of files) {
    const path = pathOf(file);
    const existing = byPath.get(path);
    if (existing !== undefined) existing.push(file);
    else byPath.set(path, [file]);
  }
  const allPaths = Array.from(byPath.keys());
  const tiers: Map<string, DiffFileTier> = new Map();
  for (const path of allPaths) tiers.set(path, diffFileTier(path));

  const sourcePaths = allPaths.filter((path: string) => tiers.get(path) === 'source');
  const byModulePath: Map<string, string> = new Map();
  const ambiguousModuleNames: Set<string> = new Set();
  const byModuleName: Map<string, string> = new Map();
  for (const path of sourcePaths) {
    byModulePath.set(stripModuleExtension(path), path);
    const name = fileModuleName(path);
    if (byModuleName.has(name)) ambiguousModuleNames.add(name);
    byModuleName.set(name, path);
  }
  for (const name of Array.from(ambiguousModuleNames)) byModuleName.delete(name);

  const imports: Map<string, Set<string>> = new Map();
  for (const path of sourcePaths) {
    const group = byPath.get(path) ?? [];
    const lines: string[] = [];
    for (const entry of group) {
      for (const line of entry.additionLines) lines.push(line);
      for (const line of entry.deletionLines) lines.push(line);
    }
    imports.set(path, collectImportedPaths(path, lines, byModulePath, byModuleName));
  }
  const orderedSource = orderPathsByImports(sourcePaths, imports);

  const sourcePositions: Map<string, number> = new Map();
  orderedSource.forEach((path: string, index: number) => {
    const base = fileBaseName(path);
    if (!sourcePositions.has(base)) sourcePositions.set(base, index);
  });
  const orderedTests = allPaths
    .filter((path: string) => tiers.get(path) === 'test')
    .sort((left: string, right: string) => {
      const diff = testedSourcePosition(left, sourcePositions) - testedSourcePosition(right, sourcePositions);
      return diff !== 0 ? diff : left.localeCompare(right);
    });

  const orderedGenerated = allPaths
    .filter((path: string) => tiers.get(path) === 'generated')
    .sort((left: string, right: string) => left.localeCompare(right));

  const result: F[] = [];
  for (const path of orderedSource.concat(orderedTests, orderedGenerated)) {
    const entries = byPath.get(path);
    if (entries !== undefined) {
      for (const entry of entries) result.push(entry);
    }
  }
  return result;
}

export function diffFileTreePositions(paths: string[]): Map<string, number> {
  const positions: Map<string, number> = new Map();
  paths.forEach((path: string, index: number) => {
    positions.set(path, index);
    let directory = '';
    for (const segment of path.split('/').slice(0, -1)) {
      directory += segment + '/';
      if (!positions.has(directory)) positions.set(directory, index);
    }
  });
  return positions;
}

interface TreeOrderedEntry<F> {
  file: F;
  key: number[];
}

function orderLikeTree<F>(files: F[], pathOf: (file: F) => string): F[] {
  const paths = files.map(pathOf);
  const positions = diffFileTreePositions(paths);
  const entries: TreeOrderedEntry<F>[] = files.map((file: F, index: number): TreeOrderedEntry<F> => {
    const path = paths[index];
    const key: number[] = [];
    let directory = '';
    for (const segment of path.split('/').slice(0, -1)) {
      directory += segment + '/';
      key.push(positions.get(directory) ?? index);
    }
    key.push(positions.get(path) ?? index);
    return { file, key };
  });
  entries.sort((left: TreeOrderedEntry<F>, right: TreeOrderedEntry<F>): number => {
    const length = Math.min(left.key.length, right.key.length);
    for (let i = 0; i < length; i += 1) {
      const diff = left.key[i] - right.key[i];
      if (diff !== 0) return diff;
    }
    return left.key.length - right.key.length;
  });
  return entries.map((entry: TreeOrderedEntry<F>) => entry.file);
}

export function orderDiffFilesForReview<F extends OrderableDiffFile>(files: F[], pathOf: (file: F) => string): F[] {
  return orderLikeTree(orderByImportsAndTier(files, pathOf), pathOf);
}

interface ParsedOrderableDiffFile extends OrderableDiffFile {
  file: DiffFile;
  path: string;
}

export function orderParsedDiffFilesForReview(files: DiffFile[]): DiffFile[] {
  if (files.length <= 1) return files.slice();
  const entries: ParsedOrderableDiffFile[] = files.map((file: DiffFile): ParsedOrderableDiffFile => {
    const additionLines: string[] = [];
    const deletionLines: string[] = [];
    for (const hunk of file.hunks) {
      for (const row of hunk.rows) {
        if (row.kind === 'add') additionLines.push(row.text);
        else if (row.kind === 'del') deletionLines.push(row.text);
      }
    }
    return { file, path: file.path || file.previousPath, additionLines, deletionLines };
  });
  return orderDiffFilesForReview(entries, (entry: ParsedOrderableDiffFile) => entry.path)
    .map((entry: ParsedOrderableDiffFile) => entry.file);
}

export const GIT_PATH_MAX_LENGTH = 4096;
export const GIT_REF_MAX_LENGTH = 4096;
const GIT_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SOURCE_CONTROL_PROVIDER_PATTERN = /^[a-z][a-z0-9-]*$/;

function isAsciiWhitespace(code: number): boolean {
  return code === 0x20 || (code >= 0x09 && code <= 0x0d);
}

// Git forbids ASCII space and control characters in ref names but allows Unicode whitespace such
// as U+00A0 and U+3000, which `String.prototype.trim` would strip from a name's edges.
export function trimAsciiWhitespace(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isAsciiWhitespace(value.charCodeAt(start))) start += 1;
  while (end > start && isAsciiWhitespace(value.charCodeAt(end - 1))) end -= 1;
  return end - start === value.length ? value : value.slice(start, end);
}

function normalizeGitRefName(value: string): string {
  if (GIT_CONTROL_CHARS.test(value)) return '';
  const normalized = trimAsciiWhitespace(value);
  if (!normalized || normalized.length > GIT_REF_MAX_LENGTH) return '';
  return normalized;
}

function isValidGitCwd(cwd: string): boolean {
  return typeof cwd === 'string' && cwd.trim().length > 0 && cwd.length <= GIT_PATH_MAX_LENGTH &&
    !GIT_CONTROL_CHARS.test(cwd);
}

export function reviewPreviewInput(cwd: string, baseRef: string = '', sourceKind: string = '',
  trackedOnly: boolean = false, ignoreWhitespace: boolean = false,
  includeFileFingerprints: boolean = false, completionToken: string = '',
  completionDelta: boolean = false): Object {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  const input: Record<string, Object> = { cwd };
  if (baseRef) {
    const normalizedBaseRef = normalizeGitRefName(baseRef);
    if (!normalizedBaseRef) throw new Error('分支无效');
    input.baseRef = normalizedBaseRef;
  }
  if (sourceKind) input.sourceKind = sourceKind;
  if (trackedOnly) input.trackedOnly = true;
  if (ignoreWhitespace) input.ignoreWhitespace = true;
  if (includeFileFingerprints) input.includeFileFingerprints = true;
  if (completionToken) {
    input.completionToken = completionToken;
    if (completionDelta) input.completionDelta = true;
  }
  return input;
}

function reviewFileStat(value: Object): ReviewFileStat {
  const row = record(value);
  const out: ReviewFileStat = {
    path: text(row.path), previousPath: row.previousPath === null || row.previousPath === undefined ? '' : text(row.previousPath),
    changeType: typeof row.changeType === 'string' ? row.changeType : 'change',
    additions: Number(row.additions), deletions: Number(row.deletions)
  };
  if (typeof row.fingerprint === 'string' && row.fingerprint.trim()) {
    out.fingerprint = row.fingerprint.trim();
  }
  return out;
}

export function reviewPreview(value: Object): ReviewPreview {
  const row = record(value);
  const sources = compactArray(objects(row.sources), (source: Object): ReviewSource => {
    const item = record(source);
    const out: ReviewSource = {
      id: text(item.id), kind: text(item.kind), title: text(item.title),
      commitSubject: typeof item.commitSubject === 'string' ? item.commitSubject : '',
      baseRef: item.baseRef === null || item.baseRef === undefined ? '' : text(item.baseRef),
      headRef: item.headRef === null || item.headRef === undefined ? '' : text(item.headRef),
      diff: text(item.diff), diffHash: text(item.diffHash), truncated: item.truncated === true,
      files: item.files === undefined ? [] : compactArray(item.files, reviewFileStat)
    };
    if (typeof item.mergeBase === 'string' && item.mergeBase.trim()) out.mergeBase = item.mergeBase.trim();
    if (item.patchesDeferred === true) out.patchesDeferred = true;
    return out;
  });
  const result: ReviewPreview = { sources, incomplete: row.incomplete === true };
  if (typeof row.completionToken === 'string' && row.completionToken) result.completionToken = row.completionToken;
  if (typeof row.completionMode === 'string' && row.completionMode) result.completionMode = row.completionMode;
  return result;
}

export interface DiffSelection {
  filePath: string;
  sectionId: string;
  sectionTitle: string;
  startIndex: number;
  endIndex: number;
  rangeLabel: string;
  text: string;
  diff: string;
}

/** A selected diff run keeps its header so the composer sees the file and hunk context. */
export function selectedDiff(file: DiffFile, hunk: DiffHunk, start: number, end: number): DiffSelection {
  if (!hunk || !Array.isArray(hunk.rows) || hunk.rows.length === 0) {
    throw new Error('选区已失效，请重新选择 Diff 行');
  }
  const from = Math.max(0, Math.min(start, end));
  const to = Math.min(hunk.rows.length - 1, Math.max(start, end));
  if (from >= hunk.rows.length || to < from) {
    throw new Error('选区超出当前 Diff 范围，请重新选择 Diff 行');
  }
  const rows = hunk.rows.slice(from, to + 1);
  if (rows.length === 0) {
    throw new Error('选区已失效，请重新选择 Diff 行');
  }
  const first = rows[0];
  const last = rows[rows.length - 1];
  const label = rows.length === 1 ? '行 ' + (first.newLine || first.oldLine) :
    '行 ' + (first.newLine || first.oldLine) + '–' + (last.newLine || last.oldLine);
  const text = rows.map((row: DiffRow) => (row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ') + row.text).join('\n');
  return {
    filePath: file.path || file.previousPath, sectionId: 'review:' + (file.path || file.previousPath) + ':' + hunk.header,
    sectionTitle: file.path || file.previousPath, startIndex: from, endIndex: to, rangeLabel: label, text,
    diff: 'diff --git a/' + (file.previousPath || file.path) + ' b/' + (file.path || file.previousPath) + '\n' +
      '--- a/' + (file.previousPath || file.path) + '\n+++ b/' + (file.path || file.previousPath) + '\n' +
      hunk.header + '\n' + text
  };
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function reviewCommentContext(selection: DiffSelection, comment: string, contextId: string): Object {
  if (selection.filePath.length === 0 || selection.sectionId.length === 0) throw new Error('文件路径无效');
  if (!comment.trim()) throw new Error('请输入评论');
  if (comment.length > 16000 || selection.diff.length > 32000) throw new Error('审阅评论过长');
  let fence = '```';
  const runs = selection.diff.match(/`+/g) || [];
  for (const run of runs) if (run.length >= fence.length) fence = '`'.repeat(run.length + 1);
  const textValue = [
    '<review_comment sectionId="' + escapeAttribute(selection.sectionId) +
      '" sectionTitle="' + escapeAttribute(selection.sectionTitle) +
      '" filePath="' + escapeAttribute(selection.filePath) +
      '" startIndex="' + selection.startIndex + '" endIndex="' + selection.endIndex +
      '" rangeLabel="' + escapeAttribute(selection.rangeLabel) + '">',
    comment.trim(), fence + 'diff', selection.diff, fence, '</review_comment>'
  ].join('\n');
  return { version: 1, kind: 'review-comment', contextId,
    label: selection.filePath + ' · ' + selection.rangeLabel,
    payload: { sectionId: selection.sectionId, sectionTitle: selection.sectionTitle,
      filePath: selection.filePath, startIndex: selection.startIndex, endIndex: selection.endIndex,
      rangeLabel: selection.rangeLabel, text: textValue, diff: selection.diff, fenceLanguage: 'diff' } };
}

export function fileSelectionContext(filePath: string, from: number, to: number, textValue: string,
  contextId: string): Object {
  if (filePath.length === 0) throw new Error('文件路径无效');
  const label = from === to ? '行 ' + (from + 1) : '行 ' + (from + 1) + '–' + (to + 1);
  return { version: 1, kind: 'review-comment', contextId, label: filePath + ' · ' + label,
    payload: { sectionId: 'file:' + filePath + ':' + from, sectionTitle: filePath, filePath,
      startIndex: from, endIndex: to, rangeLabel: label,
      text: '<review_comment filePath="' + escapeAttribute(filePath) + '" rangeLabel="' +
        escapeAttribute(label) + '">\n' + textValue + '\n</review_comment>', diff: '' } };
}

export function fileCommentContext(filePath: string, comment: string, contextId: string): Object {
  if (filePath.length === 0) throw new Error('文件路径无效');
  if (!comment.trim() || comment.length > 16000) throw new Error('文件评论无效或过长');
  return { version: 1, kind: 'review-comment', contextId, label: filePath + ' · 文件评论',
    payload: { sectionId: 'file:' + filePath, sectionTitle: filePath, filePath,
      startIndex: 0, endIndex: 0, rangeLabel: '文件评论',
      text: '<review_comment filePath="' + escapeAttribute(filePath) +
        '" rangeLabel="文件评论">\n' + comment.trim() + '\n</review_comment>', diff: '' } };
}

export interface VcsChange { path: string; insertions: number; deletions: number; }
export interface VcsView {
  isRepo: boolean;
  hasCommits?: boolean;
  refName: string;
  baseBranch?: string | null;
  headSha?: string;
  refsRevision?: string;
  hasPrimaryRemote: boolean;
  isDefaultRef: boolean;
  hasWorkingTreeChanges: boolean;
  files: VcsChange[];
  filesOmitted?: boolean;
  fileCount?: number;
  filesDigest?: string;
  insertions: number;
  deletions: number;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  rootPath: string;
  providerKind: string;
  prNumber: number;
  prState: string;
  prTitle: string;
  prUrl: string;
}

export function emptyVcs(): VcsView {
  return { isRepo: false, refName: '', hasPrimaryRemote: false, isDefaultRef: false,
    hasWorkingTreeChanges: false, files: [], insertions: 0, deletions: 0, hasUpstream: false,
    ahead: 0, behind: 0, rootPath: '', providerKind: '', prNumber: 0, prState: '', prTitle: '', prUrl: '' };
}

/** Backward-compatible check: older servers omit `hasCommits`, which defaults to true for a repo. */
export function vcsHasCommits(vcs: VcsView | undefined): boolean {
  if (!vcs || !vcs.isRepo) return false;
  return vcs.hasCommits !== false;
}

function mergeVcs(current: VcsView, value: Record<string, Object>): VcsView {
  const workingTree = value.workingTree === undefined ? undefined : record(value.workingTree);
  const provider = value.sourceControlProvider === undefined || value.sourceControlProvider === null ?
    undefined : record(value.sourceControlProvider);
  const pr = value.pr === undefined || value.pr === null ? undefined : record(value.pr);
  const branchChanges = value.branchChanges !== undefined && value.branchChanges !== null &&
    typeof value.branchChanges === 'object' && !Array.isArray(value.branchChanges)
    ? record(value.branchChanges) : undefined;
  const next: VcsView = {
    isRepo: value.isRepo === undefined ? current.isRepo : value.isRepo === true,
    refName: value.refName === null ? '' : (typeof value.refName === 'string' ? value.refName : current.refName),
    hasPrimaryRemote: value.hasPrimaryRemote === undefined ? current.hasPrimaryRemote : value.hasPrimaryRemote === true,
    isDefaultRef: value.isDefaultRef === undefined ? current.isDefaultRef : value.isDefaultRef === true,
    hasWorkingTreeChanges: value.hasWorkingTreeChanges === undefined ? current.hasWorkingTreeChanges :
      value.hasWorkingTreeChanges === true,
    files: workingTree === undefined ? current.files : compactArray(workingTree.files, (file: Object): VcsChange => {
      const row = record(file);
      return { path: text(row.path), insertions: Number(row.insertions) || 0, deletions: Number(row.deletions) || 0 };
    }),
    insertions: workingTree === undefined ? current.insertions : (typeof workingTree.insertions === 'number' ? workingTree.insertions : 0),
    deletions: workingTree === undefined ? current.deletions : (typeof workingTree.deletions === 'number' ? workingTree.deletions : 0),
    hasUpstream: value.hasUpstream === undefined ? current.hasUpstream : value.hasUpstream === true,
    ahead: typeof value.aheadCount === 'number' ? value.aheadCount : current.ahead,
    behind: typeof value.behindCount === 'number' ? value.behindCount : current.behind,
    rootPath: workingTree !== undefined && typeof workingTree.rootPath === 'string' ? workingTree.rootPath : current.rootPath,
    providerKind: provider === undefined ? current.providerKind : (typeof provider.kind === 'string' ? provider.kind : current.providerKind),
    prNumber: pr === undefined ? current.prNumber : (typeof pr.number === 'number' ? pr.number : 0),
    prState: pr === undefined ? current.prState : (typeof pr.state === 'string' ? pr.state : ''),
    prTitle: pr === undefined ? current.prTitle : (typeof pr.title === 'string' ? pr.title : ''),
    prUrl: pr === undefined ? current.prUrl : (typeof pr.url === 'string' ? pr.url : '')
  };
  if (typeof value.hasCommits === 'boolean') next.hasCommits = value.hasCommits;
  else if (value.hasCommits === undefined && current.hasCommits !== undefined) next.hasCommits = current.hasCommits;
  if (value.baseBranch === null) {
    next.baseBranch = null;
  } else if (typeof value.baseBranch === 'string') {
    const trimmedBase = trimAsciiWhitespace(value.baseBranch);
    next.baseBranch = trimmedBase ? trimmedBase : null;
  } else if (branchChanges !== undefined) {
    if (branchChanges.baseRef === null) next.baseBranch = null;
    else if (typeof branchChanges.baseRef === 'string') {
      const trimmedBaseRef = trimAsciiWhitespace(branchChanges.baseRef);
      next.baseBranch = trimmedBaseRef ? trimmedBaseRef : null;
    } else if (current.baseBranch !== undefined) {
      next.baseBranch = current.baseBranch;
    }
  } else if (current.baseBranch !== undefined) {
    next.baseBranch = current.baseBranch;
  } else if (pr !== undefined) {
    const prBase = typeof pr.baseRef === 'string' ? trimAsciiWhitespace(pr.baseRef) :
      (typeof pr.baseBranch === 'string' ? trimAsciiWhitespace(pr.baseBranch) : '');
    if (prBase) next.baseBranch = prBase;
  }
  if (typeof value.headSha === 'string' && value.headSha.trim()) next.headSha = value.headSha.trim();
  else if (value.headSha === undefined && current.headSha) next.headSha = current.headSha;
  if (typeof value.refsRevision === 'string' && value.refsRevision.trim()) next.refsRevision = value.refsRevision.trim();
  else if (typeof value.refsRevision === 'number' && Number.isSafeInteger(value.refsRevision) && value.refsRevision >= 0) {
    next.refsRevision = String(value.refsRevision);
  } else if (value.refsRevision === undefined && current.refsRevision) next.refsRevision = current.refsRevision;
  if (workingTree !== undefined) {
    if (workingTree.filesOmitted === true) next.filesOmitted = true;
    if (typeof workingTree.fileCount === 'number' && Number.isFinite(workingTree.fileCount)) {
      next.fileCount = workingTree.fileCount as number;
    }
    if (typeof workingTree.filesDigest === 'string' && workingTree.filesDigest.trim()) {
      next.filesDigest = workingTree.filesDigest.trim();
    }
  } else {
    if (current.filesOmitted) next.filesOmitted = current.filesOmitted;
    if (current.fileCount !== undefined) next.fileCount = current.fileCount;
    if (current.filesDigest) next.filesDigest = current.filesDigest;
  }
  return next;
}

export const GIT_COMMAND_FAILURE_REASONS: readonly string[] = [
  'authentication_failed',
  'branch_already_exists',
  'branch_checked_out_in_worktree',
  'config_locked',
  'host_key_unverified',
  'not_a_repository',
  'path_already_exists',
  'push_hook_failed',
  'push_rejected_by_remote',
  'push_rejected_non_fast_forward',
  'ref_name_conflict',
  'ref_not_found',
  'remote_unreachable',
  'tag_would_be_clobbered'
];

export const GIT_MANAGER_FAILURE_REASONS: readonly string[] = [
  'branch-missing',
  'branch-not-checked-out',
  'worktree-stale',
  'head-moved',
  'detached-head',
  'head-is-base',
  'not-pushed',
  'unpushed-commits',
  'push-failed',
  'upstream-not-recorded',
  'push-hooks-unreadable',
  'private-unsupported',
  'body-not-written'
];

export const SOURCE_CONTROL_FAILURE_REASONS: readonly string[] = [
  'missing-tool',
  'unauthenticated',
  'forbidden',
  'rate-limited',
  'not-found',
  'unreachable',
  'invalid'
];

const GIT_ERROR_CODE_LABELS: Record<string, string> = {
  // GitCommandFailureReason (packages/contracts/src/git.ts)
  'authentication_failed': 'Git 认证失败，请检查凭据或 SSH 密钥配置',
  'branch_already_exists': '同名分支已存在',
  'branch_checked_out_in_worktree': '该分支已在其他工作树中检出',
  'config_locked': 'Git 配置文件被锁定，请稍后重试',
  'host_key_unverified': '远端主机 SSH 公钥未验证',
  'not_a_repository': '目标目录不是有效的 Git 仓库',
  'path_already_exists': '目标路径已存在',
  'push_hook_failed': '推送钩子（pre-push）执行失败',
  'push_rejected_by_remote': '远端仓库拒绝了本次推送',
  'push_rejected_non_fast_forward': '远端存在更新的提交（非快进推送被拒绝），请先拉取合并后再推送',
  'ref_name_conflict': '引用名称与现有分支或路径前缀冲突',
  'ref_not_found': '找不到指定的分支或引用',
  'remote_unreachable': '无法连接到远端仓库，请检查网络或远端配置',
  'tag_would_be_clobbered': '远端标签发生冲突，推送被阻止',
  // GitManagerFailureReason (packages/contracts/src/git.ts)
  'branch-missing': '当前仓库尚无可用分支',
  'branch-not-checked-out': '目标分支尚未检出',
  'worktree-stale': '工作树状态已过期，请刷新后重试',
  'head-moved': '当前分支指向已发生变化，请刷新核对后再操作',
  'detached-head': '当前处于分离头指针（Detached HEAD）状态，请先切换到分支',
  'head-is-base': '当前分支与基础分支一致，无法创建拉取请求',
  'not-pushed': '当前分支尚未推送到远端',
  'unpushed-commits': '存在尚未推送的本地提交',
  'push-failed': '推送到远端失败',
  'upstream-not-recorded': '尚未设置上游追踪分支',
  'push-hooks-unreadable': '无法读取推送钩子配置',
  'private-unsupported': '当前代码托管服务不支持创建私有拉取请求',
  'body-not-written': '无法写入拉取请求说明内容',
  // SourceControlFailureReason (packages/contracts/src/sourceControl.ts)
  'missing-tool': '服务端未安装或未配置所需的代码托管工具',
  'unauthenticated': '代码托管服务尚未登录或凭据已失效',
  'forbidden': '当前账号没有执行该仓库操作的权限',
  'rate-limited': '代码托管平台接口已触发限流，请稍后重试',
  'not-found': '未找到对应的远端仓库或资源',
  'unreachable': '无法访问代码托管服务，请检查网络连接',
  'invalid': '代码托管请求参数无效'
};

function normalizeKnownGitErrorCode(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return '';
  if (GIT_ERROR_CODE_LABELS[cleaned] !== undefined) return cleaned;
  return '';
}

function extractRawGitErrorText(error: Object | string | undefined | null): string {
  if (error === undefined || error === null) return '';
  if (typeof error === 'string') return error.trim();
  if (error instanceof RpcFailure) {
    const detail = typeof error.errorMessage === 'string' ? error.errorMessage.trim() : '';
    if (detail) return detail;
    return typeof error.message === 'string' ? error.message.trim() : '';
  }
  if (typeof error === 'object' && !Array.isArray(error)) {
    const row = error as Record<string, Object>;
    if (typeof row.errorMessage === 'string' && row.errorMessage.trim()) return row.errorMessage.trim();
    if (typeof row.detail === 'string' && row.detail.trim()) return row.detail.trim();
    if (typeof row.message === 'string' && row.message.trim()) return row.message.trim();
  }
  if (error instanceof Error) {
    return typeof error.message === 'string' ? error.message.trim() : '';
  }
  return '';
}

export function parseGitErrorCode(error: Object | string | undefined | null): string {
  if (error === undefined || error === null) return '';
  if (error instanceof RpcFailure) {
    const fromReason = normalizeKnownGitErrorCode(error.errorReason || '');
    if (fromReason) return fromReason;
  }
  if (typeof error === 'object' && !Array.isArray(error)) {
    const row = error as Record<string, Object>;
    const candidateKeys: string[] = ['errorReason', 'reason', 'code'];
    for (const key of candidateKeys) {
      const value = row[key];
      if (typeof value === 'string') {
        const matched = normalizeKnownGitErrorCode(value);
        if (matched) return matched;
      }
    }
  }
  const message = extractRawGitErrorText(error);
  if (!message) return '';
  const exact = normalizeKnownGitErrorCode(message);
  if (exact) return exact;
  // Match parenthesized reason suffixes such as `Git command failed ... (push_rejected_non_fast_forward)`.
  const parenPattern = /\(([a-z][a-z0-9_-]{2,64})\)/gi;
  let match = parenPattern.exec(message);
  while (match !== null) {
    const matched = normalizeKnownGitErrorCode(match[1]);
    if (matched) return matched;
    match = parenPattern.exec(message);
  }
  // Also match standalone token codes in error text.
  const lower = message.toLowerCase();
  for (const code of Object.keys(GIT_ERROR_CODE_LABELS)) {
    if (code.includes('_') || code.includes('-')) {
      const idx = lower.indexOf(code);
      if (idx >= 0) {
        const before = idx > 0 ? lower[idx - 1] : '';
        const after = idx + code.length < lower.length ? lower[idx + code.length] : '';
        const beforeBoundary = !before || !/[a-z0-9_-]/.test(before);
        const afterBoundary = !after || !/[a-z0-9_-]/.test(after);
        if (beforeBoundary && afterBoundary) return code;
      }
    }
  }
  return '';
}

export function gitErrorCodeLabel(code: string): string {
  const normalized = normalizeKnownGitErrorCode(code);
  return normalized ? GIT_ERROR_CODE_LABELS[normalized] : '';
}

export function formatGitError(error: Object | string | undefined | null, explicitCode?: string): string {
  const code = explicitCode ? (normalizeKnownGitErrorCode(explicitCode) || parseGitErrorCode(error)) : parseGitErrorCode(error);
  const raw = extractRawGitErrorText(error);
  if (!code) return raw;
  const label = gitErrorCodeLabel(code);
  if (!label) return raw;
  if (!raw || raw.toLowerCase() === code) return label;
  if (raw.startsWith(label)) return raw;
  return label + '（' + raw + '）';
}

export function applyVcsStatus(current: VcsView, value: Object): VcsView {
  const event = record(value);
  const rawTag = event._tag || event.kind || event.type;
  const tag = typeof rawTag === 'string' ? rawTag : '';
  if (tag === 'snapshot') {
    const merged = mergeVcs(emptyVcs(), record(event.local));
    return event.remote === null || event.remote === undefined ? merged : mergeVcs(merged, record(event.remote));
  }
  if (tag === 'localUpdated') return mergeVcs(current, record(event.local));
  if (tag === 'remoteUpdated') return event.remote === null || event.remote === undefined ? current : mergeVcs(current, record(event.remote));
  return mergeVcs(current, event);
}

export interface FrozenGitActionContext {
  environmentId: string;
  cwd: string;
  repoLabel: string;
  action: string;
  commitMessage: string;
  featureBranch: boolean;
  expectedBranch: string;
}

export interface PublishHostLookupResult {
  supported: boolean;
  host: string | null;
}

export function publishHostInput(cwd: string, provider: string): Object {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  const normalizedProvider = provider.trim();
  if (!normalizedProvider || normalizedProvider.length > 64 || !SOURCE_CONTROL_PROVIDER_PATTERN.test(normalizedProvider)) {
    throw new Error('代码托管来源无效');
  }
  return { cwd, provider: normalizedProvider };
}

const INVALID_PUBLISH_HOST_RESULT_ERROR = '服务端返回的发布主机格式无效，已阻止发布';

export function parsePublishHostResult(value: Object | undefined): PublishHostLookupResult {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(INVALID_PUBLISH_HOST_RESULT_ERROR);
  }
  const row = value as Record<string, Object>;
  if (row.supported === false || (row.supported !== undefined && row.supported !== true)) {
    throw new Error(INVALID_PUBLISH_HOST_RESULT_ERROR);
  }
  const rawHost: Object | undefined | null = row.host;
  if (rawHost === undefined) {
    throw new Error(INVALID_PUBLISH_HOST_RESULT_ERROR);
  }
  if (rawHost === null) {
    return { supported: true, host: null };
  }
  if (typeof rawHost !== 'string' || GIT_CONTROL_CHARS.test(rawHost)) {
    throw new Error(INVALID_PUBLISH_HOST_RESULT_ERROR);
  }
  const trimmed = rawHost.trim();
  if (!trimmed || trimmed.length > 256 || /\s/.test(trimmed)) {
    throw new Error(INVALID_PUBLISH_HOST_RESULT_ERROR);
  }
  return { supported: true, host: trimmed };
}

export function publishRepositoryInput(
  cwd: string,
  provider: string,
  repository: string,
  visibility: string = 'private',
  expectedHost?: string
): Record<string, Object> {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  const normalizedProvider = provider.trim();
  if (!normalizedProvider || normalizedProvider.length > 64 || !SOURCE_CONTROL_PROVIDER_PATTERN.test(normalizedProvider)) {
    throw new Error('代码托管来源无效');
  }
  if (GIT_CONTROL_CHARS.test(repository)) throw new Error('仓库名称无效');
  const normalizedRepo = repository.trim();
  if (!normalizedRepo || normalizedRepo.length > 512) throw new Error('仓库名称无效');
  if (visibility !== 'private' && visibility !== 'public') throw new Error('仓库可见性无效');
  const payload: Record<string, Object> = {
    cwd,
    provider: normalizedProvider,
    repository: normalizedRepo,
    visibility
  };
  if (expectedHost !== undefined) {
    if (GIT_CONTROL_CHARS.test(expectedHost)) throw new Error('发布主机无效');
    const normalizedHost = expectedHost.trim();
    if (normalizedHost) {
      if (normalizedHost.length > 256 || /\s/.test(normalizedHost)) throw new Error('发布主机无效');
      payload.expectedHost = normalizedHost;
    }
  }
  return payload;
}

export function gitActionInput(actionId: string, cwd: string, action: string, commitMessage: string = '',
  featureBranch: boolean = false, filePaths: string[] = [], threadId: string = '',
  projectId: string = '', expectedBranch: string = ''): Object {
  if (!/^[a-z0-9_-]{8,128}$/i.test(actionId)) throw new Error('操作标识无效');
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  if (!['commit', 'push', 'create_pr', 'commit_push', 'commit_push_pr'].includes(action)) throw new Error('Git 操作无效');
  if ((action === 'commit' || action === 'commit_push' || action === 'commit_push_pr') && !commitMessage.trim()) {
    throw new Error('请输入提交信息');
  }
  if (commitMessage.length > 10000) throw new Error('提交信息过长');
  if (expectedBranch.length > 0 && GIT_CONTROL_CHARS.test(expectedBranch)) {
    throw new Error('分支无效');
  }
  const normalizedExpectedBranch = expectedBranch.length > 0 ? trimAsciiWhitespace(expectedBranch) : '';
  if (normalizedExpectedBranch.length > GIT_REF_MAX_LENGTH) {
    throw new Error('分支无效');
  }
  const input: Record<string, Object> = { actionId, cwd, action };
  if (commitMessage.trim()) input.commitMessage = commitMessage.trim();
  if (featureBranch) input.featureBranch = true;
  if (normalizedExpectedBranch) input.expectedBranch = normalizedExpectedBranch;
  if (filePaths.length) input.filePaths = filePaths;
  if (threadId) input.threadId = threadId;
  if (projectId) input.projectId = projectId;
  return input;
}

export function gitCommitSucceeded(result: Object | undefined): boolean {
  if (result === undefined || result === null || typeof result !== 'object' || Array.isArray(result)) {
    return false;
  }
  const row = record(result);
  if (row.commit === undefined || row.commit === null || typeof row.commit !== 'object' || Array.isArray(row.commit)) {
    return false;
  }
  return record(row.commit).status === 'created';
}

export function shouldClearCommitMessage(action: string, result: Object | undefined): boolean {
  return action !== 'create_pr' && gitCommitSucceeded(result);
}

export function gitCommitDraftKey(environmentId: string, cwd: string): string {
  if (!cwd || !cwd.trim()) return '';
  return environmentId.trim() + '\u0000' + cwd;
}

export function pullInput(cwd: string): Object {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  return { cwd };
}

export function createRefInput(cwd: string, refName: string, switchRef: boolean = false): Object {
  if (!isValidGitCwd(cwd)) throw new Error('分支无效');
  const normalizedRef = normalizeGitRefName(refName);
  if (!normalizedRef) throw new Error('分支无效');
  const payload: Record<string, Object> = { cwd, refName: normalizedRef };
  if (switchRef) payload.switchRef = true;
  return payload;
}

export function switchRefInput(cwd: string, refName: string): Object {
  if (!isValidGitCwd(cwd)) throw new Error('分支无效');
  const normalizedRef = normalizeGitRefName(refName);
  if (!normalizedRef) throw new Error('分支无效');
  return { cwd, refName: normalizedRef };
}

export interface RefView { name: string; isRemote: boolean; current: boolean; isDefault: boolean; worktreePath: string; }

export interface RefPage {
  refs: RefView[];
  nextCursor: number | null;
  totalCount: number;
  isRepo: boolean;
}

export interface PullRequestPage {
  rows: PullRequestRow[];
  errors: string[];
  truncated: boolean;
  nextCursor: string;
  nextCursors?: Record<string, string>;
}

export interface ReviewerSelection {
  id: string;
  kind: string;
}

export interface LabelCandidateView {
  name: string;
  applied: boolean;
}

export interface ReviewerCandidateView {
  id: string;
  kind: string;
  name: string;
  requested: boolean;
}

export function listRefs(
  cwd: string,
  query: string = '',
  refKind: 'local' | 'all' | 'remote' = 'all',
  cursor?: number,
  limit: number = 100
): Object {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const payload: Record<string, Object> = { cwd, refKind, limit: safeLimit };
  if (query.length > 0) {
    if (GIT_CONTROL_CHARS.test(query)) throw new Error('分支查询无效');
    const normalizedQuery = trimAsciiWhitespace(query);
    if (normalizedQuery) payload.query = normalizedQuery.slice(0, GIT_REF_MAX_LENGTH);
  }
  if (cursor !== undefined && Number.isSafeInteger(cursor) && cursor >= 0) {
    payload.cursor = cursor;
  }
  return payload;
}

export function vcsWatchInput(cwd: string, includeRemote: boolean = true,
  omitWorkingTreeFiles: boolean = false): Object {
  if (!isValidGitCwd(cwd)) throw new Error('缺少工作目录');
  const input: Record<string, Object> = { cwd, includeRemote };
  if (omitWorkingTreeFiles) input.omitWorkingTreeFiles = true;
  return input;
}

export function refs(value: Object): RefView[] {
  return compactArray(objects(record(value).refs), (ref: Object): RefView => {
    const row = record(ref);
    return { name: text(row.name), isRemote: row.isRemote === true, current: row.current === true,
      isDefault: row.isDefault === true, worktreePath: row.worktreePath === null || row.worktreePath === undefined ? '' : text(row.worktreePath) };
  });
}

export function refsPage(value: Object, localOnlyFallback: boolean = false): RefPage {
  const row = record(value);
  const allRefs = refs(value);
  const filtered = localOnlyFallback
    ? allRefs.filter((item: RefView) => !item.isRemote)
    : allRefs;
  const nextCursor = typeof row.nextCursor === 'number' && Number.isSafeInteger(row.nextCursor) && row.nextCursor >= 0
    ? row.nextCursor
    : null;
  const totalCount = typeof row.totalCount === 'number' && Number.isSafeInteger(row.totalCount) && row.totalCount >= 0
    ? row.totalCount
    : filtered.length;
  const isRepo = row.isRepo === undefined ? allRefs.length > 0 : row.isRepo === true;
  return { refs: filtered, nextCursor, totalCount, isRepo };
}

export function mergeRefPages(existing: RefView[], incoming: RefView[]): RefView[] {
  const byName: Map<string, RefView> = new Map();
  for (const item of existing) byName.set(item.name, item);
  for (const item of incoming) byName.set(item.name, item);
  const result: RefView[] = [];
  byName.forEach((item: RefView) => { result.push(item); });
  return result;
}

export type PullRequestMergeQueueState =
  'queued' | 'awaiting-checks' | 'mergeable' | 'unmergeable' | 'locked';

export interface PullRequestMergeQueue {
  state?: string;
  position?: number | null;
}

export interface PullRequestMergeQueueRemoval {
  id: string;
  removedAt: string;
  reason: string | null;
}

export type PullRequestReviewDecisionValue = 'approved' | 'changes-requested' | 'review-required';

export interface PullRequestAutoMergeLike {
  autoMergeEnabled?: boolean;
  mergeQueue?: PullRequestMergeQueue;
}

export interface PullRequestReactionView {
  content: string;
  count: number;
  actors: string[];
  viewerHasReacted: boolean;
}

export function parsePullRequestMergeQueue(value: Object | undefined | null): PullRequestMergeQueue | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const rawState = typeof row.state === 'string' ? row.state.trim() : '';
  let hasPosition = false;
  let position: number | null | undefined = undefined;
  if (row.position === null) {
    position = null;
  } else if (typeof row.position === 'number' && Number.isSafeInteger(row.position) && row.position >= 0) {
    position = row.position;
    hasPosition = true;
  }
  if (!rawState && !hasPosition) return undefined;
  const entry: PullRequestMergeQueue = {};
  if (rawState) entry.state = rawState;
  if (position !== undefined) entry.position = position;
  return entry;
}

export function prHasAutoMergeOrQueue(pr: PullRequestAutoMergeLike | undefined): boolean {
  if (!pr) return false;
  if (pr.autoMergeEnabled === true) return true;
  if (pr.mergeQueue === undefined) return false;
  const hasState = typeof pr.mergeQueue.state === 'string' && pr.mergeQueue.state.trim().length > 0;
  const hasPosition = typeof pr.mergeQueue.position === 'number' &&
    Number.isSafeInteger(pr.mergeQueue.position) && pr.mergeQueue.position >= 0;
  return hasState || hasPosition;
}

export function mergeQueueBadgeLabel(mergeQueue: PullRequestMergeQueue | undefined): string {
  if (!mergeQueue) return '';
  const state = typeof mergeQueue.state === 'string' ? mergeQueue.state.trim().toLowerCase() : '';
  const hasPosition = typeof mergeQueue.position === 'number' &&
    Number.isSafeInteger(mergeQueue.position) && mergeQueue.position >= 0;
  if (!state && !hasPosition) return '';
  let base = '合并队列';
  if (state === 'queued') base = '合并队列中';
  else if (state === 'awaiting-checks') base = '队列等待检查';
  else if (state === 'mergeable') base = '队列可合并';
  else if (state === 'unmergeable') base = '队列不可合并';
  else if (state === 'locked') base = '队列已锁定';
  else if (state) base = '合并队列 · ' + state;
  return hasPosition ? (base + ' #' + String(mergeQueue.position)) : base;
}

export function mergeQueueBadgeTone(
  mergeQueue: PullRequestMergeQueue | undefined
): 'info' | 'success' | 'warning' | 'danger' | 'neutral' {
  if (!mergeQueue) return 'neutral';
  const state = typeof mergeQueue.state === 'string' ? mergeQueue.state.trim().toLowerCase() : '';
  if (state === 'mergeable') return 'success';
  if (state === 'unmergeable') return 'danger';
  if (state === 'locked') return 'warning';
  if (state === 'queued' || state === 'awaiting-checks' || state) return 'info';
  return 'info';
}

export function normalizePullRequestReviewDecision(value: Object | undefined | null): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower === 'approved') return 'approved';
  if (lower === 'changes-requested' || lower === 'changes_requested') return 'changes-requested';
  if (lower === 'review-required' || lower === 'review_required') return 'review-required';
  return trimmed;
}

export function reviewDecisionLabel(decision: string | null | undefined): string {
  if (!decision) return '';
  const normalized = normalizePullRequestReviewDecision(decision);
  if (normalized === 'approved') return '已批准';
  if (normalized === 'changes-requested') return '需修改';
  if (normalized === 'review-required') return '待评审';
  return typeof normalized === 'string' ? normalized : '';
}

export function reviewDecisionTone(
  decision: string | null | undefined
): 'success' | 'danger' | 'warning' | 'neutral' {
  const normalized = normalizePullRequestReviewDecision(decision);
  if (normalized === 'approved') return 'success';
  if (normalized === 'changes-requested') return 'danger';
  if (normalized === 'review-required') return 'warning';
  return 'neutral';
}

export function parsePullRequestMergeQueueRemoval(
  value: Object | undefined | null
): PullRequestMergeQueueRemoval | undefined {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const row = value as Record<string, Object>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const removedAt = typeof row.removedAt === 'string' && row.removedAt.trim()
    ? row.removedAt.trim()
    : (typeof row.at === 'string' ? row.at.trim() : '');
  let reason: string | null = null;
  if (typeof row.reason === 'string' && row.reason.trim()) {
    reason = row.reason.trim();
  } else if (typeof row.details === 'string' && row.details.trim()) {
    reason = row.details.trim();
  }
  if (!id && !removedAt && reason === null) return undefined;
  return { id, removedAt, reason };
}

export function mergeQueueRemovalMessage(removal: PullRequestMergeQueueRemoval | undefined): string {
  if (!removal) return '';
  let textOut = '已移出合并队列';
  if (removal.reason) textOut += '：' + removal.reason;
  if (removal.removedAt) textOut += '（' + removal.removedAt + '）';
  return textOut;
}

export function isPullRequestStackDismissed(value: Object | undefined | null): boolean {
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const row = value as Record<string, Object>;
  if (row.stackDismissed === true) return true;
  if (typeof row.source === 'string' && row.source.trim() === 'stack-dismissed') return true;
  if (typeof row.stackState === 'string' && row.stackState.trim() === 'stack-dismissed') return true;
  if (row.stack !== undefined && row.stack !== null && typeof row.stack === 'object' && !Array.isArray(row.stack)) {
    const stack = row.stack as Record<string, Object>;
    if (stack.dismissed === true) return true;
    if (typeof stack.state === 'string' && stack.state.trim() === 'stack-dismissed') return true;
  }
  return false;
}

export function pullRequestReactionTargetKey(targetKind: string, targetId: string, content: string): string {
  const id = targetId.trim();
  const kind = targetKind.trim() || (id ? 'comment' : 'pr');
  return kind + '\u0000' + id + '\u0000' + content.trim();
}

function parsePullRequestReactions(value: Object | undefined): PullRequestReactionView[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return compactArray(value, (entry: Object): PullRequestReactionView => {
    const row = record(entry);
    const content = typeof row.content === 'string' ? row.content.trim() : '';
    if (!content) throw new Error('无效的 Reaction');
    const count = typeof row.count === 'number' && Number.isSafeInteger(row.count) && row.count >= 0 ? row.count : 0;
    return {
      content,
      count,
      actors: textList(row.actors),
      viewerHasReacted: row.viewerHasReacted === true
    };
  });
}

function optionalIsoString(value: Object | undefined | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface PullRequestSummaryView {
  provider: string;
  projectId: string;
  repository: string;
  number: number;
  title: string;
  url: string;
  state: string;
  draft: boolean;
  headBranch: string;
  baseBranch: string;
  closedAt: string | null;
  mergedAt: string | null;
  updatedAt: string;
  observedAt?: number;
  author: string;
  additions?: number;
  deletions?: number;
  changedFiles?: number;
  reviewDecision?: string | null;
  checksState?: string | null;
  mergeability?: string;
  rebaseRequired?: boolean;
  headSha?: string;
  autoMergeEnabled?: boolean;
  autoMergeMethod?: string;
  mergeQueue?: PullRequestMergeQueue;
  stackNumber?: number;
  stackPosition?: number;
  stackSize?: number;
  stackBase?: string;
  stackDismissed?: boolean;
  pushedAt?: string;
  stoppedAt?: string;
}

export function pullRequestSummary(value: Object): PullRequestSummaryView {
  const row = record(value);
  const stack = row.stack !== undefined && row.stack !== null && typeof row.stack === 'object' && !Array.isArray(row.stack)
    ? record(row.stack) : undefined;
  const parsed: PullRequestSummaryView = {
    provider: typeof row.provider === 'string' ? row.provider : '',
    projectId: text(row.projectId),
    repository: text(row.repository),
    number: Number(row.number),
    title: text(row.title),
    url: typeof row.url === 'string' ? row.url : '',
    state: text(row.state),
    draft: row.isDraft === true || row.draft === true,
    headBranch: typeof row.headBranch === 'string' ? row.headBranch : '',
    baseBranch: typeof row.baseBranch === 'string' ? row.baseBranch : '',
    closedAt: typeof row.closedAt === 'string' && row.closedAt.trim() ? row.closedAt.trim() : null,
    mergedAt: typeof row.mergedAt === 'string' && row.mergedAt.trim() ? row.mergedAt.trim() : null,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : '',
    author: actor(row.author)
  };
  if (typeof row.observedAt === 'number' && Number.isFinite(row.observedAt)) parsed.observedAt = row.observedAt;
  if (typeof row.additions === 'number' && Number.isFinite(row.additions)) parsed.additions = row.additions;
  if (typeof row.deletions === 'number' && Number.isFinite(row.deletions)) parsed.deletions = row.deletions;
  if (typeof row.changedFiles === 'number' && Number.isFinite(row.changedFiles)) parsed.changedFiles = row.changedFiles;
  const decision = normalizePullRequestReviewDecision(row.reviewDecision);
  if (decision !== undefined) parsed.reviewDecision = decision;
  if (row.checksState === null) parsed.checksState = null;
  else if (typeof row.checksState === 'string' && row.checksState.trim()) parsed.checksState = row.checksState.trim();
  if (typeof row.mergeability === 'string' && row.mergeability.trim()) parsed.mergeability = row.mergeability.trim();
  if (typeof row.rebaseRequired === 'boolean') parsed.rebaseRequired = row.rebaseRequired;
  if (typeof row.headSha === 'string' && row.headSha.trim()) parsed.headSha = row.headSha.trim();
  if (typeof row.autoMergeEnabled === 'boolean') parsed.autoMergeEnabled = row.autoMergeEnabled;
  if (typeof row.autoMergeMethod === 'string' && row.autoMergeMethod.trim()) parsed.autoMergeMethod = row.autoMergeMethod.trim();
  const mq = parsePullRequestMergeQueue(row.mergeQueue);
  if (mq !== undefined) parsed.mergeQueue = mq;
  if (stack !== undefined) {
    const rawNum = stack.number !== undefined ? stack.number : stack.stackNumber;
    if (typeof rawNum === 'number' && Number.isSafeInteger(rawNum) && rawNum > 0) parsed.stackNumber = rawNum;
    if (typeof stack.position === 'number' && Number.isSafeInteger(stack.position) && stack.position > 0) parsed.stackPosition = stack.position;
    if (typeof stack.size === 'number' && Number.isSafeInteger(stack.size) && stack.size > 0) parsed.stackSize = stack.size;
    if (typeof stack.base === 'string' && stack.base.trim()) parsed.stackBase = stack.base.trim();
  }
  if (isPullRequestStackDismissed(row)) parsed.stackDismissed = true;
  const pushedAt = optionalIsoString(row.pushedAt);
  if (pushedAt) parsed.pushedAt = pushedAt;
  const stoppedAt = optionalIsoString(row.stoppedAt);
  if (stoppedAt) parsed.stoppedAt = stoppedAt;
  return parsed;
}

export interface PullRequestRow {
  provider: string;
  host: string;
  projectId: string;
  projectTitle: string;
  repository: string;
  number: number;
  title: string;
  url: string;
  author: string;
  headBranch: string;
  baseBranch: string;
  state: string;
  draft: boolean;
  additions: number;
  deletions: number;
  updatedAt: string;
  reviewDecision: string;
  checksState: string;
  labels: string[];
  stackPosition: number;
  stackSize: number;
  stackNumber?: number;
  stackBase?: string;
  stackDismissed?: boolean;
  mergeQueue?: PullRequestMergeQueue;
  pushedAt?: string;
  stoppedAt?: string;
  viewer?: string;
  visibility?: string;
  localId?: string;
  environmentLabel?: string;
}

export interface PullRequestProjectRepository {
  canonicalKey: string;
  displayName: string;
}

export interface PullRequestProjectSource {
  localId: string;
  environmentId: string;
  environmentLabel: string;
  id: string;
  label: string;
  workspaceRoot: string;
  archivedAt: string;
  pinnedAt: string;
  isScratch: boolean;
  repository: PullRequestProjectRepository | undefined;
}

export interface PullRequestProjectChoice {
  key: string;
  localId: string;
  environmentId: string;
  environmentLabel: string;
  projectId: string;
  label: string;
  title: string;
  repository: string;
  canonicalKey: string;
  pinned: boolean;
  duplicateLabel: boolean;
}

export function pullRequestProjectKey(localId: string, projectId: string): string {
  return localId + ':' + projectId;
}

export function normalizePullRequestCursors(cursors: Record<string, string> | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cursors) return result;
  for (const key of Object.keys(cursors)) {
    const trimmedKey = key.trim();
    const value = cursors[key];
    if (trimmedKey && typeof value === 'string' && value.trim()) {
      result[trimmedKey] = value.trim();
    }
  }
  return result;
}

export function parsePullRequestCursors(value: Object | undefined | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (value === undefined || value === null || typeof value !== 'object' || Array.isArray(value)) return result;
  const source = record(value);
  for (const key of Object.keys(source)) {
    const trimmedKey = key.trim();
    const entry = source[key];
    if (trimmedKey && typeof entry === 'string' && entry.trim()) {
      result[trimmedKey] = entry.trim();
    }
  }
  return result;
}

export function hasPullRequestCursors(cursors: Record<string, string> | undefined): boolean {
  if (!cursors) return false;
  for (const key of Object.keys(cursors)) {
    if (cursors[key]) return true;
  }
  return false;
}

export function firstPullRequestCursor(cursors: Record<string, string> | undefined): string {
  if (!cursors) return '';
  if (cursors.default) return cursors.default;
  for (const key of Object.keys(cursors)) {
    if (cursors[key]) return cursors[key];
  }
  return '';
}

function distinguishChoiceTitles(choices: PullRequestProjectChoice[],
  suffix: (choice: PullRequestProjectChoice) => string): PullRequestProjectChoice[] {
  const counts = new Map<string, number>();
  for (const choice of choices) {
    const key = choice.title.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return choices.map((choice: PullRequestProjectChoice): PullRequestProjectChoice => {
    const count = counts.get(choice.title.toLowerCase()) || 0;
    const extra = count > 1 ? suffix(choice).trim() : '';
    const title = extra ? choice.title + ' · ' + extra : choice.title;
    return {
      key: choice.key,
      localId: choice.localId,
      environmentId: choice.environmentId,
      environmentLabel: choice.environmentLabel,
      projectId: choice.projectId,
      label: choice.label,
      title,
      repository: choice.repository,
      canonicalKey: choice.canonicalKey,
      pinned: choice.pinned,
      duplicateLabel: choice.duplicateLabel || count > 1
    };
  });
}

export function pullRequestProjectChoices(projects: PullRequestProjectSource[],
  envLocalId: string = '', selectedKey: string = ''): PullRequestProjectChoice[] {
  const byRepo = new Map<string, PullRequestProjectSource>();
  for (const project of projects) {
    if (project.isScratch) continue;
    const key = pullRequestProjectKey(project.localId, project.id);
    const isSelected = !!selectedKey && key === selectedKey;
    if (project.archivedAt && !isSelected) continue;
    if (envLocalId && project.localId !== envLocalId && !isSelected) continue;
    const canonical = project.repository && project.repository.canonicalKey ?
      project.repository.canonicalKey.toLowerCase() : '';
    const dedupeKey = canonical ? project.localId + ':repo:' + canonical : project.localId + ':project:' + project.id;
    if (!byRepo.has(dedupeKey) || isSelected) {
      byRepo.set(dedupeKey, project);
    }
  }
  const unique: PullRequestProjectSource[] = [];
  byRepo.forEach((project: PullRequestProjectSource) => { unique.push(project); });
  const hasAnyRepo = unique.some((project: PullRequestProjectSource) =>
    !!(project.repository && project.repository.canonicalKey));
  const filtered = hasAnyRepo ? unique.filter((project: PullRequestProjectSource) =>
    !!(project.repository && project.repository.canonicalKey) ||
      (!!selectedKey && pullRequestProjectKey(project.localId, project.id) === selectedKey)) : unique;
  const rawChoices = filtered.map((project: PullRequestProjectSource): PullRequestProjectChoice => ({
    key: pullRequestProjectKey(project.localId, project.id),
    localId: project.localId,
    environmentId: project.environmentId,
    environmentLabel: project.environmentLabel,
    projectId: project.id,
    label: project.label,
    title: project.label,
    repository: project.repository ? (project.repository.displayName || project.repository.canonicalKey) : '',
    canonicalKey: project.repository ? project.repository.canonicalKey : '',
    pinned: !!project.pinnedAt,
    duplicateLabel: false
  }));
  const byEnv = distinguishChoiceTitles(rawChoices, (choice: PullRequestProjectChoice) =>
    choice.environmentLabel || choice.environmentId || choice.localId);
  const byRepoName = distinguishChoiceTitles(byEnv, (choice: PullRequestProjectChoice) =>
    choice.repository || choice.projectId);
  return byRepoName.sort((left: PullRequestProjectChoice, right: PullRequestProjectChoice) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return left.title.localeCompare(right.title);
  });
}

export function tagPullRequestRows(rows: PullRequestRow[], localId: string, environmentLabel: string): PullRequestRow[] {
  return rows.map((row: PullRequestRow): PullRequestRow => {
    const tagged: PullRequestRow = {
      provider: row.provider,
      host: row.host,
      projectId: row.projectId,
      projectTitle: row.projectTitle,
      repository: row.repository,
      number: row.number,
      title: row.title,
      url: row.url,
      author: row.author,
      headBranch: row.headBranch,
      baseBranch: row.baseBranch,
      state: row.state,
      draft: row.draft,
      additions: row.additions,
      deletions: row.deletions,
      updatedAt: row.updatedAt,
      reviewDecision: row.reviewDecision,
      checksState: row.checksState,
      labels: row.labels,
      stackPosition: row.stackPosition,
      stackSize: row.stackSize,
      localId,
      environmentLabel
    };
    if (row.stackNumber !== undefined && Number.isSafeInteger(row.stackNumber) && row.stackNumber > 0) {
      tagged.stackNumber = row.stackNumber;
    }
    if (row.stackBase !== undefined && row.stackBase.trim().length > 0) {
      tagged.stackBase = row.stackBase.trim();
    }
    if (row.stackDismissed === true) tagged.stackDismissed = true;
    if (row.mergeQueue !== undefined) tagged.mergeQueue = row.mergeQueue;
    if (row.pushedAt) tagged.pushedAt = row.pushedAt;
    if (row.stoppedAt) tagged.stoppedAt = row.stoppedAt;
    if (row.viewer) tagged.viewer = row.viewer;
    if (row.visibility) tagged.visibility = row.visibility;
    return tagged;
  });
}

export function pullRequestRowIdentity(row: PullRequestRow, crossEnvironment: boolean): string {
  const hostOrProvider = (row.host || row.provider || '').toLowerCase();
  const repo = (row.repository || '').toLowerCase();
  if (crossEnvironment) {
    return hostOrProvider + ':' + repo + ':' + row.number;
  }
  return (row.localId || '') + ':' + hostOrProvider + ':' + row.projectId + ':' + repo + ':' + row.number;
}

function comparePullRequestRows(left: PullRequestRow, right: PullRequestRow): number {
  const leftTime = left.updatedAt ? Date.parse(left.updatedAt) : NaN;
  const rightTime = right.updatedAt ? Date.parse(right.updatedAt) : NaN;
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
    return rightTime - leftTime;
  }
  if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) {
    return Number.isFinite(rightTime) ? 1 : -1;
  }
  if (left.updatedAt && right.updatedAt && left.updatedAt !== right.updatedAt) {
    return right.updatedAt.localeCompare(left.updatedAt);
  }
  return right.number - left.number;
}

export function mergePullRequestRows(existing: PullRequestRow[], incoming: PullRequestRow[],
  crossEnvironment: boolean = false, preferredLocalId: string = ''): PullRequestRow[] {
  const merged = new Map<string, PullRequestRow>();
  const insert = (row: PullRequestRow, fromIncoming: boolean): void => {
    const key = pullRequestRowIdentity(row, crossEnvironment);
    const held = merged.get(key);
    if (!held) {
      merged.set(key, row);
      return;
    }
    if (!crossEnvironment) {
      if (fromIncoming) merged.set(key, row);
      return;
    }
    const heldPreferred = !!preferredLocalId && held.localId === preferredLocalId;
    const rowPreferred = !!preferredLocalId && row.localId === preferredLocalId;
    if (rowPreferred && !heldPreferred) {
      merged.set(key, row);
      return;
    }
    if (heldPreferred && !rowPreferred) {
      return;
    }
    if (fromIncoming && comparePullRequestRows(row, held) <= 0) {
      merged.set(key, row);
    }
  };
  for (const row of existing) insert(row, false);
  for (const row of incoming) insert(row, true);
  const result: PullRequestRow[] = [];
  merged.forEach((row: PullRequestRow) => { result.push(row); });
  const hasTimestamps = result.some((row: PullRequestRow) => !!row.updatedAt);
  if (hasTimestamps || crossEnvironment) {
    result.sort(comparePullRequestRows);
  }
  return result;
}

function actor(value: Object | undefined | null): string {
  if (value === undefined || value === null) return '';
  const row = record(value);
  return typeof row.login === 'string' ? row.login : (typeof row.name === 'string' ? row.name : '');
}

function stringOr(value: Object | undefined | null, fallback: string = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function pullRequestRows(value: Object): { rows: PullRequestRow[]; errors: string[]; truncated: boolean;
  providers: Array<{ kind: string; host: string; configured: boolean; configuredDetail: string }> } {
  const result = record(value);
  const rows = compactArray(objects(result.entries), (entry: Object): PullRequestRow => {
    const row = record(entry);
    const stack = row.stack === undefined || row.stack === null ? undefined : record(row.stack);
    const normalizedDecision = normalizePullRequestReviewDecision(row.reviewDecision);
    const parsed: PullRequestRow = {
      provider: text(row.provider),
      host: typeof row.host === 'string' ? row.host : '',
      projectId: text(row.projectId), projectTitle: text(row.projectTitle),
      repository: text(row.repository), number: Number(row.number), title: text(row.title), url: text(row.url),
      author: actor(row.author), headBranch: text(row.headBranch), baseBranch: text(row.baseBranch),
      state: text(row.state), draft: row.isDraft === true,
      additions: typeof row.additions === 'number' ? row.additions : 0,
      deletions: typeof row.deletions === 'number' ? row.deletions : 0,
      updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : '',
      reviewDecision: typeof normalizedDecision === 'string' ? normalizedDecision : '',
      checksState: typeof row.checksState === 'string' ? row.checksState : '',
      labels: compactArray(row.labels, (label: Object) => text(record(label).name)),
      stackPosition: stack === undefined ? 0 : Number(stack.position),
      stackSize: stack === undefined ? 0 : Number(stack.size)
    };
    if (stack !== undefined) {
      const rawStackNum = stack.number !== undefined ? stack.number : stack.stackNumber;
      if (typeof rawStackNum === 'number' && Number.isSafeInteger(rawStackNum) && rawStackNum > 0) {
        parsed.stackNumber = rawStackNum;
      }
      if (typeof stack.base === 'string' && stack.base.trim().length > 0) {
        parsed.stackBase = stack.base.trim();
      }
    }
    const rowMergeQueue = parsePullRequestMergeQueue(row.mergeQueue);
    if (rowMergeQueue !== undefined) parsed.mergeQueue = rowMergeQueue;
    if (isPullRequestStackDismissed(row)) parsed.stackDismissed = true;
    const rowPushedAt = optionalIsoString(row.pushedAt);
    if (rowPushedAt) parsed.pushedAt = rowPushedAt;
    const rowStoppedAt = optionalIsoString(row.stoppedAt);
    if (rowStoppedAt) parsed.stoppedAt = rowStoppedAt;
    if (typeof row.viewer === 'string' && row.viewer.trim()) parsed.viewer = row.viewer.trim();
    if (typeof row.visibility === 'string' && row.visibility.trim()) parsed.visibility = row.visibility.trim();
    return parsed;
  });
  const errors = compactArray(result.errors, (error: Object) => text(record(error).message));
  const providers = compactArray(result.providers, (provider: Object) => {
    const row = record(provider);
    return { kind: text(row.kind), host: text(row.host), configured: row.configured === true,
      configuredDetail: row.detail === null || row.detail === undefined ? '' : text(row.detail) };
  });
  return { rows, errors, truncated: result.truncated === true, providers };
}

export interface PullRequestListFilterOptions {
  involvement?: string;
  draft?: string;
  review?: string;
  checks?: string;
  author?: string;
}

export interface PullRequestSavedView {
  id: string;
  name: string;
  state: string;
  query: string;
  involvement: string;
  draft: string;
  review: string;
  checks: string;
  author: string;
  environmentLocalId: string;
  projectKey: string;
}

export function pullRequestSavedViewSignature(view: PullRequestSavedView): string {
  return [
    view.state,
    view.query.trim().toLowerCase(),
    view.involvement || 'all',
    view.draft || '',
    view.review || '',
    view.checks || '',
    view.author.trim().toLowerCase(),
    view.environmentLocalId || '',
    view.projectKey || ''
  ].join('|');
}

export function parsePullRequestSavedViews(value: Object | undefined): PullRequestSavedView[] {
  if (!Array.isArray(value)) return [];
  const result: PullRequestSavedView[] = [];
  const seen: Set<string> = new Set();
  for (const item of value as Object[]) {
    if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, Object>;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const name = typeof row.name === 'string' ? row.name.trim() : '';
    const state = typeof row.state === 'string' && ['all', 'open', 'closed', 'merged'].includes(row.state) ? row.state : 'open';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      name: name.slice(0, 80),
      state,
      query: typeof row.query === 'string' ? row.query.slice(0, 200) : '',
      involvement: typeof row.involvement === 'string' && ['all', 'authored', 'reviewing'].includes(row.involvement) ? row.involvement : 'all',
      draft: typeof row.draft === 'string' && ['only', 'hide'].includes(row.draft) ? row.draft : '',
      review: typeof row.review === 'string' && ['approved', 'changes-requested', 'review-required', 'none'].includes(row.review) ? row.review : '',
      checks: typeof row.checks === 'string' && ['passing', 'failing'].includes(row.checks) ? row.checks : '',
      author: typeof row.author === 'string' ? row.author.trim().slice(0, 120) : '',
      environmentLocalId: typeof row.environmentLocalId === 'string' ? row.environmentLocalId : '',
      projectKey: typeof row.projectKey === 'string' ? row.projectKey : ''
    });
  }
  return result.slice(0, 32);
}

export function pullRequestListInput(state: string, query: string, cursor: string = '', projectId: string = '',
  cursors?: Record<string, string>, filterOptions?: PullRequestListFilterOptions): Object {
  if (!['all', 'open', 'closed', 'merged'].includes(state)) throw new Error('PR 状态无效');
  const involvement = filterOptions && filterOptions.involvement && ['all', 'authored', 'reviewing'].includes(filterOptions.involvement)
    ? filterOptions.involvement : 'all';
  const input: Record<string, Object> = { state, involvement, limit: 30 };
  if (query.trim()) input.query = query.trim().slice(0, 200);
  if (filterOptions) {
    const filters: Record<string, Object> = {};
    let hasFilter = false;
    if (filterOptions.draft === 'only' || filterOptions.draft === 'hide') {
      filters.draft = filterOptions.draft;
      hasFilter = true;
    }
    if (filterOptions.review && ['approved', 'changes-requested', 'review-required', 'none'].includes(filterOptions.review)) {
      filters.review = filterOptions.review;
      hasFilter = true;
    }
    if (filterOptions.checks === 'passing' || filterOptions.checks === 'failing') {
      filters.checks = filterOptions.checks;
      hasFilter = true;
    }
    if (filterOptions.author && filterOptions.author.trim()) {
      filters.author = filterOptions.author.trim().slice(0, 200);
      hasFilter = true;
    }
    if (hasFilter) input.filters = filters;
  }
  const normalizedCursors = normalizePullRequestCursors(cursors);
  if (hasPullRequestCursors(normalizedCursors)) {
    input.cursors = normalizedCursors;
  } else if (cursor) {
    input.cursors = { default: cursor };
  }
  if (projectId) input.projectId = projectId;
  return input;
}

export function pullRequestRef(projectId: string, repository: string, number: number, host: string = ''): Object {
  if (!projectId || !repository.trim() || !Number.isSafeInteger(number) || number <= 0) throw new Error('PR 标识无效');
  const ref: Record<string, Object> = { projectId, repository, number };
  if (host) ref.host = host;
  return ref;
}

export interface PullRequestCapabilitiesView {
  stacks: boolean;
  stackActions: boolean;
  stackAutoMerge: boolean;
}

export interface PullRequestAutoMergePlanView {
  scope?: string;
  stackNumber?: number;
}

export interface PullRequestDetailStackView {
  number?: number;
  stackNumber?: number;
  size?: number;
  position?: number;
  base?: string;
  dismissed?: boolean;
  state?: string;
}

export interface PullRequestViewerPermissionsView {
  actions: string[];
  comment: boolean;
  resolve: boolean;
  verdicts: string[];
  requestReviewers: boolean;
  stackRebase?: boolean;
  labels?: boolean;
  editChangeRequest?: boolean;
  maintainerEdits?: boolean;
  approvalAdvisory?: boolean;
  approvalAdvisoryNote?: string;
}

export interface PullRequestDetailCheckView {
  name: string;
  state: string;
  url: string;
  description: string;
  required?: boolean;
  placeholder?: boolean;
  pushedAt?: string;
  stoppedAt?: string;
}

export interface PullRequestDetailView {
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  draft: boolean;
  repository: string;
  projectId: string;
  headBranch: string;
  baseBranch: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: string;
  mergeMethods: string[];
  actions: string[];
  comment: boolean;
  reviewVerdicts: string[];
  inlineComment: boolean;
  checksState: string;
  checks: PullRequestDetailCheckView[];
  reviewers: string[];
  labels: string[];
  viewer: string;
  headSha?: string;
  autoMergeEnabled?: boolean;
  autoMergeMethod?: string;
  autoMergePlan?: PullRequestAutoMergePlanView;
  mergeQueue?: PullRequestMergeQueue;
  mergeQueueRemoval?: PullRequestMergeQueueRemoval;
  reviewDecision?: string | null;
  approvalAdvisory?: boolean;
  approvalAdvisoryNote?: string;
  viewerPermissions?: PullRequestViewerPermissionsView;
  viewedFilesSupported?: boolean;
  stacks?: boolean;
  stackActions?: boolean;
  stackAutoMerge?: boolean;
  stackNumber?: number;
  stackSize?: number;
  stackPosition?: number;
  stackBase?: string;
  stackDismissed?: boolean;
  stackDismissedAt?: string;
  stack?: PullRequestDetailStackView;
  capabilities?: PullRequestCapabilitiesView;
  createdAt?: string;
  updatedAt?: string;
  mergedAt?: string | null;
  closedAt?: string | null;
  pushedAt?: string;
  stoppedAt?: string;
  visibility?: string;
  workflowApprovalsRequired?: number;
  activity: PullRequestActivityView;
}

export function pullRequestApprovalAdvisoryNotice(detail: PullRequestDetailView | undefined): string {
  if (!detail) return '';
  if (detail.approvalAdvisoryNote && detail.approvalAdvisoryNote.trim()) {
    return detail.approvalAdvisoryNote.trim();
  }
  if (detail.viewerPermissions && detail.viewerPermissions.approvalAdvisoryNote &&
    detail.viewerPermissions.approvalAdvisoryNote.trim()) {
    return detail.viewerPermissions.approvalAdvisoryNote.trim();
  }
  if (detail.approvalAdvisory === true || detail.viewerPermissions?.approvalAdvisory === true) {
    return '你的批准仅作参考，不会计入仓库要求的必需评审数。';
  }
  return '';
}

export interface PullRequestCheckView {
  name: string;
  status: string;
  url: string;
  description: string;
  required?: boolean;
  placeholder?: boolean;
  pushedAt?: string;
  stoppedAt?: string;
}

export interface PullRequestChecksView {
  state: string;
  checks: PullRequestCheckView[];
  workflowApprovalsRequired?: number;
  pushedAt?: string;
  stoppedAt?: string;
}

export function pullRequestChecks(value: Object | null | undefined): PullRequestChecksView | undefined {
  if (value === undefined || value === null) return undefined;
  const row = record(value);
  const parsed: PullRequestChecksView = {
    state: typeof row.state === 'string' ? row.state : '',
    checks: compactArray(row.checks, (check: Object): PullRequestCheckView => {
      const item = record(check);
      const out: PullRequestCheckView = {
        name: typeof item.name === 'string' ? item.name : 'Check',
        status: typeof item.status === 'string' ? item.status : 'unknown',
        url: typeof item.url === 'string' ? item.url : '',
        description: typeof item.description === 'string' ? item.description : ''
      };
      if (item.required === true) out.required = true;
      if (item.placeholder === true) out.placeholder = true;
      const itemPushedAt = optionalIsoString(item.pushedAt);
      if (itemPushedAt) out.pushedAt = itemPushedAt;
      const itemStoppedAt = optionalIsoString(item.stoppedAt);
      if (itemStoppedAt) out.stoppedAt = itemStoppedAt;
      return out;
    })
  };
  if (typeof row.workflowApprovalsRequired === 'number' && Number.isSafeInteger(row.workflowApprovalsRequired) &&
    row.workflowApprovalsRequired >= 0) {
    parsed.workflowApprovalsRequired = row.workflowApprovalsRequired;
  }
  const pushedAt = optionalIsoString(row.pushedAt);
  if (pushedAt) parsed.pushedAt = pushedAt;
  const stoppedAt = optionalIsoString(row.stoppedAt);
  if (stoppedAt) parsed.stoppedAt = stoppedAt;
  return parsed;
}

export interface ReviewGuideFile {
  path: string;
  note: string;
}

export interface ReviewGuideExcerpt {
  path: string;
  side: string;
  start: number;
  end: number;
  caption: string;
}

export interface ReviewGuideNote {
  path: string;
  line: number;
  title: string;
  body: string;
}

export interface ReviewGuideStop {
  title: string;
  summary: string;
  attentionKind: string;
  attentionNote: string;
  files: ReviewGuideFile[];
  excerpts: ReviewGuideExcerpt[];
  notes: ReviewGuideNote[];
  questions: string[];
}

export interface PullRequestGuideView {
  headSha: string;
  generatedAt: string;
  stops: ReviewGuideStop[];
  running: boolean;
  runDetail: string;
  currentHeadSha: string;
  stale: boolean;
}

export function pullRequestGuide(value: Object): PullRequestGuideView {
  const row = record(value);
  const guide = row.guide === undefined || row.guide === null ? undefined : record(row.guide);
  const run = row.run === undefined || row.run === null ? undefined : record(row.run);
  const stops = guide === undefined ? [] : compactArray(guide.stops, (entry: Object): ReviewGuideStop => {
    const stop = record(entry);
    const attention = stop.attention === undefined || stop.attention === null ? undefined : record(stop.attention);
    return {
      title: text(stop.title), summary: typeof stop.summary === 'string' ? stop.summary : '',
      attentionKind: attention === undefined ? '' : text(attention.kind),
      attentionNote: attention === undefined ? '' : text(attention.note),
      files: compactArray(stop.files, (file: Object) => {
        const item = record(file);
        return { path: text(item.path), note: typeof item.note === 'string' ? item.note : '' };
      }),
      excerpts: compactArray(stop.excerpts, (excerpt: Object) => {
        const item = record(excerpt);
        return { path: text(item.path), side: text(item.side), start: Number(item.start),
          end: Number(item.end), caption: typeof item.caption === 'string' ? item.caption : '' };
      }),
      notes: compactArray(stop.notes, (note: Object) => {
        const item = record(note);
        return { path: text(item.path), line: Number(item.line), title: text(item.title),
          body: typeof item.body === 'string' ? item.body : '' };
      }),
      questions: textList(stop.questions)
    };
  });
  const currentHeadSha = row.currentHeadSha === undefined || row.currentHeadSha === null ? '' : text(row.currentHeadSha);
  const headSha = guide === undefined ? '' : text(guide.headSha);
  return {
    headSha: headSha, generatedAt: guide === undefined ? '' : text(guide.generatedAt), stops: stops,
    running: run !== undefined && text(run._tag) === 'Running',
    runDetail: run !== undefined && typeof run.detail === 'string' ? run.detail : '',
    currentHeadSha: currentHeadSha,
    stale: guide !== undefined && currentHeadSha !== '' && headSha !== currentHeadSha
  };
}

export function pullRequestDetail(value: Object): PullRequestDetailView {
  const row = record(value);
  const caps = row.capabilities === undefined ? {} : record(row.capabilities);
  const permissions = row.viewerPermissions === undefined ? {} : record(row.viewerPermissions);
  const review = caps.review === undefined || caps.review === null ? {} : record(caps.review);
  const checks = compactArray(row.checks, (check: Object): PullRequestDetailCheckView => {
    const item = record(check);
    const out: PullRequestDetailCheckView = {
      name: typeof item.name === 'string' ? item.name : (typeof item.title === 'string' ? item.title : 'Check'),
      state: typeof item.state === 'string' ? item.state :
        (typeof item.status === 'string' ? item.status : String(item.conclusion || 'unknown')),
      url: typeof item.url === 'string' ? item.url : '',
      description: typeof item.description === 'string' ? item.description : ''
    };
    if (item.required === true) out.required = true;
    if (item.placeholder === true) out.placeholder = true;
    const itemPushedAt = optionalIsoString(item.pushedAt);
    if (itemPushedAt) out.pushedAt = itemPushedAt;
    const itemStoppedAt = optionalIsoString(item.stoppedAt);
    if (itemStoppedAt) out.stoppedAt = itemStoppedAt;
    return out;
  });
  const permissionVerdicts = compactArray(permissions.verdicts, (verdict: Object) => text(verdict));
  const reviewVerdicts = review.verdicts !== undefined
    ? compactArray(review.verdicts, (verdict: Object) => text(verdict))
    : permissionVerdicts;
  const actions = compactArray(permissions.actions, (action: Object) => text(action));
  const viewerPerms: PullRequestViewerPermissionsView = {
    actions,
    comment: permissions.comment === true,
    resolve: permissions.resolve === true,
    verdicts: permissionVerdicts,
    requestReviewers: permissions.requestReviewers === true
  };
  if (typeof permissions.stackRebase === 'boolean') viewerPerms.stackRebase = permissions.stackRebase;
  if (typeof permissions.labels === 'boolean') viewerPerms.labels = permissions.labels;
  if (typeof permissions.editChangeRequest === 'boolean') viewerPerms.editChangeRequest = permissions.editChangeRequest;
  if (typeof permissions.maintainerEdits === 'boolean') viewerPerms.maintainerEdits = permissions.maintainerEdits;
  let approvalAdvisory: boolean | undefined = undefined;
  let approvalAdvisoryNote: string | undefined = undefined;
  if (typeof permissions.approvalAdvisory === 'boolean') {
    approvalAdvisory = permissions.approvalAdvisory;
    viewerPerms.approvalAdvisory = permissions.approvalAdvisory;
  } else if (typeof permissions.approvalAdvisory === 'string' && permissions.approvalAdvisory.trim()) {
    approvalAdvisory = true;
    approvalAdvisoryNote = permissions.approvalAdvisory.trim();
    viewerPerms.approvalAdvisory = true;
    viewerPerms.approvalAdvisoryNote = approvalAdvisoryNote;
  }
  const detail: PullRequestDetailView = {
    number: Number(row.number), title: text(row.title), body: typeof row.body === 'string' ? row.body : '',
    url: text(row.url), state: text(row.state), draft: row.isDraft === true,
    repository: text(row.repository), projectId: text(row.projectId),
    headBranch: text(row.headBranch), baseBranch: text(row.baseBranch),
    additions: Number(row.additions), deletions: Number(row.deletions), changedFiles: Number(row.changedFiles),
    mergeable: typeof row.mergeability === 'string' ? row.mergeability : String(row.mergeability || 'unknown'),
    mergeMethods: compactArray(caps.mergeMethods, (method: Object) => text(method)),
    actions,
    comment: permissions.comment === true,
    reviewVerdicts,
    inlineComment: review.inlineComment === true,
    checksState: typeof row.checksState === 'string' ? row.checksState : '',
    checks,
    reviewers: compactArray(row.reviewers, (reviewer: Object) => actor(reviewer)),
    labels: compactArray(row.labels, (label: Object) => text(record(label).name)),
    viewer: typeof row.viewer === 'string' ? row.viewer : '',
    headSha: typeof row.headSha === 'string' ? row.headSha : '',
    autoMergeEnabled: row.autoMergeEnabled === true || (row.autoMerge !== undefined && row.autoMerge !== null && row.autoMerge !== false),
    autoMergeMethod: typeof row.autoMergeMethod === 'string' ? row.autoMergeMethod : '',
    viewedFilesSupported: typeof caps.viewedFiles === 'string' && (caps.viewedFiles === 'host' || caps.viewedFiles === 'environment'),
    stacks: caps.stacks === true,
    stackActions: caps.stackActions === true,
    stackAutoMerge: caps.stackAutoMerge === true,
    capabilities: {
      stacks: caps.stacks === true,
      stackActions: caps.stackActions === true,
      stackAutoMerge: caps.stackAutoMerge === true
    },
    activity: pullRequestActivity(row)
  };
  if (row.viewerPermissions !== undefined && row.viewerPermissions !== null) {
    detail.viewerPermissions = viewerPerms;
  }
  if (approvalAdvisory !== undefined) detail.approvalAdvisory = approvalAdvisory;
  if (approvalAdvisoryNote !== undefined) detail.approvalAdvisoryNote = approvalAdvisoryNote;
  const reviewDecision = normalizePullRequestReviewDecision(row.reviewDecision);
  if (reviewDecision !== undefined) detail.reviewDecision = reviewDecision;
  const mergeQueue = parsePullRequestMergeQueue(row.mergeQueue);
  if (mergeQueue !== undefined) detail.mergeQueue = mergeQueue;
  const mergeQueueRemoval = parsePullRequestMergeQueueRemoval(row.mergeQueueRemoval);
  if (mergeQueueRemoval !== undefined) detail.mergeQueueRemoval = mergeQueueRemoval;
  if (typeof row.workflowApprovalsRequired === 'number' && Number.isSafeInteger(row.workflowApprovalsRequired) &&
    row.workflowApprovalsRequired >= 0) {
    detail.workflowApprovalsRequired = row.workflowApprovalsRequired;
  }
  if (typeof row.visibility === 'string' && row.visibility.trim()) detail.visibility = row.visibility.trim();
  const createdAt = optionalIsoString(row.createdAt);
  if (createdAt) detail.createdAt = createdAt;
  const updatedAt = optionalIsoString(row.updatedAt);
  if (updatedAt) detail.updatedAt = updatedAt;
  if (row.mergedAt === null) detail.mergedAt = null;
  else {
    const mergedAt = optionalIsoString(row.mergedAt);
    if (mergedAt) detail.mergedAt = mergedAt;
  }
  if (row.closedAt === null) detail.closedAt = null;
  else {
    const closedAt = optionalIsoString(row.closedAt);
    if (closedAt) detail.closedAt = closedAt;
  }
  const watchObj = row.watch !== undefined && row.watch !== null && typeof row.watch === 'object' && !Array.isArray(row.watch)
    ? record(row.watch) : undefined;
  const pushedAt = optionalIsoString(row.pushedAt);
  if (pushedAt) detail.pushedAt = pushedAt;
  const stoppedAt = optionalIsoString(row.stoppedAt) || (watchObj ? optionalIsoString(watchObj.stoppedAt) : '');
  if (stoppedAt) detail.stoppedAt = stoppedAt;
  const stackObj = row.stack !== undefined && row.stack !== null && typeof row.stack === 'object' && !Array.isArray(row.stack)
    ? record(row.stack) : undefined;
  const rawStackNumber = stackObj !== undefined
    ? (stackObj.number !== undefined ? stackObj.number : stackObj.stackNumber)
    : row.stackNumber;
  if (typeof rawStackNumber === 'number' && Number.isSafeInteger(rawStackNumber) && rawStackNumber > 0) {
    detail.stackNumber = rawStackNumber;
  }
  const rawStackSize = stackObj !== undefined ? stackObj.size : row.stackSize;
  if (typeof rawStackSize === 'number' && Number.isSafeInteger(rawStackSize) && rawStackSize > 0) {
    detail.stackSize = rawStackSize;
  }
  const rawStackPos = stackObj !== undefined ? stackObj.position : row.stackPosition;
  if (typeof rawStackPos === 'number' && Number.isSafeInteger(rawStackPos) && rawStackPos > 0) {
    detail.stackPosition = rawStackPos;
  }
  const rawStackBase = stackObj !== undefined ? stackObj.base : row.stackBase;
  if (typeof rawStackBase === 'string' && rawStackBase.trim().length > 0) {
    detail.stackBase = rawStackBase.trim();
  }
  if (isPullRequestStackDismissed(row)) {
    detail.stackDismissed = true;
    const dismissedAt = optionalIsoString(row.stackDismissedAt) || (stackObj ? optionalIsoString(stackObj.dismissedAt) : '');
    if (dismissedAt) detail.stackDismissedAt = dismissedAt;
  }
  const rawPlan = row.autoMergePlan !== undefined && row.autoMergePlan !== null &&
    typeof row.autoMergePlan === 'object' && !Array.isArray(row.autoMergePlan)
    ? record(row.autoMergePlan)
    : (row.autoMerge !== undefined && row.autoMerge !== null && typeof row.autoMerge === 'object' && !Array.isArray(row.autoMerge)
      ? record(row.autoMerge) : undefined);
  if (rawPlan !== undefined) {
    const plan: PullRequestAutoMergePlanView = {};
    let hasPlanField = false;
    if (typeof rawPlan.scope === 'string' && rawPlan.scope.trim().length > 0) {
      plan.scope = rawPlan.scope.trim();
      hasPlanField = true;
    }
    if (typeof rawPlan.stackNumber === 'number' && Number.isSafeInteger(rawPlan.stackNumber) && rawPlan.stackNumber > 0) {
      plan.stackNumber = rawPlan.stackNumber;
      hasPlanField = true;
    }
    if (hasPlanField) detail.autoMergePlan = plan;
  }
  return detail;
}

export interface PullRequestCommentView {
  id: string;
  author: string;
  body: string;
  createdAt: string;
  kind?: string;
  editedAt?: string;
  path?: string;
  reviewState?: string;
  reactions?: PullRequestReactionView[];
  canEdit?: boolean;
}

export interface PullRequestThreadCommentView {
  id: string;
  author: string;
  body: string;
  createdAt?: string;
  editedAt?: string;
  reactions?: PullRequestReactionView[];
  canEdit?: boolean;
}

export interface PullRequestThreadView {
  id: string;
  path: string;
  resolved: boolean;
  comments: PullRequestThreadCommentView[];
}

export interface PullRequestCommitView {
  sha: string;
  subject: string;
  committedDate?: string;
  pushedAt?: string;
}

export interface PullRequestActivityView {
  comments: PullRequestCommentView[];
  threads: PullRequestThreadView[];
  commits: PullRequestCommitView[];
  reactions?: PullRequestReactionView[];
  pushedAt?: string;
  stoppedAt?: string;
}

export function pullRequestActivity(value: Object): PullRequestActivityView {
  const row = record(value);
  const out: PullRequestActivityView = {
    comments: compactArray(row.comments, (comment: Object): PullRequestCommentView => {
      const item = record(comment);
      const parsed: PullRequestCommentView = {
        id: stringOr(item.id), author: actor(item.author), body: stringOr(item.body),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : ''
      };
      if (typeof item.kind === 'string' && item.kind.trim()) parsed.kind = item.kind.trim();
      const editedAt = optionalIsoString(item.editedAt);
      if (editedAt) parsed.editedAt = editedAt;
      if (typeof item.path === 'string' && item.path.trim()) parsed.path = item.path.trim();
      if (typeof item.reviewState === 'string' && item.reviewState.trim()) parsed.reviewState = item.reviewState.trim();
      const reactions = parsePullRequestReactions(item.reactions);
      if (reactions !== undefined && reactions.length > 0) parsed.reactions = reactions;
      if (typeof item.canEdit === 'boolean') parsed.canEdit = item.canEdit;
      return parsed;
    }),
    threads: compactArray(row.reviewThreads, (thread: Object): PullRequestThreadView => {
      const item = record(thread);
      return { id: stringOr(item.id), path: typeof item.path === 'string' ? item.path : '',
        resolved: item.resolved === true || item.isResolved === true,
        comments: compactArray(item.comments, (comment: Object): PullRequestThreadCommentView => {
          const entry = record(comment);
          const parsedComment: PullRequestThreadCommentView = {
            id: stringOr(entry.id), author: actor(entry.author), body: stringOr(entry.body)
          };
          const createdAt = optionalIsoString(entry.createdAt);
          if (createdAt) parsedComment.createdAt = createdAt;
          const editedAt = optionalIsoString(entry.editedAt);
          if (editedAt) parsedComment.editedAt = editedAt;
          const reactions = parsePullRequestReactions(entry.reactions);
          if (reactions !== undefined && reactions.length > 0) parsedComment.reactions = reactions;
          if (typeof entry.canEdit === 'boolean') parsedComment.canEdit = entry.canEdit;
          return parsedComment;
        }) };
    }),
    commits: compactArray(row.commits, (commit: Object): PullRequestCommitView => {
      const item = record(commit);
      const sha = stringOr(item.sha) || stringOr(item.oid);
      const subject = typeof item.subject === 'string' ? item.subject :
        (typeof item.messageHeadline === 'string' ? item.messageHeadline : stringOr(item.message));
      const parsedCommit: PullRequestCommitView = { sha, subject };
      const committedDate = optionalIsoString(item.committedDate);
      if (committedDate) parsedCommit.committedDate = committedDate;
      const commitPushedAt = optionalIsoString(item.pushedAt);
      if (commitPushedAt) parsedCommit.pushedAt = commitPushedAt;
      return parsedCommit;
    })
  };
  const topReactions = parsePullRequestReactions(row.reactions);
  if (topReactions !== undefined && topReactions.length > 0) out.reactions = topReactions;
  const pushedAt = optionalIsoString(row.pushedAt);
  if (pushedAt) out.pushedAt = pushedAt;
  const stoppedAt = optionalIsoString(row.stoppedAt);
  if (stoppedAt) out.stoppedAt = stoppedAt;
  return out;
}

export function pullRequestPatch(value: Object): { patch: string; truncated: boolean; nextCursor: string } {
  const row = record(value);
  return { patch: text(row.patch), truncated: row.truncated === true,
    nextCursor: row.nextCursor === null ? '' : text(row.nextCursor) };
}

export function reviewSubmitInput(ref: Object, verdict: string, body: string,
  comments: Object[] = [], expectedHeadSha: string = ''): Object {
  if (!['comment', 'approve', 'request-changes'].includes(verdict)) throw new Error('审阅结论无效');
  if (body.length > 65536) throw new Error('审阅内容过长');
  if (/[\u0000-\u001f\u007f]/.test(expectedHeadSha)) throw new Error('PR 提交哈希格式无效');
  const sha = expectedHeadSha.trim();
  if (sha && (sha.length > 256 || /\s/.test(sha))) throw new Error('PR 提交哈希格式无效');
  const source = record(ref);
  const input: Record<string, Object> = {};
  for (const key of Object.keys(source)) input[key] = source[key];
  input.verdict = verdict;
  input.body = body;
  input.comments = comments;
  if (sha) input.expectedHeadSha = sha;
  return input;
}

export function reviewCommentDraft(path: string, row: DiffRow, body: string): Object {
  const position: Record<string, Object> = row.kind === 'add' ?
    { kind: 'added', newLine: row.newLine } :
    row.kind === 'del' ? { kind: 'deleted', oldLine: row.oldLine } :
      { kind: 'context', oldLine: row.oldLine, newLine: row.newLine, side: 'right' };
  return { path, position, body };
}

export function commentInput(ref: Object, body: string): Object {
  if (!body.trim() || body.length > 65536) throw new Error('评论内容无效');
  return Object.assign({}, ref, { body });
}

export interface PullRequestStackHead {
  number: number;
  headSha: string;
}

export interface PullRequestActionExtra {
  expectedHeadSha?: string;
  stackNumber?: number;
  expectedStackHeads?: PullRequestStackHead[];
}

export interface PullRequestMutationPin {
  environmentId: string;
  prKey: string;
  expectedHeadSha: string;
  stackNumber?: number;
  expectedStackHeads?: PullRequestStackHead[];
}

export function pinPullRequestMutation(
  environmentId: string,
  prKey: string,
  expectedHeadSha: string,
  stackNumber?: number,
  expectedStackHeads?: PullRequestStackHead[]
): PullRequestMutationPin {
  const pin: PullRequestMutationPin = {
    environmentId: environmentId.trim(),
    prKey: prKey.trim(),
    expectedHeadSha: expectedHeadSha.trim()
  };
  if (stackNumber !== undefined && Number.isSafeInteger(stackNumber) && stackNumber > 0) {
    pin.stackNumber = stackNumber;
  }
  if (expectedStackHeads && expectedStackHeads.length > 0) {
    const copied: PullRequestStackHead[] = [];
    for (const item of expectedStackHeads) {
      copied.push({ number: item.number, headSha: item.headSha.trim() });
    }
    pin.expectedStackHeads = copied;
  }
  return pin;
}

export function pullRequestPinMatches(
  pin: PullRequestMutationPin,
  environmentId: string,
  prKey: string
): boolean {
  const env = environmentId.trim();
  const key = prKey.trim();
  if (!pin.prKey || !key) return false;
  return pin.environmentId === env && pin.prKey === key;
}

export function pullRequestErrorDetail(reason: Object | undefined): string {
  if (reason === undefined || reason === null) return '';
  if (reason instanceof RpcFailure) {
    const detail = typeof reason.errorMessage === 'string' ? reason.errorMessage.trim() : '';
    if (detail) return detail;
    return typeof reason.message === 'string' ? reason.message.trim() : '';
  }
  if (typeof reason === 'object' && !Array.isArray(reason)) {
    const row = reason as Record<string, Object>;
    const errorMessage = typeof row.errorMessage === 'string' ? row.errorMessage.trim() : '';
    if (errorMessage) return errorMessage;
    const message = typeof row.message === 'string' ? row.message.trim() : '';
    if (message) return message;
  }
  if (reason instanceof Error) {
    return typeof reason.message === 'string' ? reason.message.trim() : '';
  }
  return '';
}

export function isStalePullRequestHeadError(message: string): boolean {
  if (typeof message !== 'string' || !message.trim()) return false;
  return /head is now|review the new commits|expectedHeadSha|expectedStackHeads|head.*(?:changed|stale|mismatch|out of date)|commit.*(?:changed|pushed|updated)|sha.*(?:mismatch|changed|stale)|最新提交|已变更|已过期/i.test(message);
}

export function actionInput(ref: Object, action: string, mergeMethod: string = '',
  updateMethod: string = '', extra?: PullRequestActionExtra): Object {
  const source = record(ref);
  const input: Record<string, Object> = {};
  for (const key of Object.keys(source)) input[key] = source[key];
  input.action = action;
  if (mergeMethod) input.mergeMethod = mergeMethod;
  if (updateMethod) input.updateMethod = updateMethod;
  if (extra) {
    if (extra.expectedHeadSha && extra.expectedHeadSha.trim()) {
      input.expectedHeadSha = extra.expectedHeadSha.trim();
    }
    if (extra.stackNumber !== undefined && Number.isSafeInteger(extra.stackNumber) && extra.stackNumber > 0) {
      input.stackNumber = extra.stackNumber;
    }
    if (extra.expectedStackHeads && extra.expectedStackHeads.length > 0) {
      input.expectedStackHeads = extra.expectedStackHeads;
    }
  }
  return input;
}

export interface PullRequestFileViewedEntry {
  path: string;
  state: 'unviewed' | 'viewed' | 'dismissed';
}

export interface PullRequestFilesViewedResult {
  files: PullRequestFileViewedEntry[];
  truncated: boolean;
}

export function parsePullRequestFilesViewed(value: Object): PullRequestFilesViewedResult {
  const row = record(value);
  const files = compactArray(row.files, (entry: Object): PullRequestFileViewedEntry => {
    const item = record(entry);
    const path = text(item.path);
    const rawState = text(item.state);
    const state: 'unviewed' | 'viewed' | 'dismissed' =
      rawState === 'viewed' || rawState === 'dismissed' ? rawState : 'unviewed';
    return { path, state };
  });
  return { files, truncated: row.truncated === true };
}

export interface PullRequestFileViewedWrite {
  path: string;
  viewed: boolean;
}

export function setPullRequestFilesViewedInput(ref: Object, files: PullRequestFileViewedWrite[]): Object {
  if (files.length === 0) throw new Error('缺少需要更新审阅状态的文件');
  const source = record(ref);
  const input: Record<string, Object> = {};
  for (const key of Object.keys(source)) input[key] = source[key];
  input.files = files.map((item: PullRequestFileViewedWrite): Record<string, Object> => ({
    path: item.path,
    viewed: item.viewed
  }));
  return input;
}

export function isPullRequestFileViewed(
  path: string,
  serverStates: Record<string, string>,
  optimistic: Record<string, boolean>
): boolean {
  if (optimistic[path] !== undefined) return optimistic[path] === true;
  return serverStates[path] === 'viewed';
}

export interface PullRequestStackLayer {
  number: number;
  title: string;
  state: string;
  headSha: string;
  mergeable: string;
  position: number;
  isDraft?: boolean;
  headBranch?: string;
}

export interface PullRequestStackInfo {
  number: number | undefined;
  layers: PullRequestStackLayer[];
  base?: string;
  incomplete?: boolean;
}

export interface PullRequestStackScope {
  position: number;
  layers: PullRequestStackLayer[];
  heads: PullRequestStackHead[];
  reason: string;
}

export function isIncompletePullRequestStack(info: PullRequestStackInfo | undefined): boolean {
  if (!info) return false;
  const validNumber = info.number !== undefined && Number.isSafeInteger(info.number) && info.number > 0;
  if (validNumber) return false;
  return info.incomplete === true || info.layers.length > 0;
}

export function parsePullRequestStackLayers(value: Object): PullRequestStackLayer[] {
  const row = record(value);
  let stackObj: Record<string, Object> = row;
  if (row.stack !== undefined && row.stack !== null) {
    if (typeof row.stack !== 'object' || Array.isArray(row.stack)) return [];
    stackObj = record(row.stack);
  }
  const rawLayers = stackObj.layers !== undefined ? stackObj.layers : stackObj.entries;
  return compactArray(rawLayers, (entry: Object): PullRequestStackLayer => {
    const item = record(entry);
    return {
      number: Number(item.number),
      title: typeof item.title === 'string' ? item.title : ('#' + String(item.number)),
      state: typeof item.state === 'string' ? item.state : '',
      headSha: typeof item.headSha === 'string' ? item.headSha : '',
      mergeable: typeof item.mergeability === 'string' ? item.mergeability : (typeof item.mergeable === 'string' ? item.mergeable : 'unknown'),
      position: typeof item.position === 'number' ? item.position : 0,
      isDraft: item.isDraft === true || item.draft === true,
      headBranch: typeof item.headBranch === 'string' ? item.headBranch : ''
    };
  });
}

export function parsePullRequestStack(value: Object): PullRequestStackInfo {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { number: undefined, layers: [], incomplete: true };
  }
  const row = record(value);
  if (row.stack === null) {
    return { number: undefined, layers: [] };
  }
  if (row.stack !== undefined && (typeof row.stack !== 'object' || Array.isArray(row.stack))) {
    return { number: undefined, layers: [], incomplete: true };
  }
  const hasStackObject = row.stack !== undefined;
  const stackObj = hasStackObject ? record(row.stack) : row;
  const rawNumber = stackObj.number !== undefined ? stackObj.number : stackObj.stackNumber;
  const stackNumber = typeof rawNumber === 'number' && Number.isSafeInteger(rawNumber) && rawNumber > 0
    ? rawNumber : undefined;
  const layers = parsePullRequestStackLayers(value);
  const rawSize = stackObj.size !== undefined ? stackObj.size : stackObj.stackSize;
  const rawPosition = stackObj.position !== undefined ? stackObj.position : stackObj.stackPosition;
  const hasStackSize = typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize > 1;
  const hasStackPosition = typeof rawPosition === 'number' && Number.isFinite(rawPosition) && rawPosition > 0;
  const info: PullRequestStackInfo = {
    number: stackNumber,
    layers
  };
  if (typeof stackObj.base === 'string' && stackObj.base.trim().length > 0) {
    info.base = stackObj.base.trim();
  }
  if (stackNumber === undefined && (layers.length > 0 || hasStackSize || hasStackPosition || hasStackObject)) {
    info.incomplete = true;
  }
  return info;
}

export function evaluatePullRequestStackScope(
  layers: PullRequestStackLayer[],
  targetNumber: number
): PullRequestStackScope {
  const position = Number.isSafeInteger(targetNumber) && targetNumber > 0
    ? layers.findIndex((layer: PullRequestStackLayer) => layer.number === targetNumber)
    : -1;
  const unmerged = position >= 0
    ? layers.slice(0, position + 1).filter((layer: PullRequestStackLayer) => layer.state !== 'merged')
    : [];
  const heads: PullRequestStackHead[] = [];
  for (const layer of unmerged) {
    const sha = typeof layer.headSha === 'string' ? layer.headSha.trim() : '';
    if (sha.length > 0 && Number.isSafeInteger(layer.number) && layer.number > 0) {
      heads.push({ number: layer.number, headSha: sha });
    }
  }
  let reason = '';
  if (position < 0) {
    reason = '此 PR 已不在该 Stack 中，请刷新后再操作。';
  } else if (layers[position].state !== 'open' || unmerged.length === 0) {
    reason = '当前没有可合并的开放 Stack 层级。';
  } else if (unmerged.some((layer: PullRequestStackLayer) => layer.state !== 'open')) {
    reason = '请先重新打开下层已关闭的 PR 再操作。';
  } else if (unmerged.some((layer: PullRequestStackLayer) => layer.isDraft === true)) {
    reason = '请先将待合并的所有草稿 PR 标记为就绪。';
  } else if (heads.length !== unmerged.length) {
    reason = '请刷新 Stack 以获取所有层级的最新提交 SHA。';
  }
  return { position, layers: unmerged, heads, reason };
}

export function singlePullRequestMergeAllowed(
  supportsStackActions: boolean,
  hasStack: boolean,
  stackFresh: boolean
): boolean {
  return !supportsStackActions || (!hasStack && stackFresh);
}

export function canEnableStackAutoMerge(
  detail: PullRequestDetailView | undefined,
  stackNumber: number | undefined,
  stackLayers: PullRequestStackLayer[],
  stackFresh: boolean
): boolean {
  if (!detail) return false;
  if (prHasAutoMergeOrQueue(detail)) return false;
  if (detail.draft === true) return false;
  if (detail.state && detail.state !== 'open') return false;
  const supportsActions = detail.stackActions === true || detail.capabilities?.stackActions === true;
  const supportsAuto = detail.stackAutoMerge === true || detail.capabilities?.stackAutoMerge === true;
  if (!supportsActions || !supportsAuto) return false;
  if (!stackFresh) return false;
  if (stackNumber === undefined || !Number.isSafeInteger(stackNumber) || stackNumber <= 0) return false;
  if (stackLayers.length === 0) return false;
  if (!detail.actions.includes('enable-auto-merge')) return false;
  if (detail.mergeMethods.length === 0) return false;
  if (!(detail.headSha || '').trim()) return false;
  const scope = evaluatePullRequestStackScope(stackLayers, detail.number);
  return scope.reason === '' && scope.heads.length > 0;
}

export function buildStackMergeHeads(layers: PullRequestStackLayer[], targetNumber: number): PullRequestStackHead[] | undefined {
  if (!Number.isSafeInteger(targetNumber) || targetNumber <= 0) return undefined;
  const targetIndex = layers.findIndex((layer: PullRequestStackLayer) => layer.number === targetNumber);
  if (targetIndex < 0) return undefined;
  if (layers[targetIndex].state !== 'open') return undefined;
  const unmerged = layers.slice(0, targetIndex + 1)
    .filter((layer: PullRequestStackLayer) => layer.state !== 'merged');
  if (unmerged.length < 2 || unmerged.some((layer: PullRequestStackLayer) => layer.state !== 'open')) {
    return undefined;
  }
  const heads: PullRequestStackHead[] = [];
  for (const layer of unmerged) {
    const sha = typeof layer.headSha === 'string' ? layer.headSha.trim() : '';
    if (!sha || !Number.isSafeInteger(layer.number) || layer.number <= 0) return undefined;
    heads.push({ number: layer.number, headSha: sha });
  }
  return heads;
}

export const MAX_CONFIRMED_PULL_REQUEST_STACKS = 64;

export function pullRequestStackCacheKey(environmentId: string, prKey: string): string {
  const key = prKey.trim();
  if (!key) return '';
  return environmentId.trim() + '\u0000' + key;
}

export function clonePullRequestStackInfo(info: PullRequestStackInfo): PullRequestStackInfo {
  const layers: PullRequestStackLayer[] = [];
  for (const layer of info.layers) {
    const copy: PullRequestStackLayer = {
      number: layer.number,
      title: layer.title,
      state: layer.state,
      headSha: layer.headSha,
      mergeable: layer.mergeable,
      position: layer.position
    };
    if (layer.isDraft !== undefined) copy.isDraft = layer.isDraft;
    if (layer.headBranch !== undefined) copy.headBranch = layer.headBranch;
    layers.push(copy);
  }
  const cloned: PullRequestStackInfo = { number: info.number, layers };
  if (info.base !== undefined && info.base.trim().length > 0) {
    cloned.base = info.base.trim();
  }
  return cloned;
}

export function updateConfirmedPullRequestStackCache(
  cache: Map<string, PullRequestStackInfo>,
  environmentId: string,
  prKey: string,
  info: PullRequestStackInfo | undefined,
  maxEntries: number = MAX_CONFIRMED_PULL_REQUEST_STACKS
): void {
  const key = pullRequestStackCacheKey(environmentId, prKey);
  if (!key) return;
  if (info === undefined) {
    cache.delete(key);
    return;
  }
  const validNumber = info.number !== undefined &&
    Number.isSafeInteger(info.number) && info.number > 0;
  if (!validNumber) {
    if (!isIncompletePullRequestStack(info)) {
      cache.delete(key);
    }
    return;
  }
  if (cache.has(key)) cache.delete(key);
  cache.set(key, clonePullRequestStackInfo(info));
  const limit = maxEntries > 0 ? maxEntries : MAX_CONFIRMED_PULL_REQUEST_STACKS;
  while (cache.size > limit) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export function readConfirmedPullRequestStack(
  cache: Map<string, PullRequestStackInfo>,
  environmentId: string,
  prKey: string
): PullRequestStackInfo | undefined {
  const key = pullRequestStackCacheKey(environmentId, prKey);
  if (!key) return undefined;
  const stored = cache.get(key);
  if (!stored) return undefined;
  return clonePullRequestStackInfo(stored);
}

export interface PullRequestStackMembershipInput {
  row?: PullRequestRow;
  detail?: PullRequestDetailView;
  stackNumber?: number;
  stackLayers?: PullRequestStackLayer[];
  confirmedStack?: PullRequestStackInfo;
}

function validPositiveStackNumber(value: number | undefined): number | undefined {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export function collectPullRequestStackNumbers(input: PullRequestStackMembershipInput): number[] {
  const candidates: Array<number | undefined> = [
    input.stackNumber,
    input.confirmedStack ? input.confirmedStack.number : undefined,
    input.detail && input.detail.autoMergePlan ? input.detail.autoMergePlan.stackNumber : undefined,
    input.detail ? input.detail.stackNumber : undefined,
    input.detail && input.detail.stack ? input.detail.stack.stackNumber : undefined,
    input.detail && input.detail.stack ? input.detail.stack.number : undefined,
    input.row ? input.row.stackNumber : undefined
  ];
  const unique: number[] = [];
  for (const candidate of candidates) {
    const valid = validPositiveStackNumber(candidate);
    if (valid !== undefined && !unique.includes(valid)) {
      unique.push(valid);
    }
  }
  return unique;
}

export function pullRequestHasConflictingStackNumbers(input: PullRequestStackMembershipInput): boolean {
  return collectPullRequestStackNumbers(input).length > 1;
}

export function pullRequestKnownStackNumber(input: PullRequestStackMembershipInput): number | undefined {
  const numbers = collectPullRequestStackNumbers(input);
  return numbers.length === 1 ? numbers[0] : undefined;
}

export function pullRequestKnownInStack(input: PullRequestStackMembershipInput): boolean {
  if (collectPullRequestStackNumbers(input).length > 0) return true;
  if (input.stackLayers && input.stackLayers.length > 0) return true;
  if (input.confirmedStack && (input.confirmedStack.layers.length > 0 || input.confirmedStack.incomplete === true)) {
    return true;
  }
  if (input.row) {
    if (typeof input.row.stackSize === 'number' && input.row.stackSize > 1) return true;
    if (typeof input.row.stackPosition === 'number' && input.row.stackPosition > 0) return true;
  }
  if (input.detail) {
    if (typeof input.detail.stackSize === 'number' && input.detail.stackSize > 1) return true;
    if (typeof input.detail.stackPosition === 'number' && input.detail.stackPosition > 0) return true;
    if (input.detail.stack) {
      if (typeof input.detail.stack.size === 'number' && input.detail.stack.size > 1) return true;
      if (typeof input.detail.stack.position === 'number' && input.detail.stack.position > 0) return true;
    }
    if (input.detail.autoMergePlan && input.detail.autoMergePlan.scope === 'stack') return true;
  }
  return false;
}

export interface DisableAutoMergeTargetInput {
  supportsStackActions: boolean;
  supportsStackAutoMerge: boolean;
  stackNumber?: number | undefined;
  freshStackNumber?: number | undefined;
  cachedStackNumber?: number | undefined;
  detailStackNumber?: number | undefined;
  planStackNumber?: number | undefined;
  rowStackNumber?: number | undefined;
  row?: PullRequestRow;
  detail?: PullRequestDetailView;
  confirmedStack?: PullRequestStackInfo;
  stackLayers?: PullRequestStackLayer[];
  knownInStack: boolean;
  stackFresh: boolean;
  stackCheckFailed: boolean;
  incompleteStackReply?: boolean;
  hasStackConflict?: boolean;
}

export interface DisableAutoMergeTargetResolution {
  allowed: boolean;
  stackNumber: number | undefined;
  isStackCancel: boolean;
  reason: string;
}

export function resolveDisableAutoMergeTarget(
  input: DisableAutoMergeTargetInput
): DisableAutoMergeTargetResolution {
  if (!input.supportsStackActions || !input.supportsStackAutoMerge) {
    return { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' };
  }
  const hasLayers = !!input.stackLayers && input.stackLayers.length > 0;
  const incompleteReply = input.incompleteStackReply === true;
  if (input.stackFresh && !input.stackCheckFailed && !incompleteReply) {
    const freshNum = validPositiveStackNumber(
      input.freshStackNumber !== undefined ? input.freshStackNumber : input.stackNumber
    );
    if (freshNum !== undefined) {
      return { allowed: true, stackNumber: freshNum, isStackCancel: true, reason: '' };
    }
    if (hasLayers) {
      return {
        allowed: false,
        stackNumber: undefined,
        isStackCancel: false,
        reason: 'Stack 信息缺少编号，请先刷新重试，避免仅取消当前 PR 而遗留栈内下层自动合并。'
      };
    }
    return { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' };
  }
  const candidates: Array<number | undefined> = [
    input.freshStackNumber,
    input.stackNumber,
    input.cachedStackNumber,
    input.confirmedStack ? input.confirmedStack.number : undefined,
    input.detailStackNumber,
    input.detail ? input.detail.stackNumber : undefined,
    input.detail && input.detail.stack ? input.detail.stack.stackNumber : undefined,
    input.detail && input.detail.stack ? input.detail.stack.number : undefined,
    input.planStackNumber,
    input.detail && input.detail.autoMergePlan ? input.detail.autoMergePlan.stackNumber : undefined,
    input.rowStackNumber,
    input.row ? input.row.stackNumber : undefined
  ];
  const distinctNumbers: number[] = [];
  for (const candidate of candidates) {
    const valid = validPositiveStackNumber(candidate);
    if (valid !== undefined && !distinctNumbers.includes(valid)) {
      distinctNumbers.push(valid);
    }
  }
  if (input.hasStackConflict === true || distinctNumbers.length > 1) {
    return {
      allowed: false,
      stackNumber: undefined,
      isStackCancel: false,
      reason: 'Stack 编号与最新 PR 详情不一致，请先刷新确认 Stack 后再取消自动合并。'
    };
  }
  if (distinctNumbers.length === 1) {
    return { allowed: true, stackNumber: distinctNumbers[0], isStackCancel: true, reason: '' };
  }
  const inferredKnownInStack = input.knownInStack || incompleteReply || hasLayers ||
    pullRequestKnownInStack({
      row: input.row,
      detail: input.detail,
      stackNumber: input.stackNumber,
      stackLayers: input.stackLayers,
      confirmedStack: input.confirmedStack
    });
  if (inferredKnownInStack) {
    return {
      allowed: false,
      stackNumber: undefined,
      isStackCancel: false,
      reason: incompleteReply
        ? 'Stack 信息缺少编号，请先刷新重试，避免仅取消当前 PR 而遗留栈内下层自动合并。'
        : input.stackCheckFailed
          ? 'Stack 信息查询失败，无法确认所属 Stack 编号。请先刷新重试，避免仅取消当前 PR 而遗留栈内下层自动合并。'
          : '正在查询所属 Stack 信息，请稍候或刷新后再取消自动合并，避免仅取消当前 PR 而遗留栈内下层自动合并。'
    };
  }
  return { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' };
}

export type PullRequestAgentTask = 'ask' | 'explain' | 'feedback' | 'conflicts' | 'watch';

export interface PullRequestAgentTaskOption {
  task: PullRequestAgentTask;
  title: string;
  subtitle: string;
  disabled: boolean;
}

export function pullRequestAgentTaskOptions(detail: PullRequestDetailView): PullRequestAgentTaskOption[] {
  const isOpen = detail.state === 'open';
  const hasConflicts = detail.mergeable === 'conflicting';
  return [
    {
      task: 'explain',
      title: '解释此 PR 变更',
      subtitle: '梳理改动范围、关键设计与潜在风险',
      disabled: false
    },
    {
      task: 'feedback',
      title: '处理审阅意见与检查',
      subtitle: '检查未解决评论与失败 CI 并提出修复',
      disabled: !isOpen
    },
    {
      task: 'conflicts',
      title: '解决合并冲突',
      subtitle: hasConflicts ? '当前存在冲突，让 Agent 协助解决' : '当前无合并冲突',
      disabled: !isOpen || !hasConflicts
    },
    {
      task: 'watch',
      title: '持续跟进此 PR',
      subtitle: '监控检查状态、评论并协助推进合并',
      disabled: !isOpen
    },
    {
      task: 'ask',
      title: '在新会话中自由提问',
      subtitle: '带入此 PR 上下文开启新任务',
      disabled: false
    }
  ];
}

export function pullRequestAgentPrompt(task: PullRequestAgentTask, detail: PullRequestDetailView): string {
  const ref = detail.repository + '#' + detail.number + (detail.title ? '（' + detail.title + '）' : '');
  const urlLine = detail.url ? '\nPR 链接：' + detail.url : '';
  if (task === 'explain') {
    return '请帮我解读 PR ' + ref + ' 的改动内容、核心架构变更以及需要重点审阅的风险点。' + urlLine;
  }
  if (task === 'feedback') {
    return '请查看 PR ' + ref + ' 的未解决审阅评论和失败的 CI 检查，逐项分析并给出修改方案。' + urlLine;
  }
  if (task === 'conflicts') {
    return '请检查并协助解决 PR ' + ref + '（分支 ' + detail.headBranch + ' -> ' + detail.baseBranch + '）的合并冲突。' + urlLine;
  }
  if (task === 'watch') {
    return '请帮我持续关注 PR ' + ref + ' 的 CI 检查与评审意见，并在出现问题时及时处理。' + urlLine;
  }
  return '关于 PR ' + ref + '：' + urlLine + '\n';
}

export function computeHunkWordDiffs(hunk: DiffHunk): Map<number, WordDiffSegment[]> {
  const result: Map<number, WordDiffSegment[]> = new Map();
  const rows = hunk.rows;
  let i = 0;
  while (i < rows.length) {
    if (rows[i].kind !== 'del') {
      i += 1;
      continue;
    }
    const delStart = i;
    while (i < rows.length && rows[i].kind === 'del') i += 1;
    const delEnd = i;
    const addStart = i;
    while (i < rows.length && rows[i].kind === 'add') i += 1;
    const addEnd = i;
    const pairs = Math.min(delEnd - delStart, addEnd - addStart);
    for (let k = 0; k < pairs; k += 1) {
      const oldIdx = delStart + k;
      const newIdx = addStart + k;
      const diff = computeWordDiff(rows[oldIdx].text, rows[newIdx].text);
      result.set(oldIdx, diff.oldSegments);
      result.set(newIdx, diff.newSegments);
    }
  }
  return result;
}

export function pullRequestStateLabel(state: string, draft: boolean): string {
  if (draft) return '草稿';
  return state === 'open' ? '开放' : state === 'merged' ? '已合并' : state === 'closed' ? '已关闭' : state;
}

export function prActionDisabled(action: string, detail: PullRequestDetailView): string {
  if (detail.actions.length === 0) return '服务端未提供 PR 操作能力';
  if (!detail.actions.includes(action)) return '当前账号或仓库不允许此操作';
  if (action === 'merge' && detail.mergeable !== 'mergeable') return 'PR 当前不可合并（' + detail.mergeable + '）';
  return '';
}

export interface LinkedPullRequestView {
  host: string;
  repository: string;
  number: number;
  url: string;
  source: string;
  state: string;
  title: string;
  headBranch: string;
  baseBranch: string;
  draft: boolean;
  watching: boolean;
  stackPosition: number;
  stackSize: number;
  stackDismissed?: boolean;
  pushedAt?: string;
  stoppedAt?: string;
  mergeQueue?: PullRequestMergeQueue;
  reviewDecision?: string | null;
  autoMergeEnabled?: boolean;
}

export function visibleLinkedPullRequests(links: LinkedPullRequestView[]): LinkedPullRequestView[] {
  return links.filter((link: LinkedPullRequestView) =>
    link.stackDismissed !== true && link.source !== 'stack-dismissed'
  );
}

export function linkedPullRequests(value: Object): LinkedPullRequestView[] {
  const details = record(value);
  if (details.pullRequests === undefined) return [];
  return compactArray(objects(details.pullRequests), (entry: Object): LinkedPullRequestView => {
    const row = record(entry);
    const snapshot = row.snapshot === undefined || row.snapshot === null ? undefined : record(row.snapshot);
    const watch = row.watch === undefined || row.watch === null ? undefined : record(row.watch);
    const stack = row.stack === undefined || row.stack === null ? undefined : record(row.stack);
    const layers = stack === undefined ? [] : compactObjects(stack.layers);
    const layer = layers.find((item: Record<string, Object>) => item.number === row.number);
    const source = text(row.source);
    const view: LinkedPullRequestView = {
      host: text(row.host), repository: text(row.repository), number: Number(row.number),
      url: text(row.url), source,
      state: snapshot ? text(snapshot.state) : '',
      title: snapshot ? text(snapshot.title) : '',
      headBranch: snapshot ? text(snapshot.headBranch) : '',
      baseBranch: snapshot ? text(snapshot.baseBranch) : '',
      draft: snapshot !== undefined && snapshot.isDraft === true,
      watching: watch !== undefined && !optionalIsoString(watch.stoppedAt),
      stackPosition: layer && typeof layer.position === 'number' ? layer.position : 0,
      stackSize: layers.length
    };
    if (source === 'stack-dismissed' || isPullRequestStackDismissed(row)) {
      view.stackDismissed = true;
      view.watching = false;
    }
    const pushedAt = optionalIsoString(row.pushedAt) || (snapshot ? optionalIsoString(snapshot.pushedAt) : '');
    if (pushedAt) view.pushedAt = pushedAt;
    const stoppedAt = optionalIsoString(row.stoppedAt) || (watch ? optionalIsoString(watch.stoppedAt) : '');
    if (stoppedAt) view.stoppedAt = stoppedAt;
    const mq = parsePullRequestMergeQueue(snapshot ? snapshot.mergeQueue : row.mergeQueue);
    if (mq !== undefined) view.mergeQueue = mq;
    const decision = normalizePullRequestReviewDecision(snapshot ? snapshot.reviewDecision : row.reviewDecision);
    if (decision !== undefined) view.reviewDecision = decision;
    if (snapshot && typeof snapshot.autoMergeEnabled === 'boolean') {
      view.autoMergeEnabled = snapshot.autoMergeEnabled;
    }
    return view;
  });
}

export function linkedPullRequestCommand(type: string, commandId: string, threadId: string,
  link: LinkedPullRequestView, watching: boolean = false): Object {
  if (!threadId || !link.host || !link.repository || !Number.isSafeInteger(link.number) || link.number <= 0) {
    throw new Error('关联 PR 标识无效');
  }
  const command: Record<string, Object> = { type, commandId, threadId, host: link.host,
    repository: link.repository, number: link.number };
  if (type === 'thread.pull-request.watch') {
    command.watching = watching;
    command.link = { url: link.url, source: link.source };
  }
  return command;
}
