import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, markdownUrl, mediaTransferUrl } from './load-core.mjs';

const md = await import(markdownUrl);
const mediaTransfer = await import(mediaTransferUrl);

const cacheSource = (await readFile(new URL('../entry/src/main/ets/services/MarkdownMediaCache.ets', import.meta.url), 'utf8'))
  .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl));
const { MarkdownMediaCache } = await import(data(compile(cacheSource)));

test('Markdown parses standalone, indented, angle-bracket and unencoded-space host images', () => {
  const doc = [
    '1. First item',
    '',
    '   ![TunBox 5G 已连接](/Users/zhangyc/.local/share/network-ops/mobile-gateway-20261121/mate70-tunbox-connected.jpeg)',
    '',
    '2. Second item',
    '   ![Adjacent shot](/Users/zhangyc/Screen Shot 2026.png)',
    'Paragraph line',
    '![No blank line](</Users/zhangyc/My Folder/pic (1).png> "title")',
    '![Nested [alt] text](file:///Users/zhangyc/demo%20file.jpg)'
  ].join('\n');

  const blocks = md.markdownDocument(doc);
  const images = blocks.filter(block => block.kind === 'image');
  assert.equal(images.length, 4);
  assert.deepEqual(images[0], {
    ...images[0],
    alt: 'TunBox 5G 已连接',
    url: '/Users/zhangyc/.local/share/network-ops/mobile-gateway-20261121/mate70-tunbox-connected.jpeg'
  });
  assert.equal(images[1].alt, 'Adjacent shot');
  assert.equal(images[1].url, '/Users/zhangyc/Screen Shot 2026.png');
  assert.equal(images[2].alt, 'No blank line');
  assert.equal(images[2].url, '/Users/zhangyc/My Folder/pic (1).png');
  assert.equal(images[3].alt, 'Nested [alt] text');
  assert.equal(images[3].url, 'file:///Users/zhangyc/demo%20file.jpg');
});

test('classifyMarkdownMediaSource handles direct URLs, absolute paths, file URLs, relative paths and blocks unsafe schemes', () => {
  const remote = md.classifyMarkdownMediaSource('https://example.com/a.png?size=2', '/repo');
  assert.equal(remote.access, 'direct');
  assert.equal(remote.kind, 'image');
  assert.equal(remote.uri, 'https://example.com/a.png?size=2');

  const remoteVideo = md.classifyMarkdownMediaSource('https://example.com/clip.mp4#t=2', '/repo');
  assert.equal(remoteVideo.access, 'direct');
  assert.equal(remoteVideo.kind, 'video');

  const dataImg = md.classifyMarkdownMediaSource('data:image/png;base64,AAAA', '');
  assert.equal(dataImg.access, 'direct');
  assert.equal(dataImg.kind, 'image');

  const hostAbs = md.classifyMarkdownMediaSource('/Users/zhangyc/.local/share/a.jpeg', '/repo');
  assert.equal(hostAbs.access, 'environment');
  assert.equal(hostAbs.kind, 'image');
  assert.equal(hostAbs.path, '/Users/zhangyc/.local/share/a.jpeg');
  assert.equal(hostAbs.relative, false);

  const hostWithoutCwd = md.classifyMarkdownMediaSource('/Users/zhangyc/shot%201.png', '');
  assert.equal(hostWithoutCwd.access, 'environment');
  assert.equal(hostWithoutCwd.path, '/Users/zhangyc/shot 1.png');

  const fileUrl = md.classifyMarkdownMediaSource('file:///Users/zhangyc/shot%202.webp?v=1#frag', '');
  assert.equal(fileUrl.access, 'environment');
  assert.equal(fileUrl.path, '/Users/zhangyc/shot 2.webp');

  const winFileUrl = md.classifyMarkdownMediaSource('file:///C:/Users/me/demo.mp4', '');
  assert.equal(winFileUrl.access, 'environment');
  assert.equal(winFileUrl.kind, 'video');
  assert.equal(winFileUrl.path, 'C:/Users/me/demo.mp4');

  const rel = md.classifyMarkdownMediaSource('./docs/assets/logo.png', '/repo/project');
  assert.equal(rel.access, 'environment');
  assert.equal(rel.kind, 'image');
  assert.equal(rel.path, '/repo/project/docs/assets/logo.png');
  assert.equal(rel.relative, true);
  assert.equal(rel.displayPath, 'docs/assets/logo.png');

  const relNoRoot = md.classifyMarkdownMediaSource('docs/assets/logo.png', '');
  assert.equal(relNoRoot.access, 'blocked');

  for (const blocked of [
    '',
    '#anchor',
    '?query',
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'mailto:a@b.c',
    '//evil.example/a.png',
    'file://remote-host/share/a.png',
    '~/secret.png',
    '../outside.png',
    '/Users/me/audio.mp3',
    '/Users/me/bad\npath.png'
  ]) {
    assert.equal(md.classifyMarkdownMediaSource(blocked, '/repo').access, 'blocked', 'expected blocked: ' + blocked);
  }
});

test('markdownMediaAssetResource builds upstream media-file and draft-workspace-file payloads', () => {
  const hostAbs = md.classifyMarkdownMediaSource('/Users/zhangyc/shot.jpeg', '/repo');
  assert.deepEqual(md.markdownMediaAssetResource('thread-1', '/repo', hostAbs), {
    _tag: 'media-file',
    threadId: 'thread-1',
    path: '/Users/zhangyc/shot.jpeg'
  });

  const rel = md.classifyMarkdownMediaSource('docs/pic.png', '/repo');
  assert.deepEqual(md.markdownMediaAssetResource('thread-1', '/repo', rel), {
    _tag: 'media-file',
    threadId: 'thread-1',
    path: '/repo/docs/pic.png',
    hostOnly: true
  });

  assert.deepEqual(md.markdownMediaAssetResource('', '/repo', hostAbs), {
    _tag: 'draft-workspace-file',
    cwd: '/repo',
    path: '/Users/zhangyc/shot.jpeg'
  });

  assert.deepEqual(md.markdownMediaAssetResource('thread-1', '/repo', hostAbs, true), {
    _tag: 'media-file',
    threadId: 'thread-1',
    path: '/Users/zhangyc/shot.jpeg',
    disposition: 'attachment'
  });

  assert.throws(() => md.markdownMediaAssetResource('', '', hostAbs));
  assert.throws(() => md.markdownMediaAssetResource('thread-1', '/repo', md.classifyMarkdownMediaSource('javascript:1', '/repo')));
});

test('resolveRelativeMarkdownPath and safeAssetUrl handle doc-relative paths and reject bad URLs', () => {
  assert.equal(md.resolveRelativeMarkdownPath('docs/r8-progress.md', 'evidence/r8/shot.png'), 'docs/evidence/r8/shot.png');
  assert.equal(md.resolveRelativeMarkdownPath('docs/sub/guide.md', '../assets/logo.png'), 'docs/assets/logo.png');
  assert.equal(md.resolveRelativeMarkdownPath('docs/guide.md', '/Users/me/abs.png'), '/Users/me/abs.png');
  assert.equal(md.resolveRelativeMarkdownPath('docs/guide.md', 'https://a.b/c.png'), 'https://a.b/c.png');

  assert.equal(md.safeAssetUrl('https://t3-mac.dasungta.cn/', '/api/assets/tok/a.jpeg'), 'https://t3-mac.dasungta.cn/api/assets/tok/a.jpeg');
  assert.throws(() => md.safeAssetUrl('https://t3-mac.dasungta.cn', '//evil.com/x'));
  assert.throws(() => md.safeAssetUrl('https://t3-mac.dasungta.cn', 'http://evil.com/x'));
  assert.throws(() => md.safeAssetUrl('', '/api/assets/tok/a.jpeg'));
});

test('signed asset relativeUrl contract validates upstream pattern, rejects traversal/smuggling and never leaks tokens', () => {
  assert.equal(md.ASSET_RELATIVE_URL_MAX_LENGTH, 16384);
  assert.equal(md.ASSET_PATH_MAX_LENGTH, 4096);

  for (const valid of [
    '/api/assets/token.sig/my%20file.png',
    '/api/assets/abc_123-xyz/report%20%281%29.pdf',
    '/api/assets/tok/%E4%B8%AD%E6%96%87.txt',
    '  /api/assets/tok-1/shot.webp  '
  ]) {
    assert.equal(md.isValidAssetRelativeUrl(valid), true, 'expected valid: ' + valid);
    assert.equal(md.validateAssetRelativeUrl(valid), valid.trim());
    assert.equal(md.safeAssetUrl('https://t3-mac.dasungta.cn/', valid), 'https://t3-mac.dasungta.cn' + valid.trim());
  }

  const secretToken = 'secret-sig-token-999';
  const tooLong = '/api/assets/' + secretToken + '/' + 'a'.repeat(16384);
  for (const invalid of [
    '',
    '   ',
    tooLong,
    '/api/assets/single',
    '/api/assets/../secret.txt',
    '/api/assets/./a.png',
    '/api/assets/tok/..',
    '/api/assets/tok/.',
    '/api/assets/tok/%2e',
    '/api/assets/tok/%2E%2e',
    '/api/assets/tok/a/../b',
    '/api/assets/tok/a\\b',
    '/api/assets/tok/a?x=1',
    '/api/assets/tok/a#frag',
    '/api/assets/tok/a b',
    '//other.example/api/assets/t/f',
    'https://other.example/api/assets/t/f',
    'data:text/plain,hi',
    'file:///etc/passwd',
    '/api/auth/session',
    '/api/assets/' + secretToken + '/bad?sig=' + secretToken,
    '\n/api/assets/' + secretToken + '/a.png',
    '/api/assets/' + secretToken + '/a.png\r\n',
    '/api/assets/' + secretToken + '/a\u0000.png'
  ]) {
    assert.equal(md.isValidAssetRelativeUrl(invalid), false, 'expected invalid: ' + JSON.stringify(invalid));
    assert.throws(
      () => md.validateAssetRelativeUrl(invalid),
      (err) => err.message === '资源链接无效' && !err.message.includes(secretToken) && !err.message.includes(invalid.trim() || '__never__')
    );
    assert.throws(
      () => md.safeAssetUrl('https://t3-mac.dasungta.cn', invalid),
      (err) => err.message === '资源链接无效' && !err.message.includes(secretToken)
    );
  }

  for (const badBase of [
    '',
    '   ',
    'javascript:alert(1)',
    'ftp://host.example',
    'https://',
    'https://user:' + secretToken + '@host.example',
    'https://host.example?x=1',
    'https://host.example#frag',
    'https://host.example\n'
  ]) {
    assert.throws(
      () => md.safeAssetUrl(badBase, '/api/assets/' + secretToken + '/a.png'),
      (err) => err.message === '资源链接无效' && !err.message.includes(secretToken)
    );
  }

  // resolveAssetCacheExpiresAt converts server timestamp via serverOffsetMs without fabricating +5min extension
  const now = 1000000;
  assert.equal(md.resolveAssetCacheExpiresAt(now - 5000, now, '已过期'), now - 5000);
  assert.equal(md.resolveAssetCacheExpiresAt(now + 30000, now, '已过期'), now + 30000);
  assert.equal(md.resolveAssetCacheExpiresAt(now + 120000, now, '已过期'), now + 120000);
  // Server ahead by 120s -> local expiry shifts earlier by 120s
  assert.equal(md.resolveAssetCacheExpiresAt(now + 180000, now, '已过期', 120000), now + 60000);
  // Server behind by 120s -> local expiry shifts later by 120s
  assert.equal(md.resolveAssetCacheExpiresAt(now + 180000, now, '已过期', -120000), now + 300000);
  // Non-finite offset falls back to 0
  assert.equal(md.resolveAssetCacheExpiresAt(now + 45000, now, '已过期', Number.NaN), now + 45000);
  assert.equal(md.resolveAssetCacheExpiresAt(now + 45000, now, '已过期', Number.POSITIVE_INFINITY), now + 45000);
  for (const invalidExpiry of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined, '123']) {
    assert.throws(() => md.resolveAssetCacheExpiresAt(invalidExpiry, now, '链接已过期'), /链接已过期/);
  }
});

test('MarkdownMediaCache skips caching near-expiry URLs while caching healthy URLs and supporting evictUrl', async () => {
  const cache = new MarkdownMediaCache();
  const key = cache.key(1, 't1', '/repo', '/Users/me/near-expiry.png');
  const now = 1000000;
  let calls = 0;

  // 30s remaining (<= EXPIRY_MARGIN_MS=60s) -> returned immediately, NOT cached
  const first = await cache.resolve(1, key, async () => {
    calls += 1;
    return {
      url: 'https://host/api/assets/short-' + calls + '/near-expiry.png',
      kind: 'image',
      displayPath: '/Users/me/near-expiry.png',
      expiresAt: now + 30000,
      width: 100,
      height: 100
    };
  }, false, now);
  assert.equal(first.url, 'https://host/api/assets/short-1/near-expiry.png');
  assert.equal(cache.peek(key, now), undefined);

  // Second resolve re-fetches instead of serving stale near-expiry URL
  const second = await cache.resolve(1, key, async () => {
    calls += 1;
    return {
      url: 'https://host/api/assets/short-' + calls + '/near-expiry.png',
      kind: 'image',
      displayPath: '/Users/me/near-expiry.png',
      expiresAt: now + 30000,
      width: 100,
      height: 100
    };
  }, false, now);
  assert.equal(calls, 2);
  assert.equal(second.url, 'https://host/api/assets/short-2/near-expiry.png');
  assert.equal(cache.peek(key, now), undefined);

  // Healthy lifetime (>60s) IS cached and reused without re-fetching
  const healthy = await cache.resolve(1, key, async () => {
    calls += 1;
    return {
      url: 'https://host/api/assets/healthy-' + calls + '/near-expiry.png',
      kind: 'image',
      displayPath: '/Users/me/near-expiry.png',
      expiresAt: now + 180000,
      width: 100,
      height: 100
    };
  }, false, now);
  assert.equal(calls, 3);
  assert.equal(healthy.url, 'https://host/api/assets/healthy-3/near-expiry.png');
  assert.equal(cache.peek(key, now)?.url, healthy.url);

  const cachedHit = await cache.resolve(1, key, async () => {
    calls += 1;
    throw new Error('should serve cached healthy URL');
  }, false, now);
  assert.equal(calls, 3);
  assert.equal(cachedHit.url, healthy.url);

  // Refresh returning near-expiry deletes the previously cached entry instead of keeping stale cache
  const refreshedShort = await cache.resolve(1, key, async () => {
    calls += 1;
    return {
      url: 'https://host/api/assets/short-refresh/near-expiry.png',
      kind: 'image',
      displayPath: '/Users/me/near-expiry.png',
      expiresAt: now + 10000,
      width: 100,
      height: 100
    };
  }, true, now);
  assert.equal(refreshedShort.url, 'https://host/api/assets/short-refresh/near-expiry.png');
  assert.equal(cache.peek(key, now), undefined);

  // Real-clock resolve (default now = Date.now()) also skips caching URLs within 60s
  const realKey = cache.key(1, 't1', '/repo', '/Users/me/real-clock.png');
  let realCalls = 0;
  await cache.resolve(1, realKey, async () => {
    realCalls += 1;
    return {
      url: 'https://host/api/assets/real-' + realCalls + '/real-clock.png',
      kind: 'image',
      displayPath: '/Users/me/real-clock.png',
      expiresAt: Date.now() + 30000,
      width: 50,
      height: 50
    };
  });
  await cache.resolve(1, realKey, async () => {
    realCalls += 1;
    return {
      url: 'https://host/api/assets/real-' + realCalls + '/real-clock.png',
      kind: 'image',
      displayPath: '/Users/me/real-clock.png',
      expiresAt: Date.now() + 180000,
      width: 50,
      height: 50
    };
  });
  assert.equal(realCalls, 2);
  assert.equal(cache.evictUrl('https://host/api/assets/real-2/real-clock.png'), true);
  assert.equal(cache.peek(realKey), undefined);
});

test('MarkdownMediaCache evict and evictUrl drop rejected signed URLs so the next resolve mints a fresh link', async () => {
  const cache = new MarkdownMediaCache();
  const key = cache.key(1, 't1', '/repo', '/Users/me/shot.png');
  const otherKey = cache.key(1, 't1', '/repo', '/Users/me/other.png');
  let mints = 0;

  const first = await cache.resolve(1, key, async () => {
    mints += 1;
    return {
      url: 'https://host/api/assets/tok-' + mints + '/shot.png',
      kind: 'image',
      displayPath: '/Users/me/shot.png',
      expiresAt: 2000000,
      width: 100,
      height: 100
    };
  }, false, 500000);
  await cache.resolve(1, otherKey, async () => ({
    url: 'https://host/api/assets/tok-other/other.png',
    kind: 'image',
    displayPath: '/Users/me/other.png',
    expiresAt: 2000000,
    width: 100,
    height: 100
  }), false, 500000);

  assert.equal(first.url, 'https://host/api/assets/tok-1/shot.png');
  assert.equal(cache.evictUrl('https://host/api/assets/missing/shot.png'), false);
  assert.equal(cache.evictUrl(''), false);
  assert.equal(cache.evictUrl(first.url), true);
  assert.equal(cache.peek(key, 500000), undefined);
  assert.ok(cache.peek(otherKey, 500000));

  const refreshed = await cache.resolve(1, key, async () => {
    mints += 1;
    return {
      url: 'https://host/api/assets/tok-' + mints + '/shot.png',
      kind: 'image',
      displayPath: '/Users/me/shot.png',
      expiresAt: 2500000,
      width: 100,
      height: 100
    };
  }, false, 500000);
  assert.equal(mints, 2);
  assert.equal(refreshed.url, 'https://host/api/assets/tok-2/shot.png');

  cache.evict(otherKey);
  assert.equal(cache.peek(otherKey, 500000), undefined);
});

test('MarkdownMediaCache deduplicates in-flight requests, refreshes near expiry, prunes generations and never caches errors', async () => {
  const cache = new MarkdownMediaCache();
  const key = cache.key(1, 't1', '/repo', '/Users/me/a.jpeg');
  let calls = 0;
  let release;
  const fetcher = () => {
    calls += 1;
    return new Promise((resolve) => {
      release = () => resolve({
        url: 'https://host/api/assets/v' + calls,
        kind: 'image',
        displayPath: '/Users/me/a.jpeg',
        expiresAt: 1000000,
        width: 1200,
        height: 2400
      });
    });
  };

  const p1 = cache.resolve(1, key, fetcher, false, 500000);
  const p2 = cache.resolve(1, key, fetcher, false, 500000);
  assert.equal(calls, 1);
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.url, 'https://host/api/assets/v1');
  assert.equal(r2.url, 'https://host/api/assets/v1');

  // Cached hit before expiry margin
  const r3 = await cache.resolve(1, key, async () => { calls += 1; throw new Error('should not fetch'); }, false, 900000);
  assert.equal(r3.url, 'https://host/api/assets/v1');
  assert.equal(calls, 1);

  // Near expiry (within 60s) forces refresh
  const r4 = await cache.resolve(1, key, async () => {
    calls += 1;
    return { url: 'https://host/api/assets/v2', kind: 'image', displayPath: '/Users/me/a.jpeg', expiresAt: 2000000, width: 10, height: 10 };
  }, false, 950000);
  assert.equal(r4.url, 'https://host/api/assets/v2');
  assert.equal(calls, 2);

  // Explicit refresh bypasses cache
  const r5 = await cache.resolve(1, key, async () => {
    calls += 1;
    return { url: 'https://host/api/assets/v3', kind: 'image', displayPath: '/Users/me/a.jpeg', expiresAt: 3000000, width: 10, height: 10 };
  }, true, 950000);
  assert.equal(r5.url, 'https://host/api/assets/v3');
  assert.equal(calls, 3);

  // Pruning old generation drops stale entries
  cache.pruneGeneration(2);
  assert.equal(cache.peek(key, 950000), undefined);

  // Failures are not cached
  const failKey = cache.key(2, 't1', '/repo', '/Users/me/missing.jpeg');
  await assert.rejects(cache.resolve(2, failKey, async () => { throw new Error('not found'); }, false, 100));
  const recovered = await cache.resolve(2, failKey, async () => ({
    url: 'https://host/api/assets/ok',
    kind: 'image',
    displayPath: '/Users/me/missing.jpeg',
    expiresAt: 5000000,
    width: 100,
    height: 100
  }), false, 200);
  assert.equal(recovered.url, 'https://host/api/assets/ok');
});

test('Markdown parses Windows backslash paths, spaces, HTML img/video tags, and reference-style media without stripping backslashes', () => {
  const doc = [
    '![v11 低清小样](D:\\projects\\harry-potter\\outputs\\v11_lowres.mp4)',
    '![Windows parens](D:\\(renders)\\v11 (1).mp4)',
    '![Angle win](<C:\\Users\\demo\\My Folder\\shot (1).png> "win title")',
    '![Relative space](renders/v11 lowres.mp4)',
    '![Relative backslash](outputs\\frames\\frame_01.png)',
    '<img src="D:\\projects\\preview\\cover.webp" alt="Cover shot" />',
    '<video controls><source src="D:\\projects\\preview\\demo.mp4" type="video/mp4">Demo clip</video>',
    '![Ref preview][clip-ref]',
    '',
    '[clip-ref]: D:\\projects\\preview\\ref_clip.mov'
  ].join('\n');

  const blocks = md.markdownDocument(doc);
  const media = blocks.filter(block => block.kind === 'image');
  assert.equal(media.length, 8);
  assert.deepEqual(media.map(b => [b.alt, b.url]), [
    ['v11 低清小样', 'D:\\projects\\harry-potter\\outputs\\v11_lowres.mp4'],
    ['Windows parens', 'D:\\(renders)\\v11 (1).mp4'],
    ['Angle win', 'C:\\Users\\demo\\My Folder\\shot (1).png'],
    ['Relative space', 'renders/v11 lowres.mp4'],
    ['Relative backslash', 'outputs\\frames\\frame_01.png'],
    ['Cover shot', 'D:\\projects\\preview\\cover.webp'],
    ['Demo clip', 'D:\\projects\\preview\\demo.mp4'],
    ['Ref preview', 'D:\\projects\\preview\\ref_clip.mov']
  ]);

  const winVideo = md.classifyMarkdownMediaSource(media[0].url, 'D:\\projects\\harry-potter');
  assert.equal(winVideo.access, 'environment');
  assert.equal(winVideo.kind, 'video');
  assert.equal(winVideo.path, 'D:\\projects\\harry-potter\\outputs\\v11_lowres.mp4');

  const twoSlashFile = md.classifyMarkdownMediaSource('file://D:/projects/harry-potter/v11.mp4', '');
  assert.equal(twoSlashFile.access, 'environment');
  assert.equal(twoSlashFile.kind, 'video');
  assert.equal(twoSlashFile.path, 'D:/projects/harry-potter/v11.mp4');

  const relSafe = md.classifyMarkdownMediaSource('./renders/sub/../v11 lowres.mp4', 'D:\\projects\\harry-potter');
  assert.equal(relSafe.access, 'environment');
  assert.equal(relSafe.kind, 'video');
  assert.equal(relSafe.path, 'D:\\projects\\harry-potter\\renders\\v11 lowres.mp4');
  assert.equal(relSafe.displayPath, 'renders/v11 lowres.mp4');
});

test('MediaTransfer infers filenames, sanitized titles, UTDs, gallery eligibility, data URIs and copy actions', () => {
  // Windows & POSIX paths, URLs, and data URIs
  assert.equal(
    mediaTransfer.mediaFileName('D:\\projects\\harry-potter\\outputs\\v11_lowres.mp4', 'v11 低清小样', '', '', 'video'),
    'v11_lowres.mp4'
  );
  assert.equal(
    mediaTransfer.mediaFileName('', '渲染图', 'https://cdn.example.com/assets/render%2001.webp?sig=abc', '', 'image'),
    'render 01.webp'
  );
  assert.equal(
    mediaTransfer.mediaFileName('', '内嵌截图', 'data:image/png;base64,iVBORw0KGgo=', '', 'image'),
    '内嵌截图.png'
  );
  assert.equal(
    mediaTransfer.mediaFileName('outputs/clip_no_ext', '演示', '', 'video/quicktime', 'video'),
    'clip_no_ext.mov'
  );
  assert.equal(
    mediaTransfer.sanitizeMediaFileName('..bad:name/with*chars?.png'),
    'bad_name_with_chars_.png'
  );

  // Gallery extensions & titles
  assert.equal(mediaTransfer.photoGalleryExtension('/tmp/photo.JPEG', '', 'image'), 'jpg');
  assert.equal(mediaTransfer.photoGalleryExtension('clip.mp4', '', 'video'), 'mp4');
  assert.equal(mediaTransfer.mediaAssetTitle('v11:低清 (1).mp4', 'video'), 'v11_低清_1');
  assert.equal(mediaTransfer.mediaAssetTitle('...', 'image'), 'T3_image');

  // Gallery eligibility matches Android (supports raster images & videos; excludes SVG/ICO/PDF)
  assert.equal(mediaTransfer.canSaveToPhotoGallery('photo.png', 'image/png', 'image'), true);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('photo.jpeg', '', 'image'), true);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('clip.mp4', 'video/mp4', 'video'), true);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('clip.mov', '', 'video'), true);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('diagram.svg', 'image/svg+xml', 'image'), false);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('favicon.ico', 'image/x-icon', 'image'), false);
  assert.equal(mediaTransfer.canSaveToPhotoGallery('report.pdf', 'application/pdf', ''), false);
  assert.equal(mediaTransfer.isGalleryVideo('clip.mp4', '', ''), true);
  assert.equal(mediaTransfer.isGalleryVideo('shot.png', '', ''), false);

  // UTD mapping for HarmonyOS systemShare
  assert.equal(mediaTransfer.mediaUtdType('shot.png', '', 'image'), 'general.png');
  assert.equal(mediaTransfer.mediaUtdType('shot.jpg', '', 'image'), 'general.jpeg');
  assert.equal(mediaTransfer.mediaUtdType('anim.gif', '', 'image'), 'general.gif');
  assert.equal(mediaTransfer.mediaUtdType('clip.mp4', '', 'video'), 'general.mpeg-4');
  assert.equal(mediaTransfer.mediaUtdType('clip.mkv', '', 'video'), 'org.matroska.mkv');
  assert.equal(mediaTransfer.mediaUtdType('clip.webm', '', 'video'), 'general.video');
  assert.equal(mediaTransfer.mediaUtdType('doc.pdf', 'application/pdf', ''), 'com.adobe.pdf');
  assert.equal(mediaTransfer.mediaUtdType('archive.bin', '', ''), 'general.file');

  // Base64 data URI parsing
  const parsed = mediaTransfer.parseBase64DataUri('data:image/jpeg;charset=utf-8;base64,/9j/4AAQ\nSkZJRg==');
  assert.ok(parsed);
  assert.equal(parsed.mimeType, 'image/jpeg');
  assert.equal(parsed.extension, 'jpg');
  assert.equal(parsed.kind, 'image');
  assert.equal(parsed.base64, '/9j/4AAQSkZJRg==');
  assert.equal(mediaTransfer.parseBase64DataUri('data:text/html;base64,PGI+'), undefined);

  // Copy value & label
  assert.equal(mediaTransfer.mediaCopyValue('D:\\outputs\\v11.mp4', 'http://127.0.0.1/api/assets/1'), 'D:\\outputs\\v11.mp4');
  assert.equal(mediaTransfer.mediaCopyLabel('D:\\outputs\\v11.mp4', 'http://127.0.0.1/api/assets/1'), '复制路径');
  assert.equal(mediaTransfer.mediaCopyValue('', 'https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(mediaTransfer.mediaCopyLabel('', 'https://example.com/a.png'), '复制链接');
  assert.equal(mediaTransfer.mediaCopyValue('data:image/png;base64,AAAA', 'data:image/png;base64,AAAA'), '');
  assert.equal(mediaTransfer.mediaCopyValue('file://com.dasungta.lessagent/data/storage/el2/base/haps/entry/cache/a.mp4', ''), '');
  assert.equal(mediaTransfer.mediaCopyValue('t3-tool-image://item-1/0', ''), '');
});

test('Markdown parses Codex generated image embeds, tool-output-image URIs, and viewedImagePreviewPath', () => {
  const codexEmbed = '![](</Users/zhangyc/.codex/generated_images/01a2694a/exec-6c702dd0.png>)\n\n![](</Users/me/a\\<b\\>.png>)';
  const blocks = md.markdownDocument(codexEmbed);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].kind, 'image');
  assert.equal(blocks[0].url, '/Users/zhangyc/.codex/generated_images/01a2694a/exec-6c702dd0.png');
  assert.equal(blocks[1].kind, 'image');
  assert.equal(blocks[1].url, '/Users/me/a<b>.png');

  assert.deepEqual(
    md.markdownEmbeddedImagePaths('Done!\n\n![](</Users/zhangyc/.codex/generated_images/01a2694a/exec-1.png>)'),
    ['/Users/zhangyc/.codex/generated_images/01a2694a/exec-1.png']
  );

  assert.equal(md.viewedImagePreviewPath('/Users/zhangyc/定妆/朱绡.png'), '/Users/zhangyc/定妆/朱绡.png');
  assert.equal(md.viewedImagePreviewPath('file:///Users/zhangyc/shot%201.jpg'), '/Users/zhangyc/shot 1.jpg');
  assert.equal(md.viewedImagePreviewPath('/Users/zhangyc/notes.txt'), '');
  assert.equal(md.viewedImagePreviewPath('https://example.com/a.png'), '');

  const uri = md.toolOutputImageSource('turn-item:provider:codex:native-item:exec-1', 2);
  assert.equal(uri, 't3-tool-image://turn-item%3Aprovider%3Acodex%3Anative-item%3Aexec-1/2');
  assert.deepEqual(md.parseToolOutputImageSource(uri), {
    itemId: 'turn-item:provider:codex:native-item:exec-1',
    index: 2
  });
  assert.equal(md.parseToolOutputImageSource('t3-tool-image://bad/-1'), undefined);
  assert.equal(md.parseToolOutputImageSource('https://example.com/a.png'), undefined);
  assert.deepEqual(md.toolOutputImageAssetResource('thread-1', 'item-1', 0), {
    _tag: 'tool-output-image',
    threadId: 'thread-1',
    itemId: 'item-1',
    index: 0
  });
});

test('Markdown parses links/media nested inside emphasis, CJK/ASCII intraword underscores, and inline/multi-line <video> tags', () => {
  const realPath = '/Users/zhangyc/projects/personal/harry-potter/youart-video/白模/叶问3打斗/潮生/视频/潮生_女侠衣形修订_电影原声.mp4';
  const boldVideoDoc = md.markdownDocument(
    '**[▶ 播放最新版 · 20.04 秒 · 电影原声](' + realPath + ')**'
  );
  assert.equal(boldVideoDoc.length, 1);
  assert.equal(boldVideoDoc[0].kind, 'paragraph');
  assert.deepEqual(boldVideoDoc[0].spans, [{
    kind: 'link',
    text: '▶ 播放最新版 · 20.04 秒 · 电影原声',
    href: realPath,
    bold: true
  }]);

  assert.deepEqual(md.inlineSpans('[**▶ 播放最新版**](/a/b.mp4)'), [{
    kind: 'link',
    text: '▶ 播放最新版',
    href: '/a/b.mp4',
    bold: true
  }]);
  assert.deepEqual(md.inlineSpans('*[斜体链接](/a/b.mp4)*'), [{
    kind: 'link',
    text: '斜体链接',
    href: '/a/b.mp4',
    italic: true
  }]);
  assert.deepEqual(md.inlineSpans('~~[删除线链接](/a/b.mp4)~~'), [{
    kind: 'link',
    text: '删除线链接',
    href: '/a/b.mp4',
    strike: true
  }]);
  assert.deepEqual(md.inlineSpans('***[粗斜体链接](/a/b.mp4)***'), [{
    kind: 'link',
    text: '粗斜体链接',
    href: '/a/b.mp4',
    bold: true,
    italic: true
  }]);
  assert.deepEqual(md.inlineSpans('**bold *and italic***'), [
    { kind: 'strong', text: 'bold ' },
    { kind: 'em', text: 'and italic', bold: true }
  ]);
  assert.deepEqual(md.inlineSpans('**![封面视频](/a/b.mp4)**'), [{
    kind: 'image',
    text: '封面视频',
    href: '/a/b.mp4',
    bold: true
  }]);

  // Intraword underscores (ASCII & CJK filenames) must not break into bogus italics
  assert.deepEqual(md.inlineSpans('**foo_bar_baz**'), [{ kind: 'strong', text: 'foo_bar_baz' }]);
  assert.deepEqual(md.inlineSpans('**潮生_女侠衣形修订_电影原声.mp4**'), [{ kind: 'strong', text: '潮生_女侠衣形修订_电影原声.mp4' }]);
  assert.deepEqual(md.inlineSpans('[潮生_女侠衣形修订_电影原声.mp4](' + realPath + ')'), [{
    kind: 'link',
    text: '潮生_女侠衣形修订_电影原声.mp4',
    href: realPath
  }]);
  assert.deepEqual(md.inlineSpans('这是 _斜体_ 文本'), [
    { kind: 'text', text: '这是 ' },
    { kind: 'em', text: '斜体' },
    { kind: 'text', text: ' 文本' }
  ]);

  // Multi-line <video> right after a paragraph and inline <video>
  const videoDoc = md.markdownDocument([
    '新版成片如下：',
    '<video controls>',
    '  <source src="/Users/me/clip.mp4" type="video/mp4">',
    '  演示视频',
    '</video>',
    '',
    '行内预览：<video controls src="/Users/me/inline.mp4"></video>'
  ].join('\n'));
  assert.equal(videoDoc.length, 3);
  assert.equal(videoDoc[0].kind, 'paragraph');
  assert.equal(videoDoc[1].kind, 'image');
  assert.equal(videoDoc[1].url, '/Users/me/clip.mp4');
  assert.equal(videoDoc[1].alt, '演示视频');
  assert.equal(videoDoc[2].kind, 'paragraph');
  assert.deepEqual(videoDoc[2].spans.filter((s) => s.kind === 'image'), [{
    kind: 'image',
    text: '',
    href: '/Users/me/inline.mp4'
  }]);
});
