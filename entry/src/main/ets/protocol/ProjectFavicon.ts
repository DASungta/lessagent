/**
 * Pure protocol & helper logic for project favicons and dynamic Lucide SVGs.
 * Zero HarmonyOS Kit imports so Node tests can import and verify directly.
 *
 * Upstream alignment:
 * - packages/contracts/src/assets.ts (project-favicon AssetResource)
 * - packages/shared/src/projectFavicon.ts
 * - packages/shared/src/projectFaviconColorScheme.ts
 */

export const PROJECT_FAVICON_FALLBACK_MARKER: string = 'project-favicon-missing';
export const PROJECT_FAVICON_MAX_PATH_LENGTH: number = 1024;
export const PROJECT_FAVICON_MAX_SOURCE_BYTES: number = 4 * 1024 * 1024;
export const PROJECT_FAVICON_CACHE_MAX_ENTRIES: number = 128;
export const PROJECT_FAVICON_CACHE_MAX_BYTES: number = 8 * 1024 * 1024;

export type FaviconColorScheme = 'light' | 'dark';

const FAVICON_PATH_RE: RegExp = /\.(?:avif|gif|icns|ico|jpe?g|png|svg|webp)$/i;
const CONTROL_CHARS_RE: RegExp = /[\u0000-\u001f\u007f]/;

const STYLE_ELEMENT_RE: RegExp = /<!--[\s\S]*?-->|(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi;
const CSS_COMMENT_RE: RegExp = /\/\*[\s\S]*?\*\//g;
const COLOR_SCHEME_MEDIA_RE: RegExp = /@media\s*\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)\s*\{/gi;
const AT_RULE_BLOCK_RE: RegExp = /@[^{};]*\{/g;
const RULE_RE: RegExp = /([^{}]*)\{([^{}]*)\}/g;
const IMPORTANT_RE: RegExp = /!\s*important$/i;
const PLAIN_COLOR_RE: RegExp = /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgba?|hsla?)\([\d\s.,%/]+\))$/i;
const COMMENT_OR_SVG_TAG_RE: RegExp = /<!--[\s\S]*?-->|<svg\b[^>]*>/gi;
const COLOR_ATTRIBUTE_RE: RegExp = /\s+color\s*=\s*(?:"[^"]*"|'[^']*')/i;
const MEDIA_ATTRIBUTE_RE: RegExp = /\s+media\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const COLOR_SCHEME_CONDITION_RE: RegExp = /^\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)$/i;

export function isProjectFaviconPath(filePath: string): boolean {
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.length > PROJECT_FAVICON_MAX_PATH_LENGTH || CONTROL_CHARS_RE.test(trimmed)) {
    return false;
  }
  return FAVICON_PATH_RE.test(trimmed);
}

/**
 * Safely parses optional `faviconPath` from a project snapshot or cache entry.
 * Preserves leading/trailing spaces if the server reported a literal filename, while rejecting control chars.
 */
export function parseProjectFaviconPath(value: Object | undefined): string {
  if (typeof value !== 'string') return '';
  if (!value.trim() || value.length > PROJECT_FAVICON_MAX_PATH_LENGTH || CONTROL_CHARS_RE.test(value)) {
    return '';
  }
  return value;
}

/**
 * Builds an upstream `assets.createUrl` resource payload for `project-favicon`.
 * Omits `path` if absent or not matching `ProjectFaviconPath` so server schema validation never rejects it.
 */
export function buildProjectFaviconResource(cwd: string, faviconPath?: string): Record<string, Object> {
  const resource: Record<string, Object> = {};
  resource['_tag'] = 'project-favicon';
  resource['cwd'] = cwd;
  if (faviconPath && isProjectFaviconPath(faviconPath)) {
    resource['path'] = faviconPath;
  }
  return resource;
}

export function projectFaviconResourceKey(
  environmentId: string,
  workspaceRoot: string,
  faviconPath?: string | null
): string {
  return JSON.stringify([environmentId, workspaceRoot, faviconPath || null]);
}

function lastPathSegment(url: string): string {
  const qIdx = url.indexOf('?');
  const hIdx = url.indexOf('#');
  let end = -1;
  if (qIdx >= 0 && hIdx >= 0) end = Math.min(qIdx, hIdx);
  else if (qIdx >= 0) end = qIdx;
  else if (hIdx >= 0) end = hIdx;
  const path = end === -1 ? url : url.slice(0, end);
  return path.slice(path.lastIndexOf('/') + 1);
}

export function projectFaviconRevisionFromUrl(url: string): string {
  if (!url || url.startsWith('data:')) return '';
  return lastPathSegment(url);
}

export function projectFaviconCacheKey(
  environmentId: string,
  workspaceRoot: string,
  url: string
): string {
  return JSON.stringify([environmentId, workspaceRoot, lastPathSegment(url)]);
}

export function isProjectFaviconFallbackUrl(url: string | null | undefined): boolean {
  if (!url || url.startsWith('data:')) return false;
  return lastPathSegment(url) === PROJECT_FAVICON_FALLBACK_MARKER;
}

function matchingBrace(css: string, from: number): number {
  let depth = 1;
  for (let index = from; index < css.length; index += 1) {
    const ch = css.charAt(index);
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function replaceAtRuleBlocks(
  css: string,
  openingSource: string,
  openingFlags: string,
  replace: (match: RegExpExecArray, body: string) => string
): string {
  const re = new RegExp(openingSource, openingFlags);
  let result = '';
  let cursor = 0;
  let match: RegExpExecArray | null = re.exec(css);
  while (match !== null) {
    if (match.index >= cursor) {
      const bodyStart = match.index + match[0].length;
      const bodyEnd = matchingBrace(css, bodyStart);
      if (bodyEnd === -1) break;
      result += css.slice(cursor, match.index) + replace(match, css.slice(bodyStart, bodyEnd));
      cursor = bodyEnd + 1;
      re.lastIndex = cursor;
    }
    match = re.exec(css);
  }
  return result + css.slice(cursor);
}

function lastRootColor(css: string): string | undefined {
  let color: string | undefined = undefined;
  let priority = -1;
  const topLevel = replaceAtRuleBlocks(css, AT_RULE_BLOCK_RE.source, 'g', () => '');
  const ruleRe = new RegExp(RULE_RE.source, 'g');
  let match: RegExpExecArray | null = ruleRe.exec(topLevel);
  while (match !== null) {
    const rawSelectors = match[1] || '';
    const declarations = match[2] || '';
    const cleaned = rawSelectors.replace(/<!\[CDATA\[|\]\]>/g, '');
    const parts = cleaned.split(',');
    let specificity = -1;
    for (let i = 0; i < parts.length; i += 1) {
      const sel = parts[i].trim().toLowerCase();
      if (sel === ':root') {
        specificity = 1;
        break;
      }
      if (sel === 'svg' && specificity < 0) {
        specificity = 0;
      }
    }
    if (specificity !== -1) {
      const decls = declarations.split(';');
      for (let i = 0; i < decls.length; i += 1) {
        const declaration = decls[i];
        const separator = declaration.indexOf(':');
        if (separator === -1) continue;
        if (declaration.slice(0, separator).trim().toLowerCase() !== 'color') continue;
        let value = declaration.slice(separator + 1).trim();
        const important = IMPORTANT_RE.test(value);
        if (important) {
          value = value.slice(0, value.lastIndexOf('!')).trim();
        }
        const nextPriority = specificity + (important ? 2 : 0);
        if (nextPriority < priority) continue;
        color = PLAIN_COLOR_RE.test(value) ? value : undefined;
        priority = nextPriority;
      }
    }
    match = ruleRe.exec(topLevel);
  }
  return color;
}

function withRootColor(svg: string, color: string): string {
  let applied = false;
  return svg.replace(COMMENT_OR_SVG_TAG_RE, (match: string): string => {
    if (applied || match.startsWith('<!--')) return match;
    applied = true;
    return match.slice(0, 4) + ' color="' + color + '"' + match.slice(4).replace(COLOR_ATTRIBUTE_RE, '');
  });
}

/**
 * Resolves `@media (prefers-color-scheme: light|dark)` and `:root`/`svg` `color` rules inside
 * an SVG document so native SVG decoders (which ignore media queries) render the right theme.
 */
export function resolveSvgColorScheme(svg: string, scheme: FaviconColorScheme): string {
  let stylesheet = '';
  const styled = svg.replace(
    STYLE_ELEMENT_RE,
    (match: string, open: string, css: string | undefined, close: string): string => {
      if (css === undefined) return match;
      let openTag = open;
      const mediaAttribute = openTag.match(MEDIA_ATTRIBUTE_RE);
      const media = ((mediaAttribute && (mediaAttribute[1] || mediaAttribute[2])) || '').trim();
      if (media) {
        const condition = media.match(COLOR_SCHEME_CONDITION_RE);
        if (!condition) return match;
        if ((condition[1] || '').toLowerCase() !== scheme) return '';
        openTag = openTag.replace(MEDIA_ATTRIBUTE_RE, '');
      }
      const stripped = css.replace(CSS_COMMENT_RE, '');
      const resolvedCss = replaceAtRuleBlocks(
        stripped,
        COLOR_SCHEME_MEDIA_RE.source,
        'gi',
        (m: RegExpExecArray, body: string): string => ((m[1] || '').toLowerCase() === scheme ? body : '')
      );
      stylesheet += resolvedCss + '\n';
      return openTag + resolvedCss + close;
    }
  );
  const rootColor = lastRootColor(stylesheet);
  return rootColor === undefined ? styled : withRootColor(styled, rootColor);
}

function hasMagicPrefix(bytes: Uint8Array, prefix: number[], offset: number = 0): boolean {
  if (bytes.byteLength < offset + prefix.length) return false;
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[offset + i] !== prefix[i]) return false;
  }
  return true;
}

function looksLikeSvgBytes(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 512);
  let text = '';
  for (let i = 0; i < limit; i += 1) {
    const b = bytes[i];
    if (b === 0) return false;
    text += String.fromCharCode(b);
  }
  const trimmed = text.replace(/^\uFEFF/, '').trimStart().toLowerCase();
  return trimmed.startsWith('<svg') || (trimmed.startsWith('<?xml') && trimmed.indexOf('<svg') >= 0);
}

/**
 * Infers a safe image file extension (`.svg`, `.png`, `.jpg`, `.gif`, `.webp`, `.avif`, `.ico`)
 * from HTTP Content-Type, binary magic bytes, or URL path.
 */
export function detectFaviconExtension(contentType: string, url: string, bytes?: Uint8Array): string {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  if (mime === 'image/svg+xml') return '.svg';
  if (mime === 'image/png') return '.png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return '.jpg';
  if (mime === 'image/gif') return '.gif';
  if (mime === 'image/webp') return '.webp';
  if (mime === 'image/avif') return '.avif';
  if (mime === 'image/x-icon' || mime === 'image/vnd.microsoft.icon') return '.ico';

  if (bytes && bytes.byteLength >= 4) {
    if (hasMagicPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return '.png';
    if (hasMagicPrefix(bytes, [0xff, 0xd8, 0xff])) return '.jpg';
    if (hasMagicPrefix(bytes, [0x47, 0x49, 0x46, 0x38])) return '.gif';
    if (hasMagicPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) && hasMagicPrefix(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return '.webp';
    if (hasMagicPrefix(bytes, [0x00, 0x00, 0x01, 0x00])) return '.ico';
    if (looksLikeSvgBytes(bytes)) return '.svg';
  }

  const segment = lastPathSegment(url).toLowerCase();
  if (segment.endsWith('.svg')) return '.svg';
  if (segment.endsWith('.png')) return '.png';
  if (segment.endsWith('.jpg') || segment.endsWith('.jpeg')) return '.jpg';
  if (segment.endsWith('.gif')) return '.gif';
  if (segment.endsWith('.webp')) return '.webp';
  if (segment.endsWith('.avif')) return '.avif';
  if (segment.endsWith('.ico')) return '.ico';
  return '.png';
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset]) | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

/**
 * Extracts the highest-resolution embedded PNG frame from an `.ico` container if one exists.
 * Modern `.ico` favicons frequently wrap PNG payloads; extracting the PNG avoids ICO container
 * decoding quirks on mobile/HarmonyOS image pipelines. Returns `undefined` for BMP-only ICOs.
 */
export function extractIcoEmbeddedPng(bytes: Uint8Array): Uint8Array | undefined {
  if (bytes.byteLength < 22) return undefined;
  if (readUint16LE(bytes, 0) !== 0 || readUint16LE(bytes, 2) !== 1) return undefined;
  const count = readUint16LE(bytes, 4);
  if (count === 0 || count > 64) return undefined;
  if (6 + count * 16 > bytes.byteLength) return undefined;

  let bestOffset = -1;
  let bestSize = 0;
  let bestPixels = -1;

  for (let i = 0; i < count; i += 1) {
    const entryOffset = 6 + i * 16;
    const width = bytes[entryOffset] === 0 ? 256 : bytes[entryOffset];
    const height = bytes[entryOffset + 1] === 0 ? 256 : bytes[entryOffset + 1];
    const size = readUint32LE(bytes, entryOffset + 8);
    const dataOffset = readUint32LE(bytes, entryOffset + 12);
    if (size < 8 || dataOffset < 6 + count * 16 || dataOffset + size > bytes.byteLength) continue;
    if (!hasMagicPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], dataOffset)) continue;
    const pixels = width * height;
    if (pixels > bestPixels || (pixels === bestPixels && size > bestSize)) {
      bestPixels = pixels;
      bestSize = size;
      bestOffset = dataOffset;
    }
  }
  if (bestOffset < 0 || bestSize <= 0) return undefined;
  return bytes.slice(bestOffset, bestOffset + bestSize);
}

/**
 * Exact foreground hex colors matching `base/element/color.json` and `dark/element/color.json`
 * `proj_icon_<color>_fg` tokens, used for dynamically rendered Lucide SVGs.
 */
export function lucideIconFgHex(color: string, dark: boolean): string {
  const key = (color || '').trim().toLowerCase();
  if (dark) {
    switch (key) {
      case 'gray': return '#a1a1aa';
      case 'red': return '#f87171';
      case 'orange': return '#fb923c';
      case 'amber': return '#fbbf24';
      case 'yellow': return '#facc15';
      case 'lime': return '#a3e635';
      case 'green': return '#4ade80';
      case 'emerald': return '#34d399';
      case 'teal': return '#2dd4bf';
      case 'cyan': return '#22d3ee';
      case 'sky': return '#38bdf8';
      case 'blue': return '#60a5fa';
      case 'indigo': return '#818cf8';
      case 'violet': return '#a78bfa';
      case 'purple': return '#c084fc';
      case 'fuchsia': return '#e879f9';
      case 'pink': return '#f472b6';
      case 'rose': return '#fb7185';
      default: return '#a1a1aa';
    }
  }
  switch (key) {
    case 'gray': return '#52525b';
    case 'red': return '#dc2626';
    case 'orange': return '#ea580c';
    case 'amber': return '#d97706';
    case 'yellow': return '#ca8a04';
    case 'lime': return '#65a30d';
    case 'green': return '#16a34a';
    case 'emerald': return '#059669';
    case 'teal': return '#0d9488';
    case 'cyan': return '#0891b2';
    case 'sky': return '#0284c7';
    case 'blue': return '#2563eb';
    case 'indigo': return '#4f46e5';
    case 'violet': return '#7c3aed';
    case 'purple': return '#9333ea';
    case 'fuchsia': return '#c026d3';
    case 'pink': return '#db2777';
    case 'rose': return '#e11d48';
    default: return '#52525b';
  }
}

export function buildLucideDynamicSvg(innerMarkup: string, strokeHex: string): string {
  const safeHex = /^#[0-9a-fA-F]{6}$/.test(strokeHex) ? strokeHex : '#52525b';
  const body = innerMarkup.replace(/currentColor/g, safeHex);
  return '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="' +
    safeHex + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>';
}
