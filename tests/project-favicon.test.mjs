import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PROJECT_FAVICON_FALLBACK_MARKER,
  buildLucideDynamicSvg,
  buildProjectFaviconResource,
  detectFaviconExtension,
  extractIcoEmbeddedPng,
  isProjectFaviconFallbackUrl,
  isProjectFaviconPath,
  lucideIconFgHex,
  parseProjectFaviconPath,
  projectFaviconCacheKey,
  projectFaviconResourceKey,
  projectFaviconRevisionFromUrl,
  resolveSvgColorScheme
} from '../entry/src/main/ets/protocol/ProjectFavicon.ts';
import {
  CURATED_LUCIDE_ICON_SLUGS,
  resolveLucideIconSlug
} from '../entry/src/main/ets/protocol/Monogram.ts';
import { THREAD_GROUP_LUCIDE_ICONS } from '../entry/src/main/ets/protocol/ThreadGroups.ts';
import { coreUrl, projectsUrl, threadListPerfUrl } from './load-core.mjs';

const Core = await import(coreUrl);
const Projects = await import(projectsUrl);
const Perf = await import(threadListPerfUrl);

const ROOT = path.resolve(import.meta.dirname, '..');
const MEDIA_DIR = path.join(ROOT, 'entry/src/main/resources/base/media');
const RAWFILE_LUCIDE = path.join(ROOT, 'entry/src/main/resources/rawfile/lucide_icons.json');
const LIGHT_COLOR_PATH = path.join(ROOT, 'entry/src/main/resources/base/element/color.json');
const DARK_COLOR_PATH = path.join(ROOT, 'entry/src/main/resources/dark/element/color.json');

test('project favicon resource and fallback marker match upstream asset contracts', () => {
  assert.equal(isProjectFaviconPath('public/favicon.svg'), true);
  assert.equal(isProjectFaviconPath('Resources/AppIcon.icns'), true);
  assert.equal(isProjectFaviconPath('/Users/me/icon.webp'), true);
  assert.equal(isProjectFaviconPath('README.md'), false);
  assert.equal(isProjectFaviconPath(''), false);
  assert.equal(isProjectFaviconPath('bad\nicon.png'), false);

  assert.equal(parseProjectFaviconPath('public/favicon.ico'), 'public/favicon.ico');
  assert.equal(parseProjectFaviconPath(' leading-space.png'), ' leading-space.png');
  assert.equal(parseProjectFaviconPath('   '), '');
  assert.equal(parseProjectFaviconPath('bad\u0000.png'), '');
  assert.equal(parseProjectFaviconPath(undefined), '');

  assert.deepEqual(
    buildProjectFaviconResource('/repo/app', 'public/favicon.svg'),
    { _tag: 'project-favicon', cwd: '/repo/app', path: 'public/favicon.svg' }
  );
  // Invalid or empty faviconPath is omitted so server schema validation does not fail.
  assert.deepEqual(
    buildProjectFaviconResource('/repo/app', ''),
    { _tag: 'project-favicon', cwd: '/repo/app' }
  );
  assert.deepEqual(
    buildProjectFaviconResource('/repo/app', 'not-an-image.txt'),
    { _tag: 'project-favicon', cwd: '/repo/app' }
  );

  assert.equal(
    projectFaviconResourceKey('env-1', '/repo/app', 'favicon.svg'),
    JSON.stringify(['env-1', '/repo/app', 'favicon.svg'])
  );
  assert.equal(
    projectFaviconResourceKey('env-1', '/repo/app', ''),
    JSON.stringify(['env-1', '/repo/app', null])
  );

  const validUrl = 'https://host.example/api/assets/tok123/v1-abcdef1234-favicon.png?foo=1#bar';
  assert.equal(projectFaviconRevisionFromUrl(validUrl), 'v1-abcdef1234-favicon.png');
  assert.equal(
    projectFaviconCacheKey('env-1', '/repo/app', validUrl),
    JSON.stringify(['env-1', '/repo/app', 'v1-abcdef1234-favicon.png'])
  );
  assert.equal(isProjectFaviconFallbackUrl(validUrl), false);
  assert.equal(
    isProjectFaviconFallbackUrl('https://host.example/api/assets/tok123/' + PROJECT_FAVICON_FALLBACK_MARKER),
    true
  );
  assert.equal(
    isProjectFaviconFallbackUrl('/api/assets/tok/' + PROJECT_FAVICON_FALLBACK_MARKER + '?v=1'),
    true
  );
  assert.equal(isProjectFaviconFallbackUrl('data:image/png;base64,AAAA'), false);
  assert.equal(isProjectFaviconFallbackUrl(''), false);
});

test('resolveSvgColorScheme adapts @media prefers-color-scheme and :root color for native SVG decoders', () => {
  const themedSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">',
    '<style>',
    '/* @media (prefers-color-scheme: dark) { :root { color: #ff0000; } } */',
    ':root { color: #111111; }',
    '@media (prefers-color-scheme: dark) { :root { color: #fafafa; } path { fill: #fafafa; } }',
    '@media (prefers-color-scheme: light) { path { fill: #111111; } }',
    '</style>',
    '<path fill="currentColor" d="M0 0h24v24H0z"/>',
    '</svg>'
  ].join('');

  const light = resolveSvgColorScheme(themedSvg, 'light');
  assert.ok(light.includes('<svg color="#111111"'));
  assert.ok(light.includes('fill: #111111'));
  assert.ok(!light.includes('fill: #fafafa'));

  const dark = resolveSvgColorScheme(themedSvg, 'dark');
  assert.ok(dark.includes('<svg color="#fafafa"'));
  assert.ok(dark.includes('fill: #fafafa'));
  assert.ok(!dark.includes('fill: #111111'));

  const mediaAttrSvg = '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<style media="(prefers-color-scheme: dark)">svg { color: #ffffff; }</style>' +
    '<style media="(prefers-color-scheme: light)">svg { color: #000000; }</style>' +
    '</svg>';
  assert.ok(resolveSvgColorScheme(mediaAttrSvg, 'dark').includes('color="#ffffff"'));
  assert.ok(!resolveSvgColorScheme(mediaAttrSvg, 'dark').includes('#000000'));
  assert.ok(resolveSvgColorScheme(mediaAttrSvg, 'light').includes('color="#000000"'));
  assert.ok(!resolveSvgColorScheme(mediaAttrSvg, 'light').includes('#ffffff'));
});

test('detectFaviconExtension sniffs MIME, magic bytes, and URL fallback cleanly', () => {
  assert.equal(detectFaviconExtension('image/svg+xml; charset=utf-8', '/api/assets/t/icon'), '.svg');
  assert.equal(detectFaviconExtension('image/x-icon', '/api/assets/t/x'), '.ico');
  assert.equal(
    detectFaviconExtension('application/octet-stream', '/api/assets/t/x', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    '.png'
  );
  assert.equal(
    detectFaviconExtension('', '/api/assets/t/x', new TextEncoder().encode('  <svg xmlns="http://www.w3.org/2000/svg"></svg>')),
    '.svg'
  );
  assert.equal(detectFaviconExtension('', '/api/assets/t/v1-abc-favicon.webp'), '.webp');
});

test('extractIcoEmbeddedPng extracts the largest PNG frame from an ICO and ignores BMP-only ICOs', () => {
  const smallPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
  const bigPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x03, 0x04, 0x05, 0x06]);
  const headerSize = 6 + 2 * 16;
  const ico = new Uint8Array(headerSize + smallPng.length + bigPng.length);
  const view = new DataView(ico.buffer);
  view.setUint16(0, 0, true);
  view.setUint16(2, 1, true);
  view.setUint16(4, 2, true);
  // Entry 0: 16x16 smallPng
  ico[6] = 16;
  ico[7] = 16;
  view.setUint32(6 + 8, smallPng.length, true);
  view.setUint32(6 + 12, headerSize, true);
  // Entry 1: 64x64 bigPng
  ico[22] = 64;
  ico[23] = 64;
  view.setUint32(22 + 8, bigPng.length, true);
  view.setUint32(22 + 12, headerSize + smallPng.length, true);
  ico.set(smallPng, headerSize);
  ico.set(bigPng, headerSize + smallPng.length);

  const extracted = extractIcoEmbeddedPng(ico);
  assert.ok(extracted !== undefined);
  assert.deepEqual(Array.from(extracted), Array.from(bigPng));

  // BMP-only ICO (non-PNG payload) returns undefined
  const bmpIco = new Uint8Array(6 + 16 + 12);
  const bmpView = new DataView(bmpIco.buffer);
  bmpView.setUint16(2, 1, true);
  bmpView.setUint16(4, 1, true);
  bmpIco[6] = 16;
  bmpIco[7] = 16;
  bmpView.setUint32(6 + 8, 12, true);
  bmpView.setUint32(6 + 12, 22, true);
  bmpIco[22] = 0x28; // BITMAPINFOHEADER
  assert.equal(extractIcoEmbeddedPng(bmpIco), undefined);
});

test('all 92 curated Lucide slugs exist as valid media SVGs, match ThreadGroups, and rawfile catalog covers remaining icons', () => {
  assert.equal(CURATED_LUCIDE_ICON_SLUGS.length, 92);
  assert.deepEqual(THREAD_GROUP_LUCIDE_ICONS, CURATED_LUCIDE_ICON_SLUGS);

  const monogramSrc = fs.readFileSync(
    path.join(ROOT, 'entry/src/main/ets/components/ui/ProjectMonogram.ets'),
    'utf8'
  );
  for (const slug of CURATED_LUCIDE_ICON_SLUGS) {
    assert.equal(resolveLucideIconSlug(slug), slug);
    const mediaName = 'proj_icon_' + slug.replace(/-/g, '_');
    const svgPath = path.join(MEDIA_DIR, mediaName + '.svg');
    assert.ok(fs.existsSync(svgPath), `Missing bundled SVG ${mediaName}.svg`);
    const svg = fs.readFileSync(svgPath, 'utf8');
    assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>') && svg.includes('<path '), `Malformed SVG ${mediaName}.svg`);
    if (slug !== 'message-square-dashed') {
      assert.ok(
        monogramSrc.includes(`case '${slug}': return $r('app.media.${mediaName}');`),
        `ProjectMonogram.ets missing switch branch for ${slug}`
      );
    }
  }

  // Bundled aliases resolve cleanly
  assert.equal(resolveLucideIconSlug('home'), 'house');
  assert.equal(resolveLucideIconSlug('line-chart'), 'chart-line');
  assert.equal(resolveLucideIconSlug('pie-chart'), 'chart-pie');
  assert.equal(resolveLucideIconSlug('alert-circle'), 'circle-alert');
  assert.equal(resolveLucideIconSlug('check-circle-2'), 'circle-check');

  // Dynamic catalog covers non-bundled Lucide icons and builds valid SVGs
  const catalog = JSON.parse(fs.readFileSync(RAWFILE_LUCIDE, 'utf8'));
  assert.ok(Object.keys(catalog.icons).length > 1500, 'Expected full Lucide icon catalog in rawfile/lucide_icons.json');
  assert.ok(typeof catalog.icons['cat'] === 'string' && catalog.icons['cat'].includes('<path '));
  assert.ok(typeof catalog.icons['printer'] === 'string' && catalog.icons['printer'].includes('<path '));
  assert.ok(typeof catalog.icons['globe'] === 'string');
  assert.ok(typeof catalog.icons['code'] === 'string');

  const renderedSvg = buildLucideDynamicSvg(catalog.icons['cat'], lucideIconFgHex('indigo', false));
  assert.ok(renderedSvg.startsWith('<svg ') && renderedSvg.includes('stroke="#4f46e5"') && renderedSvg.endsWith('</svg>'));
});

test('lucideIconFgHex stays in exact sync with base and dark color.json tokens', () => {
  const lightTokens = new Map(JSON.parse(fs.readFileSync(LIGHT_COLOR_PATH, 'utf8')).color.map((c) => [c.name, c.value]));
  const darkTokens = new Map(JSON.parse(fs.readFileSync(DARK_COLOR_PATH, 'utf8')).color.map((c) => [c.name, c.value]));
  const colors = [
    'gray', 'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
    'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose'
  ];
  for (const color of colors) {
    assert.equal(lucideIconFgHex(color, false), lightTokens.get(`proj_icon_${color}_fg`));
    assert.equal(lucideIconFgHex(color, true), darkTokens.get(`proj_icon_${color}_fg`));
  }
});

test('ShellState preserves faviconPath across cache hydrate, enrichment snapshots, and row keys', () => {
  const shell = new Core.ShellState();
  const baseProject = {
    id: 'p-1',
    title: 'Mix',
    workspaceRoot: 'C:\\work\\mix',
    faviconPath: 'public/favicon.svg',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z'
  };
  shell.apply({
    kind: 'snapshot',
    snapshot: {
      snapshotSequence: 10,
      projects: [baseProject],
      threads: [],
      archivedThreads: []
    }
  });
  assert.equal(shell.projects.length, 1);
  assert.equal(shell.projects[0].faviconPath, 'public/favicon.svg');

  // Enrichment snapshot updates faviconPath and increments changeSeq
  const seqBefore = shell.changeSeq;
  shell.apply({
    kind: 'snapshot',
    resolvedRepositoryIdentityRoots: ['C:\\work\\mix'],
    snapshot: {
      snapshotSequence: 10,
      projects: [{ ...baseProject, faviconPath: 'assets/logo.png' }]
    }
  });
  assert.equal(shell.projects[0].faviconPath, 'assets/logo.png');
  assert.ok(shell.changeSeq > seqBefore);

  // Cache entry round-trip preserves faviconPath
  const serialized = JSON.stringify({
    environmentId: 'env-win',
    savedAt: Date.now(),
    scratchWorkspaceRoot: '',
    capabilities: {},
    projects: shell.projects,
    threads: []
  });
  const parsedCache = Core.cachedShellEntry(JSON.parse(serialized));
  assert.equal(parsedCache.projects[0].faviconPath, 'assets/logo.png');

  // Thread row key invalidates when projectFaviconPath or projectWorkspaceRoot changes
  const baseThread = Projects.scopedThreadView(
    Projects.threadView({
      id: 't-1',
      projectId: 'p-1',
      title: 'Fix icon',
      createdAt: '2026-12-28T00:00:00.000Z',
      updatedAt: '2026-12-28T00:00:00.000Z'
    }),
    'loc-1', 'env-win', 'DESKTOP-OPT2N8S', 'mix', undefined, 'C:\\work\\mix', 'public/favicon.svg'
  );
  const opts = { slim: false, selected: false, keyboardFocused: false, hasQuery: false, status: '', snippet: '' };
  const keyA = Perf.stableThreadRowKey(baseThread, opts);
  const keyB = Perf.stableThreadRowKey({ ...baseThread, projectFaviconPath: 'assets/logo.png' }, opts);
  assert.notEqual(keyA, keyB);
});
