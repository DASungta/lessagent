export const FILE_TEXT_PREVIEW_MAX_BYTES = 1024 * 1024;
export const MOBILE_FULL_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const ZIP_PREVIEW_MAX_BYTES = 50 * 1024 * 1024;
export const LARGE_MARKDOWN_CHUNK_MAX_CHARS = 128 * 1024;
const CHUNK_TARGET_CHARS = 4 * 1024;
const FRONTMATTER_MAX_LINES = 1000;
const SHARED_DEFINITIONS_MAX_CHARS = 16 * 1024;
const MAX_DELIMITED_ROWS = 400;
const MAX_DELIMITED_COLS = 64;
const MAX_ZIP_ENTRIES = 5000;

export type TextEncodingOverride = 'auto' | 'utf-8' | 'gb18030';
export type DetectedTextEncoding = 'utf-8' | 'utf-8-bom' | 'gb18030';

export interface DecodedTextPreview {
  text: string;
  encoding: DetectedTextEncoding;
  hadBom: boolean;
  truncated: boolean;
}

export type StrictByteDecoder = (
  encoding: 'utf-8' | 'gb18030',
  bytes: Uint8Array,
  stream: boolean
) => string;

export interface DecodeTextPreviewOptions {
  maxBytes?: number;
  truncated?: boolean;
  encoding?: TextEncodingOverride;
  decode?: StrictByteDecoder;
}

interface GlobalTextDecoderOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}

interface GlobalTextDecodeOptions {
  stream?: boolean;
}

interface GlobalTextDecoderInstance {
  decode(input: Uint8Array, options?: GlobalTextDecodeOptions): string;
}

interface GlobalTextDecoderConstructor {
  new (label: string, options?: GlobalTextDecoderOptions): GlobalTextDecoderInstance;
}

declare const TextDecoder: GlobalTextDecoderConstructor | undefined;

export function defaultStrictByteDecoder(
  encoding: 'utf-8' | 'gb18030',
  bytes: Uint8Array,
  stream: boolean
): string {
  if (typeof TextDecoder !== 'function') {
    throw new Error('当前环境缺少文本字节解码器');
  }
  const decoder = new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
  return decoder.decode(bytes, { stream });
}

function hasLeadingUtf8BomBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

function stripSingleDefensiveBom(text: string, strippedBom: boolean, payload: Uint8Array): string {
  if (strippedBom && text.startsWith('\uFEFF') && !hasLeadingUtf8BomBytes(payload)) {
    return text.slice(1);
  }
  return text;
}

export function decodeTextPreviewBytes(
  bytes: Uint8Array,
  options?: DecodeTextPreviewOptions
): DecodedTextPreview {
  const maxBytes = options !== undefined && options.maxBytes !== undefined &&
    Number.isSafeInteger(options.maxBytes) && options.maxBytes >= 0
    ? options.maxBytes
    : FILE_TEXT_PREVIEW_MAX_BYTES;
  const bounded = bytes.byteLength > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
  const isTruncated = (options !== undefined && options.truncated === true) || bytes.byteLength > bounded.byteLength;

  for (let i = 0; i < bounded.length; i += 1) {
    if (bounded[i] === 0) {
      throw new Error('二进制文件不支持文本预览');
    }
  }

  const hasUtf8Bom = hasLeadingUtf8BomBytes(bounded);
  const withoutBom = hasUtf8Bom ? bounded.subarray(3) : bounded;
  const mode: TextEncodingOverride = options !== undefined && options.encoding !== undefined
    ? options.encoding
    : 'auto';
  const decode: StrictByteDecoder = options !== undefined && options.decode !== undefined
    ? options.decode
    : defaultStrictByteDecoder;

  if (mode === 'utf-8') {
    try {
      const decoded = decode('utf-8', withoutBom, isTruncated);
      return {
        text: stripSingleDefensiveBom(decoded, hasUtf8Bom, withoutBom),
        encoding: hasUtf8Bom ? 'utf-8-bom' : 'utf-8',
        hadBom: hasUtf8Bom,
        truncated: isTruncated
      };
    } catch (_) {
      throw new Error('无法按 UTF-8 解码此文件，请切换编码或保存后查看');
    }
  }

  if (mode === 'gb18030') {
    try {
      const decoded = decode('gb18030', bounded, isTruncated);
      return {
        text: decoded,
        encoding: 'gb18030',
        hadBom: false,
        truncated: isTruncated
      };
    } catch (_) {
      throw new Error('无法按 GB18030 解码此文件，请切换编码或保存后查看');
    }
  }

  if (hasUtf8Bom) {
    try {
      const decoded = decode('utf-8', withoutBom, isTruncated);
      return {
        text: stripSingleDefensiveBom(decoded, true, withoutBom),
        encoding: 'utf-8-bom',
        hadBom: true,
        truncated: isTruncated
      };
    } catch (_) {
      // Fall through to GB18030 in case raw bytes coincidentally began with EF BB BF.
    }
  } else {
    try {
      const decoded = decode('utf-8', bounded, isTruncated);
      return {
        text: decoded,
        encoding: 'utf-8',
        hadBom: false,
        truncated: isTruncated
      };
    } catch (_) {
      // Fall through to strict GB18030 detection.
    }
  }

  try {
    const decoded = decode('gb18030', bounded, isTruncated);
    return {
      text: decoded,
      encoding: 'gb18030',
      hadBom: false,
      truncated: isTruncated
    };
  } catch (_) {
    throw new Error('二进制文件或不支持的文本编码，暂不支持文本预览');
  }
}

export class ZipPreviewTooLargeError extends Error {
  readonly maxBytes: number;
  readonly actualBytes: number | undefined;
  constructor(actualBytes?: number, maxBytes: number = ZIP_PREVIEW_MAX_BYTES) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    super('ZIP 压缩包超过 ' + limitMb + ' MB，暂不支持直接展开预览，可保存到文件查看。');
    this.name = 'ZipPreviewTooLargeError';
    this.maxBytes = maxBytes;
    this.actualBytes = actualBytes;
  }
}

export function isZipPreviewTooLargeError(error: Object | undefined): boolean {
  if (error === undefined || error === null || typeof error !== 'object') return false;
  if (error instanceof ZipPreviewTooLargeError) return true;
  const row = error as Record<string, Object>;
  return row.name === 'ZipPreviewTooLargeError';
}

export function parseContentLengthHeader(headers: Object | undefined): number | undefined {
  if (headers === undefined || headers === null || typeof headers !== 'object' || Array.isArray(headers)) {
    return undefined;
  }
  const map = headers as Record<string, Object>;
  let resolved: number | undefined = undefined;
  for (const key of Object.keys(map)) {
    if (key.toLowerCase() !== 'content-length') continue;
    const rawValue = map[key];
    let parsed: number | undefined = undefined;
    if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (/^\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isSafeInteger(num) && num >= 0) parsed = num;
      }
    } else if (typeof rawValue === 'number') {
      if (Number.isSafeInteger(rawValue) && rawValue >= 0) parsed = rawValue;
    } else if (Array.isArray(rawValue)) {
      const arr = rawValue as Object[];
      if (arr.length === 1 && typeof arr[0] === 'string') {
        const trimmed = (arr[0] as string).trim();
        if (/^\d+$/.test(trimmed)) {
          const num = Number(trimmed);
          if (Number.isSafeInteger(num) && num >= 0) parsed = num;
        }
      }
    }
    if (parsed === undefined) return undefined;
    if (resolved !== undefined && resolved !== parsed) return undefined;
    resolved = parsed;
  }
  return resolved;
}

export function checkZipPreviewByteLength(
  byteLength: number | undefined,
  maxBytes: number = ZIP_PREVIEW_MAX_BYTES
): void {
  if (byteLength === undefined || !Number.isFinite(byteLength)) return;
  if (byteLength > maxBytes) {
    throw new ZipPreviewTooLargeError(byteLength, maxBytes);
  }
}

export interface MarkdownChunk {
  text: string;
  lines: number;
}

export interface SplitMarkdown {
  chunks: MarkdownChunk[];
  definitions: string;
}

const FENCE_OPEN = /^ {0,3}(`{3,}(?![^`\n]*`)|~{3,})/;
const ATX_HEADING = /^#{1,6}(?:[ \t]|\r?$)/;
const THEMATIC_BREAK = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})\r?$/;
const BLOCK_START = /^[\p{L}\p{N}`[!|>]/u;
const ORDERED_ITEM = /^\d{1,9}[.)](?:[ \t]|\r?$)/;
const FRONTMATTER_OPEN = /^\uFEFF?---[ \t]*\r?$/;
const FRONTMATTER_CLOSE = /^(?:---|\.\.\.)[ \t]*\r?$/;
const HTML_BLOCK_START = /^ {0,3}<\/?[A-Za-z][A-Za-z0-9-]*(?=[\s/>]|$)/;
const LINK_DEFINITION =
  /^ {0,3}\[(?!\^)(?:[^\]\\]|\\.)+\]:[ \t]*(?:<[^<>\n]*>|[^\s<]\S*)(?:[ \t]+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?[ \t]*\r?$/;

interface SpanningPattern {
  open: RegExp;
  close: RegExp;
}

const SPANNING_BLOCKS: SpanningPattern[] = [
  { open: /^ {0,3}<(?:script|pre|style|textarea)(?=[\s>]|$)/i, close: /<\/(?:script|pre|style|textarea)>/i },
  { open: /^ {0,3}<!--/, close: /-->/ },
  { open: /^ {0,3}<\?/, close: /\?>/ },
  { open: /^ {0,3}<!\[CDATA\[/, close: /\]\]>/ },
  { open: /^ {0,3}<![A-Za-z]/, close: />/ },
  { open: /^ {0,3}\$\$/, close: /\$\$/ }
];

function blockCloser(line: string): ((next: string) => boolean) | undefined {
  const fenceMatch = FENCE_OPEN.exec(line);
  if (fenceMatch && fenceMatch[1]) {
    const fence = fenceMatch[1];
    return (next: string): boolean => {
      const closeMatch = FENCE_OPEN.exec(next);
      if (!closeMatch || !closeMatch[1]) return false;
      const closer = closeMatch[1];
      return closer[0] === fence[0] && closer.length >= fence.length && !next.trim().slice(closer.length);
    };
  }
  for (const pair of SPANNING_BLOCKS) {
    const openMatch = pair.open.exec(line);
    if (!openMatch) continue;
    const rest = line.slice(openMatch[0].length);
    if (pair.close.test(rest)) return undefined;
    return (next: string): boolean => pair.close.test(next);
  }
  if (HTML_BLOCK_START.test(line)) {
    return (next: string): boolean => next.trim() === '';
  }
  return undefined;
}

export function splitMarkdown(source: string, targetChars: number = CHUNK_TARGET_CHARS): SplitMarkdown {
  const chunks: MarkdownChunk[] = [];
  const definitions: string[] = [];
  let lines: string[] = [];
  let first = true;
  let chars = 0;
  let closes: ((next: string) => boolean) | undefined = undefined;
  let afterBlankLine = false;
  let afterDefinition = false;
  let afterHeading = false;
  let definitionChars = 0;

  const flush = (): void => {
    chunks.push({ text: lines.join('\n'), lines: lines.length });
    lines = [];
    chars = 0;
  };

  const normalizedSource = source.startsWith('\uFEFF') ? source.slice(1) : source;
  for (const line of normalizedSource.split('\n')) {
    if (closes !== undefined) {
      if (closes(line)) closes = undefined;
    } else if (first && FRONTMATTER_OPEN.test(line)) {
      let seen = 0;
      closes = (next: string): boolean => FRONTMATTER_CLOSE.test(next) || ++seen >= FRONTMATTER_MAX_LINES;
    } else {
      const cut = chars >= targetChars &&
        (ATX_HEADING.test(line) || (afterBlankLine && BLOCK_START.test(line) && !ORDERED_ITEM.test(line)));
      if (cut) flush();
      closes = blockCloser(line);
      const isDef = (first || afterBlankLine || afterDefinition || afterHeading) && LINK_DEFINITION.test(line);
      afterDefinition = isDef;
      if (isDef && definitionChars + line.length < SHARED_DEFINITIONS_MAX_CHARS) {
        definitions.push(line.trim());
        definitionChars += line.length + 1;
      }
    }
    first = false;
    lines.push(line);
    chars += line.length + 1;
    afterBlankLine = line.trim() === '';
    afterHeading = closes === undefined && (ATX_HEADING.test(line) || THEMATIC_BREAK.test(line));
  }
  flush();
  return { chunks, definitions: definitions.join('\n') };
}

export function withMarkdownDefinitions(chunkText: string, definitions: string): string {
  return definitions ? chunkText + '\n\n' + definitions : chunkText;
}

export function hasOversizedMarkdownChunk(split: SplitMarkdown): boolean {
  return split.chunks.some((chunk: MarkdownChunk) => chunk.text.length > LARGE_MARKDOWN_CHUNK_MAX_CHARS);
}

// --- CSV / TSV Delimited Preview ---

export type DelimitedDelimiter = ',' | ';' | '\t';
export type CsvDelimiter = ',' | ';';
export type FilePreviewDelimiter = ',' | '\t';

export interface CsvPreviewDetector {
  push(text: string): CsvDelimiter | undefined;
  finish(inputComplete: boolean): CsvDelimiter;
}

export interface DelimitedPreviewStrictOptions {
  maxRows?: number;
  maxColumns?: number;
  maxCellLength?: number;
  detectCsv?: boolean;
  stripBom?: boolean;
  inputComplete?: boolean;
}

export interface DelimitedPreviewStrictResult {
  delimiter: DelimitedDelimiter;
  rows: string[][];
  truncated: boolean;
}

export interface DelimitedTable {
  delimiter: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  truncated: boolean;
}

const GENERIC_MIME_TYPES: Set<string> = new Set([
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-unknown'
]);

export function filePreviewDelimiter(name: string, mimeType?: string): FilePreviewDelimiter | null {
  const safeName = typeof name === 'string' ? name : '';
  const mime = typeof mimeType === 'string' ? mimeType.split(';', 1)[0].trim().toLowerCase() : '';
  if (mime === 'text/csv') return ',';
  if ((mime === 'application/csv' || mime === 'application/vnd.ms-excel') && /\.csv$/i.test(safeName)) {
    return ',';
  }
  if (mime === 'text/tab-separated-values') return '\t';
  if (mime && mime !== 'text/plain' && !GENERIC_MIME_TYPES.has(mime)) return null;
  if (/\.csv$/i.test(safeName)) return ',';
  if (/\.tsv$/i.test(safeName)) return '\t';
  return null;
}

class CsvPreviewDetectorImpl implements CsvPreviewDetector {
  private readonly stripBom: boolean;
  private headerCommas: number = 0;
  private headerSemicolons: number = 0;
  private commas: number = 0;
  private semicolons: number = 0;
  private inHeader: boolean = true;
  private dataRecords: number = 0;
  private hasContent: boolean = false;
  private quote: 'plain' | 'quoted' | 'closed' = 'plain';
  private fieldSeparator: CsvDelimiter | undefined = undefined;
  private quotedDelimiter: CsvDelimiter | undefined = undefined;
  private afterCr: boolean = false;
  private first: boolean = true;
  private prefix: string = '';

  constructor(stripBom: boolean) {
    this.stripBom = stripBom;
  }

  private endRecord(): CsvDelimiter | undefined {
    const content = this.hasContent;
    const recordCommas = this.commas;
    const recordSemicolons = this.semicolons;
    this.hasContent = false;
    this.commas = 0;
    this.semicolons = 0;
    if (!content) return undefined;
    if (this.inHeader) {
      this.inHeader = false;
      this.headerCommas = recordCommas;
      this.headerSemicolons = recordSemicolons;
      return this.headerSemicolons === 0 ? ',' : undefined;
    }
    this.dataRecords += 1;
    // Comma-free records that both hold semicolons are a ragged semicolon file, not one column.
    if (recordSemicolons !== this.headerSemicolons) {
      return this.headerCommas === 0 && recordCommas === 0 && recordSemicolons > 0 ? ';' : ',';
    }
    if (this.headerCommas === 0 || recordCommas !== this.headerCommas) return ';';
    return undefined;
  }

  push(text: string): CsvDelimiter | undefined {
    if (text.length === 0) return undefined;
    const start = this.first && this.stripBom && text.charCodeAt(0) === 0xfeff ? 1 : 0;
    this.first = false;
    // Calc may quote the entire sep=; line. Wait for its line break across chunks
    // so an ordinary first field like "sep=;",price doesn't override detection.
    const remaining = '"sep=;"\n'.length - this.prefix.length;
    if (remaining > 0) {
      this.prefix += text.slice(start, start + remaining);
      if (/^(?:sep=;|"sep=;")[\r\n]/i.test(this.prefix)) return ';';
    }
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (this.afterCr) {
        this.afterCr = false;
        if (char === '\n') continue;
      }
      if (this.quote === 'quoted') {
        this.hasContent = true;
        if (char === '"') this.quote = 'closed';
        continue;
      }
      if (this.quote === 'closed') {
        if (char === '"') {
          this.quote = 'quoted';
          continue;
        }
        this.quote = 'plain';
        // A record's first field is quoted under either delimiter, so what follows its close decides.
        if (this.fieldSeparator === undefined && (char === ',' || char === ';')) {
          return char as CsvDelimiter;
        }
        if (char === this.fieldSeparator || char === '\r' || char === '\n') {
          if (this.quotedDelimiter === undefined) this.quotedDelimiter = this.fieldSeparator;
        }
      }
      if (char === '\n' || char === '\r') {
        const delimiter = this.endRecord();
        if (delimiter !== undefined) return delimiter;
        this.afterCr = char === '\r';
        this.fieldSeparator = undefined;
        continue;
      }
      const recordStart = !this.hasContent;
      this.hasContent = true;
      if (char === '"' && (recordStart || this.fieldSeparator !== undefined)) {
        this.quote = 'quoted';
        continue;
      }
      if (char === ',') this.commas += 1;
      else if (char === ';') this.semicolons += 1;
      this.fieldSeparator = char === ',' || char === ';' ? (char as CsvDelimiter) : undefined;
    }
    return undefined;
  }

  finish(inputComplete: boolean): CsvDelimiter {
    if (inputComplete && (this.inHeader || this.hasContent) && this.quote !== 'quoted') {
      if (this.quote === 'closed' && this.quotedDelimiter === undefined) {
        this.quotedDelimiter = this.fieldSeparator;
      }
      const delimiter = this.endRecord();
      if (delimiter !== undefined) return delimiter;
    }
    if (this.dataRecords > 0) return this.quotedDelimiter !== undefined ? this.quotedDelimiter : ',';
    if (this.inHeader) return ',';
    if (inputComplete) {
      if (this.quotedDelimiter !== undefined) return this.quotedDelimiter;
      return this.headerSemicolons > this.headerCommas ? ';' : ',';
    }
    // Trust a comma-free header unless the partial record already rules it out.
    return this.headerCommas === 0 && this.semicolons <= this.headerSemicolons ? ';' : ',';
  }
}

export function createCsvPreviewDetector(stripBom: boolean = true): CsvPreviewDetector {
  return new CsvPreviewDetectorImpl(stripBom);
}

export function parseDelimitedPreviewStrict(
  text: string,
  delimiter: DelimitedDelimiter,
  options?: DelimitedPreviewStrictOptions
): DelimitedPreviewStrictResult {
  const maxRows = options !== undefined && options.maxRows !== undefined ? options.maxRows : 100;
  const maxColumns = options !== undefined && options.maxColumns !== undefined ? options.maxColumns : 30;
  const maxCellLength = options !== undefined && options.maxCellLength !== undefined ? options.maxCellLength : 2000;
  const detectCsv = options !== undefined && options.detectCsv !== undefined ? options.detectCsv : true;
  const stripBom = options !== undefined && options.stripBom !== undefined ? options.stripBom : true;
  const inputComplete = options !== undefined && options.inputComplete !== undefined ? options.inputComplete : true;

  let resolvedDelimiter: DelimitedDelimiter = delimiter;
  if (resolvedDelimiter === ',' && detectCsv) {
    const detector = createCsvPreviewDetector(stripBom);
    const detected = detector.push(text);
    resolvedDelimiter = detected !== undefined ? detected : detector.finish(inputComplete);
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let truncated = false;
  let rowStart = stripBom && text.charCodeAt(0) === 0xfeff ? 1 : 0;
  // At the start of a file, skip blank lines so the first nonempty record is the header.
  while (stripBom && (text[rowStart] === '\r' || text[rowStart] === '\n')) rowStart += 1;

  const endCell = (): void => {
    if (cell.length > maxCellLength) {
      let end = maxCellLength;
      if (end > 0) {
        const before = cell.charCodeAt(end - 1);
        const after = cell.charCodeAt(end);
        if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) end -= 1;
      }
      cell = cell.slice(0, end);
      truncated = true;
    }
    if (row.length < maxColumns) row.push(cell);
    else truncated = true;
    cell = '';
  };

  const boundary = resolvedDelimiter === ',' ? /[",\r\n]/g : resolvedDelimiter === ';' ? /[";\r\n]/g : /["\t\r\n]/g;
  for (let index = rowStart; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        if (cell.length <= maxCellLength) cell += '"';
        else truncated = true;
        index += 1;
        continue;
      }
      if (quoted || cell === '') {
        quoted = !quoted;
        continue;
      }
    }
    if (!quoted && (char === resolvedDelimiter || char === '\n' || char === '\r')) {
      endCell();
      if (char !== resolvedDelimiter) {
        rows.push(row);
        row = [];
        if (char === '\r' && text[index + 1] === '\n') index += 1;
        rowStart = index + 1;
        if (rows.length === maxRows) {
          return { delimiter: resolvedDelimiter, rows, truncated: truncated || index < text.length - 1 };
        }
      }
    } else {
      boundary.lastIndex = index + 1;
      const match = boundary.exec(text);
      const next = match !== null ? match.index : text.length;
      // Keep one code unit past the limit so endCell still sees and reports the overflow.
      if (cell.length <= maxCellLength) {
        cell += text.slice(index, Math.min(next, index + maxCellLength + 1 - cell.length));
      } else {
        truncated = true;
      }
      index = next - 1;
    }
  }
  if (rowStart < text.length) {
    endCell();
    rows.push(row);
  }
  return { delimiter: resolvedDelimiter, rows, truncated: truncated || quoted };
}

export function isDelimitedPath(path: string): boolean {
  const lower = (path || '').toLowerCase();
  return lower.endsWith('.csv') || lower.endsWith('.tsv');
}

export function parseDelimitedPreview(
  content: string,
  path: string = '',
  maxRows: number = MAX_DELIMITED_ROWS,
  maxCols: number = MAX_DELIMITED_COLS,
  maxCellLength: number = 2000
): DelimitedTable {
  const baseDelimiter: DelimitedDelimiter = filePreviewDelimiter(path) === '\t' ? '\t' : ',';
  const strict = parseDelimitedPreviewStrict(content, baseDelimiter, {
    maxRows: maxRows + 1,
    maxColumns: maxCols,
    maxCellLength,
    detectCsv: baseDelimiter === ',',
    stripBom: true,
    inputComplete: true
  });
  const rows = strict.rows;
  const headers = rows.length > 0 ? rows[0] : [];
  const body = rows.length > 1 ? rows.slice(1) : [];
  let colCount = headers.length;
  for (const r of body) {
    if (r.length > colCount) colCount = r.length;
  }
  const normalizedHeaders: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    normalizedHeaders.push(c < headers.length ? headers[c] : 'Col ' + (c + 1));
  }
  const normalizedRows: string[][] = body.map((r: string[]): string[] => {
    const out: string[] = [];
    for (let c = 0; c < colCount; c += 1) out.push(c < r.length ? r[c] : '');
    return out;
  });

  return {
    delimiter: strict.delimiter,
    headers: normalizedHeaders,
    rows: normalizedRows,
    totalRows: body.length,
    truncated: strict.truncated
  };
}

// --- Rich Media & EPUB Preview ---

export type MediaPreviewKind = 'image' | 'video' | 'audio';

export const WORKSPACE_IMAGE_PREVIEW_EXTENSIONS: string[] = [
  '.apng',
  '.avif',
  '.bmp',
  '.gif',
  '.ico',
  '.heic',
  '.heif',
  '.jfif',
  '.jpeg',
  '.jpg',
  '.png',
  '.svg',
  '.tif',
  '.tiff',
  '.webp'
];

const IMAGE_MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  '.apng': 'image/apng',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.jfif': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.webp': 'image/webp'
};

const VIDEO_MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp'
};

const AUDIO_MIME_TYPE_BY_EXTENSION: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/ogg',
  '.aiff': 'audio/aiff',
  '.webm-audio': 'audio/webm',
  '.weba': 'audio/webm'
};

function isValidUrlAuthority(authority: string, allowUserinfo: boolean): boolean {
  if (!authority || /[\s\\<>"{}|^`]/.test(authority)) return false;
  const at = authority.lastIndexOf('@');
  if (at >= 0 && !allowUserinfo) return false;
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  if (!hostPort) return false;
  if (hostPort.startsWith('[')) {
    const close = hostPort.indexOf(']');
    if (close <= 1) return false;
    const host = hostPort.slice(1, close);
    if (!/^[a-fA-F0-9:.]+$/.test(host)) return false;
    const after = hostPort.slice(close + 1);
    if (after.length > 0) {
      if (!/^:\d{1,5}$/.test(after)) return false;
      const port = Number(after.slice(1));
      if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return false;
    }
    return true;
  }
  const colon = hostPort.indexOf(':');
  if (colon >= 0 && hostPort.indexOf(':', colon + 1) >= 0) return false;
  const host = colon >= 0 ? hostPort.slice(0, colon) : hostPort;
  if (!host || host === '.' || host === '..' || /[/@?#[\]]/.test(host)) return false;
  if (colon >= 0) {
    const portStr = hostPort.slice(colon + 1);
    if (!/^\d{1,5}$/.test(portStr)) return false;
    const port = Number(portStr);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) return false;
  }
  return true;
}

function extractUrlPathname(source: string): string | null {
  if (/[\u0000-\u001f\u007f]/.test(source)) return null;
  let rest = source;
  let isFileScheme = false;
  if (/^https?:\/\//i.test(rest)) {
    rest = rest.slice(rest.indexOf('://') + 3);
  } else if (rest.startsWith('//')) {
    rest = rest.slice(2);
  } else if (/^file:/i.test(rest)) {
    isFileScheme = true;
    rest = rest.slice(5);
    if (rest.startsWith('//')) {
      rest = rest.slice(2);
    } else {
      const cut = rest.search(/[?#]/);
      const raw = (cut >= 0 ? rest.slice(0, cut) : rest).replace(/\\/g, '/');
      return raw.startsWith('/') ? raw : '/' + raw;
    }
  } else if (/^https?:/i.test(rest)) {
    const afterScheme = rest.slice(rest.indexOf(':') + 1);
    const cut = afterScheme.search(/[?#]/);
    const raw = (cut >= 0 ? afterScheme.slice(0, cut) : afterScheme).replace(/\\/g, '/');
    return raw.startsWith('/') ? raw : '/' + raw;
  } else {
    return null;
  }

  let authorityEnd = rest.length;
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (ch === '/' || ch === '\\' || ch === '?' || ch === '#') {
      authorityEnd = i;
      break;
    }
  }
  const authority = rest.slice(0, authorityEnd);
  if (!isFileScheme && !isValidUrlAuthority(authority, true)) {
    return null;
  }
  const tail = rest.slice(authorityEnd);
  if (!tail || tail.startsWith('?') || tail.startsWith('#')) {
    return '/';
  }
  const cut = tail.search(/[?#]/);
  const rawPath = (cut >= 0 ? tail.slice(0, cut) : tail).replace(/\\/g, '/');
  return rawPath.startsWith('/') ? rawPath : '/' + rawPath;
}

export function audioMimeTypeFromExtension(extension: string): string | null {
  if (!/^\.[a-z0-9-]+$/i.test(extension)) return null;
  const mime = AUDIO_MIME_TYPE_BY_EXTENSION[extension.toLowerCase()];
  return mime !== undefined ? mime : null;
}

/** Classifies a literal filesystem extension, without URL decoding or suffix removal. */
export function mediaMimeTypeFromExtension(extension: string): string | null {
  if (!/^\.[a-z0-9]+$/i.test(extension)) return null;
  const lower = extension.toLowerCase();
  const img = IMAGE_MIME_TYPE_BY_EXTENSION[lower];
  if (img !== undefined) return img;
  const vid = VIDEO_MIME_TYPE_BY_EXTENSION[lower];
  return vid !== undefined ? vid : null;
}

/** Classifies an authored media path or URL. Filesystem validation uses the literal extension. */
export function mediaMimeType(path: string): string | null {
  const trimmed = path.trim();
  const source = trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1) : trimmed;
  const dataMatch = /^data:((?:image|video|audio)\/[\w.+-]+)[;,]/i.exec(source);
  if (dataMatch && dataMatch[1]) return dataMatch[1].toLowerCase();

  let sourcePath = source.split(/[?#]/, 1)[0] || '';
  if (/^(?:https?:|file:|\/\/)/i.test(source)) {
    const extracted = extractUrlPathname(source);
    if (extracted === null) return null;
    sourcePath = extracted;
  }
  try {
    sourcePath = decodeURIComponent(sourcePath);
  } catch (_) {
    // Keep raw sourcePath when percent-encoding is malformed.
  }
  const parts = sourcePath.split(/[\\/]/);
  const basename = parts.length > 0 ? parts[parts.length - 1] : '';
  const extensionIndex = basename.lastIndexOf('.');
  if (extensionIndex < 0) return null;
  const ext = basename.slice(extensionIndex);
  const media = mediaMimeTypeFromExtension(ext);
  return media !== null ? media : audioMimeTypeFromExtension(ext);
}

export function mediaKindFromPath(path: string): MediaPreviewKind | null {
  const mime = mediaMimeType(path);
  if (mime === null) return null;
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'image';
}

export function isWorkspaceImagePreviewPath(path: string): boolean {
  const literalPath = path.toLowerCase();
  for (let i = 0; i < WORKSPACE_IMAGE_PREVIEW_EXTENSIONS.length; i += 1) {
    if (literalPath.endsWith(WORKSPACE_IMAGE_PREVIEW_EXTENSIONS[i])) return true;
  }
  return false;
}

/** The trimmed path a tool's viewed image previews from, when clients can load it. */
export function viewedImagePreviewPath(path: Object | string | undefined | null): string | undefined {
  const trimmed = typeof path === 'string' ? path.trim() : '';
  return trimmed.length <= 4096 &&
    !/[\r\n]/.test(trimmed) &&
    !/^(?!file:)[a-z][a-z\d+.-]+:\/\//i.test(trimmed) &&
    isWorkspaceImagePreviewPath(trimmed)
    ? trimmed
    : undefined;
}

export function isWorkspaceAudioPreviewPath(path: string): boolean {
  const extensionIndex = path.lastIndexOf('.');
  return extensionIndex >= 0 && audioMimeTypeFromExtension(path.slice(extensionIndex)) !== null;
}

const EPUB_PREVIEW_PATH = '/epub-preview.html';

export interface EpubPreviewRequest {
  src: string;
  name: string;
}

interface ParsedStrictHttpUrl {
  protocol: 'http:' | 'https:';
  origin: string;
  pathname: string;
  search: string;
  hash: string;
  href: string;
}

function isSingleDotSegment(seg: string): boolean {
  const lower = seg.toLowerCase();
  return lower === '.' || lower === '%2e';
}

function isDoubleDotSegment(seg: string): boolean {
  const lower = seg.toLowerCase();
  return lower === '..' || lower === '.%2e' || lower === '%2e.' || lower === '%2e%2e';
}

function normalizeHttpPathname(rawPath: string): string {
  const replaced = rawPath.replace(/\\/g, '/');
  const prefixed = replaced.startsWith('/') ? replaced : '/' + replaced;
  const segments = prefixed.split('/');
  const out: string[] = [];
  let trailingSlash = false;
  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i];
    if (isDoubleDotSegment(seg)) {
      if (out.length > 0) out.pop();
      trailingSlash = i === segments.length - 1;
    } else if (isSingleDotSegment(seg)) {
      trailingSlash = i === segments.length - 1;
    } else if (i === segments.length - 1 && seg === '') {
      trailingSlash = true;
    } else {
      out.push(seg);
      trailingSlash = false;
    }
  }
  if (out.length === 0) return '/';
  return '/' + out.join('/') + (trailingSlash ? '/' : '');
}

function parseStrictHttpUrl(raw: string): ParsedStrictHttpUrl | null {
  if (typeof raw !== 'string') return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let protocol: 'http:' | 'https:' | '' = '';
  if (/^https:\/\//i.test(trimmed)) protocol = 'https:';
  else if (/^http:\/\//i.test(trimmed)) protocol = 'http:';
  else return null;

  const rest = trimmed.slice(protocol.length + 2);
  let authorityEnd = rest.length;
  for (let i = 0; i < rest.length; i += 1) {
    const ch = rest[i];
    if (ch === '/' || ch === '\\' || ch === '?' || ch === '#') {
      authorityEnd = i;
      break;
    }
  }
  const authority = rest.slice(0, authorityEnd);
  if (!isValidUrlAuthority(authority, false)) return null;
  let normalizedAuthority = authority.toLowerCase();
  if (protocol === 'http:' && normalizedAuthority.endsWith(':80')) {
    normalizedAuthority = normalizedAuthority.slice(0, -3);
  } else if (protocol === 'https:' && normalizedAuthority.endsWith(':443')) {
    normalizedAuthority = normalizedAuthority.slice(0, -4);
  }
  const origin = protocol + '//' + normalizedAuthority;

  const tail = rest.slice(authorityEnd);
  const hashIndex = tail.indexOf('#');
  const hash = hashIndex >= 0 ? tail.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? tail.slice(0, hashIndex) : tail;
  const queryIndex = beforeHash.indexOf('?');
  const search = queryIndex >= 0 ? beforeHash.slice(queryIndex) : '';
  const rawPath = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  const pathname = rawPath.length > 0 ? normalizeHttpPathname(rawPath) : '/';
  return {
    protocol,
    origin,
    pathname,
    search,
    hash,
    href: origin + pathname + search + hash
  };
}

function sanitizeLoneSurrogates(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += value[i] + value[i + 1];
        i += 1;
      } else {
        out += '\uFFFD';
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += '\uFFFD';
    } else {
      out += value[i];
    }
  }
  return out;
}

function encodeFormComponent(value: string): string {
  return encodeURIComponent(sanitizeLoneSurrogates(value))
    .replace(/%20/g, '+')
    .replace(/[!'()*]/g, (ch: string): string => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
}

function decodeFormComponent(value: string): string {
  const plusAsSpace = value.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(plusAsSpace);
  } catch (_) {
    return plusAsSpace;
  }
}

function readHashParam(hashBody: string, targetKey: string): string | undefined {
  if (!hashBody) return undefined;
  const pairs = hashBody.split('&');
  for (let i = 0; i < pairs.length; i += 1) {
    const part = pairs[i];
    if (!part) continue;
    const eq = part.indexOf('=');
    const key = decodeFormComponent(eq >= 0 ? part.slice(0, eq) : part);
    if (key === targetKey) {
      return eq >= 0 ? decodeFormComponent(part.slice(eq + 1)) : '';
    }
  }
  return undefined;
}

export function httpUrlOrigin(url: string): string {
  const parsed = parseStrictHttpUrl(url);
  return parsed !== null ? parsed.origin : '';
}

export function isEpub(path: string, mimeType?: string): boolean {
  const mime = typeof mimeType === 'string' ? mimeType.split(';', 1)[0].trim().toLowerCase() : '';
  if (mime === 'application/epub+zip') return true;
  if (mime && mime !== 'text/plain' && !GENERIC_MIME_TYPES.has(mime)) return false;
  return (path || '').toLowerCase().endsWith('.epub');
}

export function epubPreviewUrl(uri: string, name: string): string | null {
  const asset = parseStrictHttpUrl(uri);
  if (asset === null || !asset.pathname.startsWith('/api/assets/')) return null;
  const safeName = typeof name === 'string' ? name : '';
  const hash = 'file=' + encodeFormComponent(asset.pathname + asset.search) + '&name=' + encodeFormComponent(safeName);
  return asset.origin + EPUB_PREVIEW_PATH + '#' + hash;
}

export function epubPreviewRequest(viewerUrl: string): EpubPreviewRequest | null {
  const viewer = parseStrictHttpUrl(viewerUrl);
  if (viewer === null) return null;
  const hashBody = viewer.hash.startsWith('#') ? viewer.hash.slice(1) : '';
  const path = readHashParam(hashBody, 'file');
  if (path === undefined || !path.startsWith('/api/assets/')) return null;
  if (path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path)) return null;
  const asset = parseStrictHttpUrl(viewer.origin + path);
  if (asset === null || asset.origin !== viewer.origin || !asset.pathname.startsWith('/api/assets/')) {
    return null;
  }
  const rawName = readHashParam(hashBody, 'name');
  const sliced = rawName !== undefined ? rawName.slice(0, 300) : '';
  const last = sliced.length > 0 ? sliced.charCodeAt(sliced.length - 1) : 0;
  const clamped = last >= 0xd800 && last <= 0xdbff ? sliced.slice(0, -1) : sliced;
  return {
    src: asset.href,
    name: clamped.length > 0 ? clamped : 'EPUB'
  };
}

export function isAllowedEpubWebViewUrl(url: string, expectedOrigin: string): boolean {
  const expected = parseStrictHttpUrl(expectedOrigin);
  if (expected === null || expected.pathname !== '/' || expected.search.length > 0 || expected.hash.length > 0) {
    return false;
  }
  const parsed = parseStrictHttpUrl(url);
  if (parsed === null || parsed.origin !== expected.origin) return false;
  if (parsed.pathname === EPUB_PREVIEW_PATH && parsed.search.length === 0) {
    return epubPreviewRequest(url) !== null;
  }
  if (parsed.pathname.startsWith('/api/assets/') && parsed.pathname.length > '/api/assets/'.length) {
    return true;
  }
  return false;
}

// --- RTF Preview Extractor ---

export function isRtfPath(path: string): boolean {
  return (path || '').toLowerCase().endsWith('.rtf');
}

const CP1252_EXTRA: Record<number, string> = {
  0x80: '\u20AC', 0x82: '\u201A', 0x83: '\u0192', 0x84: '\u201E', 0x85: '\u2026',
  0x86: '\u2020', 0x87: '\u2021', 0x88: '\u02C6', 0x89: '\u2030', 0x8A: '\u0160',
  0x8B: '\u2039', 0x8C: '\u0152', 0x8E: '\u017D', 0x91: '\u2018', 0x92: '\u2019',
  0x93: '\u201C', 0x94: '\u201D', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014',
  0x98: '\u02DC', 0x99: '\u2122', 0x9A: '\u0161', 0x9B: '\u203A', 0x9C: '\u0153',
  0x9E: '\u017E', 0x9F: '\u0178'
};

const RTF_SKIP_DESTINATIONS: string[] = [
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer',
  'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf', 'listtable',
  'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl', 'mmathPr', 'themedata', 'colorschememapping'
];

function decodeCp1252Byte(byte: number): string {
  if (CP1252_EXTRA[byte] !== undefined) return CP1252_EXTRA[byte];
  return String.fromCharCode(byte);
}

interface RtfGroupState {
  uc: number;
  skip: boolean;
}

export function parseRtfToText(source: string): string {
  const input = source || '';
  if (!input.trim().startsWith('{\\rtf')) return input;
  const stack: RtfGroupState[] = [{ uc: 1, skip: false }];
  let out = '';
  let i = 0;

  while (i < input.length) {
    const state = stack[stack.length - 1];
    const ch = input[i];
    if (ch === '{') {
      stack.push({ uc: state.uc, skip: state.skip });
      i += 1;
      continue;
    }
    if (ch === '}') {
      if (stack.length > 1) stack.pop();
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '\\') {
      i += 1;
      if (i >= input.length) break;
      const next = input[i];
      if (next === '\\' || next === '{' || next === '}') {
        if (!state.skip) out += next;
        i += 1;
        continue;
      }
      if (next === '*') {
        state.skip = true;
        i += 1;
        continue;
      }
      if (next === '~') {
        if (!state.skip) out += ' ';
        i += 1;
        continue;
      }
      if (next === '-' || next === '_') {
        if (!state.skip) out += '-';
        i += 1;
        continue;
      }
      if (next === '\r' || next === '\n') {
        if (!state.skip) out += '\n';
        i += 1;
        continue;
      }
      if (next === "'") {
        const hex = input.slice(i + 1, i + 3);
        const byte = Number.parseInt(hex, 16);
        if (!state.skip && Number.isFinite(byte)) out += decodeCp1252Byte(byte);
        i += 3;
        continue;
      }
      const wordMatch = /^([a-zA-Z]+)(-?\d+)?[ ]?/.exec(input.slice(i));
      if (wordMatch) {
        const word = wordMatch[1];
        const param = wordMatch[2] !== undefined ? Number.parseInt(wordMatch[2], 10) : NaN;
        i += wordMatch[0].length;
        if (RTF_SKIP_DESTINATIONS.includes(word)) {
          state.skip = true;
          continue;
        }
        if (word === 'uc' && Number.isFinite(param) && param >= 0) {
          state.uc = param;
          continue;
        }
        if (word === 'u' && Number.isFinite(param)) {
          const code = param < 0 ? param + 65536 : param;
          if (!state.skip) out += String.fromCharCode(code);
          // Skip replacement bytes for the unicode escape.
          let toSkip = state.uc;
          while (toSkip > 0 && i < input.length) {
            if (input[i] === '\\' && input[i + 1] === "'") {
              i += 4;
            } else {
              i += 1;
            }
            toSkip -= 1;
          }
          continue;
        }
        if (!state.skip) {
          if (word === 'par' || word === 'line') out += '\n';
          else if (word === 'tab') out += '\t';
          else if (word === 'emdash') out += '—';
          else if (word === 'endash') out += '–';
          else if (word === 'lquote') out += '‘';
          else if (word === 'rquote') out += '’';
          else if (word === 'ldblquote') out += '“';
          else if (word === 'rdblquote') out += '”';
          else if (word === 'bullet') out += '• ';
        }
        continue;
      }
      i += 1;
      continue;
    }
    if (!state.skip) out += ch;
    i += 1;
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// --- ZIP Archive Central Directory Parser ---

export interface ZipEntry {
  path: string;
  name: string;
  isDirectory: boolean;
  compressedSize: number;
  uncompressedSize: number;
}

export interface ZipBrowserItem {
  path: string;
  name: string;
  isDirectory: boolean;
  sizeBytes: number;
  childCount: number;
}

export function isZipPath(path: string): boolean {
  return (path || '').toLowerCase().endsWith('.zip');
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function decodeUtf8Bytes(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const cp = (((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      i += 4;
    } else {
      out += String.fromCharCode(b0);
      i += 1;
    }
  }
  return out;
}

export function parseZipEntries(buffer: ArrayBuffer): ZipEntry[] {
  if (buffer.byteLength > ZIP_PREVIEW_MAX_BYTES) {
    throw new ZipPreviewTooLargeError(buffer.byteLength, ZIP_PREVIEW_MAX_BYTES);
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 22) throw new Error('ZIP 文件不完整或格式无效');
  const minPos = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let pos = bytes.length - 22; pos >= minPos; pos -= 1) {
    if (bytes[pos] === 0x50 && bytes[pos + 1] === 0x4b && bytes[pos + 2] === 0x05 && bytes[pos + 3] === 0x06) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('未找到 ZIP 目录索引');
  const entryCount = readUint16LE(bytes, eocdOffset + 10);
  const cdSize = readUint32LE(bytes, eocdOffset + 12);
  const cdOffset = readUint32LE(bytes, eocdOffset + 16);
  if (cdOffset + cdSize > bytes.length) throw new Error('ZIP 目录索引越界');

  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  const end = cdOffset + cdSize;
  const limit = Math.min(entryCount, MAX_ZIP_ENTRIES);
  for (let i = 0; i < limit && cursor + 46 <= end; i += 1) {
    if (readUint32LE(bytes, cursor) !== 0x02014b50) break;
    const compressedSize = readUint32LE(bytes, cursor + 20);
    const uncompressedSize = readUint32LE(bytes, cursor + 24);
    const nameLen = readUint16LE(bytes, cursor + 28);
    const extraLen = readUint16LE(bytes, cursor + 30);
    const commentLen = readUint16LE(bytes, cursor + 32);
    if (cursor + 46 + nameLen > end) break;
    const rawPath = decodeUtf8Bytes(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;
    const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.startsWith('__MACOSX/')) continue;
    const isDirectory = normalized.endsWith('/');
    const trimmed = isDirectory ? normalized.slice(0, -1) : normalized;
    if (!trimmed) continue;
    const slash = trimmed.lastIndexOf('/');
    const name = slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
    entries.push({ path: trimmed, name, isDirectory, compressedSize, uncompressedSize });
  }
  return entries;
}

export function listZipDirectory(entries: ZipEntry[], dirPath: string): ZipBrowserItem[] {
  const prefix = dirPath ? dirPath.replace(/\/+$/, '') + '/' : '';
  const dirs: Map<string, number> = new Map();
  const files: ZipBrowserItem[] = [];

  for (const entry of entries) {
    if (prefix && !entry.path.startsWith(prefix)) continue;
    const rest = prefix ? entry.path.slice(prefix.length) : entry.path;
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash >= 0) {
      const dirName = rest.slice(0, slash);
      const fullDir = prefix + dirName;
      dirs.set(fullDir, (dirs.get(fullDir) ?? 0) + (entry.isDirectory ? 0 : 1));
    } else if (entry.isDirectory) {
      if (!dirs.has(entry.path)) dirs.set(entry.path, 0);
    } else {
      files.push({
        path: entry.path,
        name: entry.name,
        isDirectory: false,
        sizeBytes: entry.uncompressedSize,
        childCount: 0
      });
    }
  }

  const result: ZipBrowserItem[] = [];
  for (const fullDir of Array.from(dirs.keys()).sort()) {
    const slash = fullDir.lastIndexOf('/');
    result.push({
      path: fullDir,
      name: slash >= 0 ? fullDir.slice(slash + 1) : fullDir,
      isDirectory: true,
      sizeBytes: 0,
      childCount: dirs.get(fullDir) ?? 0
    });
  }
  files.sort((a: ZipBrowserItem, b: ZipBrowserItem) => a.name.localeCompare(b.name));
  return result.concat(files);
}

// --- Lightweight Syntax Highlighting Tokenizer ---

export type SyntaxTokenKind = 'plain' | 'keyword' | 'string' | 'comment' | 'number' | 'type';

export interface SyntaxToken {
  text: string;
  kind: SyntaxTokenKind;
}

const JS_KEYWORDS: string[] = [
  'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function', 'return', 'if', 'else',
  'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'try', 'catch', 'finally', 'throw',
  'new', 'class', 'struct', 'interface', 'type', 'enum', 'extends', 'implements', 'async', 'await',
  'private', 'public', 'protected', 'readonly', 'static', 'true', 'false', 'null', 'undefined', 'void',
  'typeof', 'instanceof', 'in', 'of', 'as', 'this', 'super'
];

const PY_KEYWORDS: string[] = [
  'import', 'from', 'as', 'def', 'class', 'return', 'yield', 'if', 'elif', 'else', 'for', 'while',
  'break', 'continue', 'try', 'except', 'finally', 'raise', 'with', 'pass', 'lambda', 'and', 'or',
  'not', 'in', 'is', 'None', 'True', 'False', 'async', 'await', 'self'
];

const C_LIKE_KEYWORDS: string[] = [
  'fn', 'fun', 'func', 'pub', 'use', 'mod', 'struct', 'enum', 'impl', 'trait', 'let', 'mut', 'const',
  'static', 'var', 'val', 'package', 'import', 'return', 'if', 'else', 'for', 'while', 'loop', 'match',
  'switch', 'case', 'break', 'continue', 'try', 'catch', 'throw', 'class', 'interface', 'public',
  'private', 'protected', 'override', 'true', 'false', 'null', 'nil', 'void', 'int', 'long', 'bool',
  'boolean', 'char', 'float', 'double', 'auto', 'defer', 'go', 'chan', 'select', 'type', 'new', 'async', 'await'
];

const SQL_KEYWORDS: string[] = [
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE',
  'ALTER', 'DROP', 'INDEX', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON', 'GROUP', 'BY', 'ORDER',
  'LIMIT', 'OFFSET', 'AS', 'AND', 'OR', 'NOT', 'NULL', 'IS', 'IN', 'EXISTS', 'DISTINCT', 'PRIMARY', 'KEY'
];

export function detectCodeLanguage(path: string): string {
  const lower = (path || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  if (['ts', 'tsx', 'ets', 'js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'ts';
  if (ext === 'py') return 'py';
  if (['rs', 'go', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs'].includes(ext)) return 'clike';
  if (['json', 'jsonc', 'json5'].includes(ext)) return 'json';
  if (['yaml', 'yml'].includes(ext)) return 'yaml';
  if (['sh', 'bash', 'zsh'].includes(ext)) return 'shell';
  if (ext === 'sql') return 'sql';
  if (['html', 'htm', 'xml', 'svg'].includes(ext)) return 'xml';
  if (['css', 'scss', 'less'].includes(ext)) return 'css';
  return '';
}

function keywordsFor(lang: string): string[] {
  if (lang === 'ts') return JS_KEYWORDS;
  if (lang === 'py') return PY_KEYWORDS;
  if (lang === 'clike') return C_LIKE_KEYWORDS;
  if (lang === 'sql') return SQL_KEYWORDS;
  return [];
}

export function tokenizeCodeLine(line: string, lang: string): SyntaxToken[] {
  if (!line || !lang || line.length > 600) return [{ text: line, kind: 'plain' }];
  const tokens: SyntaxToken[] = [];
  const push = (text: string, kind: SyntaxTokenKind): void => {
    if (!text) return;
    if (tokens.length > 0 && tokens[tokens.length - 1].kind === kind) {
      tokens[tokens.length - 1].text += text;
    } else {
      tokens.push({ text, kind });
    }
  };

  const hashComment = lang === 'py' || lang === 'yaml' || lang === 'shell';
  const slashComment = lang === 'ts' || lang === 'clike' || lang === 'json' || lang === 'css';
  const sqlComment = lang === 'sql';
  const keywords = keywordsFor(lang);
  let i = 0;

  while (i < line.length) {
    const ch = line[i];
    if (slashComment && ch === '/' && line[i + 1] === '/') {
      push(line.slice(i), 'comment');
      break;
    }
    if (hashComment && ch === '#') {
      push(line.slice(i), 'comment');
      break;
    }
    if (sqlComment && ch === '-' && line[i + 1] === '-') {
      push(line.slice(i), 'comment');
      break;
    }
    if (slashComment && ch === '/' && line[i + 1] === '*') {
      const end = line.indexOf('*/', i + 2);
      if (end >= 0) {
        push(line.slice(i, end + 2), 'comment');
        i = end + 2;
      } else {
        push(line.slice(i), 'comment');
        break;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || (ch === '`' && lang === 'ts')) {
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === ch) { j += 1; break; }
        j += 1;
      }
      push(line.slice(i, j), 'string');
      i = j;
      continue;
    }
    if (lang === 'xml' && ch === '<') {
      const end = line.indexOf('>', i + 1);
      if (end >= 0) {
        push(line.slice(i, end + 1), 'keyword');
        i = end + 1;
        continue;
      }
    }
    if (ch >= '0' && ch <= '9' && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9a-fA-FxXoObB_.]/.test(line[j])) j += 1;
      push(line.slice(i, j), 'number');
      i = j;
      continue;
    }
    if (/[A-Za-z_$@]/.test(ch)) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1;
      const word = line.slice(i, j);
      if (ch === '@') {
        push(word, 'keyword');
      } else if (lang === 'sql' ? keywords.includes(word.toUpperCase()) : keywords.includes(word)) {
        push(word, 'keyword');
      } else if (lang === 'json' && (word === 'true' || word === 'false' || word === 'null')) {
        push(word, 'keyword');
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1) {
        push(word, 'type');
      } else {
        push(word, 'plain');
      }
      i = j;
      continue;
    }
    push(ch, 'plain');
    i += 1;
  }
  return tokens;
}

// --- Intra-line Word-Level Diff ---

export interface WordDiffSegment {
  text: string;
  changed: boolean;
}

export interface WordDiffPair {
  oldSegments: WordDiffSegment[];
  newSegments: WordDiffSegment[];
}

function splitDiffWords(text: string): string[] {
  const parts: string[] = [];
  const regex = /[A-Za-z0-9_]+|\s+|[^\sA-Za-z0-9_]/g;
  let match: RegExpExecArray | null = regex.exec(text);
  while (match !== null) {
    parts.push(match[0]);
    match = regex.exec(text);
  }
  return parts;
}

function mergeSegments(segments: WordDiffSegment[]): WordDiffSegment[] {
  const merged: WordDiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    if (merged.length > 0 && merged[merged.length - 1].changed === seg.changed) {
      merged[merged.length - 1].text += seg.text;
    } else {
      merged.push({ text: seg.text, changed: seg.changed });
    }
  }
  return merged;
}

export function computeWordDiff(oldLine: string, newLine: string): WordDiffPair {
  if (oldLine === newLine) {
    return {
      oldSegments: [{ text: oldLine, changed: false }],
      newSegments: [{ text: newLine, changed: false }]
    };
  }
  const a = splitDiffWords(oldLine);
  const b = splitDiffWords(newLine);
  if (a.length * b.length > 40000) {
    // Fallback to common prefix/suffix for very long lines.
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < a.length - prefix && suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
      suffix += 1;
    }
    return {
      oldSegments: mergeSegments([
        { text: a.slice(0, prefix).join(''), changed: false },
        { text: a.slice(prefix, a.length - suffix).join(''), changed: true },
        { text: a.slice(a.length - suffix).join(''), changed: false }
      ]),
      newSegments: mergeSegments([
        { text: b.slice(0, prefix).join(''), changed: false },
        { text: b.slice(prefix, b.length - suffix).join(''), changed: true },
        { text: b.slice(b.length - suffix).join(''), changed: false }
      ])
    };
  }

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < a.length - prefix && suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
    suffix += 1;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);
  const m = aMid.length;
  const n = bMid.length;
  const dp: number[][] = [];
  for (let i = 0; i <= m; i += 1) {
    const row: number[] = [];
    for (let j = 0; j <= n; j += 1) row.push(0);
    dp.push(row);
  }
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (aMid[i] === bMid[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
      else dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
    }
  }

  const oldSegs: WordDiffSegment[] = [];
  const newSegs: WordDiffSegment[] = [];
  if (prefix > 0) {
    const pText = a.slice(0, prefix).join('');
    oldSegs.push({ text: pText, changed: false });
    newSegs.push({ text: pText, changed: false });
  }
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aMid[i] === bMid[j]) {
      oldSegs.push({ text: aMid[i], changed: false });
      newSegs.push({ text: bMid[j], changed: false });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      oldSegs.push({ text: aMid[i], changed: true });
      i += 1;
    } else {
      newSegs.push({ text: bMid[j], changed: true });
      j += 1;
    }
  }
  while (i < m) { oldSegs.push({ text: aMid[i], changed: true }); i += 1; }
  while (j < n) { newSegs.push({ text: bMid[j], changed: true }); j += 1; }
  if (suffix > 0) {
    const sText = a.slice(a.length - suffix).join('');
    oldSegs.push({ text: sText, changed: false });
    newSegs.push({ text: sText, changed: false });
  }
  return { oldSegments: mergeSegments(oldSegs), newSegments: mergeSegments(newSegs) };
}
