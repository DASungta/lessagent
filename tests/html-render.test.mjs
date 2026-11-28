import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { compile, data, htmlRenderUrl, markdownUrl, threadItemsUrl } from './load-core.mjs';

const hr = await import(htmlRenderUrl);
const ti = await import(threadItemsUrl);

test('htmlRenderFromToolItem parses completed html_render dynamic_tool outputs across MCP tool name variants', () => {
  const sampleRef = {
    attachmentId: '20f9ceb4-3680-4bbd-a137-e049b6992025-628a8ead-06c1-49e8-9d4c-5c7606a25444-html',
    title: 'T3 Code 安卓/移动端上游改动评估与鸿蒙同步清单',
    height: 1207,
    heights: [[320, 1933], [375, 1799], [430, 1732], [728, 1207], [1144, 1092]]
  };

  for (const toolName of [
    't3-code.html_render',
    'mcp__t3-code__html_render',
    't3-code-direct.html_render',
    't3-code::html_render',
    '@t3-code/html_render',
    't3-code-thread1_html_render',
    'execute',
    'html_render'
  ]) {
    const parsed = hr.htmlRenderFromToolItem({
      type: 'dynamic_tool',
      status: 'completed',
      toolName,
      output: { htmlRender: sampleRef }
    });
    assert.ok(parsed, 'expected parsed render for toolName=' + toolName);
    assert.equal(parsed.attachmentId, sampleRef.attachmentId);
    assert.equal(parsed.title, sampleRef.title);
    assert.equal(parsed.height, 1207);
    assert.equal(parsed.heights.length, 5);
  }

  // JSON string & MCP content block envelopes
  const fromJson = hr.htmlRenderFromToolItem({
    type: 'dynamic_tool',
    status: 'completed',
    toolName: 't3-code.html_render',
    output: JSON.stringify({ htmlRender: { attachmentId: 'att-json', title: 'Report', height: 420 } })
  });
  assert.equal(fromJson?.attachmentId, 'att-json');
  assert.equal(fromJson?.height, 420);

  const fromContent = hr.htmlRenderFromToolItem({
    type: 'dynamic_tool',
    status: 'completed',
    toolName: 'mcp__t3-code__html_render',
    output: { content: [{ type: 'text', text: JSON.stringify({ htmlRender: { attachmentId: 'att-mcp', title: 'Chart', height: 300 } }) }] }
  });
  assert.equal(fromContent?.attachmentId, 'att-mcp');

  // Non-completed, error, or unrelated tool names must not produce an inline render
  assert.equal(hr.htmlRenderFromToolItem({
    type: 'dynamic_tool',
    status: 'running',
    toolName: 't3-code.html_render',
    output: { htmlRender: sampleRef }
  }), undefined);
  assert.equal(hr.htmlRenderFromToolItem({
    type: 'dynamic_tool',
    status: 'completed',
    toolName: 't3-code.html_render',
    output: { isError: true, htmlRender: sampleRef }
  }), undefined);
  assert.equal(hr.htmlRenderFromToolItem({
    type: 'dynamic_tool',
    status: 'completed',
    toolName: 'other-server.html_render',
    output: { htmlRender: sampleRef }
  }), undefined);
});

test('htmlRenderFrameHeight matches upstream width interpolation, clamping, and live contentHeight override', () => {
  const ref = hr.readHtmlRenderReference({
    attachmentId: 'att-1',
    title: 'Eval',
    height: 1207,
    heights: [[320, 1933], [375, 1799], [430, 1732], [728, 1207], [1144, 1092]]
  });
  assert.ok(ref);
  assert.equal(hr.htmlRenderFrameHeight(ref, 320), 1933);
  assert.equal(hr.htmlRenderFrameHeight(ref, 360), 1933);
  assert.equal(hr.htmlRenderFrameHeight(ref, 375), 1799);
  assert.equal(hr.htmlRenderFrameHeight(ref, 728), 1207);
  assert.equal(hr.htmlRenderFrameHeight(ref, 1144), 1092);
  assert.equal(hr.htmlRenderFrameHeight(ref, 1200), 1207);
  assert.equal(hr.htmlRenderFrameHeight(ref, 360, 2400.2), 2401);
  assert.equal(hr.htmlRenderFrameHeight(ref, 360, 20), 80);
  assert.equal(hr.htmlRenderFrameHeight(ref, 360, 99999), 20000);

  // Without measured heights, clamps reference height to [80, 2000]
  const plain = hr.readHtmlRenderReference({ attachmentId: 'att-2', title: '', height: 5000 });
  assert.equal(plain?.title, 'HTML');
  assert.equal(hr.htmlRenderFrameHeight(plain, 375), 2000);
});

test('htmlRenderFileName, theme fragments, and navigation policy', () => {
  assert.equal(hr.htmlRenderFileName('T3 Code / 评估:清单'), 'T3 Code 评估 清单.html');
  assert.equal(hr.htmlRenderFileName('   '), 'Page.html');

  const dark = hr.harmonyHtmlRenderTheme(true);
  assert.equal(dark.appearance, 'dark');
  assert.equal(dark.variables['--background'], '#0a0a0a');
  const fragment = hr.htmlRenderThemeFragment(dark);
  assert.ok(fragment.startsWith('#t3-theme='));
  const decoded = JSON.parse(decodeURIComponent(fragment.slice('#t3-theme='.length)));
  assert.equal(decoded.appearance, 'dark');
  assert.equal(decoded.variables['--foreground'], '#f5f5f5');

  const msg = JSON.parse(hr.htmlRenderThemeMessageJson(hr.harmonyHtmlRenderTheme(false)));
  assert.equal(msg.jsonrpc, '2.0');
  assert.equal(msg.method, 'ui/notifications/host-context-changed');
  assert.equal(msg.params.theme, 'light');
  assert.equal(msg.params.styles.variables['--background'], '#fcfcfc');

  const fallbackDark = hr.htmlRenderFallbackCssScript(dark);
  assert.ok(fallbackDark.includes('t3-fallback-theme'));
  assert.ok(fallbackDark.includes('--chart-1:#5585f5'));
  assert.ok(fallbackDark.includes('color-scheme:dark'));
  const fallbackLight = hr.htmlRenderFallbackCssScript(hr.harmonyHtmlRenderTheme(false));
  assert.ok(fallbackLight.includes('--chart-1:#1b4ed8'));
  assert.ok(fallbackLight.includes('color-scheme:light'));

  assert.equal(hr.shouldAllowHtmlRenderNavigation('https://host/api/assets/tok#t3-theme=1', 'https://host/api/assets/tok', true), true);
  assert.equal(hr.shouldAllowHtmlRenderNavigation('https://host/api/assets/tok#section', 'https://host/api/assets/tok', true), true);
  assert.equal(hr.shouldAllowHtmlRenderNavigation('https://evil.example/x', 'https://host/api/assets/tok', true), false);
  assert.equal(hr.shouldAllowHtmlRenderNavigation('https://cdn.example/frame', 'https://host/api/assets/tok', false), true);
});

test('groupWorkByMessage promotes completed html_render out of collapsed steps into htmlRenders', () => {
  const runs = [{
    id: 'run-3',
    status: 'completed',
    startedAt: '2026-11-22T14:03:53.000Z',
    completedAt: '2026-11-22T14:04:39.000Z'
  }];
  const items = [
    { id: 'u1', type: 'user_message', messageId: 'u1', runId: 'run-3', text: 'eval' },
    { id: 'r1', type: 'reasoning', status: 'completed', runId: 'run-3', text: 'thinking' },
    {
      id: 'tool-html',
      type: 'dynamic_tool',
      status: 'completed',
      runId: 'run-3',
      toolName: 't3-code.html_render',
      output: {
        htmlRender: {
          attachmentId: 'att-eval-html',
          title: 'Android Eval Report',
          height: 1207,
          heights: [[375, 1799], [728, 1207]]
        }
      }
    },
    { id: 'a1', type: 'assistant_message', messageId: 'a1', runId: 'run-3', text: 'Done' }
  ];
  const messages = [
    { id: 'u1', role: 'user', text: 'eval', streaming: false, runId: 'run-3' },
    { id: 'a1', role: 'assistant', text: 'Done', streaming: false, runId: 'run-3' }
  ];

  const work = ti.groupWorkByMessage(items, runs, [], messages);
  const group = work.before.a1;
  assert.ok(group, 'expected before group on assistant message');
  assert.equal(group.items.length, 1);
  assert.equal(group.items[0].id, 'r1');
  assert.equal(group.htmlRenders.length, 1);
  assert.equal(group.htmlRenders[0].render.attachmentId, 'att-eval-html');
  assert.equal(group.htmlRenders[0].render.title, 'Android Eval Report');
  assert.equal(ti.activityLines(items).some(line => line.itemId === 'tool-html'), false);

  // Standalone html_render with no other steps still surfaces without empty work chrome
  const soloItems = [
    { id: 'u2', type: 'user_message', messageId: 'u2', runId: 'run-4', text: 'chart' },
    {
      id: 'tool-solo',
      type: 'dynamic_tool',
      status: 'completed',
      runId: 'run-4',
      toolName: 't3-code.html_render',
      output: { htmlRender: { attachmentId: 'att-solo', title: 'Solo Chart', height: 320 } }
    }
  ];
  const soloWork = ti.groupWorkByMessage(soloItems, [{ id: 'run-4', status: 'completed' }], [], [
    { id: 'u2', role: 'user', text: 'chart', streaming: false, runId: 'run-4' }
  ]);
  assert.ok(soloWork.tail, 'expected tail group for standalone html_render');
  assert.equal(soloWork.tail.htmlRenders.length, 1);
  assert.equal(soloWork.tail.items.length, 0);
  assert.equal(soloWork.tail.runMeta, undefined);
});

test('htmlRender scroll policies isolate standalone previews and delegate non-overflowing inline cards', () => {
  assert.equal(hr.htmlRenderNestedScrollPolicy(false, false), 'self-only');
  assert.equal(hr.htmlRenderNestedScrollPolicy(false, true), 'self-only');
  assert.equal(hr.htmlRenderNestedScrollPolicy(true, false), 'parent-first');
  assert.equal(hr.htmlRenderNestedScrollPolicy(true, true), 'self-first');

  assert.equal(hr.htmlRenderOverScrollPolicy(false), 'always');
  assert.equal(hr.htmlRenderOverScrollPolicy(true), 'never');
});

test('6A-6 #41767/#41974: isSafeExternalHttpUrl and shouldOpenHtmlExternalLink block auto-redirects, popups, and dangerous schemes', () => {
  assert.equal(hr.isSafeExternalHttpUrl('https://example.com/docs?q=1#top'), true);
  assert.equal(hr.isSafeExternalHttpUrl('http://localhost:8080/page'), true);
  assert.equal(hr.isSafeExternalHttpUrl('https://[::1]:8443/app'), true);
  assert.equal(hr.isSafeExternalHttpUrl('  https://example.com  '), true);

  for (const unsafe of [
    '',
    '   ',
    'http://',
    'https://',
    'http:///path',
    'http://?query=1',
    'http://:8080',
    'http://user@',
    'http://example.com:99999',
    'http://example.com:0',
    'http://evil.com\\path',
    'https://example.com/a b',
    'https://example.com/a\nb',
    'https://example.com/a\u0000b',
    'https://example.com/a\u007fb',
    'https://example.com/' + 'a'.repeat(4096),
    'javascript:alert(1)',
    'file:///etc/passwd',
    'intent://scan/#Intent;end',
    'tel:+123456',
    'mailto:user@example.com',
    'lessagent://open',
    't3code://pair',
    'data:text/html,<script>alert(1)</script>'
  ]) {
    assert.equal(hr.isSafeExternalHttpUrl(unsafe), false, 'expected unsafe URL rejected: ' + JSON.stringify(unsafe));
  }

  // Only main-frame user-gesture safe HTTP(S) links may open the external browser
  assert.equal(hr.shouldOpenHtmlExternalLink('https://example.com', true, true), true);
  assert.equal(hr.shouldOpenHtmlExternalLink('https://example.com', true), true);
  assert.equal(hr.shouldOpenHtmlExternalLink('https://example.com', false, true), false);
  assert.equal(hr.shouldOpenHtmlExternalLink('https://example.com', true, false), false);
  assert.equal(hr.shouldOpenHtmlExternalLink('javascript:alert(1)', true, true), false);
  assert.equal(hr.shouldOpenHtmlExternalLink('file:///etc/passwd', true, true), false);
  assert.equal(hr.shouldOpenHtmlExternalLink('intent://app', true, true), false);
  assert.equal(hr.shouldOpenHtmlExternalLink('https://example.com\r\nX-Inject: 1', true, true), false);
});

test('6A-6 #41767/#41974: shouldAllowHtmlRenderNavigation blocks dangerous subframe schemes while keeping safe subframes and main-frame fragments', () => {
  const current = 'https://host.example/api/assets/tok123';
  // Main frame
  assert.equal(hr.shouldAllowHtmlRenderNavigation(current + '#section', current, true), true);
  assert.equal(hr.shouldAllowHtmlRenderNavigation('https://other.example/x', current, true), false);
  assert.equal(hr.shouldAllowHtmlRenderNavigation(current + '\n', current, true), false);

  // Subframes allowed
  for (const allowed of [
    'about:blank',
    'about:blank#frame',
    'data:text/html,<h1>ok</h1>',
    'blob:https://host.example/1234-5678',
    'https://cdn.example/widget',
    'http://127.0.0.1:4000/embed'
  ]) {
    assert.equal(hr.shouldAllowHtmlRenderNavigation(allowed, current, false), true, 'expected subframe allowed: ' + allowed);
  }

  // Subframes blocked
  for (const blocked of [
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'intent://scan/#Intent;end',
    'tel:10086',
    'mailto:a@b.com',
    'lessagent://deep',
    't3code://pair',
    'https://cdn.example/widget\nX: 1',
    'data:text/html,\x00bad',
    'http://'
  ]) {
    assert.equal(hr.shouldAllowHtmlRenderNavigation(blocked, current, false), false, 'expected subframe blocked: ' + blocked);
  }
});

test('6A-6 #41767/#41974: HtmlRenderView gates external links on user gesture and tightens workspace file navigation', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/HtmlRenderView.ets', import.meta.url), 'utf8');
  assert.match(source, /onLoadIntercept[\s\S]*?req\.isRequestGesture\(\)/);
  assert.match(source, /onLoadIntercept[\s\S]*?shouldOpenHtmlExternalLink\(reqUrl,\s*gesture,\s*mainFrame\)/);
  assert.match(source, /onWindowNew[\s\S]*?event\.handler\.setWebController\(null\)/);
  assert.match(source, /onWindowNew[\s\S]*?shouldOpenHtmlExternalLink\(targetUrl,\s*event\.isUserTrigger === true,\s*true\)/);

  // Compile and verify allowWorkspaceFileNavigation directly
  const methodStart = source.indexOf('  private allowWorkspaceFileNavigation(');
  const methodEnd = source.indexOf('  private bgHex(');
  const methodSrc = source.slice(methodStart, methodEnd);
  const { NavHarness } = await import(data(compile(`
    import { isSafeExternalHttpUrl, stripUrlFragment } from ${JSON.stringify(htmlRenderUrl)};
    import { validateAssetRelativeUrl } from ${JSON.stringify(markdownUrl)};
    export class NavHarness {
      uri = 'https://srv.example:8443/api/assets/tok-a/index.html';
      ${methodSrc}
    }
  `)));
  const nav = new NavHarness();
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-a/index.html#sec'), true);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-b/other.html'), true);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-b/foo%2e%2ebar.html'), true);
  assert.equal(nav.allowWorkspaceFileNavigation('HTTPS://SRV.EXAMPLE:8443/api/assets/tok-b/other.html'), true);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-b/a/b.html'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-b/a.html?x=1'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/tok-b/%2e%2e'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/auth/bootstrap'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/../auth/bootstrap'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://srv.example:8443/api/assets/%2e%2e/auth/bootstrap'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://user@srv.example:8443/api/assets/tok-b/other.html'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('http://srv.example:8443/api/assets/tok-b/other.html'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('https://evil.example/api/assets/tok-a/index.html'), false);
  assert.equal(nav.allowWorkspaceFileNavigation('javascript:alert(1)'), false);
});

test('6B-5 #44315 + Astra #1/#15/#16: isSafeHtmlRenderImageSrc, clampHtmlRenderImageTitle, and parseHtmlRenderJsStringResult enforce strict bounds', () => {
  assert.equal(hr.HTML_RENDER_HIT_TEST_TYPE_IMG, 4);
  assert.equal(hr.HTML_RENDER_IMAGE_TAP_MAX_TRAVEL_VP, 16);
  assert.equal(hr.HTML_RENDER_IMAGE_TAP_MAX_DURATION_MS, 450);
  assert.equal(hr.HTML_RENDER_MAX_GALLERY_IMAGES, 64);
  assert.equal(hr.HTML_RENDER_MAX_IMAGE_DATA_URI_CHARS, 8 * 1024 * 1024);
  assert.equal(hr.HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS, 12 * 1024 * 1024);
  assert.equal(hr.HTML_RENDER_MAX_IMAGE_TITLE_LENGTH, 200);
  assert.equal(hr.HTML_RENDER_BRIDGE_NAME, undefined, 'page-callable bridge constant must be removed');
  assert.equal(hr.htmlRenderNativeOpenImageScript, undefined, 'injected click-listener script must be removed');

  for (const safe of [
    'https://example.com/chart.png',
    'http://localhost:3000/img/photo.jpg?v=1',
    'data:image/png;base64,iVBORw0KGgo=',
    'data:image/jpeg;base64,/9j/4AAQ',
    'data:image/jpg;base64,/9j/4AAQ',
    'data:image/gif;base64,R0lGODlh',
    'data:image/webp;base64,UklGRg==',
    'data:image/bmp;base64,Qk0=',
    'data:image/avif;base64,AAAA',
    'data:image/heic;base64,AAAA',
    'data:image/heif;base64,AAAA',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/svg+xml;charset=utf-8;base64,PHN2Zz4='
  ]) {
    assert.equal(hr.isSafeHtmlRenderImageSrc(safe), true, 'expected safe src: ' + safe);
  }

  for (const unsafe of [
    '',
    '   ',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'blob:https://example.com/uuid-1',
    'ftp://example.com/a.png',
    'intent://scan/#Intent;end',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:application/pdf;base64,JVBERi0=',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'data:image/svg+xml;utf8,<svg></svg>',
    'data:image/png;base64,',
    'data:image/png;base64,AA<script>',
    'https://example.com/a.png\nX: 1',
    'data:image/png;base64,AA\u0000BB',
    'data:image/png;base64,' + 'A'.repeat(hr.HTML_RENDER_MAX_IMAGE_DATA_URI_CHARS)
  ]) {
    assert.equal(hr.isSafeHtmlRenderImageSrc(unsafe), false, 'expected unsafe src rejected: ' + unsafe.slice(0, 64));
  }

  // Surrogate pair title clamping & fallback
  assert.equal(hr.clampHtmlRenderImageTitle(undefined), '图片');
  assert.equal(hr.clampHtmlRenderImageTitle('   '), '图片');
  assert.equal(hr.clampHtmlRenderImageTitle('  Sales\nChart  '), 'Sales Chart');
  const clamped = hr.clampHtmlRenderImageTitle('a'.repeat(199) + '😀');
  assert.equal(clamped, 'a'.repeat(199));
  assert.equal(clamped.isWellFormed(), true);
  assert.equal(hr.clampHtmlRenderImageTitle('a'.repeat(198) + '😀'), 'a'.repeat(198) + '😀');

  // ArkWeb runJavaScript string result unwrapping & caps
  assert.equal(hr.parseHtmlRenderJsStringResult(JSON.stringify('{"found":true}')), '{"found":true}');
  assert.equal(hr.parseHtmlRenderJsStringResult('{"found":true}'), '{"found":true}');
  assert.equal(hr.parseHtmlRenderJsStringResult('null'), '');
  assert.equal(hr.parseHtmlRenderJsStringResult('undefined'), '');
  assert.equal(hr.parseHtmlRenderJsStringResult('""'), '');
  assert.equal(hr.parseHtmlRenderJsStringResult('"unterminated'), '');
  assert.equal(hr.parseHtmlRenderJsStringResult('x'.repeat(hr.HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS + 1)), '');
});

test('Astra #1: resolveNativeHtmlRenderImageTap requires WebHitTestType.Img, pins authoritative nativeExtra, rejects blocked/unsafe targets', () => {
  const validJs = JSON.stringify(JSON.stringify({
    found: true,
    src: 'https://example.com/b.png',
    name: 'B',
    images: [
      { src: 'https://example.com/a.png', name: 'A' },
      { src: 'blob:null/1', name: 'Bad' },
      { src: 'https://example.com/b.png', name: 'B' },
      null
    ],
    index: 2
  }));

  // 1. Non-Img hit-test types ALWAYS rejected even if JS returns a valid image payload
  for (const nonImgType of [0, 1, 2, 3, 5, 6, 7, -1, NaN]) {
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(nonImgType, 'https://example.com/b.png', validJs),
      undefined,
      'expected non-Img hitType rejected: ' + nonImgType
    );
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(nonImgType, '', validJs),
      undefined,
      'expected non-Img hitType with empty nativeExtra rejected: ' + nonImgType
    );
  }

  // Valid hitType=4 with matching nativeExtra drops unsafe/null entries and remaps index
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/b.png', validJs), {
    images: [
      { src: 'https://example.com/a.png', name: 'A' },
      { src: 'https://example.com/b.png', name: 'B' }
    ],
    index: 1
  });

  // 2. Spoofed JS src CANNOT override authoritative native hit.extra URL
  const spoofedTopLevel = JSON.stringify(JSON.stringify({
    found: true,
    src: 'https://evil.example/spoof.png',
    name: 'Spoof Title',
    images: [{ src: 'https://evil.example/spoof.png', name: 'Spoof Title' }],
    index: 0
  }));
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/real.png', spoofedTopLevel), {
    images: [{ src: 'https://example.com/real.png', name: '图片' }],
    index: 0
  });

  const spoofedGalleryEntry = JSON.stringify(JSON.stringify({
    found: true,
    matchedNative: true,
    name: 'Spoof Title',
    images: [{ src: 'https://evil.example/spoof.png', name: 'Spoof Title' }],
    index: 0
  }));
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/real.png', spoofedGalleryEntry), {
    images: [{ src: 'https://example.com/real.png', name: '图片' }],
    index: 0
  });

  // Blocked link/button-wrapped image rejected even with hitType=4 and safe nativeExtra
  assert.equal(
    hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/real.png', JSON.stringify(JSON.stringify({ blocked: true }))),
    undefined
  );

  // Unsafe nativeExtra rejected even with hitType=4 and safe JS payload
  for (const unsafeNative of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'blob:https://example.com/uuid-1',
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml,<svg onload=alert(1)>'
  ]) {
    assert.equal(hr.resolveNativeHtmlRenderImageTap(4, unsafeNative, validJs), undefined);
  }

  // JS failure / empty / invalid JSON falls back safely to authoritative nativeExtra
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/real.png', ''), {
    images: [{ src: 'https://example.com/real.png', name: '图片' }],
    index: 0
  });
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/real.png', '{bad-json'), {
    images: [{ src: 'https://example.com/real.png', name: '图片' }],
    index: 0
  });

  // Gallery capped at 64 items; clicked image past cap falls back to [clicked] at index 0
  const many = Array.from({ length: 70 }, (_, i) => ({ src: `https://example.com/${i}.png`, name: `Img ${i}` }));
  const cappedInside = hr.resolveNativeHtmlRenderImageTap(
    4,
    many[5].src,
    JSON.stringify({ found: true, src: many[5].src, name: many[5].name, images: many, index: 5 })
  );
  assert.equal(cappedInside.images.length, 64);
  assert.equal(cappedInside.index, 5);
  const cappedPast = hr.resolveNativeHtmlRenderImageTap(
    4,
    many[68].src,
    JSON.stringify({ found: true, src: many[68].src, name: many[68].name, images: many, index: 68 })
  );
  assert.deepEqual(cappedPast, { images: [{ src: many[68].src, name: many[68].name }], index: 0 });

  // 3. Empty nativeExtra is ALWAYS rejected even with hitType=4 and valid JS payload (Round 2 #1)
  const safeData = 'data:image/png;base64,iVBORw0KGgo=';
  for (const emptyNative of ['', '   ', '\t']) {
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(4, emptyNative, JSON.stringify(JSON.stringify({ found: true, src: safeData, name: 'Inline PNG' }))),
      undefined,
      'expected empty nativeExtra rejected for data: URI'
    );
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(4, emptyNative, JSON.stringify(JSON.stringify({ found: true, src: 'https://example.com/pic.png', name: 'Remote PNG' }))),
      undefined,
      'expected empty nativeExtra rejected for https: URI'
    );
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(4, emptyNative, validJs),
      undefined,
      'expected empty nativeExtra rejected for gallery payload'
    );
  }
  for (const unsafeSrc of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'blob:https://example.com/1',
    'http://',
    'http:///bad',
    'data:image/svg+xml,<svg>',
    'data:text/html;base64,PHNjcmlwdD4='
  ]) {
    assert.equal(
      hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(JSON.stringify({ found: true, src: unsafeSrc, name: 'Bad' }))),
      undefined,
      'expected empty nativeExtra with unsafe src rejected: ' + unsafeSrc
    );
  }
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(JSON.stringify({ found: false }))), undefined);
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(JSON.stringify({ blocked: true }))), undefined);
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'NoSrc' }))), undefined);
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', ''), undefined);
});

test('Astra #1/#16: htmlRenderInspectTappedImageScript inspects (x, y), rejects links/buttons/hidden, and never duplicates 7 Mi-char data: URIs', () => {
  const mkImg = (src, opts = {}) => ({
    tagName: 'IMG',
    currentSrc: src,
    src,
    alt: opts.alt ?? '',
    title: opts.title ?? '',
    closest: (sel) => (opts.blocked && sel.includes('button')) ? {} : null,
    getBoundingClientRect: () => opts.rect ?? { width: 200, height: 120 }
  });

  const runInspect = (tapX, tapY, nativeExtra, { hitEl, images, styleMap = new Map(), visualViewport = null }) => {
    const sandbox = {
      window: { visualViewport },
      getComputedStyle: (el) => styleMap.get(el) ?? { display: 'block', visibility: 'visible', opacity: '1' },
      document: {
        images,
        elementFromPoint: (x, y) => (typeof hitEl === 'function' ? hitEl(x, y) : hitEl)
      }
    };
    const script = hr.htmlRenderInspectTappedImageScript(tapX, tapY, nativeExtra);
    return { script, raw: vm.runInNewContext(script, sandbox) };
  };

  const img1 = mkImg('https://example.com/1.png', { alt: 'First' });
  const linkImg = mkImg('https://example.com/link.png', { alt: 'Linked', blocked: true });
  const hiddenImg = mkImg('https://example.com/hidden.png', { alt: 'Hidden', rect: { width: 0, height: 0 } });
  const img2 = mkImg('data:image/png;base64,AAAA', { title: 'Second' });

  // Normal gallery tap with nativeExtra matching img2 omits duplicating img2 in JSON
  const { raw: rawGallery } = runInspect(40, 50, 'data:image/png;base64,AAAA', {
    hitEl: img2,
    images: [img1, linkImg, hiddenImg, img2]
  });
  const resolvedGallery = hr.resolveNativeHtmlRenderImageTap(4, 'data:image/png;base64,AAAA', JSON.stringify(rawGallery));
  assert.deepEqual(resolvedGallery, {
    images: [
      { src: 'https://example.com/1.png', name: 'First' },
      { src: 'data:image/png;base64,AAAA', name: 'Second' }
    ],
    index: 1
  });

  // Tapped image inside link/button/role=button/role=link returns { blocked: true } and is rejected
  const { raw: rawBlocked } = runInspect(10, 10, 'https://example.com/link.png', {
    hitEl: linkImg,
    images: [linkImg]
  });
  assert.deepEqual(JSON.parse(rawBlocked), { blocked: true });
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, 'https://example.com/link.png', JSON.stringify(rawBlocked)), undefined);

  // Tapped plain DIV returns { found: false } -> rejected when nativeExtra is empty
  const { raw: rawDiv } = runInspect(10, 10, '', {
    hitEl: { tagName: 'DIV', closest: () => null },
    images: [img1]
  });
  assert.deepEqual(JSON.parse(rawDiv), { found: false });
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(rawDiv)), undefined);

  // Hidden tapped IMG returns { found: false } -> rejected when nativeExtra is empty
  const { raw: rawHidden } = runInspect(10, 10, '', {
    hitEl: hiddenImg,
    images: [hiddenImg]
  });
  assert.deepEqual(JSON.parse(rawHidden), { found: false });
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(rawHidden)), undefined);

  // 4. Finding #16 (LOW) + Round 2 #1: 7 Mi-char inline data:image/png;base64,... opens cleanly via nativeExtra
  // without echoing/duplicating the 7 Mi-char string, while empty nativeExtra is strictly rejected
  const sevenMiBPayload = 'data:image/png;base64,' + 'A'.repeat(7 * 1024 * 1024 - 22);
  assert.equal(sevenMiBPayload.length, 7 * 1024 * 1024);
  assert.equal(hr.isSafeHtmlRenderImageSrc(sevenMiBPayload), true);

  const bigImg = mkImg(sevenMiBPayload, { alt: 'Huge Inline Chart' });
  const bigSibling = mkImg('data:image/png;base64,' + 'B'.repeat(6 * 1024 * 1024 - 22), { alt: 'Other Big' });

  // 4a. Empty nativeExtra is ALWAYS rejected by resolver even when JS returns a single-serialized 7 Mi-char data URI
  const { raw: rawBigNoNative } = runInspect(60, 80, '', {
    hitEl: bigImg,
    images: [bigSibling, bigImg]
  });
  assert.ok(rawBigNoNative.length < hr.HTML_RENDER_MAX_IMAGE_PAYLOAD_CHARS, 'serialized single fallback must fit under 12 Mi-char cap');
  assert.equal(
    rawBigNoNative.indexOf(sevenMiBPayload),
    rawBigNoNative.lastIndexOf(sevenMiBPayload),
    '7 Mi-char data URI must be serialized ONCE (never duplicated into src + images[0].src)'
  );
  assert.equal(hr.resolveNativeHtmlRenderImageTap(4, '', JSON.stringify(rawBigNoNative)), undefined);

  // 4b. With nativeExtra = 7 Mi-char data URI + oversized 6 Mi-char sibling -> compact fingerprint script & single-image response
  const { script: bigNativeSingleScript, raw: rawBigWithOversizedSibling } = runInspect(60, 80, sevenMiBPayload, {
    hitEl: bigImg,
    images: [bigSibling, bigImg]
  });
  assert.ok(bigNativeSingleScript.length < 16384, 'script must fingerprint huge nativeExtra instead of embedding 7 Mi-char literal');
  assert.ok(rawBigWithOversizedSibling.length < 1024, 'matching nativeExtra with oversized sibling should return compact single-image JSON');
  assert.equal(rawBigWithOversizedSibling.includes(sevenMiBPayload), false, 'matching nativeExtra must not echo 7 Mi-char data URI back');
  const parsedBigSingle = JSON.parse(rawBigWithOversizedSibling);
  assert.equal(parsedBigSingle.matchedNative, true);
  assert.equal(parsedBigSingle.images, undefined);
  assert.deepEqual(
    hr.resolveNativeHtmlRenderImageTap(4, sevenMiBPayload, JSON.stringify(rawBigWithOversizedSibling)),
    {
      images: [{ src: sevenMiBPayload, name: 'Huge Inline Chart' }],
      index: 0
    }
  );

  // 4c. With nativeExtra = 7 Mi-char data URI + small gallery sibling -> compact script & gallery response without echoing 7 Mi-char URI
  const { script: bigNativeScript, raw: rawBigWithNative } = runInspect(60, 80, sevenMiBPayload, {
    hitEl: bigImg,
    images: [img1, bigImg]
  });
  assert.ok(bigNativeScript.length < 16384, 'script must fingerprint huge nativeExtra instead of embedding 7 Mi-char literal');
  assert.ok(rawBigWithNative.length < 1024, 'matching nativeExtra should not echo 7 Mi-char data URI back over IPC');
  assert.equal(rawBigWithNative.includes(sevenMiBPayload), false, 'gallery payload must not echo 7 Mi-char data URI back');
  const resolvedBigWithNative = hr.resolveNativeHtmlRenderImageTap(4, sevenMiBPayload, JSON.stringify(rawBigWithNative));
  assert.deepEqual(resolvedBigWithNative, {
    images: [
      { src: 'https://example.com/1.png', name: 'First' },
      { src: sevenMiBPayload, name: 'Huge Inline Chart' }
    ],
    index: 1
  });

  // 4d. With nativeExtra = 7 Mi-char data URI + JS error/empty -> native fallback still opens cleanly
  assert.deepEqual(hr.resolveNativeHtmlRenderImageTap(4, sevenMiBPayload, ''), {
    images: [{ src: sevenMiBPayload, name: '图片' }],
    index: 0
  });
});

test('Astra #1/#15 + ThreadActivity integrations: HtmlRenderView removes javaScriptProxy, uses native getLastHitTest + tapGen, and ThreadActivity wires image/foreground/logo', async () => {
  const hrViewSrc = await readFile(new URL('../entry/src/main/ets/components/HtmlRenderView.ets', import.meta.url), 'utf8');

  // 5. Source checks: ZERO javaScriptProxy / bridge surface; native getLastHitTest + tapGen enforced
  assert.doesNotMatch(hrViewSrc, /javaScriptProxy/);
  assert.doesNotMatch(hrViewSrc, /registerJavaScriptProxy/);
  assert.doesNotMatch(hrViewSrc, /HtmlRenderBridgeProxy/);
  assert.doesNotMatch(hrViewSrc, /__t3HtmlBridge/);
  assert.doesNotMatch(hrViewSrc, /htmlRenderNativeOpenImageScript/);
  assert.match(hrViewSrc, /this\.controller\.getLastHitTest\(\)/);
  assert.match(hrViewSrc, /webview\.WebHitTestType\.Img/);
  assert.match(hrViewSrc, /nativeExtra\.length === 0 \|\| !isSafeHtmlRenderImageSrc\(nativeExtra\)/);
  assert.match(hrViewSrc, /tapGen !== this\.generation/);
  assert.match(hrViewSrc, /\.onPageBegin\(\(\) => \{\s*this\.handlePageBegin\(\);/);
  assert.match(hrViewSrc, /onLoadIntercept[\s\S]*?if \(mainFrame\) \{\s*this\.resetDocumentSession\(\);/);
  assert.match(hrViewSrc, /htmlRenderInspectTappedImageScript\(tapX,\s*tapY,\s*nativeExtra\)/);
  assert.match(hrViewSrc, /resolveNativeHtmlRenderImageTap\(hitType,\s*nativeExtra,\s*raw\)/);
  assert.match(hrViewSrc, /ThreadHtmlRenderCard[\s\S]*?onOpenImage:\s*\(request:\s*HtmlRenderImageRequest\)\s*=>\s*void/);
  assert.match(hrViewSrc, /onOpenImage:\s*this\.onOpenImage/);

  // Compile and test HtmlRenderWebView native hit-test + touch gating + generation guard directly
  const viewBodyStart = hrViewSrc.indexOf('  onOpenExternalLink:');
  const viewBodyEnd = hrViewSrc.indexOf('  private onDarkModeChange(');
  const viewSlice = hrViewSrc.slice(viewBodyStart, viewBodyEnd)
    .replace(/@State\s+/g, '')
    .replace(/private controller: webview\.WebviewController = new webview\.WebviewController\(\);/, 'public controller: any = { loadUrl() {}, getLastHitTest: () => ({ type: 7, extra: "" }), runJavaScript: async () => "" };');

  const { ViewHarness } = await import(data(compile(`
    import {
      harmonyHtmlRenderTheme,
      HTML_RENDER_IMAGE_TAP_MAX_DURATION_MS,
      HTML_RENDER_IMAGE_TAP_MAX_TRAVEL_VP,
      htmlRenderInspectTappedImageScript,
      htmlRenderThemeFragment,
      isSafeHtmlRenderImageSrc,
      resolveNativeHtmlRenderImageTap
    } from ${JSON.stringify(htmlRenderUrl)};
    const currentAppearance = 'light';
    const TouchType = { Down: 0, Up: 1, Move: 2, Cancel: 3 };
    const webview = {
      WebHitTestType: {
        EditText: 0,
        Email: 1,
        HttpAnchor: 2,
        HttpAnchorImg: 3,
        Img: 4,
        Map: 5,
        Phone: 6,
        Unknown: 7
      }
    };
    export class ViewHarness {
      uri = 'https://host.example/api/assets/1';
      nested = true;
      isHtmlRender = true;
      appearanceMode = 'light';
      systemColorMode = 1;
      scheduleProbe() {}
      ${viewSlice}
    }
  `)));

  const opened = [];
  let hitResult = { type: 7, extra: '' };
  let jsCalls = 0;
  let jsResponder = async () => '';
  const view = new ViewHarness();
  view.onOpenImage = req => opened.push(req);
  view.controller = {
    loadUrl() {},
    getLastHitTest: () => hitResult,
    runJavaScript: (script) => {
      jsCalls += 1;
      return jsResponder(script);
    }
  };
  view.aboutToAppear();
  view.loaded = true;

  const tap = async (x = 50, y = 50) => {
    view.handleTouchEvent({ type: 0, touches: [{ x, y }] });
    view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: x + 2, y: y + 1 }] });
    await Promise.resolve();
    await Promise.resolve();
  };

  // Ordinary page taps (Unknown=7, HttpAnchor=2, HttpAnchorImg=3, EditText=0) NEVER call JS or open viewer
  for (const nonImg of [
    { type: 7, extra: '' },
    { type: 2, extra: 'https://example.com/link' },
    { type: 3, extra: 'https://example.com/linked-img.png' },
    { type: 0, extra: '' }
  ]) {
    hitResult = nonImg;
    await tap();
  }
  assert.equal(jsCalls, 0, 'non-Img hit tests must not invoke runJavaScript');
  assert.equal(opened.length, 0);

  // isHtmlRender=false NEVER opens image viewer or runs hit-test JS
  view.isHtmlRender = false;
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  await tap();
  assert.equal(jsCalls, 0);
  assert.equal(opened.length, 0);
  view.isHtmlRender = true;

  // Drag > 16vp, multi-touch, TouchType.Cancel, and long press (> 450ms) rejected
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  view.handleTouchEvent({ type: 0, touches: [{ x: 10, y: 10 }] });
  view.handleTouchEvent({ type: 2, touches: [{ x: 40, y: 10 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 40, y: 10 }] });
  view.handleTouchEvent({ type: 0, touches: [{ x: 10, y: 10 }, { x: 20, y: 20 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 10, y: 10 }] });
  view.handleTouchEvent({ type: 0, touches: [{ x: 10, y: 10 }] });
  view.handleTouchEvent({ type: 3, touches: [] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 10, y: 10 }] });
  view.handleTouchEvent({ type: 0, touches: [{ x: 10, y: 10 }] });
  view.tapStartAt = Date.now() - 500;
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 10, y: 10 }] });
  assert.equal(jsCalls, 0);
  assert.equal(opened.length, 0);

  // Empty or unsafe nativeExtra aborts immediately without invoking JS
  for (const badExtra of ['', '   ', 'javascript:alert(1)', 'blob:https://example.com/1']) {
    hitResult = { type: 4, extra: badExtra };
    await tap();
  }
  assert.equal(jsCalls, 0);
  assert.equal(opened.length, 0);

  // Valid single-finger Img tap opens viewer with matched title
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  jsResponder = async () => JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Diagram' }));
  await tap();
  assert.equal(jsCalls, 1);
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0], { images: [{ src: 'https://example.com/pic.png', name: 'Diagram' }], index: 0 });

  // Spoofed JS response cannot hijack authoritative nativeExtra
  jsResponder = async () => JSON.stringify(JSON.stringify({ found: true, src: 'https://evil.example/hijack.png', name: 'Hijack' }));
  await tap();
  assert.equal(opened.length, 2);
  assert.deepEqual(opened[1], { images: [{ src: 'https://example.com/pic.png', name: '图片' }], index: 0 });

  // Blocked link/button-wrapped image suppresses viewer
  jsResponder = async () => JSON.stringify(JSON.stringify({ blocked: true }));
  await tap();
  assert.equal(opened.length, 2);

  // Stale in-flight runJavaScript from previous document generation is dropped after onUriChange
  let resolvePending;
  let rejectPending;
  jsResponder = () => new Promise((resolve, reject) => {
    resolvePending = resolve;
    rejectPending = reject;
  });
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  view.uri = 'https://host.example/api/assets/2';
  view.onUriChange();
  view.loaded = true;
  resolvePending(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Stale' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'stale tap promise across document generation change must be ignored');

  // Round 2 #1: Subsequent ordinary tap (non-Img hit-test) advances tapSeq before returning and invalidates earlier pending inspection
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const seqAfterFirstImgTap = view.tapSeq;
  const resolveImgTap1 = resolvePending;
  hitResult = { type: 7, extra: '' };
  await tap(80, 80);
  assert.ok(view.tapSeq > seqAfterFirstImgTap, 'ordinary non-Img tap must advance tapSeq before returning');
  resolveImgTap1(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After Ordinary Tap' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'earlier pending image inspection must not open viewer after subsequent ordinary tap');

  // Round 2 #1: Pending inspection rejection after subsequent ordinary tap also must not open fallback viewer
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const rejectImgTap = rejectPending;
  hitResult = { type: 2, extra: 'https://example.com/link' };
  await tap(90, 90);
  rejectImgTap(new Error('late rejection'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'rejected earlier image inspection must not open viewer after subsequent ordinary tap');

  // Round 2 #1: TouchType.Down alone immediately invalidates an in-flight inspection
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const resolveAfterDown = resolvePending;
  const seqBeforeDown = view.tapSeq;
  view.handleTouchEvent({ type: 0, touches: [{ x: 100, y: 100 }] });
  assert.ok(view.tapSeq > seqBeforeDown, 'TouchType.Down must immediately advance tapSeq');
  resolveAfterDown(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After Down' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'TouchType.Down must invalidate pending inspection');

  // Round 2 #1: TouchType.Cancel immediately invalidates an in-flight inspection
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const resolveAfterCancel = resolvePending;
  const seqBeforeCancel = view.tapSeq;
  view.handleTouchEvent({ type: 3, touches: [] });
  assert.ok(view.tapSeq > seqBeforeCancel, 'TouchType.Cancel must immediately advance tapSeq');
  resolveAfterCancel(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After Cancel' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'TouchType.Cancel must invalidate pending inspection');

  // Round 2 #1: Non-qualifying TouchType.Up (without active tap) also advances tapSeq before early return
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const resolveAfterBareUp = resolvePending;
  const seqBeforeBareUp = view.tapSeq;
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  assert.ok(view.tapSeq > seqBeforeBareUp, 'TouchType.Up must advance tapSeq even when gesture is not a qualifying tap');
  resolveAfterBareUp(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After Bare Up' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'unqualified TouchType.Up must invalidate pending inspection');

  // Round 2 #1: Direct inspectNativeImageTap with empty nativeExtra or isHtmlRender=false advances tapSeq before returning
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const resolveAfterEmptyExtra = resolvePending;
  const jsCallsBeforeEmpty = jsCalls;
  hitResult = { type: 4, extra: '' };
  view.inspectNativeImageTap(50, 50);
  assert.equal(jsCalls, jsCallsBeforeEmpty, 'empty nativeExtra must not invoke runJavaScript');
  resolveAfterEmptyExtra(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After Empty Extra' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'empty nativeExtra tap must invalidate earlier pending inspection');

  // Round 2 #1: Main-document onPageBegin invalidates pending inspection (advances generation & tapSeq, resets touch state)
  hitResult = { type: 4, extra: 'https://example.com/pic.png' };
  view.handleTouchEvent({ type: 0, touches: [{ x: 50, y: 50 }] });
  view.handleTouchEvent({ type: 1, touches: [], changedTouches: [{ x: 50, y: 50 }] });
  const resolveAfterPageBegin = resolvePending;
  const genBeforePageBegin = view.generation;
  const seqBeforePageBegin = view.tapSeq;
  view.tapActive = true;
  view.tapStartAt = Date.now();
  view.handlePageBegin();
  assert.ok(view.generation > genBeforePageBegin, 'onPageBegin must advance generation');
  assert.ok(view.tapSeq > seqBeforePageBegin, 'onPageBegin must advance tapSeq');
  assert.equal(view.tapActive, false, 'onPageBegin must reset tapActive');
  assert.equal(view.tapStartAt, 0, 'onPageBegin must reset tapStartAt');
  resolveAfterPageBegin(JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: 'Late After PageBegin' })));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(opened.length, 2, 'main-document onPageBegin must invalidate pending inspection');

  // Round 2 #1 + #16: 7 Mi-char data:image/png;base64,... nativeExtra still opens cleanly end-to-end through ViewHarness
  const sevenMiBDataUri = 'data:image/png;base64,' + 'A'.repeat(7 * 1024 * 1024 - 22);
  hitResult = { type: 4, extra: sevenMiBDataUri };
  jsResponder = async (script) => {
    assert.ok(script.length < 16384, 'ViewHarness script must use fingerprint for 7 Mi-char nativeExtra');
    return JSON.stringify(JSON.stringify({ found: true, matchedNative: true, name: '7MiB Chart' }));
  };
  await tap(40, 40);
  assert.equal(opened.length, 3);
  assert.deepEqual(opened[2], {
    images: [{ src: sevenMiBDataUri, name: '7MiB Chart' }],
    index: 0
  });

  // Verify ThreadActivity.ets Slice 5 + Slice 2 + Slice 6 #1 integrations
  const activitySrc = await readFile(new URL('../entry/src/main/ets/components/ThreadActivity.ets', import.meta.url), 'utf8');
  assert.match(activitySrc, /@StorageLink\('t3Foreground'\)\s*@Watch\('foregroundChanged'\)\s*foreground:\s*boolean\s*=\s*true;/);
  assert.match(activitySrc, /private foregroundChanged\(\): void[\s\S]*?if \(!this\.foreground\)[\s\S]*?this\.stopStream\(\)/);
  assert.match(activitySrc, /onOpenHtmlImage:\s*\(request:\s*HtmlRenderImageRequest\)\s*=>\s*void/);
  assert.match(activitySrc, /ThreadHtmlRenderCard\(\{[\s\S]*?onOpenImage:\s*this\.onOpenHtmlImage/);
  assert.match(activitySrc, /MessageWorkSlot[\s\S]*?onOpenHtmlImage:\s*\(request:\s*HtmlRenderImageRequest\)\s*=>\s*void[\s\S]*?onOpenHtmlImage:\s*this\.onOpenHtmlImage/);
  assert.match(activitySrc, /ThreadThinkingRow[\s\S]*?@Prop kind:\s*string\s*=\s*'thinking'[\s\S]*?@Prop providerDriver:\s*string\s*=\s*''[\s\S]*?@Prop providerModel:\s*string\s*=\s*''/);
  assert.match(activitySrc, /this\.kind === 'starting' && providerLogoKind\(this\.providerDriver, this\.providerModel\) !== 'none'[\s\S]*?ProviderLogo\(\{ driver: this\.providerDriver, model: this\.providerModel, logoSize: 15 \}\)/);
});
