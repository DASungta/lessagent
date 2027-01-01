// GFM subset matching the mobile Markdown surface: headings, lists, tables, quotes,
// fenced code, details folds, math, images, links and inline emphasis.
export type InlineKind = 'text' | 'strong' | 'em' | 'code' | 'strike' | 'link' | 'math' | 'image';

export interface InlineSpan {
  kind: InlineKind;
  text: string;
  href?: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  display?: boolean;
  raw?: string;
}

export interface MarkdownListItem {
  depth: number;
  ordered: boolean;
  marker: string;
  number: number;
  displayMarker: string;
  checked: boolean | undefined;
  text: string;
  spans: InlineSpan[];
}

export interface MarkdownBlock {
  kind: string;
  text: string;
  raw?: string;
  level: number;
  spans: InlineSpan[];
  language: string;
  ordered: boolean;
  start: number;
  items: MarkdownListItem[];
  header: string[];
  align: string[];
  rows: string[][];
  summary: string;
  body: string;
  open: boolean;
  alt: string;
  url: string;
}

function block(kind: string): MarkdownBlock {
  return { kind, text: '', level: 0, spans: [], language: '', ordered: false, start: 1,
    items: [], header: [], align: [], rows: [], summary: '', body: '', open: false, alt: '', url: '' };
}

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*))?$/;
const HR = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
// GFM §4.10 allows one or more hyphens per delimiter cell (e.g. :-:, :-, -:, -) and single-column piped tables.
const TABLE_SEPARATOR = /^\s*(?:\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?|\|\s*:?-+:?\s*\|)\s*$/;
const DETAILS = /^\s*<details\b/i;
const SUMMARY = /<summary\b[^>]*>([\s\S]*?)<\/summary\s*>/i;

function isBlank(line: string): boolean { return !line.trim(); }

interface ScannedInlineMath {
  tex: string;
  display: boolean;
  raw: string;
  end: number;
}

interface ScannedMathBlock {
  tex: string;
  raw: string;
  next: number;
}

function isSubstantiveBracketMath(body: string): boolean {
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '\n' && ch !== ',' && !(ch >= '0' && ch <= '9')) {
      return true;
    }
  }
  return false;
}

function findUnescapedDelimiter(line: string, delimiter: string, from: number = 0): number {
  let pos = from;
  while (pos + delimiter.length <= line.length) {
    if (line[pos] === '\\') {
      if (delimiter[0] === '\\' && line.startsWith(delimiter, pos)) {
        return pos;
      }
      pos += 2;
      continue;
    }
    if (delimiter[0] !== '\\' && line.startsWith(delimiter, pos)) {
      return pos;
    }
    pos += 1;
  }
  return -1;
}

function scanDisplayMathBlock(lines: string[], start: number): ScannedMathBlock | undefined {
  const line = lines[start];
  if (!line) return undefined;
  const dollarOpen = /^ {0,3}\$\$/.exec(line);
  if (dollarOpen) {
    const afterOpen = line.slice(dollarOpen[0].length);
    const sameLineClose = findUnescapedDelimiter(afterOpen, '$$', 0);
    if (sameLineClose >= 0) {
      if (afterOpen.slice(sameLineClose + 2).trim().length > 0) return undefined;
      const tex = afterOpen.slice(0, sameLineClose).trim();
      if (!tex) return undefined;
      return { tex, raw: line.trim(), next: start + 1 };
    }
    const body: string[] = [];
    if (afterOpen.trim().length > 0) body.push(afterOpen);
    for (let probe = start + 1; probe < lines.length; probe += 1) {
      const candidate = lines[probe];
      const closeIdx = findUnescapedDelimiter(candidate, '$$', 0);
      if (closeIdx >= 0 && candidate.slice(closeIdx + 2).trim().length === 0) {
        const beforeClose = candidate.slice(0, closeIdx);
        if (beforeClose.trim().length > 0) body.push(beforeClose);
        const tex = body.join('\n').trim();
        if (!tex) return undefined;
        return { tex, raw: lines.slice(start, probe + 1).join('\n'), next: probe + 1 };
      }
      body.push(candidate);
    }
    return undefined;
  }

  const bracketOpen = /^ {0,3}\\\[(.*)$/.exec(line);
  if (bracketOpen) {
    const afterOpen = bracketOpen[1];
    const sameLineClose = findUnescapedDelimiter(afterOpen, '\\]', 0);
    if (sameLineClose >= 0) {
      if (afterOpen.slice(sameLineClose + 2).trim().length > 0) return undefined;
      const tex = afterOpen.slice(0, sameLineClose).trim();
      if (!tex || !isSubstantiveBracketMath(tex)) return undefined;
      return { tex, raw: line.trim(), next: start + 1 };
    }
    const body: string[] = [];
    if (afterOpen.trim().length > 0) body.push(afterOpen);
    for (let probe = start + 1; probe < lines.length; probe += 1) {
      const candidate = lines[probe];
      const closeIdx = findUnescapedDelimiter(candidate, '\\]', 0);
      if (closeIdx >= 0 && candidate.slice(closeIdx + 2).trim().length === 0) {
        const beforeClose = candidate.slice(0, closeIdx);
        if (beforeClose.trim().length > 0) body.push(beforeClose);
        const tex = body.join('\n').trim();
        if (!tex || !isSubstantiveBracketMath(tex)) return undefined;
        return { tex, raw: lines.slice(start, probe + 1).join('\n'), next: probe + 1 };
      }
      body.push(candidate);
    }
    return undefined;
  }

  return undefined;
}

function scanTexMath(source: string, start: number): ScannedInlineMath | undefined {
  if (source[start] !== '\\') return undefined;
  const openChar = source[start + 1];
  if (openChar !== '(' && openChar !== '[') return undefined;
  const closeChar = openChar === '(' ? ')' : ']';
  let pos = start + 2;
  let substantive = false;
  while (pos < source.length) {
    const ch = source[pos];
    if (ch === '`') return undefined;
    if (ch === '\\' && pos + 1 < source.length) {
      if (source[pos + 1] === closeChar) {
        const body = source.slice(start + 2, pos);
        const tex = body.trim();
        if (!tex) return undefined;
        if (openChar === '[' && !substantive) return undefined;
        return { tex, display: openChar === '[', raw: source.slice(start, pos + 2), end: pos + 2 };
      }
      substantive = true;
      pos += 2;
      continue;
    }
    if (ch !== ' ' && ch !== '\t' && ch !== '\r' && ch !== '\n' && ch !== ',' && !(ch >= '0' && ch <= '9')) {
      substantive = true;
    }
    pos += 1;
  }
  return undefined;
}

function hasClosingLinkLabelTail(source: string, from: number, openBrackets: number): boolean {
  let depth = openBrackets;
  let mathBrackets = 0;
  let escaped = false;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\n' || ch === '\r') return false;
    if (!escaped && ch === '$' && depth > openBrackets) {
      mathBrackets = depth - openBrackets;
    }
    if (!escaped && ch === '[') depth += 1;
    if (!escaped && ch === ']') {
      depth -= 1;
      if (depth === 0 || depth === mathBrackets) {
        if (source[i + 1] === '(') return true;
        if (depth === 0) return false;
      }
    }
    escaped = !escaped && ch === '\\';
  }
  return false;
}

function scanDollarMath(source: string, start: number, inLinkLabel: boolean = false): ScannedInlineMath | undefined {
  if (source[start] !== '$') return undefined;
  let sizeOpen = 1;
  while (source[start + sizeOpen] === '$') sizeOpen += 1;
  if (sizeOpen > 2) return undefined;

  const afterOpen = source[start + sizeOpen];
  if (afterOpen === undefined) return undefined;
  if (sizeOpen === 1 && (afterOpen === '\n' || afterOpen === '\r')) return undefined;
  const openNewline = afterOpen === '\n' || afterOpen === '\r';
  const openWhitespace = afterOpen === ' ' || afterOpen === '\t' || afterOpen === ',';
  if (sizeOpen === 1 && openWhitespace) return undefined;

  let pos = start + sizeOpen;
  let slashes = 0;
  let brackets = 0;
  let destination = 0;
  let labelEnd = false;
  let sawNewline = openNewline;

  while (pos < source.length) {
    const ch = source[pos];
    if (ch === '`') return undefined;
    if (ch === '\n' || ch === '\r') {
      if (sizeOpen === 1) return undefined;
      sawNewline = true;
      slashes = 0;
      pos += 1;
      continue;
    }
    if (ch === '$' && slashes % 2 === 0) {
      let sizeClose = 1;
      while (source[pos + sizeClose] === '$') sizeClose += 1;
      if (sizeClose === sizeOpen) {
        if (pos === start + sizeOpen) return undefined;
        const charBeforeClose = source[pos - 1];
        const charAfterClose = source[pos + sizeClose];
        const closeNewline = charBeforeClose === '\n' || charBeforeClose === '\r';
        const isValidClose = ((): boolean => {
          if (sizeOpen === 1 && closeNewline) return false;
          if (charAfterClose !== undefined && charAfterClose >= '0' && charAfterClose <= '9') return false;
          if (
            charBeforeClose === ',' &&
            !openWhitespace &&
            charAfterClose !== undefined &&
            !/[\s.,;:)\]}]/.test(charAfterClose)
          ) {
            return false;
          }
          if (sizeOpen === 2 && sawNewline) {
            const beforeLineStart = source.lastIndexOf('\n', start - 1) + 1;
            const beforeOpener = source.slice(beforeLineStart, start).trim();
            const afterCloseEnd = source.indexOf('\n', pos + sizeClose);
            const trailing = source.slice(pos + sizeClose, afterCloseEnd < 0 ? source.length : afterCloseEnd).trim();
            if (beforeOpener.length > 0 && openNewline) return false;
            if (trailing.length > 0 && !closeNewline) return false;
            if (beforeOpener.length > 0 && trailing.length > 0) return false;
          } else {
            const closeWhitespace =
              charBeforeClose === ' ' ||
              charBeforeClose === '\t' ||
              (charBeforeClose === ',' && openWhitespace);
            if (openWhitespace !== closeWhitespace) return false;
          }
          if (destination > 0) return false;
          if (sizeOpen === 1 && brackets > 0 && !inLinkLabel && hasClosingLinkLabelTail(source, pos + sizeClose, brackets)) {
            return false;
          }
          return true;
        })();

        if (isValidClose) {
          const tex = source.slice(start + sizeOpen, pos).trim();
          if (!tex) return undefined;
          return {
            tex,
            display: sizeOpen === 2,
            raw: source.slice(start, pos + sizeClose),
            end: pos + sizeClose
          };
        }
        return undefined;
      }
      pos += sizeClose;
      slashes = 0;
      continue;
    }

    if (ch === '/' && pos >= 2 && source[pos - 1] === '/' && source[pos - 2] === ':') {
      return undefined;
    }
    if (sizeOpen === 1 && slashes % 2 === 0) {
      if (ch === '(' && labelEnd) {
        if (brackets === 0) return undefined;
        brackets -= 1;
        destination += 1;
      } else {
        if (labelEnd && brackets > 0) brackets -= 1;
        if (ch === '[') brackets += 1;
        if (destination > 0 && ch === '(') destination += 1;
        if (destination > 0 && ch === ')') destination -= 1;
      }
      labelEnd = ch === ']';
    }
    slashes = ch === '\\' ? slashes + 1 : 0;
    pos += 1;
  }
  return undefined;
}

function isLiteralFileLinkLabelText(rawLabel: string, url: string): boolean {
  const cleanLabel = rawLabel.replace(/\\([\\`*_{}\[\]()#+\-.!>~|$])/g, '$1').trim();
  if (!cleanLabel) return false;
  if (cleanLabel.startsWith('$') && cleanLabel.endsWith('$') && cleanLabel.length >= 3) {
    return false;
  }
  if (cleanLabel.startsWith('\\(') && cleanLabel.endsWith('\\)')) {
    return false;
  }
  const cleanUrl = decodeURIComponentSafe(url.split(/[?#]/)[0].replace(/:\d+(?::\d+|-\d+)?$/, ''));
  return cleanUrl === cleanLabel || cleanUrl.endsWith('/' + cleanLabel) || cleanUrl.endsWith('\\' + cleanLabel);
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isMathOperatorSetextLine(lines: string[], index: number, literalMath: boolean): boolean {
  if (literalMath) return false;
  const line = lines[index];
  const next = lines[index + 1];
  if (!line || !next || !/^ {0,3}[=-]\s*$/.test(next)) return false;
  // Check whether an unclosed \[ on `line` closes on a subsequent line before a blank line.
  let pos = 0;
  let unclosedBracket = false;
  while (pos < line.length) {
    if (line[pos] === '`') {
      let run = 1;
      while (line[pos + run] === '`') run += 1;
      const close = line.indexOf('`'.repeat(run), pos + run);
      if (close >= 0) { pos = close + run; continue; }
    }
    if (line[pos] === '\\' && pos + 1 < line.length) {
      if (line[pos + 1] === '[') unclosedBracket = true;
      else if (line[pos + 1] === ']') unclosedBracket = false;
      pos += 2;
      continue;
    }
    pos += 1;
  }
  if (!unclosedBracket) return false;
  for (let probe = index + 2; probe < lines.length; probe += 1) {
    if (isBlank(lines[probe])) return false;
    if (findUnescapedDelimiter(lines[probe], '\\]', 0) >= 0) return true;
  }
  return false;
}

function isBlockStart(
  line: string,
  next: string | undefined,
  defs?: Record<string, string>,
  lines?: string[],
  index?: number,
  literalMath: boolean = false
): boolean {
  if (isBlank(line)) return true;
  if (FENCE.test(line) || HEADING.test(line) || HR.test(line) || DETAILS.test(line)) return true;
  if (/^ {0,3}>/.test(line)) return true;
  if (LIST.test(line)) return true;
  if (!literalMath && lines !== undefined && index !== undefined && (/^ {0,3}\$\$/.test(line) || /^ {0,3}\\\[/.test(line))) {
    if (scanDisplayMathBlock(lines, index) !== undefined) return true;
  }
  if (isTableHeader(line, next)) return true;
  if (/^\s*<video\b/i.test(line)) return true;
  if (standaloneImage(line, defs) !== undefined) return true;
  if (REFERENCE_DEF.test(line)) return true;
  if (next !== undefined && /^ {0,3}(=+|-+)\s*$/.test(next) && line.trim()) {
    if (lines !== undefined && index !== undefined && isMathOperatorSetextLine(lines, index, literalMath)) {
      return false;
    }
    return true;
  }
  return false;
}

function splitTableRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith('|')) value = value.slice(1);
  if (value.endsWith('|') && !value.endsWith('\\|')) value = value.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === '\\' && value[index + 1] === '|') { cell += '|'; index += 1; continue; }
    if (char === '`') {
      let run = 1;
      while (value[index + run] === '`') run += 1;
      const marker = '`'.repeat(run);
      const close = value.indexOf(marker, index + run);
      if (close >= 0) {
        cell += value.slice(index, close + run);
        index = close + run - 1;
        continue;
      }
    }
    if (char === '\\' && (value[index + 1] === '(' || value[index + 1] === '[')) {
      const texMath = scanTexMath(value, index);
      if (texMath) {
        cell += value.slice(index, texMath.end);
        index = texMath.end - 1;
        continue;
      }
    }
    if (char === '$') {
      const dollarMath = scanDollarMath(value, index);
      if (dollarMath) {
        cell += value.slice(index, dollarMath.end);
        index = dollarMath.end - 1;
        continue;
      }
    }
    if (char === '|') { cells.push(cell.trim()); cell = ''; continue; }
    cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

function isTableHeader(line: string, next: string | undefined): boolean {
  if (next === undefined || !line.includes('|') || !TABLE_SEPARATOR.test(next)) return false;
  const headerCount = splitTableRow(line).length;
  const separatorCount = splitTableRow(next).length;
  return headerCount > 0 && headerCount === separatorCount;
}

function tableAlign(value: string): string {
  const cell = value.trim();
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : '';
}

function displayWidthUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    // Treat CJK, full-width punctuation, and surrogate-pair emoji as double-width.
    if (code >= 0xd800 && code <= 0xdbff) {
      units += 2;
      i += 1;
    } else if (code >= 0x2e80) {
      units += 2;
    } else {
      units += 1;
    }
  }
  return units;
}

export function computeTableColumnWidth(header: string[], rows: string[][], colIndex: number): number {
  let maxUnits = 0;
  const inspect = (rawCell: string): void => {
    const plain = plainInline(rawCell);
    const lines = plain.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const units = displayWidthUnits(lines[i].trim());
      if (units > maxUnits) maxUnits = units;
    }
  };
  if (colIndex >= 0 && colIndex < header.length) {
    inspect(header[colIndex]);
  }
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    if (colIndex >= 0 && colIndex < row.length) {
      inspect(row[colIndex]);
    }
  }
  return Math.max(96, Math.min(300, Math.round(maxUnits * 8.5 + 24)));
}

export function computeTableColumnWidths(header: string[], rows: string[][]): number[] {
  const widths: number[] = [];
  for (let i = 0; i < header.length; i += 1) {
    widths.push(computeTableColumnWidth(header, rows, i));
  }
  return widths;
}

function decodeEntity(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|amp|lt|gt|quot|apos|nbsp);/gi,
    (entity: string, decimal: string | undefined, hex: string | undefined): string => {
      if (decimal) return String.fromCodePoint(Number.parseInt(decimal, 10));
      if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
      switch (entity.toLowerCase()) {
        case '&amp;': return '&';
        case '&lt;': return '<';
        case '&gt;': return '>';
        case '&quot;': return '"';
        case '&apos;': return '\'';
        case '&nbsp;': return '\u00a0';
        default: return entity;
      }
    }).replace(/^<([^>]+)>$/, '$1');
}

/** Safe inverse of the small HTML set mdast accepts; raw tags never reach the UI. */
function plainInline(value: string): string {
  return decodeEntity(
    value.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
  ).replace(/\\([\\`*_{}\[\]()#+\-.!>~|])/g, '$1');
}

function isWordChar(ch: string | undefined): boolean {
  return !!ch && /[A-Za-z0-9\u00C0-\u024F\u0400-\u04FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/.test(ch);
}

function findClosing(value: string, marker: string, from: number, requireNonWordAfter: boolean = false): number {
  let index = value.indexOf(marker, from);
  while (index >= 0) {
    let candidate = index;
    if (marker.length === 2 && (marker[0] === '*' || marker[0] === '_') && value[candidate + 2] === marker[0]) {
      if (value.slice(from, candidate).indexOf(marker[0]) >= 0) {
        candidate += 1;
      }
    }
    let slashes = 0;
    while (value[candidate - 1 - slashes] === '\\') slashes += 1;
    if (slashes % 2 === 0 && (!requireNonWordAfter || !isWordChar(value[candidate + marker.length]))) {
      return candidate;
    }
    index = value.indexOf(marker, candidate + marker.length);
  }
  return -1;
}

function parseLinkDestination(raw: string): string {
  const leadingTrimmed = raw.replace(/^\s+/, '');
  if (leadingTrimmed.startsWith('<')) {
    let index = 1;
    let url = '';
    while (index < leadingTrimmed.length) {
      const char = leadingTrimmed[index];
      if (char === '\\' && leadingTrimmed[index + 1] === '>') { url += '>'; index += 2; continue; }
      if (char === '>') return url;
      if (char === '\n') break;
      url += char;
      index += 1;
    }
  }
  let trimmed = raw.trim();
  const withTitle = /^(.+?)\s+(?:"[^"]*"|'[^']*')\s*$/.exec(trimmed);
  if (withTitle) trimmed = withTitle[1].trim();
  if (/^(?:https?:|mailto:|t3-thread:|t3-context:)/i.test(trimmed)) {
    const space = trimmed.search(/\s/);
    return space >= 0 ? trimmed.slice(0, space) : trimmed;
  }
  return trimmed;
}

function scanLink(value: string, start: number, defs?: Record<string, string>): { text: string; url: string; end: number } | undefined {
  let close = -1;
  let brackets = 0;
  for (let pos = start + 1; pos < value.length; pos += 1) {
    const ch = value[pos];
    if (ch === '\\' && (value[pos + 1] === '(' || value[pos + 1] === '[')) {
      const texMath = scanTexMath(value, pos);
      if (texMath) { pos = texMath.end - 1; continue; }
    }
    if (ch === '\\' && pos + 1 < value.length) { pos += 1; continue; }
    if (ch === '`') {
      let run = 1;
      while (value[pos + run] === '`') run += 1;
      const closeTick = value.indexOf('`'.repeat(run), pos + run);
      if (closeTick >= 0) { pos = closeTick + run - 1; continue; }
    }
    if (ch === '$') {
      const dollarMath = scanDollarMath(value, pos, true);
      if (dollarMath) { pos = dollarMath.end - 1; continue; }
    }
    if (ch === '[') { brackets += 1; continue; }
    if (ch === ']') {
      if (brackets === 0) { close = pos; break; }
      brackets -= 1;
    }
  }
  if (close < 0) return undefined;
  if (value[close + 1] === '(') {
    let index = close + 2;
    while (index < value.length && (value[index] === ' ' || value[index] === '\t')) index += 1;
    let url = '';
    if (value[index] === '<') {
      index += 1;
      let closedAngle = false;
      while (index < value.length) {
        const char = value[index];
        if (char === '\\' && (value[index + 1] === '>' || value[index + 1] === '<')) {
          url += value[index + 1];
          index += 2;
          continue;
        }
        if (char === '>') { closedAngle = true; index += 1; break; }
        if (char === '\n') break;
        url += char;
        index += 1;
      }
      if (!closedAngle) return undefined;
      let depth = 1;
      while (index < value.length && depth > 0) {
        const char = value[index];
        if (char === '\\' && index + 1 < value.length) { index += 2; continue; }
        if (char === '(') depth += 1;
        else if (char === ')') { depth -= 1; if (depth === 0) break; }
        index += 1;
      }
      if (depth !== 0) return undefined;
      return { text: value.slice(start + 1, close), url, end: index + 1 };
    }
    const isWindowsBackslash = /^[A-Za-z]:\\/.test(value.slice(index));
    let depth = 1;
    while (index < value.length) {
      const char = value[index];
      if (!isWindowsBackslash && char === '\\' && (value[index + 1] === '(' || value[index + 1] === ')')) {
        url += value[index + 1];
        index += 2;
        continue;
      }
      if (char === '(') depth += 1;
      if (char === ')') { depth -= 1; if (depth === 0) break; }
      url += char;
      index += 1;
    }
    if (depth !== 0) return undefined;
    const destination = parseLinkDestination(url);
    return { text: value.slice(start + 1, close), url: destination, end: index + 1 };
  }
  if (defs) {
    const labelText = value.slice(start + 1, close);
    if (value[close + 1] === '[') {
      const refClose = value.indexOf(']', close + 2);
      if (refClose > close + 1) {
        const refId = (value.slice(close + 2, refClose).trim() || labelText.trim()).replace(/\s+/g, ' ').toLowerCase();
        const resolved = defs[refId];
        if (resolved) return { text: labelText, url: resolved, end: refClose + 1 };
      }
    } else {
      const refId = labelText.trim().replace(/\s+/g, ' ').toLowerCase();
      const resolved = defs[refId];
      if (resolved) return { text: labelText, url: resolved, end: close + 1 };
    }
  }
  return undefined;
}

function htmlAttribute(tag: string, name: string): string {
  const pattern = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let match: RegExpExecArray | null = pattern.exec(tag);
  while (match !== null) {
    if (match[1].toLowerCase() === name) {
      return decodeEntity(match[2] !== undefined ? match[2] : (match[3] !== undefined ? match[3] : (match[4] || ''))).trim();
    }
    match = pattern.exec(tag);
  }
  return '';
}

function standaloneHtmlMedia(line: string): { alt: string; url: string } | undefined {
  const trimmed = line.trim();
  const imgMatch = /^<img\b([^>]*)\/?>$/i.exec(trimmed);
  if (imgMatch) {
    const src = htmlAttribute(trimmed, 'src');
    if (!src) return undefined;
    return { alt: htmlAttribute(trimmed, 'alt') || htmlAttribute(trimmed, 'title'), url: src };
  }
  const videoMatch = /^<video\b([^>]*)>([\s\S]*?)<\/video\s*>$/i.exec(trimmed);
  if (videoMatch) {
    let src = htmlAttribute('<video ' + videoMatch[1] + '>', 'src');
    if (!src) {
      const sourceMatch = /<source\b[^>]*>/i.exec(videoMatch[2]);
      if (sourceMatch) src = htmlAttribute(sourceMatch[0], 'src');
    }
    if (!src) return undefined;
    const alt = htmlAttribute('<video ' + videoMatch[1] + '>', 'title') ||
      htmlAttribute('<video ' + videoMatch[1] + '>', 'aria-label') ||
      plainInline(videoMatch[2]).trim();
    return { alt, url: src };
  }
  return undefined;
}

function standaloneImage(line: string, defs?: Record<string, string>): { alt: string; url: string } | undefined {
  const trimmed = line.trim();
  if (trimmed.startsWith('![')) {
    const parsed = scanLink(trimmed, 1, defs);
    if (parsed && parsed.end === trimmed.length && parsed.url) {
      return { alt: plainInline(parsed.text), url: parsed.url };
    }
  }
  return standaloneHtmlMedia(trimmed);
}

const REFERENCE_DEF = /^ {0,3}\[([^\]]+)\]:\s*(.+)$/;

function collectReferenceDefinitions(lines: string[]): Record<string, string> {
  const defs: Record<string, string> = {};
  let inFence = false;
  let fenceMarker = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inFence) {
      const fence = FENCE.exec(line);
      if (fence) { inFence = true; fenceMarker = fence[1][0]; continue; }
      const match = REFERENCE_DEF.exec(line);
      if (match) {
        const key = match[1].trim().replace(/\s+/g, ' ').toLowerCase();
        const url = parseLinkDestination(match[2]);
        if (key && url && defs[key] === undefined) defs[key] = url;
      }
    } else if (new RegExp('^ {0,3}' + fenceMarker + '{3,}\\s*$').test(line)) {
      inFence = false;
      fenceMarker = '';
    }
  }
  return defs;
}

export function splitLeadingBom(source: string): [string, string] {
  if (source.startsWith('\uFEFF')) {
    return ['\uFEFF', source.slice(1)];
  }
  return ['', source];
}

export function stripLeadingBom(source: string): string {
  return source.startsWith('\uFEFF') ? source.slice(1) : source;
}

export interface BomPreservingRewriteResult {
  markdown: string;
  bomLength: number;
  sourceOffset: (offset: number) => number;
}

export function rewriteLeadingBomPreserving(
  markdown: string,
  rewrite: (body: string) => string
): string {
  const parts = splitLeadingBom(markdown);
  return parts[0] + rewrite(parts[1]);
}

export function rewriteLeadingBomWithOffsets(
  markdown: string,
  rewrite: (body: string) => { markdown: string; sourceOffset?: (offset: number) => number }
): BomPreservingRewriteResult {
  const parts = splitLeadingBom(markdown);
  const bom = parts[0];
  const body = parts[1];
  const result = rewrite(body);
  const bomLen = bom.length;
  const innerOffset = result.sourceOffset;
  return {
    markdown: bom + result.markdown,
    bomLength: bomLen,
    sourceOffset: (offset: number): number => {
      if (bomLen === 0) return innerOffset ? innerOffset(offset) : offset;
      if (offset < bomLen) return offset;
      const bodyOffset = offset - bomLen;
      return bomLen + (innerOffset ? innerOffset(bodyOffset) : bodyOffset);
    }
  };
}

function applyInlineStyle(
  children: InlineSpan[],
  addBold: boolean,
  addItalic: boolean,
  addStrike: boolean
): InlineSpan[] {
  const out: InlineSpan[] = [];
  for (const child of children) {
    let kind: InlineKind = child.kind;
    let bold = child.bold === true || kind === 'strong' || addBold;
    let italic = child.italic === true || kind === 'em' || addItalic;
    let strike = child.strike === true || kind === 'strike' || addStrike;
    if (kind === 'text') {
      if (addBold) kind = 'strong';
      else if (addItalic) kind = 'em';
      else if (addStrike) kind = 'strike';
    }
    const next: InlineSpan = { kind, text: child.text };
    if (child.href !== undefined) next.href = child.href;
    if (child.display !== undefined) next.display = child.display;
    if (child.raw !== undefined) next.raw = child.raw;
    if (bold && kind !== 'strong') next.bold = true;
    if (italic && kind !== 'em') next.italic = true;
    if (strike && kind !== 'strike') next.strike = true;
    out.push(next);
  }
  return out;
}

export function inlineSpans(
  source: string,
  defs?: Record<string, string>,
  depth: number = 0,
  literalMath: boolean = false,
  inLinkLabel: boolean = false
): InlineSpan[] {
  source = stripLeadingBom(source);
  const spans: InlineSpan[] = [];
  let buffer = '';
  const push = (kind: InlineKind, text: string, href?: string): void => {
    if (!text && kind !== 'image') return;
    if (kind === 'text' && buffer) { spans.push({ kind: 'text', text: buffer }); buffer = ''; }
    spans.push({ kind, text, ...(href === undefined ? {} : { href }) });
  };
  const pushMath = (math: ScannedInlineMath): void => {
    const span: InlineSpan = { kind: 'math', text: math.tex, raw: math.raw };
    if (math.display) span.display = true;
    spans.push(span);
  };
  const flush = (): void => { if (buffer) { spans.push({ kind: 'text', text: buffer }); buffer = ''; } };
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (!literalMath && char === '\\' && (source[index + 1] === '(' || source[index + 1] === '[')) {
      const texMath = scanTexMath(source, index);
      if (texMath) {
        flush();
        pushMath(texMath);
        index = texMath.end;
        continue;
      }
    }
    if (char === '\\' && index + 1 < source.length) { buffer += source[index + 1]; index += 2; continue; }
    if (char === '`') {
      let run = 1;
      while (source[index + run] === '`') run += 1;
      const marker = '`'.repeat(run);
      const close = source.indexOf(marker, index + run);
      if (close >= 0) {
        flush();
        push('code', source.slice(index + run, close).replace(/\n/g, ' '));
        index = close + run;
        continue;
      }
    }
    if (char === '!' && source[index + 1] === '[') {
      const link = scanLink(source, index + 1, defs);
      if (link && link.url) {
        flush();
        push('image', plainInline(link.text), link.url);
        index = link.end;
        continue;
      }
    }
    if (char === '[') {
      const link = scanLink(source, index, defs);
      if (link && link.url) {
        flush();
        const rawLabel = link.text;
        const cleaned = plainInline(rawLabel).replace(/^`+([^`]+)`+$/, '$1');
        const maybeMathLabel = !literalMath && (rawLabel.includes('$') || rawLabel.includes('\\(') || rawLabel.includes('\\[')) &&
          !isLiteralFileLinkLabelText(rawLabel, link.url);
        if (depth < 4 && (/[*_~`<!]/.test(rawLabel) || maybeMathLabel)) {
          const inner = inlineSpans(rawLabel, defs, depth + 1, literalMath || isLiteralFileLinkLabelText(rawLabel, link.url), true);
          if (inner.length > 0 && !inner.some((item: InlineSpan) => item.kind === 'link')) {
            for (const child of inner) {
              if (child.kind === 'image') {
                spans.push(child);
              } else if (child.kind === 'math') {
                const mathLink: InlineSpan = { kind: 'math', text: child.text, href: link.url };
                if (child.display) mathLink.display = true;
                if (child.raw !== undefined) mathLink.raw = child.raw;
                if (child.bold) mathLink.bold = true;
                if (child.italic) mathLink.italic = true;
                if (child.strike) mathLink.strike = true;
                spans.push(mathLink);
              } else {
                const linkSpan: InlineSpan = { kind: 'link', text: decodeEntity(child.text), href: link.url };
                if (child.bold || child.kind === 'strong') linkSpan.bold = true;
                if (child.italic || child.kind === 'em') linkSpan.italic = true;
                if (child.strike || child.kind === 'strike') linkSpan.strike = true;
                spans.push(linkSpan);
              }
            }
            index = link.end;
            continue;
          }
        }
        push('link', cleaned, link.url);
        index = link.end;
        continue;
      }
    }
    if (char === '<') {
      const videoTail = /^<video\b([^>]*)>([\s\S]*?)<\/video\s*>/i.exec(source.slice(index));
      if (videoTail) {
        const parsedVideo = standaloneHtmlMedia(videoTail[0]);
        if (parsedVideo && parsedVideo.url) {
          flush();
          push('image', parsedVideo.alt, parsedVideo.url);
          index += videoTail[0].length;
          continue;
        }
      }
      const close = source.indexOf('>', index + 1);
      if (close > index) {
        const rawTag = source.slice(index, close + 1);
        if (/^<br\s*\/?>$/i.test(rawTag)) {
          buffer += '\n';
          index = close + 1;
          continue;
        }
        if (/^<img\b/i.test(rawTag)) {
          const src = htmlAttribute(rawTag, 'src');
          if (src) {
            flush();
            push('image', htmlAttribute(rawTag, 'alt') || htmlAttribute(rawTag, 'title'), src);
            index = close + 1;
            continue;
          }
        }
        const value = source.slice(index + 1, close);
        if (/^(https?:\/\/|mailto:|t3-thread:\/\/v[12]\/)/i.test(value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          flush();
          push('link', value, /^mailto:/i.test(value) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? 'mailto:' + value.replace(/^mailto:/i, '') : value);
          index = close + 1;
          continue;
        }
      }
    }
    if (!literalMath && char === '$') {
      const dollarMath = scanDollarMath(source, index, inLinkLabel);
      if (dollarMath) {
        flush();
        pushMath(dollarMath);
        index = dollarMath.end;
        continue;
      }
    }
    if ((char === '*' || char === '_') && source[index + 1] === char && source[index + 2] === char &&
      (char !== '_' || !isWordChar(source[index - 1]))) {
      const triple = char + char + char;
      const close = findClosing(source, triple, index + 3, char === '_');
      if (close > index + 3) {
        flush();
        const inner = source.slice(index + 3, close);
        const nested = depth < 4
          ? applyInlineStyle(inlineSpans(inner, defs, depth + 1, literalMath, inLinkLabel), true, true, false)
          : [{ kind: 'strong' as InlineKind, text: inner, italic: true }];
        for (const item of nested) spans.push(item);
        index = close + 3;
        continue;
      }
    }
    const strong = (char === '*' || char === '_') && source[index + 1] === char ? char + char : '';
    if (strong && (char !== '_' || !isWordChar(source[index - 1]))) {
      const close = findClosing(source, strong, index + 2, char === '_');
      if (close > index + 2) {
        flush();
        const inner = source.slice(index + 2, close);
        const nested = depth < 4
          ? applyInlineStyle(inlineSpans(inner, defs, depth + 1, literalMath, inLinkLabel), true, false, false)
          : [{ kind: 'strong' as InlineKind, text: inner }];
        for (const item of nested) spans.push(item);
        index = close + 2;
        continue;
      }
    }
    if (char === '~' && source[index + 1] === '~') {
      const close = findClosing(source, '~~', index + 2);
      if (close > index + 2) {
        flush();
        const inner = source.slice(index + 2, close);
        const nested = depth < 4
          ? applyInlineStyle(inlineSpans(inner, defs, depth + 1, literalMath, inLinkLabel), false, false, true)
          : [{ kind: 'strike' as InlineKind, text: inner }];
        for (const item of nested) spans.push(item);
        index = close + 2;
        continue;
      }
    }
    if ((char === '*' || char === '_') && (char !== '_' || !isWordChar(source[index - 1]))) {
      const close = findClosing(source, char, index + 1, char === '_');
      if (close > index + 1) {
        flush();
        const inner = source.slice(index + 1, close);
        const nested = depth < 4
          ? applyInlineStyle(inlineSpans(inner, defs, depth + 1, literalMath, inLinkLabel), false, true, false)
          : [{ kind: 'em' as InlineKind, text: inner }];
        for (const item of nested) spans.push(item);
        index = close + 1;
        continue;
      }
    }
    buffer += char;
    index += 1;
  }
  flush();
  return spans;
}

function nestedDetailsCount(value: string): number {
  const opens = value.match(/<details\b/gi);
  const closes = value.match(/<\/details\s*>/gi);
  return (opens ? opens.length : 0) - (closes ? closes.length : 0);
}

/** Folds run to their end while streaming: an unclosed <details> shows the rest. */
function collectDetails(lines: string[], start: number): { body: string; open: boolean; next: number } {
  const openTag = lines[start];
  const open = /\sopen(\s|=|>)/i.test(openTag.replace(/"[^"]*"|'[^']*'/g, ''));
  const chunks: string[] = [];
  let depth = 0;
  let index = start;
  while (index < lines.length) {
    const line = lines[index];
    if (index > start) chunks.push(line);
    depth += nestedDetailsCount(line);
    const close = /<\/details\s*>/i.test(line);
    if (index === start && /<\/details\s*>/i.test(openTag)) {
      chunks.push(openTag.replace(/<details\b[^>]*>/i, '').replace(/<\/details\s*>/i, ''));
      break;
    }
    if (index > start && close && depth <= 0) { chunks.pop(); break; }
    index += 1;
  }
  const body = chunks.join('\n');
  const summaryMatch = SUMMARY.exec(body);
  const summary = summaryMatch ? plainInline(summaryMatch[1]) : 'Details';
  return { body: summaryMatch ? body.replace(SUMMARY, '') : body, open, next: index + 1 };
}

interface ListLevelState {
  indent: number;
  ordered: boolean;
  delimiter: string;
  nextNumber: number;
}

function parseItems(
  lines: string[],
  start: number,
  defs?: Record<string, string>,
  literalMath: boolean = false
): { items: MarkdownListItem[]; next: number } {
  const items: MarkdownListItem[] = [];
  const stack: ListLevelState[] = [];
  let index = start;
  while (index < lines.length) {
    const match = LIST.exec(lines[index]);
    if (!match) break;
    const indent = match[1].replace(/\t/g, '    ').length;
    const marker = match[2];
    const ordered = /\d/.test(marker);
    const delimiter = ordered ? (marker.endsWith(')') ? ')' : '.') : marker;
    const parsedNum = ordered ? Number.parseInt(marker, 10) : 0;
    const rawNum = ordered && Number.isFinite(parsedNum) ? parsedNum : 1;

    let itemNumber = 0;
    if (stack.length === 0) {
      stack.push({ indent, ordered, delimiter, nextNumber: ordered ? rawNum + 1 : 0 });
      itemNumber = ordered ? rawNum : 0;
    } else {
      while (stack.length > 1 && indent < stack[stack.length - 2].indent + 2) {
        stack.pop();
      }
      const top = stack[stack.length - 1];
      if (indent >= top.indent + 2) {
        stack.push({ indent, ordered, delimiter, nextNumber: ordered ? rawNum + 1 : 0 });
        itemNumber = ordered ? rawNum : 0;
      } else {
        const sameKind = ordered === top.ordered && (!ordered || delimiter === top.delimiter);
        if (stack.length === 1 && !sameKind) {
          break;
        }
        if (sameKind) {
          if (ordered) {
            itemNumber = top.nextNumber;
            top.nextNumber += 1;
          }
          if (indent < top.indent) top.indent = indent;
        } else {
          stack[stack.length - 1] = { indent, ordered, delimiter, nextNumber: ordered ? rawNum + 1 : 0 };
          itemNumber = ordered ? rawNum : 0;
        }
      }
    }

    const depth = Math.max(0, stack.length - 1);
    const displayMarker = ordered ? String(itemNumber) + delimiter : '•';
    let text = match[3];
    let checked: boolean | undefined = undefined;
    const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
    if (task) { checked = task[1].toLowerCase() === 'x'; text = task[2]; }
    index += 1;
    while (index < lines.length && !isBlank(lines[index]) && !LIST.test(lines[index]) &&
      /^\s{2,}|^\t/.test(lines[index]) && !FENCE.test(lines[index]) &&
      standaloneImage(lines[index], defs) === undefined) {
      const trimmedLine = lines[index].trim();
      if (!literalMath && (trimmedLine.startsWith('$$') || trimmedLine.startsWith('\\['))) {
        const subLines: string[] = [];
        let probe = index;
        while (probe < lines.length && !isBlank(lines[probe]) && /^\s{2,}|^\t/.test(lines[probe])) {
          subLines.push(lines[probe].replace(/^(?: {1,4}|\t)/, ''));
          probe += 1;
        }
        const subMath = scanDisplayMathBlock(subLines, 0);
        if (subMath) {
          text += '\n' + subMath.raw;
          index += subMath.next;
          continue;
        }
      }
      text += ' ' + trimmedLine;
      index += 1;
    }
    items.push({ depth, ordered, marker, number: itemNumber, displayMarker, checked,
      text: plainInline(text), spans: inlineSpans(text, defs, 0, literalMath) });
    while (index < lines.length && isBlank(lines[index])) {
      const ahead = lines.findIndex((line: string, position: number) => position > index && !isBlank(line));
      if (ahead < 0 || !LIST.test(lines[ahead])) break;
      index = ahead;
    }
  }
  return { items, next: index };
}

export function markdownDocument(source: string, literalMath: boolean = false): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = stripLeadingBom(source).replace(/\r\n?/g, '\n').split('\n');
  const defs = collectReferenceDefinitions(lines);
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (isBlank(line)) { index += 1; continue; }
    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const fenceLen = fence[1].length;
      const language = fence[2].trim().split(/\s+/)[0] || '';
      const body: string[] = [];
      const fenceStart = index;
      let closed = false;
      index += 1;
      const closePattern = new RegExp('^ {0,3}' + marker + '{' + String(fenceLen) + ',}\\s*$');
      while (index < lines.length) {
        if (closePattern.test(lines[index])) {
          closed = true;
          index += 1;
          break;
        }
        body.push(lines[index]);
        index += 1;
      }
      const joinedBody = body.join('\n');
      if (closed && !literalMath && language.toLowerCase() === 'math' && joinedBody.trim().length > 0) {
        const math = block('math');
        math.text = joinedBody.trim();
        math.raw = lines.slice(fenceStart, index).join('\n');
        blocks.push(math);
        continue;
      }
      const code = block('code');
      code.text = joinedBody;
      code.language = language;
      blocks.push(code);
      continue;
    }
    if (DETAILS.test(line)) {
      const fold = collectDetails(lines, index);
      const details = block('details');
      const summaryMatch = SUMMARY.exec(line);
      details.summary = summaryMatch ? plainInline(summaryMatch[1]) : 'Details';
      details.body = fold.body;
      details.open = fold.open;
      blocks.push(details);
      index = fold.next;
      continue;
    }
    if (!literalMath && (/^ {0,3}\$\$/.test(line) || /^ {0,3}\\\[/.test(line))) {
      const mathBlock = scanDisplayMathBlock(lines, index);
      if (mathBlock) {
        const math = block('math');
        math.text = mathBlock.tex;
        math.raw = mathBlock.raw;
        blocks.push(math);
        index = mathBlock.next;
        continue;
      }
    }
    const heading = HEADING.exec(line);
    if (heading) {
      const rawHeading = (heading[2] || '').replace(/\s+#+\s*$/, '');
      const text = plainInline(rawHeading);
      const title = block('heading');
      title.level = heading[1].length;
      title.text = text;
      title.spans = inlineSpans(rawHeading, defs, 0, literalMath);
      blocks.push(title);
      index += 1;
      continue;
    }
    if (index + 1 < lines.length && line.trim() && /^ {0,3}(=+|-+)\s*$/.test(lines[index + 1]) &&
      !isMathOperatorSetextLine(lines, index, literalMath)) {
      const rawHeading = line.trim();
      const text = plainInline(rawHeading);
      const title = block('heading');
      title.level = lines[index + 1].trim().startsWith('=') ? 1 : 2;
      title.text = text;
      title.spans = inlineSpans(rawHeading, defs, 0, literalMath);
      blocks.push(title);
      index += 2;
      continue;
    }
    if (HR.test(line)) { blocks.push(block('hr')); index += 1; continue; }
    if (REFERENCE_DEF.test(line)) { index += 1; continue; }
    if (/^ {0,3}>/.test(line)) {
      const body: string[] = [];
      while (index < lines.length && (/^ {0,3}>/.test(lines[index]) || (body.length > 0 && !isBlank(lines[index])))) {
        body.push(lines[index].replace(/^ {0,3}>\s?/, ''));
        index += 1;
      }
      const quote = block('quote');
      const wholeQuoteMath = !literalMath ? scanDisplayMathBlock(body, 0) : undefined;
      if (wholeQuoteMath && wholeQuoteMath.next === body.length) {
        quote.text = wholeQuoteMath.tex;
        quote.spans = [{ kind: 'math', text: wholeQuoteMath.tex, display: true, raw: wholeQuoteMath.raw }];
      } else {
        const joined = body.join('\n');
        quote.text = plainInline(joined);
        quote.spans = inlineSpans(joined, defs, 0, literalMath);
      }
      blocks.push(quote);
      continue;
    }
    if (LIST.test(line)) {
      const parsed = parseItems(lines, index, defs, literalMath);
      const ordered = parsed.items.length > 0 && parsed.items[0].ordered;
      const startValue = ordered ? parsed.items[0].number : 1;
      const list = block('list');
      list.ordered = ordered;
      list.start = Number.isFinite(startValue) ? startValue : 1;
      list.items = parsed.items;
      list.text = parsed.items.map((item: MarkdownListItem) => item.displayMarker + ' ' + item.text).join('\n');
      blocks.push(list);
      index = parsed.next;
      continue;
    }
    if (isTableHeader(line, lines[index + 1])) {
      const header = splitTableRow(line);
      const align = splitTableRow(lines[index + 1]).map(tableAlign);
      index += 2;
      const rows: string[][] = [];
      while (
        index < lines.length &&
        lines[index].includes('|') &&
        !isBlank(lines[index]) &&
        !FENCE.test(lines[index]) &&
        !HEADING.test(lines[index]) &&
        !HR.test(lines[index]) &&
        !/^ {0,3}>/.test(lines[index]) &&
        !LIST.test(lines[index])
      ) {
        const parsedRow = splitTableRow(lines[index]);
        while (parsedRow.length < header.length) parsedRow.push('');
        if (parsedRow.length > header.length) parsedRow.length = header.length;
        rows.push(parsedRow);
        index += 1;
      }
      const table = block('table');
      table.header = header;
      table.align = align;
      table.rows = rows;
      blocks.push(table);
      continue;
    }
    if (/^\s*<video\b/i.test(line)) {
      const singleVideo = standaloneHtmlMedia(line);
      if (singleVideo) {
        const videoBlock = block('image');
        videoBlock.alt = singleVideo.alt;
        videoBlock.url = singleVideo.url;
        blocks.push(videoBlock);
        index += 1;
        continue;
      }
      const chunks: string[] = [line];
      let probe = index + 1;
      let closed = false;
      while (probe < lines.length && probe - index < 32) {
        chunks.push(lines[probe]);
        if (/<\/video\s*>/i.test(lines[probe])) {
          closed = true;
          probe += 1;
          break;
        }
        probe += 1;
      }
      if (closed) {
        const multiVideo = standaloneHtmlMedia(chunks.join('\n'));
        if (multiVideo) {
          const videoBlock = block('image');
          videoBlock.alt = multiVideo.alt;
          videoBlock.url = multiVideo.url;
          blocks.push(videoBlock);
          index = probe;
          continue;
        }
      }
    }
    const image = standaloneImage(line, defs);
    if (image) {
      const imageBlock = block('image');
      imageBlock.alt = image.alt;
      imageBlock.url = image.url;
      blocks.push(imageBlock);
      index += 1;
      continue;
    }
    const paragraphLines: string[] = [line];
    index += 1;
    while (index < lines.length && !isBlank(lines[index]) &&
      !isBlockStart(lines[index], lines[index + 1], defs, lines, index, literalMath)) {
      paragraphLines.push(lines[index]);
      index += 1;
    }
    const textValue = paragraphLines.map((value: string) => value.trim()).join('\n');
    const paragraph = block('paragraph');
    paragraph.text = plainInline(textValue);
    paragraph.spans = inlineSpans(textValue, defs, 0, literalMath);
    blocks.push(paragraph);
  }
  return blocks;
}

const MATH_COMMANDS: Record<string, string> = {
  '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\epsilon': 'ε', '\\theta': 'θ',
  '\\lambda': 'λ', '\\mu': 'μ', '\\pi': 'π', '\\sigma': 'σ', '\\phi': 'φ', '\\omega': 'ω',
  '\\Gamma': 'Γ', '\\Delta': 'Δ', '\\Theta': 'Θ', '\\Lambda': 'Λ', '\\Pi': 'Π', '\\Sigma': 'Σ',
  '\\Phi': 'Φ', '\\Omega': 'Ω', '\\times': '×', '\\cdot': '·', '\\pm': '±', '\\mp': '∓',
  '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥', '\\neq': '≠', '\\ne': '≠',
  '\\approx': '≈', '\\infty': '∞', '\\sum': '∑', '\\prod': '∏', '\\int': '∫', '\\partial': '∂',
  '\\nabla': '∇', '\\in': '∈', '\\notin': '∉', '\\subset': '⊂', '\\cup': '∪', '\\cap': '∩',
  '\\to': '→', '\\rightarrow': '→', '\\leftarrow': '←', '\\Rightarrow': '⇒', '\\Leftrightarrow': '⇔',
  '\\ldots': '…', '\\dots': '…', '\\quad': ' ', '\\qquad': '  ', '\\,': ' ',
  '\\circ': '°', '\\degree': '°', '\\log': 'log', '\\ln': 'ln', '\\sin': 'sin', '\\cos': 'cos',
  '\\tan': 'tan', '\\lim': 'lim', '\\max': 'max', '\\min': 'min', '\\exp': 'exp',
  '\\mathbb{R}': 'ℝ', '\\mathbb{N}': 'ℕ', '\\mathbb{Z}': 'ℤ', '\\mathbb{Q}': 'ℚ', '\\mathbb{C}': 'ℂ'
};

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  'n': 'ⁿ', 'i': 'ⁱ', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾'
};

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  'i': 'ᵢ', 'j': 'ⱼ', 'n': 'ₙ', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎'
};

function script(value: string, table: Record<string, string>): string | undefined {
  let result = '';
  for (const char of value) {
    const mapped = table[char];
    if (mapped === undefined) return undefined;
    result += mapped;
  }
  return result;
}

function balanced(value: string, start: number): { body: string; end: number } | undefined {
  if (value[start] !== '{') return undefined;
  let depth = 1;
  for (let index = start + 1; index < value.length; index += 1) {
    if (value[index] === '{') depth += 1;
    else if (value[index] === '}') {
      depth -= 1;
      if (depth === 0) return { body: value.slice(start + 1, index), end: index + 1 };
    }
  }
  return undefined;
}

/** Reader-sized math: commands become Unicode, not a fake TeX layout engine. */
export function mathText(latex: string): string {
  let value = latex.trim();
  value = value.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
  value = value.replace(/\\sqrt(?:\[([^\]]*)\])?\{([^{}]*)\}/g,
    (match: string, index: string | undefined, body: string): string => {
      if (!index) return '√(' + body + ')';
      const power = script(index, SUPERSCRIPTS);
      return power === undefined ? '(' + index + ')√(' + body + ')' : power + '√(' + body + ')';
    });
  value = value.replace(/\^\\circ/g, '°');
  value = value.replace(/\\text\{([^{}]*)\}/g, '$1');
  value = value.replace(/\\mathrm\{([^{}]*)\}/g, '$1');
  value = value.replace(/\\mathbf\{([^{}]*)\}/g, '$1');
  for (const command of Object.keys(MATH_COMMANDS)) {
    const escaped = command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isWordCmd = /^\\[a-zA-Z]+$/.test(command);
    const pattern = new RegExp(isWordCmd ? escaped + '(?![A-Za-z])' : escaped, 'g');
    value = value.replace(pattern, MATH_COMMANDS[command]);
  }
  value = value.replace(/\^\{([^{}]*)\}|\^([A-Za-z0-9+\-=()])/g,
    (match: string, group: string | undefined, single: string | undefined): string => {
      const body = script(group === undefined ? (single || '') : group, SUPERSCRIPTS);
      return body === undefined ? match : body;
    });
  value = value.replace(/_\{([^{}]*)\}|_([A-Za-z0-9+\-=()])/g,
    (match: string, group: string | undefined, single: string | undefined): string => {
      const body = script(group === undefined ? (single || '') : group, SUBSCRIPTS);
      return body === undefined ? match : body;
    });
  value = value.replace(/[{}]/g, '');
  value = value.replace(/\\left|\\right/g, '');
  value = value.replace(/\\[a-zA-Z]+/g, '');
  return value.replace(/\s+/g, ' ').trim();
}

/** Workspace-relative path guard used by file links and image sources. */
export function workspacePath(value: string): string {
  const path = value.trim().replace(/\\/g, '/');
  if (!path || path.length > 2048 || path.startsWith('/') || /^[a-z]+:/i.test(path) ||
    path.split('/').some((part: string) => part === '..' || part === '.')) {
    throw new Error('工作区路径无效');
  }
  return path;
}

export function imageSource(value: string): string {
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : '';
}

export interface MarkdownMediaSource {
  access: string; // 'direct' | 'environment' | 'blocked'
  kind: string; // 'image' | 'video'
  uri: string;
  path: string;
  relative: boolean;
  displayPath: string;
}

export interface ResolvedMarkdownMedia {
  url: string;
  kind: string; // 'image' | 'video'
  displayPath: string;
  expiresAt: number;
  width: number;
  height: number;
}

export interface MediaFileAssetResource {
  _tag: string;
  threadId: string;
  path: string;
  disposition?: string;
  hostOnly?: boolean;
}

export interface DraftWorkspaceAssetResource {
  _tag: string;
  cwd: string;
  path: string;
}

export interface ToolOutputImageAssetResource {
  _tag: string;
  threadId: string;
  itemId: string;
  index: number;
}

export interface ParsedToolOutputImageSource {
  itemId: string;
  index: number;
}

export const ASSET_PATH_MAX_LENGTH = 4096;
const DIRECT_MEDIA_PATTERN = /^(?:https?:\/\/|data:(?:image|video)\/)/i;
const URI_SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const VIDEO_EXT_PATTERN = /\.(?:mp4|webm|mov|m4v|ogv|mkv|avi|3gp)$/i;
const AUDIO_EXT_PATTERN = /\.(?:mp3|wav|ogg|oga|flac|aac|m4a|opus|aiff|weba)$/i;
const IMAGE_PREVIEW_EXT_PATTERN = /\.(?:avif|bmp|gif|ico|heic|heif|jpeg|jpg|png|svg|tif|tiff|webp)$/i;
const TOOL_OUTPUT_IMAGE_PREFIX = 't3-tool-image://';

export function isWorkspaceImagePreviewPath(path: string): boolean {
  const trimmed = (path || '').trim();
  if (!trimmed || trimmed.length > ASSET_PATH_MAX_LENGTH || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return false;
  }
  return IMAGE_PREVIEW_EXT_PATTERN.test(trimmed);
}

/** Validates a literal image path reported by a tool (matches upstream `viewedImagePreviewPath`). */
export function viewedImagePreviewPath(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > ASSET_PATH_MAX_LENGTH || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return '';
  }
  if (/^(?:https?:|data:|javascript:|mailto:|tel:|\/\/)/i.test(trimmed)) {
    return '';
  }
  if (/^file:/i.test(trimmed)) {
    const parsed = parseLocalFileUrl(trimmed);
    return parsed && isWorkspaceImagePreviewPath(parsed) ? parsed : '';
  }
  return isWorkspaceImagePreviewPath(trimmed) ? trimmed : '';
}

export function toolOutputImageSource(itemId: string, index: number): string {
  return TOOL_OUTPUT_IMAGE_PREFIX + encodeURIComponent(itemId) + '/' + String(index);
}

export function parseToolOutputImageSource(source: string): ParsedToolOutputImageSource | undefined {
  if (!source || !source.startsWith(TOOL_OUTPUT_IMAGE_PREFIX)) return undefined;
  const rest = source.slice(TOOL_OUTPUT_IMAGE_PREFIX.length);
  const slash = rest.lastIndexOf('/');
  if (slash <= 0 || slash >= rest.length - 1) return undefined;
  const rawItemId = rest.slice(0, slash);
  const rawIndex = rest.slice(slash + 1);
  if (!/^\d+$/.test(rawIndex)) return undefined;
  const index = Number.parseInt(rawIndex, 10);
  if (!Number.isSafeInteger(index) || index < 0 || index >= 64) return undefined;
  const itemId = safeDecodeUriPart(rawItemId).trim();
  if (!itemId || /[\x00-\x1f\x7f]/.test(itemId)) return undefined;
  return { itemId, index };
}

export function toolOutputImageAssetResource(
  threadId: string,
  itemId: string,
  index: number
): ToolOutputImageAssetResource {
  const cleanThreadId = threadId.trim();
  const cleanItemId = itemId.trim();
  if (!cleanThreadId || !cleanItemId || !Number.isSafeInteger(index) || index < 0) {
    throw new Error('工具输出图片参数无效');
  }
  return {
    _tag: 'tool-output-image',
    threadId: cleanThreadId,
    itemId: cleanItemId,
    index
  };
}

/** Normalizes a host image path for case/slash-tolerant deduplication against Markdown embeds. */
export function normalizeMediaPathForCompare(path: string): string {
  const trimmed = (path || '').trim();
  if (!trimmed) return '';
  const local = /^file:/i.test(trimmed) ? parseLocalFileUrl(trimmed) : trimmed;
  if (!local) return '';
  const slashed = stripLeadingWindowsDriveSlash(local).replace(/\\/g, '/').replace(/\/+/g, '/');
  return /^[A-Za-z]:\//.test(slashed) ? slashed.toLowerCase() : slashed;
}

/** Extracts normalized host/workspace image paths embedded in a Markdown message. */
export function markdownEmbeddedImagePaths(markdown: string, workspaceRoot: string = ''): string[] {
  if (!markdown || (!markdown.includes('![') && !/<img\b/i.test(markdown))) return [];
  const seen = new Set<string>();
  const paths: string[] = [];
  const recordSource = (rawUrl: string): void => {
    if (!rawUrl) return;
    const classified = classifyMarkdownMediaSource(rawUrl, workspaceRoot || '/');
    if (classified.access !== 'environment' || classified.kind !== 'image' || !classified.path) return;
    const normalized = normalizeMediaPathForCompare(classified.path);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      paths.push(normalized);
    }
  };
  const visitSpans = (spans: InlineSpan[]): void => {
    for (const span of spans) {
      if (span.kind === 'image' && span.href) recordSource(span.href);
    }
  };
  const visitDoc = (source: string): void => {
    for (const entry of markdownDocument(source)) {
      if (entry.kind === 'image') {
        recordSource(entry.url);
      } else if (entry.kind === 'paragraph' || entry.kind === 'heading' || entry.kind === 'quote') {
        visitSpans(entry.spans);
      } else if (entry.kind === 'list') {
        for (const item of entry.items) visitSpans(item.spans);
      } else if (entry.kind === 'table') {
        for (const cell of entry.header) visitSpans(inlineSpans(cell));
        for (const row of entry.rows) {
          for (const cell of row) visitSpans(inlineSpans(cell));
        }
      } else if (entry.kind === 'details' && entry.body) {
        visitDoc(entry.body);
      }
    }
  };
  visitDoc(markdown);
  return paths;
}

function safeDecodeUriPart(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isWindowsDrivePath(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

function stripLeadingWindowsDriveSlash(value: string): string {
  return /^\/[A-Za-z]:[\\/]/.test(value) ? value.slice(1) : value;
}

function stripQueryAndHash(value: string): string {
  const hash = value.indexOf('#');
  const withoutHash = hash >= 0 ? value.slice(0, hash) : value;
  const query = withoutHash.indexOf('?');
  return query >= 0 ? withoutHash.slice(0, query) : withoutHash;
}

function parseLocalFileUrl(source: string): string {
  const driveTwoSlash = /^file:\/\/([A-Za-z]:[\\/][^?#]*)/i.exec(source);
  if (driveTwoSlash) {
    return safeDecodeUriPart(driveTwoSlash[1]);
  }
  const match = /^file:\/\/([^/?#]*)(\/[^?#]*)/i.exec(source);
  if (!match) return '';
  const authority = match[1].toLowerCase();
  if (authority && authority !== 'localhost') return '';
  return stripLeadingWindowsDriveSlash(safeDecodeUriPart(match[2]));
}

function joinWorkspaceMediaPath(workspaceRoot: string, relativePath: string): string {
  const windows = isWindowsDrivePath(workspaceRoot);
  const sep = windows ? '\\' : '/';
  const root = workspaceRoot.replace(/[\\/]+$/, '');
  const clean = relativePath.replace(/[\\/]/g, sep).replace(/^[\\/]+/, '');
  return root + sep + clean;
}

function blockedMedia(): MarkdownMediaSource {
  return { access: 'blocked', kind: 'image', uri: '', path: '', relative: false, displayPath: '' };
}

function classifyFileMediaKind(path: string): string {
  if (AUDIO_EXT_PATTERN.test(path)) return 'audio';
  return VIDEO_EXT_PATTERN.test(path) ? 'video' : 'image';
}

function classifyMediaKind(pathOrUrl: string): string {
  if (/^data:video\//i.test(pathOrUrl)) return 'video';
  if (/^data:image\//i.test(pathOrUrl)) return 'image';
  const clean = safeDecodeUriPart(stripQueryAndHash(pathOrUrl));
  return classifyFileMediaKind(clean);
}

export function viewedImageMarkdownSource(path: string): string {
  if (/^file:/i.test(path)) return path;
  return path.replace(/[%#?]/g, (ch: string) => encodeURIComponent(ch));
}

export function resolveLiteralMediaSource(path: string, workspaceRoot: string = ''): MarkdownMediaSource {
  return classifyMarkdownMediaSource(viewedImageMarkdownSource(path), workspaceRoot);
}

/**
 * Classifies a Markdown image/media destination following upstream
 * `classifyMarkdownImageSource` + `resolveMediaSource`.
 */
export function classifyMarkdownMediaSource(value: string, workspaceRoot: string = ''): MarkdownMediaSource {
  const trimmed = (value || '').trim();
  const source = trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1).trim() : trimmed;
  if (!source || source.startsWith('#') || source.startsWith('?') || /[\x00-\x1f]/.test(source)) {
    return blockedMedia();
  }
  if (DIRECT_MEDIA_PATTERN.test(source)) {
    const kind = classifyMediaKind(source);
    if (kind === 'audio') return blockedMedia();
    return { access: 'direct', kind, uri: source, path: '', relative: false, displayPath: source };
  }
  if (source.startsWith('//') || source.startsWith('\\\\')) {
    return blockedMedia();
  }
  if (/^file:/i.test(source)) {
    const filePath = parseLocalFileUrl(source);
    if (!filePath || filePath.length > ASSET_PATH_MAX_LENGTH || /[\x00-\x1f]/.test(filePath)) return blockedMedia();
    const kind = classifyFileMediaKind(filePath);
    if (kind === 'audio') return blockedMedia();
    return { access: 'environment', kind, uri: '', path: filePath, relative: false, displayPath: filePath };
  }
  const hostPath = stripLeadingWindowsDriveSlash(safeDecodeUriPart(stripQueryAndHash(source)));
  if (!hostPath || hostPath.length > ASSET_PATH_MAX_LENGTH || /[\x00-\x1f]/.test(hostPath)) return blockedMedia();
  if (hostPath.startsWith('/') || isWindowsDrivePath(hostPath)) {
    if (hostPath.startsWith('//') || hostPath.startsWith('\\\\')) return blockedMedia();
    const kind = classifyFileMediaKind(hostPath);
    if (kind === 'audio') return blockedMedia();
    return { access: 'environment', kind, uri: '', path: hostPath, relative: false, displayPath: hostPath };
  }
  if (URI_SCHEME_PATTERN.test(hostPath) || hostPath.startsWith('~/') || hostPath.startsWith('~\\')) {
    return blockedMedia();
  }
  const normalized = hostPath.replace(/\\/g, '/');
  const parts: string[] = [];
  for (const segment of normalized.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (!parts.length) return blockedMedia();
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  if (!parts.length) {
    return blockedMedia();
  }
  const relativeJoined = parts.join('/');
  const kind = classifyFileMediaKind(relativeJoined);
  if (kind === 'audio') return blockedMedia();
  const root = workspaceRoot.trim();
  if (!root) return blockedMedia();
  const joined = joinWorkspaceMediaPath(root, relativeJoined);
  if (joined.length > ASSET_PATH_MAX_LENGTH) return blockedMedia();
  return {
    access: 'environment',
    kind,
    uri: '',
    path: joined,
    relative: true,
    displayPath: relativeJoined
  };
}

/** Resolves a Markdown relative image link against the directory of the currently viewed `.md` file. */
export function resolveRelativeMarkdownPath(markdownFilePath: string, href: string): string {
  const trimmed = (href || '').trim();
  const raw = trimmed.startsWith('<') && trimmed.endsWith('>') ? trimmed.slice(1, -1).trim() : trimmed;
  if (!raw || raw.startsWith('/') || raw.startsWith('#') || raw.startsWith('?') ||
    raw.startsWith('~/') || raw.startsWith('~\\') ||
    DIRECT_MEDIA_PATTERN.test(raw) || URI_SCHEME_PATTERN.test(raw) || isWindowsDrivePath(raw)) {
    return href;
  }
  const docParts = markdownFilePath.replace(/\\/g, '/').split('/')
    .filter((part: string) => part.length > 0)
    .map((part: string) => part.replace(/[%#?]/g, (ch: string) => encodeURIComponent(ch)));
  docParts.pop();
  const clean = stripQueryAndHash(raw).replace(/\\/g, '/');
  const stack: string[] = docParts.slice();
  for (const part of clean.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (!stack.length) return href;
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.length ? stack.join('/') : href;
}

function isLinkUrlScheme(value: string): boolean {
  if (isWindowsDrivePath(value)) return false;
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):(.*)$/.exec(value);
  if (!match) return false;
  const scheme = match[1].toLowerCase();
  const rest = match[2] || '';
  if (rest.startsWith('//') || scheme === 'mailto' || scheme === 'tel') return true;
  return !/^\d+(?::\d+|-\d+)?$/.test(rest);
}

/**
 * Resolves a relative Markdown link against the directory of `markdownFilePath`
 * while preserving `:line(:col|-endLine)`, `?query`, `#fragment`, and trailing `/` directory hints.
 */
export function resolveRelativeMarkdownLink(markdownFilePath: string, href: string): string {
  const input = href || '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  const isAngle = trimmed.startsWith('<') && trimmed.endsWith('>');
  const raw = isAngle ? trimmed.slice(1, -1) : input;
  if (!raw.trim()) return '';
  if (raw.startsWith('#') || raw.startsWith('?') ||
    raw.startsWith('~/') || raw.startsWith('~\\') ||
    raw.startsWith('/') || raw.startsWith('\\') || isWindowsDrivePath(raw)) {
    return isAngle ? trimmed : raw;
  }
  const hashIndex = raw.indexOf('#');
  const fragment = hashIndex >= 0 ? raw.slice(hashIndex) : '';
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw;
  const queryIndex = beforeHash.indexOf('?');
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex) : '';
  const beforeQuery = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;
  if (!beforeQuery || isLinkUrlScheme(beforeQuery)) {
    return isAngle ? trimmed : raw;
  }
  let pathPart = beforeQuery;
  let positionSuffix = '';
  const posMatch = /^(.*?)(:\d+(?::\d+|-\d+)?)$/.exec(beforeQuery);
  if (posMatch && posMatch[1]) {
    pathPart = posMatch[1];
    positionSuffix = posMatch[2];
  }
  const hasTrailingSlash = /[\\/]$/.test(pathPart);
  const normalizedDoc = (markdownFilePath || '').replace(/\\/g, '/');
  const docIsPosixAbsolute = normalizedDoc.startsWith('/');
  const docParts = normalizedDoc.split('/')
    .filter((part: string) => part.length > 0)
    .map((part: string) => part.replace(/[%#?]/g, (ch: string) => encodeURIComponent(ch)));
  docParts.pop();
  const stack: string[] = docParts.slice();
  for (const part of pathPart.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else if (!docIsPosixAbsolute) {
        stack.push('..');
      }
    } else {
      stack.push(part);
    }
  }
  let resolvedPath = stack.join('/');
  if (docIsPosixAbsolute) {
    resolvedPath = '/' + resolvedPath;
  } else if (!resolvedPath) {
    resolvedPath = hasTrailingSlash ? './' : '.';
  }
  if (hasTrailingSlash && resolvedPath.length > 0 && !resolvedPath.endsWith('/')) {
    resolvedPath += '/';
  }
  const resolved = resolvedPath + positionSuffix + query + fragment;
  return isAngle ? '<' + resolved + '>' : resolved;
}

/** Builds an upstream `assets.createUrl` resource payload for a classified Markdown media source. */
export function markdownMediaAssetResource(threadId: string, cwd: string, source: MarkdownMediaSource,
  download: boolean = false): Object {
  if (source.access !== 'environment' || !source.path.trim() || source.path.length > ASSET_PATH_MAX_LENGTH ||
    /[\x00-\x1f]/.test(source.path)) {
    throw new Error('媒体路径无效');
  }
  if (threadId.trim()) {
    const resource: MediaFileAssetResource = {
      _tag: 'media-file',
      threadId: threadId.trim(),
      path: source.path
    };
    if (download) resource.disposition = 'attachment';
    if (source.relative) resource.hostOnly = true;
    return resource;
  }
  if (cwd.trim()) {
    const resource: DraftWorkspaceAssetResource = {
      _tag: 'draft-workspace-file',
      cwd: cwd.trim(),
      path: source.path
    };
    return resource;
  }
  throw new Error('缺少会话或工作目录');
}

export const ASSET_RELATIVE_URL_MAX_LENGTH = 16384;
const ASSET_RELATIVE_URL_PATTERN = /^\/api\/assets\/(?!\.{1,2}\/)[\w.-]+\/(?!(?:\.|%2[eE]){1,2}$)[^/\\?#\s]+$/u;
const ASSET_URL_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const ASSET_BASE_PATTERN = /^https?:\/\/[^/\s?#\\@]+(?:\/[^\s?#\\]*)?$/;

export function isValidAssetRelativeUrl(relativeUrl: string): boolean {
  if (typeof relativeUrl !== 'string' || ASSET_URL_CONTROL_CHARS.test(relativeUrl)) {
    return false;
  }
  const trimmed = relativeUrl.trim();
  if (!trimmed || trimmed.length > ASSET_RELATIVE_URL_MAX_LENGTH) {
    return false;
  }
  return ASSET_RELATIVE_URL_PATTERN.test(trimmed);
}

export function validateAssetRelativeUrl(relativeUrl: string): string {
  if (!isValidAssetRelativeUrl(relativeUrl)) {
    throw new Error('资源链接无效');
  }
  return relativeUrl.trim();
}

/** Safely combines an active server base URL and an `assets.createUrl` `relativeUrl`. */
export function safeAssetUrl(base: string, relativeUrl: string): string {
  if (typeof base !== 'string' || ASSET_URL_CONTROL_CHARS.test(base)) {
    throw new Error('资源链接无效');
  }
  const root = base.trim().replace(/\/+$/, '');
  if (!root || !ASSET_BASE_PATTERN.test(root)) {
    throw new Error('资源链接无效');
  }
  const relative = validateAssetRelativeUrl(relativeUrl);
  return root + relative;
}

// Converts a server-issued asset expiry timestamp into the local clock domain via serverOffsetMs.
export function resolveAssetCacheExpiresAt(
  raw: Object | undefined,
  now: number = Date.now(),
  expiredMessage: string = '资源链接已过期',
  serverOffsetMs: number = 0
): number {
  void now;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    throw new Error(expiredMessage);
  }
  const offset = Number.isFinite(serverOffsetMs) ? serverOffsetMs : 0;
  return raw - offset;
}

export const CODE_BLOCK_COLLAPSE_LINES = 20;
export const CODE_BLOCK_COLLAPSED_MAX_HEIGHT_VP = 360;
export const TABLE_DEFAULT_COLUMN_WIDTH_VP = 136;
export const TABLE_MATH_MAX_COLUMN_WIDTH_VP = 680;
export const TABLE_MATH_CELL_PADDING_VP = 24;

export function shouldCollapseCodeBlock(lineCount: number): boolean {
  return lineCount > CODE_BLOCK_COLLAPSE_LINES;
}

export function computeTableMathColumnWidth(currentWidthVp: number, formulaWidthVp: number): number {
  if (!Number.isFinite(formulaWidthVp) || formulaWidthVp <= 0) return currentWidthVp;
  const needed = Math.min(TABLE_MATH_MAX_COLUMN_WIDTH_VP, Math.ceil(formulaWidthVp) + TABLE_MATH_CELL_PADDING_VP);
  return needed > currentWidthVp ? needed : currentWidthVp;
}

export interface CodeToken {
  kind: string;
  text: string;
}

const KEYWORDS: Record<string, string> = {
  ts: 'const let var function return if else for while do switch case break continue class extends implements interface type enum import export from default new this super async await try catch finally throw typeof instanceof in of as public private protected static readonly void null undefined true false',
  js: 'const let var function return if else for while do switch case break continue class extends new this super async await try catch finally throw typeof instanceof in of as void null undefined true false',
  py: 'def return if elif else for while break continue class import from as try except finally raise with lambda pass yield async await in is not and or None True False',
  go: 'func var const type struct interface return if else for range switch case break continue go defer map chan package import select nil true false',
  rs: 'fn let mut const struct enum impl trait return if else for while loop match break continue use mod pub crate self super unsafe async await move ref where dyn true false',
  java: 'class interface enum extends implements public private protected static final void return if else for while switch case break continue new this super try catch finally throw import package null true false',
  kt: 'fun val var class interface object companion data enum return if else for while when break continue new this super try catch finally throw import package null true false',
  swift: 'func let var class struct enum protocol extension return if else for while switch case break continue import guard defer throw try catch nil true false',
  c: 'int char float double void long short unsigned signed struct enum union typedef const static extern return if else for while switch case break continue sizeof NULL true false',
  sql: 'select from where insert into update delete create table drop alter join left right inner outer on group by order having limit offset union distinct as and or not null is in values set primary key foreign references',
  sh: 'if then else elif fi for while do done case esac function return export local in'
};

function languageFamily(language: string): string {
  const value = language.toLowerCase();
  if (['ts', 'tsx', 'typescript', 'ets'].includes(value)) return 'ts';
  if (['js', 'jsx', 'javascript', 'mjs'].includes(value)) return 'js';
  if (['py', 'python'].includes(value)) return 'py';
  if (value === 'go') return 'go';
  if (['rs', 'rust'].includes(value)) return 'rs';
  if (['java', 'kt', 'kotlin', 'swift'].includes(value)) return value === 'swift' ? 'swift' : 'java';
  if (['c', 'h', 'cpp', 'hpp', 'cc', 'cxx'].includes(value)) return 'c';
  if (['sql'].includes(value)) return 'sql';
  if (['sh', 'bash', 'zsh', 'shell'].includes(value)) return 'sh';
  return '';
}

function hashComment(family: string): boolean { return family === 'py' || family === 'sh'; }

/** Lightweight tokenizer: enough for readable colours without a new dependency. */
export function codeTokens(code: string, language: string): CodeToken[][] {
  const family = languageFamily(language);
  const keywords = new Set((KEYWORDS[family] || '').split(' ').filter((word: string) => !!word));
  const lines: CodeToken[][] = [];
  for (const line of code.split('\n')) {
    const tokens: CodeToken[] = [];
    let plain = '';
    const flush = (): void => { if (plain) { tokens.push({ kind: 'plain', text: plain }); plain = ''; } };
    let index = 0;
    while (index < line.length) {
      const char = line[index];
      if ((family && (line.startsWith('//', index) || (hashComment(family) && char === '#')) ||
        (family === 'sql' && line.startsWith('--', index)))) {
        flush(); tokens.push({ kind: 'comment', text: line.slice(index) }); index = line.length; continue;
      }
      if (family && line.startsWith('/*', index)) {
        const close = line.indexOf('*/', index + 2);
        flush();
        tokens.push({ kind: 'comment', text: line.slice(index, close < 0 ? line.length : close + 2) });
        index = close < 0 ? line.length : close + 2; continue;
      }
      if (char === '"' || char === '\'' || char === '`') {
        let end = index + 1;
        while (end < line.length && line[end] !== char) {
          if (line[end] === '\\') end += 1;
          end += 1;
        }
        flush(); tokens.push({ kind: 'string', text: line.slice(index, Math.min(end + 1, line.length)) });
        index = end + 1; continue;
      }
      if (/[0-9]/.test(char) && (index === 0 || !/[A-Za-z_$]/.test(line[index - 1]))) {
        let end = index + 1;
        while (end < line.length && /[0-9a-fA-FxX._]/.test(line[end])) end += 1;
        flush(); tokens.push({ kind: 'number', text: line.slice(index, end) }); index = end; continue;
      }
      if (/[A-Za-z_$]/.test(char)) {
        let end = index + 1;
        while (end < line.length && /[A-Za-z0-9_$]/.test(line[end])) end += 1;
        const word = line.slice(index, end);
        if (keywords.has(word)) { flush(); tokens.push({ kind: 'keyword', text: word }); }
        else plain += word;
        index = end; continue;
      }
      plain += char;
      index += 1;
    }
    flush();
    lines.push(tokens.length ? tokens : [{ kind: 'plain', text: '' }]);
  }
  return lines;
}

/** Joins syntax-highlighted code lines into a single flat token list separated by newlines for multi-line selection. */
export function flattenCodeBlockTokens(lines: CodeToken[][]): CodeToken[] {
  const flat: CodeToken[] = [];
  const pushToken = (kind: string, value: string): void => {
    if (!value) return;
    if (flat.length > 0 && flat[flat.length - 1].kind === kind) {
      flat[flat.length - 1].text += value;
      return;
    }
    flat.push({ kind, text: value });
  };
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) {
      pushToken('plain', '\n');
    }
    const line = lines[i];
    for (let j = 0; j < line.length; j += 1) {
      pushToken(line[j].kind, line[j].text);
    }
  }
  return flat;
}
