import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, filePreviewUrl, filesUrl } from './load-core.mjs';
import * as Preview from '../entry/src/main/ets/protocol/Preview.ts';
import * as DevicePreview from '../entry/src/main/ets/protocol/DevicePreview.ts';

const FilePreview = await import(filePreviewUrl);
const Files = await import(filesUrl);

// ============================================================================
// 1. Delimited Preview: sep=;, BOM, quote-aware detector, surrogate truncation
// ============================================================================

test('filePreviewDelimiter resolves CSV/TSV by MIME type and extension matching upstream', () => {
  assert.equal(FilePreview.filePreviewDelimiter('anything.dat', 'text/csv'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('anything.dat', 'text/csv; charset=utf-8'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('report.csv', 'application/csv'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('report.CSV', 'application/vnd.ms-excel'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('report.xls', 'application/vnd.ms-excel'), null);
  assert.equal(FilePreview.filePreviewDelimiter('report.txt', 'application/csv'), null);
  assert.equal(FilePreview.filePreviewDelimiter('anything.dat', 'text/tab-separated-values'), '\t');
  assert.equal(FilePreview.filePreviewDelimiter('data.csv', 'text/plain'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('data.tsv', 'application/octet-stream'), '\t');
  assert.equal(FilePreview.filePreviewDelimiter('data.csv'), ',');
  assert.equal(FilePreview.filePreviewDelimiter('data.tsv'), '\t');
  assert.equal(FilePreview.filePreviewDelimiter('data.csv', 'application/json'), null);
  assert.equal(FilePreview.filePreviewDelimiter('notes.txt', 'text/plain'), null);
});

test('createCsvPreviewDetector handles sep=;, quoted sep=;, BOM, chunk splits, quotes, and ragged semicolons', () => {
  // sep=; with LF and CRLF, plus BOM
  for (const sample of ['sep=;\na;b\n1;2', '\uFEFFsep=;\r\na;b\r\n1;2', '"sep=;"\na;b\n1;2', '\uFEFF"SEP=;"\r\na;b']) {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push(sample), ';', 'expected ; for ' + JSON.stringify(sample));
  }

  // Chunked "sep=;" across chunk boundary waits for newline
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('"sep=;"'), undefined);
    assert.equal(det.push('\na;b\n1;2'), ';');
  }

  // Ordinary first field "sep=;",price MUST NOT trigger semicolon override
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('"sep=;",price\n1,2'), ',');
  }

  // stripBom = false keeps BOM char at offset 0 so \uFEFFsep=; is not treated as bare sep=; prefix
  {
    const det = FilePreview.createCsvPreviewDetector(false);
    const immediate = det.push('\uFEFFsep=;\na,b\n1,2');
    const resolved = immediate ?? det.finish(true);
    assert.equal(resolved, ',');
  }

  // Quote-aware tie-breaking: first field quoted followed by delimiter
  {
    const detSemi = FilePreview.createCsvPreviewDetector(true);
    assert.equal(detSemi.push('"a,b";"c,d"\n"1,2";"3,4"'), ';');

    const detComma = FilePreview.createCsvPreviewDetector(true);
    assert.equal(detComma.push('"a;b","c;d"\n"1;2","3;4"'), ',');
  }

  // Escaped double quotes inside quoted fields do not confuse delimiter detection
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('"a""b,c";"d""e"\n"1,2";"3,4"'), ';');
  }

  // Consistent commas vs consistent semicolons with interior quotes
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    const res = det.push('a;b,c\n"1,2";3,4\n') ?? det.finish(true);
    assert.equal(res, ';');
  }

  // Ragged semicolon file with zero commas
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('a;b;c\n1;2\n'), ';');
  }

  // CRLF split across chunks
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('a;b\r'), undefined);
    assert.equal(det.push('\n1;2\r\n'), ';');
  }

  // Partial incomplete sample (finish(false)) trusts comma-free semicolon header
  {
    const det = FilePreview.createCsvPreviewDetector(true);
    assert.equal(det.push('a;b;c\n1;2'), undefined);
    assert.equal(det.finish(false), ';');
  }
});

test('parseDelimitedPreviewStrict and parseDelimitedPreview enforce surrogate-pair-safe cell truncation and quote state', () => {
  // Semicolon CSV auto-detected in both strict and table parsers
  const semiCsv = '\uFEFFname;price;note\nWidget;12,50;"fast; reliable"\nGadget;9,99;ok\n';
  const strict = FilePreview.parseDelimitedPreviewStrict(semiCsv, ',');
  assert.equal(strict.delimiter, ';');
  assert.equal(strict.truncated, false);
  assert.deepEqual(strict.rows, [
    ['name', 'price', 'note'],
    ['Widget', '12,50', 'fast; reliable'],
    ['Gadget', '9,99', 'ok']
  ]);

  const table = FilePreview.parseDelimitedPreview(semiCsv, 'prices.csv');
  assert.equal(table.delimiter, ';');
  assert.deepEqual(table.headers, ['name', 'price', 'note']);
  assert.deepEqual(table.rows, [
    ['Widget', '12,50', 'fast; reliable'],
    ['Gadget', '9,99', 'ok']
  ]);
  assert.equal(table.truncated, false);

  // Surrogate-pair-safe maxCellLength truncation: 4 ASCII + 2-unit emoji = 6 code units; maxCellLength = 5 must NOT leave lone high surrogate
  const emojiCell = 'abcd😀tail';
  const trunc = FilePreview.parseDelimitedPreviewStrict('col\n' + emojiCell, ',', { maxCellLength: 5 });
  assert.equal(trunc.truncated, true);
  assert.equal(trunc.rows[1][0], 'abcd');
  assert.equal(trunc.rows[1][0].length, 4);

  // Exact fit with surrogate pair (3 ASCII + 2-unit emoji = 5 code units) is NOT truncated
  const exactFit = FilePreview.parseDelimitedPreviewStrict('col\nabc😀', ',', { maxCellLength: 5 });
  assert.equal(exactFit.truncated, false);
  assert.equal(exactFit.rows[1][0], 'abc😀');

  // Unterminated quote reports truncated = true
  const unclosed = FilePreview.parseDelimitedPreviewStrict('a,b\n"unterminated,val', ',');
  assert.equal(unclosed.truncated, true);

  // maxRows and maxColumns trigger truncation
  const capped = FilePreview.parseDelimitedPreviewStrict('a,b,c\n1,2,3\n4,5,6', ',', { maxRows: 2, maxColumns: 2 });
  assert.equal(capped.truncated, true);
  assert.deepEqual(capped.rows, [['a', 'b'], ['1', '2']]);

  // Leading blank lines skipped when stripBom: true, kept when stripBom: false
  const withBlanks = '\r\n\na,b\n1,2';
  assert.deepEqual(FilePreview.parseDelimitedPreviewStrict(withBlanks, ',', { stripBom: true }).rows, [['a', 'b'], ['1', '2']]);
  assert.equal(FilePreview.parseDelimitedPreviewStrict(withBlanks, ',', { stripBom: false }).rows[0][0], '');
});

// ============================================================================
// 2. Rich Media Extensions, Data URIs, and Files.ts MIME expansion
// ============================================================================

test('media preview helpers cover all workspace image/audio extensions, data URIs, and scheme rejection', () => {
  assert.deepEqual([...FilePreview.WORKSPACE_IMAGE_PREVIEW_EXTENSIONS], [
    '.apng', '.avif', '.bmp', '.gif', '.ico', '.heic', '.heif',
    '.jfif', '.jpeg', '.jpg', '.png', '.svg', '.tif', '.tiff', '.webp'
  ]);

  // Audio extensions
  const audioCases = [
    ['.mp3', 'audio/mpeg'],
    ['.wav', 'audio/wav'],
    ['.ogg', 'audio/ogg'],
    ['.oga', 'audio/ogg'],
    ['.flac', 'audio/flac'],
    ['.aac', 'audio/aac'],
    ['.m4a', 'audio/mp4'],
    ['.opus', 'audio/ogg'],
    ['.aiff', 'audio/aiff'],
    ['.webm-audio', 'audio/webm'],
    ['.weba', 'audio/webm']
  ];
  for (const [ext, expected] of audioCases) {
    assert.equal(FilePreview.audioMimeTypeFromExtension(ext), expected, ext);
    assert.equal(FilePreview.audioMimeTypeFromExtension(ext.toUpperCase()), expected, ext.toUpperCase());
    assert.equal(FilePreview.isWorkspaceAudioPreviewPath('/tracks/clip' + ext), true, ext);
    assert.equal(FilePreview.mediaKindFromPath('tracks/clip' + ext), 'audio', ext);
  }
  assert.equal(FilePreview.audioMimeTypeFromExtension('mp3'), null);
  assert.equal(FilePreview.audioMimeTypeFromExtension('.png'), null);
  assert.equal(FilePreview.isWorkspaceAudioPreviewPath('readme.md'), false);

  // Image extensions
  const imageCases = [
    ['.apng', 'image/apng'],
    ['.avif', 'image/avif'],
    ['.bmp', 'image/bmp'],
    ['.gif', 'image/gif'],
    ['.ico', 'image/x-icon'],
    ['.heic', 'image/heic'],
    ['.heif', 'image/heif'],
    ['.jfif', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.jpg', 'image/jpeg'],
    ['.png', 'image/png'],
    ['.svg', 'image/svg+xml'],
    ['.tif', 'image/tiff'],
    ['.tiff', 'image/tiff'],
    ['.webp', 'image/webp']
  ];
  for (const [ext, expected] of imageCases) {
    assert.equal(FilePreview.mediaMimeTypeFromExtension(ext), expected, ext);
    assert.equal(FilePreview.isWorkspaceImagePreviewPath('assets/pic' + ext.toUpperCase()), true, ext);
    assert.equal(FilePreview.mediaKindFromPath('assets/pic' + ext), 'image', ext);
  }

  // Video extensions
  assert.equal(FilePreview.mediaMimeTypeFromExtension('.mp4'), 'video/mp4');
  assert.equal(FilePreview.mediaMimeTypeFromExtension('.webm'), 'video/webm');
  assert.equal(FilePreview.mediaKindFromPath('https://cdn.example.com/v/demo.mov?t=1'), 'video');

  // mediaMimeType: data URIs, angle brackets, URLs, query/hash, decoding, hostname safety
  assert.equal(FilePreview.mediaMimeType('data:image/avif;base64,AAAA'), 'image/avif');
  assert.equal(FilePreview.mediaMimeType('data:AUDIO/OGG;base64,BBBB'), 'audio/ogg');
  assert.equal(FilePreview.mediaMimeType('data:video/webm;codecs=vp9,CCCC'), 'video/webm');
  assert.equal(FilePreview.mediaMimeType('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(FilePreview.mediaMimeType('<assets/my%20photo.jfif?v=2#top>'), 'image/jpeg');
  assert.equal(FilePreview.mediaMimeType('https://cdn.example.com/a/b/shot.heic?sig=1#hash'), 'image/heic');
  assert.equal(FilePreview.mediaMimeType('//cdn.example.com/audio/clip.opus?v=3'), 'audio/ogg');
  assert.equal(FilePreview.mediaMimeType('file:///Users/demo/anim.apng'), 'image/apng');
  assert.equal(FilePreview.mediaMimeType('https://looks-like-a.png'), null);
  assert.equal(FilePreview.mediaMimeType('https://'), null);
  assert.equal(FilePreview.mediaMimeType('assets/pic%ZZ.webp'), 'image/webp');

  // viewedImagePreviewPath: accepts local & file: paths, rejects remote schemes, CR/LF, >4096
  assert.equal(FilePreview.viewedImagePreviewPath('  /tmp/shot.avif  '), '/tmp/shot.avif');
  assert.equal(FilePreview.viewedImagePreviewPath('file:///Users/a/shot.heic'), 'file:///Users/a/shot.heic');
  assert.equal(FilePreview.viewedImagePreviewPath('C:\\Users\\a\\pic.jfif'), 'C:\\Users\\a\\pic.jfif');
  assert.equal(FilePreview.viewedImagePreviewPath('https://example.com/pic.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('http://example.com/pic.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('ftp://example.com/pic.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('a.png\nb.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('a.png\rb.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('a'.repeat(4093) + '.png'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath('a'.repeat(4092) + '.png'), 'a'.repeat(4092) + '.png');
  assert.equal(FilePreview.viewedImagePreviewPath('docs/readme.md'), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath(null), undefined);
  assert.equal(FilePreview.viewedImagePreviewPath(123), undefined);
});

test('Files.ts expanded MIME map recognizes all new image, audio, font, document, mermaid, mdx, and epub types', () => {
  assert.equal(Files.mimeType('a.apng'), 'image/apng');
  assert.equal(Files.mimeType('a.avif'), 'image/avif');
  assert.equal(Files.mimeType('a.jfif'), 'image/jpeg');
  assert.equal(Files.mimeType('a.heic'), 'image/heic');
  assert.equal(Files.mimeType('a.heif'), 'image/heif');
  assert.equal(Files.mimeType('a.tif'), 'image/tiff');
  assert.equal(Files.mimeType('a.tiff'), 'image/tiff');
  assert.equal(Files.isImage('photo.avif'), true);
  assert.equal(Files.isImage('photo.heic'), true);

  assert.equal(Files.mimeType('a.opus'), 'audio/ogg');
  assert.equal(Files.mimeType('a.flac'), 'audio/flac');
  assert.equal(Files.mimeType('a.oga'), 'audio/ogg');
  assert.equal(Files.mimeType('a.aiff'), 'audio/aiff');
  assert.equal(Files.mimeType('a.weba'), 'audio/webm');
  assert.equal(Files.isAudio('clip.flac'), true);
  assert.equal(Files.isAudio('clip.opus'), true);

  assert.equal(Files.mimeType('book.epub'), 'application/epub+zip');
  assert.equal(Files.isEpub('books/guide.EPUB'), true);
  assert.equal(Files.isEpub('books/guide.pdf'), false);

  assert.equal(Files.mimeType('post.mdx'), 'text/markdown');
  assert.equal(Files.isMarkdown('post.mdx'), true);
  assert.equal(Files.mimeType('flow.mmd'), 'text/vnd.mermaid');
  assert.equal(Files.mimeType('flow.mermaid'), 'text/vnd.mermaid');
  assert.equal(Files.mimeType('font.woff'), 'font/woff');
  assert.equal(Files.mimeType('font.woff2'), 'font/woff2');
  assert.equal(Files.mimeType('font.ttf'), 'font/ttf');
  assert.equal(Files.mimeType('font.otf'), 'font/otf');
  assert.equal(Files.mimeType('lab.ipynb'), 'application/x-ipynb+json');
  assert.equal(Files.mimeType('a.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(Files.mimeType('a.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(Files.mimeType('a.pptx'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(Files.mimeType('a.odt'), 'application/vnd.oasis.opendocument.text');
  assert.equal(Files.mimeType('a.ods'), 'application/vnd.oasis.opendocument.spreadsheet');
  assert.equal(Files.mimeType('a.odp'), 'application/vnd.oasis.opendocument.presentation');
});

// ============================================================================
// 3. EPUB Preview URL, Request Security, Sandbox WebView Guard
// ============================================================================

test('epubPreviewUrl, epubPreviewRequest, isEpub, and isAllowedEpubWebViewUrl enforce strict origin and path sandboxing', () => {
  assert.equal(FilePreview.isEpub('book.epub'), true);
  assert.equal(FilePreview.isEpub('book.bin', 'application/epub+zip'), true);
  assert.equal(FilePreview.isEpub('book.epub', 'application/octet-stream'), true);
  assert.equal(FilePreview.isEpub('book.epub', 'application/pdf'), false);

  // Valid round-trip
  const assetUri = 'https://host.example:3773/api/assets/abc-123.epub?token=sig_1&inline=1';
  const viewerUrl = FilePreview.epubPreviewUrl(assetUri, 'My Book Guide.epub');
  assert.ok(viewerUrl !== null);
  assert.ok(viewerUrl.startsWith('https://host.example:3773/epub-preview.html#'));

  const parsed = FilePreview.epubPreviewRequest(viewerUrl);
  assert.deepEqual(parsed, {
    src: assetUri,
    name: 'My Book Guide.epub'
  });

  // Default port normalization
  const defaultPortViewer = FilePreview.epubPreviewUrl('https://host.example:443/api/assets/a.epub', 'Book');
  assert.ok(defaultPortViewer && defaultPortViewer.startsWith('https://host.example/epub-preview.html#'));

  // Blocks userinfo, non-http(s), non-/api/assets/, and traversal in epubPreviewUrl
  for (const badUri of [
    'https://user:pass@host.example/api/assets/book.epub',
    'https://user@host.example/api/assets/book.epub',
    'javascript:alert(1)',
    'file:///api/assets/book.epub',
    'data:application/epub+zip;base64,AAAA',
    'https://host.example/other/book.epub',
    'https://host.example/api/assets/../../etc/passwd',
    'https://host.example/api/assets/%2e%2e/%2e%2e/etc/passwd'
  ]) {
    assert.equal(FilePreview.epubPreviewUrl(badUri, 'Book'), null, 'expected null for ' + badUri);
  }

  // Blocks traversal, encoded traversal, external origins, and userinfo in epubPreviewRequest
  for (const badViewer of [
    'https://host.example/epub-preview.html#file=%2Fapi%2Fassets%2F..%2F..%2Fetc%2Fpasswd&name=Evil',
    'https://host.example/epub-preview.html#file=%2Fapi%2Fassets%2F%252e%252e%2F%252e%252e%2Fsecret&name=Evil',
    'https://host.example/epub-preview.html#file=%2Fapi%2Fassets%2F..%5C..%5Csecret&name=Evil',
    'https://host.example/epub-preview.html#file=https%3A%2F%2Fevil.com%2Fapi%2Fassets%2Fbook.epub&name=Evil',
    'https://host.example/epub-preview.html#file=%2F%2Fevil.com%2Fapi%2Fassets%2Fbook.epub&name=Evil',
    'https://user@host.example/epub-preview.html#file=%2Fapi%2Fassets%2Fbook.epub&name=Evil',
    'https://host.example/epub-preview.html#name=NoFile',
    'javascript:alert(1)'
  ]) {
    assert.equal(FilePreview.epubPreviewRequest(badViewer), null, 'expected null for ' + badViewer);
  }

  // Surrogate-safe 300-char name clamping and empty fallback -> 'EPUB'
  const boundaryName = 'a'.repeat(299) + '📖' + 'extra';
  const boundaryUrl = FilePreview.epubPreviewUrl('https://host.example/api/assets/book.epub', boundaryName);
  const boundaryReq = FilePreview.epubPreviewRequest(boundaryUrl);
  assert.ok(boundaryReq !== null);
  assert.equal(boundaryReq.name, 'a'.repeat(299));
  assert.equal(boundaryReq.name.length, 299);

  const emptyNameUrl = FilePreview.epubPreviewUrl('https://host.example/api/assets/book.epub', '');
  assert.equal(FilePreview.epubPreviewRequest(emptyNameUrl)?.name, 'EPUB');

  // isAllowedEpubWebViewUrl sandbox enforcement
  const origin = 'https://host.example:3773';
  assert.equal(FilePreview.isAllowedEpubWebViewUrl(viewerUrl, origin), true);
  assert.equal(FilePreview.isAllowedEpubWebViewUrl(assetUri, origin), true);
  for (const blocked of [
    'https://host.example:3773/epub-preview.html',
    'https://host.example:3773/epub-preview.html#file=%2Fapi%2Fassets%2F..%2F..%2Fetc%2Fpasswd',
    'https://host.example:3773/api/assets/../../etc/passwd',
    'https://host.example:3773/other.html',
    'https://evil.example/epub-preview.html#file=%2Fapi%2Fassets%2Fbook.epub',
    'https://evil.example/api/assets/book.epub',
    'https://user@host.example:3773/api/assets/book.epub',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'about:blank'
  ]) {
    assert.equal(FilePreview.isAllowedEpubWebViewUrl(blocked, origin), false, 'expected blocked: ' + blocked);
  }
  assert.equal(FilePreview.isAllowedEpubWebViewUrl(viewerUrl, 'javascript:alert(1)'), false);
  assert.equal(FilePreview.isAllowedEpubWebViewUrl(viewerUrl, ''), false);
});

test('FilesPanel.ets wires sandboxed EPUB preview via epubPreviewUrl and onLoadIntercept guard', async () => {
  const src = await readFile(new URL('../entry/src/main/ets/components/FilesPanel.ets', import.meta.url), 'utf8');
  assert.ok(src.includes('epubPreviewUrl('));
  assert.ok(src.includes('isAllowedEpubWebViewUrl('));
  assert.ok(src.includes('struct EpubPreviewWebView'));
  assert.match(src, /\.onLoadIntercept\([\s\S]*?!isAllowedEpubWebViewUrl\(reqUrl,\s*this\.expectedOrigin\)/);
  assert.ok(src.includes('.fileAccess(false)'));
  assert.ok(src.includes('.geolocationAccess(false)'));
  assert.ok(src.includes('.multiWindowAccess(false)'));
});

// ============================================================================
// 4. Preview Capture Failure & Screenshot Attachment + PreviewPanel.ets
// ============================================================================

test('PreviewCaptureFailure parses tagged errors and formats localized Chinese messages for all 5 reasons', () => {
  const reasons = [
    'renderer-unavailable',
    'capture-unavailable',
    'capture-timeout',
    'recording-conflict',
    'capture-failed'
  ];
  const stages = ['screenshot', 'capture-page', 'recording-start'];

  for (const reason of reasons) {
    for (const stage of stages) {
      const msg = Preview.formatPreviewCaptureFailure(reason, stage);
      assert.equal(typeof msg, 'string');
      assert.ok(msg.length > 0);
      const parsed = Preview.parsePreviewCaptureFailure({
        _tag: 'PreviewCaptureFailure',
        reason,
        stage
      });
      assert.deepEqual(parsed, { reason, stage, message: msg });
    }
  }

  // Stage label reflected in timeout & failed messages
  assert.match(Preview.formatPreviewCaptureFailure('capture-timeout', 'screenshot'), /截图/);
  assert.match(Preview.formatPreviewCaptureFailure('capture-timeout', 'capture-page'), /页面捕获/);
  assert.match(Preview.formatPreviewCaptureFailure('capture-failed', 'recording-start'), /开始录屏/);
  assert.match(Preview.formatPreviewCaptureFailure('renderer-unavailable', 'screenshot'), /渲染器/);
  assert.match(Preview.formatPreviewCaptureFailure('capture-unavailable', 'screenshot'), /捕获画面不可用/);
  assert.match(Preview.formatPreviewCaptureFailure('recording-conflict', 'recording-start'), /录屏/);

  // Parses Effect Fail wrapper and JSON string form
  const wrapped = Preview.parsePreviewCaptureFailure({
    _tag: 'Fail',
    error: { _tag: 'PreviewCaptureFailure', reason: 'capture-timeout', stage: 'capture-page' }
  });
  assert.equal(wrapped?.reason, 'capture-timeout');
  assert.equal(wrapped?.stage, 'capture-page');

  const fromJson = Preview.parsePreviewCaptureFailure(
    JSON.stringify({ _tag: 'PreviewCaptureFailure', reason: 'recording-conflict', stage: 'recording-start' })
  );
  assert.equal(fromJson?.reason, 'recording-conflict');

  // Rejects unknown tag, reason, stage, or non-objects
  assert.equal(Preview.parsePreviewCaptureFailure({ _tag: 'OtherError', reason: 'capture-failed', stage: 'screenshot' }), undefined);
  assert.equal(Preview.parsePreviewCaptureFailure({ _tag: 'PreviewCaptureFailure', reason: 'unknown', stage: 'screenshot' }), undefined);
  assert.equal(Preview.parsePreviewCaptureFailure({ _tag: 'PreviewCaptureFailure', reason: 'capture-failed', stage: 'other' }), undefined);
  assert.equal(Preview.parsePreviewCaptureFailure('plain text'), undefined);
  assert.equal(Preview.parsePreviewCaptureFailure(null), undefined);
  assert.equal(Preview.parsePreviewCaptureFailure(undefined), undefined);
});

test('buildPreviewCaptureAttachment validates JPEG markers/size and encodes exact base64 data URI', () => {
  // Test all byte length mod 3 paddings (0, 1, 2)
  for (const middle of [[1, 2], [1, 2, 3], [1, 2, 3, 4], [0, 255, 128, 64, 32]]) {
    const raw = Uint8Array.from([0xff, 0xd8, ...middle, 0xff, 0xd9]);
    const att = Preview.buildPreviewCaptureAttachment(
      raw.buffer,
      { width: 390, height: 844 },
      'http://localhost:3000/dashboard',
      1700000000000
    );
    assert.equal(att.name, 'preview-1700000000000.jpg');
    assert.equal(att.mimeType, 'image/jpeg');
    assert.equal(att.width, 390);
    assert.equal(att.height, 844);
    assert.equal(att.pageUrl, 'http://localhost:3000/dashboard');
    assert.equal(att.capturedAt, 1700000000000);
    assert.ok(att.dataUri.startsWith('data:image/jpeg;base64,'));
    const decoded = Buffer.from(att.dataUri.slice('data:image/jpeg;base64,'.length), 'base64');
    assert.deepEqual(new Uint8Array(decoded), raw);
  }

  // Rejects invalid JPEGs, oversized buffer, invalid viewport
  assert.throws(() => Preview.buildPreviewCaptureAttachment(new ArrayBuffer(0), { width: 100, height: 100 }, ''));
  assert.throws(() => Preview.buildPreviewCaptureAttachment(Uint8Array.from([0x89, 0x50, 0x4e, 0x47]).buffer, { width: 100, height: 100 }, ''));
  assert.throws(() => Preview.buildPreviewCaptureAttachment(new ArrayBuffer(Preview.PREVIEW_MAX_FRAME_BYTES + 1), { width: 100, height: 100 }, ''));
  assert.throws(() => Preview.buildPreviewCaptureAttachment(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]).buffer, { width: 0, height: 100 }, ''));
});

test('PreviewPanel.ets captures current frame via onAttachCapture, handles localized errors, and clears buffers on disconnect', async () => {
  const previewUrl = new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url).href;
  const rawPanel = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  assert.ok(rawPanel.includes('截图附加到草稿'));
  assert.ok(rawPanel.includes('onAttachCapture: (attachment: PreviewCaptureAttachment) => Promise<boolean>'));

  const panelBody = rawPanel.split('  build() {')[0] + '}';
  const panelJs = panelBody
    .replace("import { image } from '@kit.ImageKit';", '')
    .replace("import { pasteboard } from '@kit.BasicServicesKit';", '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("import { PreviewStream } from '../services/PreviewStream';", 'class PreviewStream {}')
    .replace("'../protocol/Preview'", JSON.stringify(previewUrl))
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace('@Component\nexport struct PreviewPanel', 'export class PreviewPanel');
  const { PreviewPanel } = await import(data(compile(panelJs)));

  const panel = new PreviewPanel();
  const attached = [];
  panel.isCurrent = () => true;
  panel.onAttachCapture = async (att) => { attached.push(att); return true; };
  panel.address = 'http://localhost:5173/app';
  panel.viewport = { width: 1280, height: 800 };

  // No frame available -> localized capture-unavailable error
  await panel.captureCurrentFrame();
  assert.match(panel.error, /捕获画面不可用/);
  assert.equal(attached.length, 0);

  // Valid frame packed into JPEG -> calls onAttachCapture, caches only latest single buffer
  const fakeJpeg = Uint8Array.from([0xff, 0xd8, 0x01, 0x02, 0x03, 0xff, 0xd9]).buffer;
  panel.frame = { release: async () => {} };
  panel.latestFrameSeq = 1;
  panel.latestFrameSize = { width: 640, height: 480 };
  await panel.captureCurrentFrame(async () => fakeJpeg);
  assert.equal(panel.error, '');
  assert.equal(attached.length, 1);
  assert.equal(attached[0].width, 640);
  assert.equal(attached[0].height, 480);
  assert.equal(attached[0].pageUrl, 'http://localhost:5173/app');
  assert.ok(attached[0].dataUri.startsWith('data:image/jpeg;base64,'));
  assert.ok(panel.latestFrameBytes === fakeJpeg);

  // Failure tagged with PreviewCaptureFailure surfaces localized Chinese error
  panel.recordLatestFrameBytes(undefined);
  await panel.captureCurrentFrame(async () => {
    throw { _tag: 'PreviewCaptureFailure', reason: 'capture-timeout', stage: 'screenshot' };
  });
  assert.match(panel.error, /截图阶段超时/);

  // Disconnect / disappear clears latestFrameBytes to prevent memory leaks
  panel.recordLatestFrameBytes(fakeJpeg);
  panel.aboutToDisappear();
  assert.equal(panel.latestFrameBytes, undefined);
  assert.equal(panel.frame, undefined);
});

test('H2 regression: async JPEG encode of frame A never pollutes frame B cache and capture awaits async upload confirmation', async () => {
  const previewUrl = new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url).href;
  const rawPanel = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  const panelBody = rawPanel.split('  build() {')[0] + '}';
  const panelJs = panelBody
    .replace("import { image } from '@kit.ImageKit';", '')
    .replace("import { pasteboard } from '@kit.BasicServicesKit';", '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("import { PreviewStream } from '../services/PreviewStream';", 'class PreviewStream {}')
    .replace("'../protocol/Preview'", JSON.stringify(previewUrl))
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace('@Component\nexport struct PreviewPanel', 'export class PreviewPanel');
  const { PreviewPanel } = await import(data(compile(panelJs)));

  const panel = new PreviewPanel();
  panel.isCurrent = () => true;
  panel.foreground = true;
  panel.address = 'http://localhost:5173/demo';
  panel.viewport = { width: 800, height: 600 };

  const jpegA = Uint8Array.from([0xff, 0xd8, 0xaa, 0xaa, 0xff, 0xd9]).buffer;
  const jpegB = Uint8Array.from([0xff, 0xd8, 0xbb, 0xbb, 0xbb, 0xff, 0xd9]).buffer;
  let releasedA = 0;
  const frameA = { id: 'A', release: async () => { releasedA += 1; } };
  const frameB = { id: 'B', release: async () => {} };

  const attached = [];
  let resolveUploadA;
  let resolveUploadB;
  panel.onAttachCapture = (att) => {
    attached.push(att);
    return new Promise((resolve) => {
      if (attached.length === 1) resolveUploadA = resolve;
      else resolveUploadB = resolve;
    });
  };

  // Frame A arrives -> start capture A, pause during JPEG encoding
  panel.frame = frameA;
  panel.latestFrameSeq = 1;
  panel.latestFrameSize = { width: 400, height: 300 };
  panel.status = '实时画面';

  let resolvePackA;
  const captureA = panel.captureCurrentFrame((pm) => {
    assert.equal(pm, frameA);
    return new Promise((resolve) => { resolvePackA = resolve; });
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(panel.capturing, true);

  // While frame A is encoding, frame B arrives (same generation, new latestFrameSeq)
  panel.retiredFrame = panel.frame;
  panel.frame = frameB;
  panel.latestFrameSeq = 2;
  panel.latestFrameSize = { width: 1024, height: 768 };
  panel.latestFrameBytes = undefined;
  panel.cachedFrameBytesSeq = 0;
  panel.cachedFrameBytesSize = { width: 0, height: 0 };

  // Frame A finishes encoding -> must NOT write A's bytes into B's cache, and must stay capturing until upload confirms
  resolvePackA(jpegA);
  await new Promise((r) => setImmediate(r));
  assert.equal(panel.latestFrameBytes, undefined, 'stale encode from frame A must never populate cache for frame B');
  assert.equal(panel.cachedFrameBytesSeq, 0);
  assert.equal(attached.length, 1);
  assert.equal(attached[0].width, 400);
  assert.equal(attached[0].height, 300);
  assert.equal(panel.capturing, true, 'capturing must stay true until async upload settles');
  assert.notEqual(panel.status, '已将当前预览截图附加到草稿', 'must not claim success before upload confirms');

  // Confirm upload A -> now status updates and capturing clears
  resolveUploadA(true);
  await captureA;
  assert.equal(panel.capturing, false);
  assert.equal(panel.status, '已将当前预览截图附加到草稿');
  assert.equal(releasedA, 0, 'frame A still referenced as retiredFrame, not prematurely double-released');

  // Now capture frame B -> must encode frame B (NOT reuse frame A's bytes!) and reflect upload failure if rejected/false
  let packedFramesForB = [];
  const captureB = panel.captureCurrentFrame(async (pm) => {
    packedFramesForB.push(pm);
    return jpegB;
  });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(packedFramesForB, [frameB], 'frame B capture must pack frame B, not stale frame A cache');
  assert.equal(attached.length, 2);
  assert.equal(attached[1].width, 1024);
  assert.equal(attached[1].height, 768);
  assert.notEqual(attached[1].dataUri, attached[0].dataUri, 'frame B bytes must differ from frame A bytes');
  assert.deepEqual(
    new Uint8Array(Buffer.from(attached[1].dataUri.slice('data:image/jpeg;base64,'.length), 'base64')),
    new Uint8Array(jpegB)
  );
  assert.equal(panel.capturing, true);

  // Simulate upload failure returning false -> surfaces localized error and does NOT report success
  panel.status = '实时画面';
  resolveUploadB(false);
  await captureB;
  assert.equal(panel.capturing, false);
  assert.notEqual(panel.status, '已将当前预览截图附加到草稿');
  assert.ok(panel.error.length > 0, 'failed async upload must surface error');

  // Stale recordLatestFrameBytes with mismatched frameSeq is ignored
  panel.recordLatestFrameBytes(jpegA, 1);
  assert.equal(panel.cachedFrameBytesSeq, 2);
  assert.equal(panel.latestFrameBytes, jpegB);

  // Repeat capture on same frame that fails resets previous success status instead of leaving stale success text
  panel.status = '已将当前预览截图附加到草稿';
  panel.onAttachCapture = async () => false;
  await panel.captureCurrentFrame();
  assert.notEqual(panel.status, '已将当前预览截图附加到草稿', 'failed repeat capture must clear stale success status');
  assert.ok(panel.error.length > 0);
});

test('R3 High 2 (H2): frame-skip reconnect (disconnect(true)) + overlapping captures never prematurely or double release PixelMap', async () => {
  const previewUrl = new URL('../entry/src/main/ets/protocol/Preview.ts', import.meta.url).href;
  const rawPanel = await readFile(new URL('../entry/src/main/ets/components/PreviewPanel.ets', import.meta.url), 'utf8');
  const panelBody = rawPanel.split('  build() {')[0] + '}';
  const panelJs = panelBody
    .replace("import { image } from '@kit.ImageKit';", '')
    .replace("import { pasteboard } from '@kit.BasicServicesKit';", '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("import { PreviewStream } from '../services/PreviewStream';", 'class PreviewStream {}')
    .replace("'../protocol/Preview'", JSON.stringify(previewUrl))
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace('@Component\nexport struct PreviewPanel', 'export class PreviewPanel');
  const { PreviewPanel } = await import(data(compile(panelJs)));

  const panel = new PreviewPanel();
  panel.isCurrent = () => true;
  panel.foreground = true;
  panel.address = 'http://localhost:5173/reconnect';
  panel.viewport = { width: 800, height: 600 };
  panel.onAttachCapture = async () => true;

  let releasesA = 0;
  let releasesB = 0;
  const frameA = { id: 'A', release: async () => { releasesA += 1; } };
  const frameB = { id: 'B', release: async () => { releasesB += 1; } };
  const frameC = { id: 'C', release: async () => {} };
  const jpegA = Uint8Array.from([0xff, 0xd8, 0xaa, 0xff, 0xd9]).buffer;

  // Frame A is displayed; capture 1 begins encoding A and pauses
  panel.frame = frameA;
  panel.latestFrameSeq = 1;
  panel.latestFrameSize = { width: 800, height: 600 };
  let resolvePack1;
  const cap1 = panel.captureCurrentFrame(() => new Promise((r) => { resolvePack1 = r; }));
  await new Promise((r) => setImmediate(r));
  assert.equal(panel.pinnedFrames.get(frameA), 1);

  // Oversized frame skip reconnect calls disconnect(true): keeps frame A, clears capturing
  panel.disconnect(true);
  assert.equal(panel.frame, frameA);
  assert.equal(panel.capturing, false);
  assert.equal(releasesA, 0, 'disconnect(true) must not release pinned frame A');

  // Capture 2 starts on the same kept frame A while capture 1 is still encoding
  let resolvePack2;
  const cap2 = panel.captureCurrentFrame(() => new Promise((r) => { resolvePack2 = r; }));
  await new Promise((r) => setImmediate(r));
  assert.equal(panel.pinnedFrames.get(frameA), 2);

  // New frames B then C arrive, evicting frame A from both frame and retiredFrame
  const evict1 = panel.retiredFrame;
  panel.retiredFrame = panel.frame;
  panel.frame = frameB;
  panel.releaseIfUnpinned(evict1);
  const evict2 = panel.retiredFrame;
  panel.retiredFrame = panel.frame;
  panel.frame = frameC;
  panel.releaseIfUnpinned(evict2);
  assert.equal(evict2, frameA);
  assert.equal(releasesA, 0, 'frame A MUST NOT be released while captures 1 and 2 are encoding it');

  // Capture 1 finishes first -> ref-count drops 2 -> 1, still must NOT release A
  resolvePack1(jpegA);
  await cap1;
  assert.equal(panel.pinnedFrames.get(frameA), 1);
  assert.equal(releasesA, 0, 'frame A MUST NOT be released until last capture completes');

  // Capture 2 finishes -> ref-count drops 1 -> 0 -> frame A released EXACTLY ONCE
  resolvePack2(jpegA);
  await cap2;
  assert.equal(panel.pinnedFrames.size, 0);
  assert.equal(releasesA, 1, 'frame A must be released exactly once after all encodes finish');
  assert.equal(releasesB, 0);
});

// ============================================================================
// 5. Device Session openedAs & Merged easHosts / simlockHosts
// ============================================================================

test('parseDeviceSession and formatDeviceSessionLabel preserve and display openedAs cleanly', () => {
  const withOpenedAs = DevicePreview.parseDeviceSession({
    threadId: 'thr_1',
    hostId: 'local',
    deviceId: 'emulator-5554',
    openedAs: 'Pixel_8_API_35',
    platform: 'android',
    openedAt: '2026-12-22T00:00:00Z'
  });
  assert.deepEqual(withOpenedAs, {
    threadId: 'thr_1',
    hostId: 'local',
    deviceId: 'emulator-5554',
    openedAs: 'Pixel_8_API_35',
    platform: 'android',
    openedAt: '2026-12-22T00:00:00Z'
  });

  // Absent / empty / invalid openedAs omitted cleanly
  const withoutOpenedAs = DevicePreview.parseDeviceSession({
    threadId: 'thr_1',
    hostId: 'local',
    deviceId: 'sim-1',
    platform: 'ios',
    openedAt: '2026-12-22T00:00:00Z'
  });
  assert.equal('openedAs' in withoutOpenedAs, false);

  const blankOpenedAs = DevicePreview.parseDeviceSession({
    threadId: 'thr_1',
    hostId: 'local',
    deviceId: 'sim-1',
    openedAs: '   ',
    platform: 'ios',
    openedAt: '2026-12-22T00:00:00Z'
  });
  assert.equal(blankOpenedAs.openedAs, undefined);

  const controlOpenedAs = DevicePreview.parseDeviceSession({
    threadId: 'thr_1',
    hostId: 'local',
    deviceId: 'sim-1',
    openedAs: 'bad\nname',
    platform: 'ios',
    openedAt: '2026-12-22T00:00:00Z'
  });
  assert.equal(controlOpenedAs.openedAs, undefined);

  // Invalid session payloads throw
  assert.throws(() => DevicePreview.parseDeviceSession({ threadId: '', hostId: 'local', deviceId: 'sim-1', platform: 'ios', openedAt: '' }));
  assert.throws(() => DevicePreview.parseDeviceSession({ threadId: 'thr_1', hostId: 'local', deviceId: 'sim-1', platform: 'web', openedAt: '' }));

  // formatDeviceSessionLabel
  const choices = [
    {
      hostId: 'local', id: 'emulator-5554', platform: 'android', name: 'Pixel 8',
      version: '15', booted: true, physical: false, hostLabel: 'This Mac', hostKind: 'local', supported: true, reason: ''
    },
    {
      hostId: 'local', id: 'sim-1', platform: 'ios', name: 'iPhone 16 Pro',
      version: '18.2', booted: true, physical: false, hostLabel: 'This Mac', hostKind: 'local', supported: true, reason: ''
    }
  ];
  assert.equal(DevicePreview.formatDeviceSessionLabel(withOpenedAs, choices), 'Pixel 8 (Pixel_8_API_35)');
  assert.equal(DevicePreview.formatDeviceSessionLabel(withoutOpenedAs, choices), 'iPhone 16 Pro');
  assert.equal(
    DevicePreview.formatDeviceSessionLabel({ ...withOpenedAs, openedAs: 'emulator-5554' }, choices),
    'Pixel 8'
  );
  assert.equal(
    DevicePreview.formatDeviceSessionLabel(withOpenedAs, []),
    'emulator-5554 (Pixel_8_API_35)'
  );
});

test('deviceChoices merges optional easHosts and simlockHosts backward-compatibly', () => {
  const localHosts = [{ id: 'local', label: 'This Mac', kind: 'local' }];
  const easHosts = [{ id: 'expo-1', label: 'Expo Cloud', kind: 'eas' }];
  const simlockHosts = [{ id: 'sim-gw', label: 'Simlock Pool', kind: 'simlock' }];
  const devices = [
    { hostId: 'local', id: 'ios-1', platform: 'ios', name: 'iPhone 16', version: '18', booted: true, physical: false },
    { hostId: 'expo-1', id: 'eas-1', platform: 'ios', name: 'EAS iPhone', version: '18', booted: true, physical: false },
    { hostId: 'sim-gw', id: 'pool-1', platform: 'ios', name: 'Pool iPhone', version: '18', booted: true, physical: false }
  ];

  // 4-arg merged call resolves all 3 host kinds cleanly
  const merged = DevicePreview.deviceChoices(devices, localHosts, easHosts, simlockHosts);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].hostKind, 'local');
  assert.equal(merged[0].supported, true);
  assert.equal(merged[1].hostKind, 'eas');
  assert.equal(merged[1].hostLabel, 'Expo Cloud');
  assert.equal(merged[1].supported, false);
  assert.match(merged[1].reason, /WebRTC/);
  assert.equal(merged[2].hostKind, 'simlock');
  assert.equal(merged[2].hostLabel, 'Simlock Pool');
  assert.equal(merged[2].supported, false);
  assert.match(merged[2].reason, /WebRTC/);

  // Duplicate host ID across hosts & easHosts is rejected
  assert.throws(() => DevicePreview.deviceChoices([], localHosts, [{ id: 'local', label: 'Dup', kind: 'eas' }]));

  // Legacy 2-arg call remains intact
  const legacy = DevicePreview.deviceChoices([devices[0]], localHosts);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].supported, true);
});

test('DevicePreviewPanel.ets reads openedAs and merges easHosts/simlockHosts via deviceChoices', async () => {
  const protocolUrl = new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url).href;
  const raw = await readFile(new URL('../entry/src/main/ets/components/DevicePreviewPanel.ets', import.meta.url), 'utf8');
  assert.ok(raw.includes('deviceChoices('));
  assert.ok(raw.includes('parseDeviceSession('));
  assert.ok(raw.includes('formatDeviceSessionLabel('));
  assert.ok(raw.includes('effectiveOpenedAs()'));

  const body = raw.split('  build() {')[0] + '}';
  const js = body
    .replace("import { image } from '@kit.ImageKit';", '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("import { DevicePreviewStream } from '../services/DevicePreviewStream';", 'class DevicePreviewStream {}')
    .replace("'../protocol/DevicePreview'", JSON.stringify(protocolUrl))
    .replace(/@(?:Prop|State)\s+/g, '')
    .replace(/@(?:StorageLink|Watch)\([^)]*\)\s*/g, '')
    .replace('@Component\nexport struct DevicePreviewPanel', 'export class DevicePreviewPanel');
  const { DevicePreviewPanel } = await import(data(compile(js)));

  const panel = new DevicePreviewPanel();
  panel.hostLabel = 'This Mac';
  panel.deviceId = 'emulator-5554';
  const choices = panel.applyDeviceStatePayload({
    hosts: [{ id: 'local', label: 'This Mac', kind: 'local' }],
    easHosts: [{ id: 'eas-cloud', label: 'Expo', kind: 'eas' }],
    simlockHosts: [{ id: 'simlock-1', label: 'Pool', kind: 'simlock' }],
    devices: [
      { hostId: 'local', id: 'emulator-5554', platform: 'android', name: 'Pixel 8', version: '15', booted: true, physical: false },
      { hostId: 'eas-cloud', id: 'eas-sim', platform: 'ios', name: 'Cloud Sim', version: '18', booted: true, physical: false },
      { hostId: 'simlock-1', id: 'pool-sim', platform: 'ios', name: 'Pool Sim', version: '18', booted: true, physical: false }
    ],
    sessions: [
      { threadId: 'thr_1', hostId: 'local', deviceId: 'emulator-5554', openedAs: 'Pixel_8_API_35', platform: 'android', openedAt: '2026-12-22T00:00:00Z' }
    ]
  }, 'thr_1');

  assert.equal(choices.length, 3);
  assert.equal(choices[1].hostKind, 'eas');
  assert.equal(choices[2].hostKind, 'simlock');
  assert.equal(panel.effectiveOpenedAs(), 'Pixel_8_API_35');
  assert.equal(panel.displayTitle(), 'Pixel 8 (Pixel_8_API_35)');
  assert.equal(panel.displaySubtitle(), 'This Mac · 打开自 Pixel_8_API_35');

  // When openedAs equals deviceId, badge/hint is suppressed
  panel.applyDeviceSessionPayload({
    threadId: 'thr_1', hostId: 'local', deviceId: 'emulator-5554', openedAs: 'emulator-5554', platform: 'android', openedAt: '2026-12-22T00:00:00Z'
  });
  assert.equal(panel.effectiveOpenedAs(), '');
  assert.equal(panel.displaySubtitle(), 'This Mac');
});
