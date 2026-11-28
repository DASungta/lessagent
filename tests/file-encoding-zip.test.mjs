import test from 'node:test';
import assert from 'node:assert/strict';
import { filePreviewUrl, filesUrl, markdownUrl } from './load-core.mjs';
import { RpcClient, RpcFailure, inspectFailureReason } from '../entry/src/main/ets/protocol/Wire.ts';

const FilePreview = await import(filePreviewUrl);
const Files = await import(filesUrl);
const Markdown = await import(markdownUrl);

test('Wire extracts ProjectReadFileError.failure and Files.isProjectReadFileBinaryError filters strictly', async () => {
  const inspected = inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'ProjectReadFileError',
      failure: 'binary_file',
      message: 'File is binary'
    }
  });
  assert.equal(inspected.tag, 'ProjectReadFileError');
  assert.equal(inspected.failure, 'binary_file');
  assert.equal(inspected.message, 'File is binary');

  // Invalid failure strings are ignored cleanly.
  const invalidFailure = inspectFailureReason({
    _tag: 'Fail',
    error: {
      _tag: 'ProjectReadFileError',
      failure: 'Not Valid!'
    }
  });
  assert.equal(invalidFailure.failure, '');

  // End-to-end RpcClient rejects with RpcFailure carrying errorFailure.
  const sent = [];
  const rpc = new RpcClient({ send: async (frame) => { sent.push(JSON.parse(frame)); } });
  const pending = rpc.request('projects.readFile', { cwd: '/repo', relativePath: 'gbk.txt' });
  const requestId = sent[0].id;
  rpc.receive(JSON.stringify({
    _tag: 'Exit',
    requestId,
    exit: {
      _tag: 'Failure',
      cause: {
        _id: 'Cause',
        reasons: [{
          _tag: 'Fail',
          error: {
            _tag: 'ProjectReadFileError',
            failure: 'binary_file'
          }
        }]
      }
    }
  }));

  let caught;
  try {
    await pending;
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof RpcFailure);
  assert.equal(caught.errorTag, 'ProjectReadFileError');
  assert.equal(caught.errorFailure, 'binary_file');
  assert.equal(Files.isProjectReadFileBinaryError(caught), true);

  // Raw object form supported for test harnesses.
  assert.equal(Files.isProjectReadFileBinaryError({ _tag: 'ProjectReadFileError', failure: 'binary_file' }), true);
  assert.equal(Files.isProjectReadFileBinaryError({ errorTag: 'ProjectReadFileError', errorFailure: 'binary_file' }), true);

  // Must return false for other ProjectReadFileError failures, permission/connection errors, and primitives.
  for (const failure of ['workspace_path_outside_root', 'resolved_path_outside_root', 'path_not_file', 'operation_failed', '']) {
    const otherErr = new RpcFailure('denied', true, 'ProjectReadFileError', '', '', '', '', failure);
    assert.equal(Files.isProjectReadFileBinaryError(otherErr), false, 'unexpected true for ' + failure);
    assert.equal(Files.isProjectReadFileBinaryError({ _tag: 'ProjectReadFileError', failure }), false);
  }
  assert.equal(Files.isProjectReadFileBinaryError(new RpcFailure('forbidden', true, 'EnvironmentAuthorizationError', 'missing_scope')), false);
  assert.equal(Files.isProjectReadFileBinaryError(new RpcFailure('disconnected', false)), false);
  assert.equal(Files.isProjectReadFileBinaryError(new Error('binary_file')), false);
  assert.equal(Files.isProjectReadFileBinaryError('binary_file'), false);
  assert.equal(Files.isProjectReadFileBinaryError(undefined), false);
  assert.equal(Files.isProjectReadFileBinaryError(null), false);
  assert.equal(Files.isProjectReadFileBinaryError([]), false);
});

test('decodeTextPreviewBytes decodes UTF-8, UTF-8 BOM, 2-byte GBK, and 4-byte GB18030 accurately', () => {
  // Valid UTF-8 with CJK + emoji.
  const utf8Bytes = new TextEncoder().encode('Hello 你好 🚀');
  const utf8 = FilePreview.decodeTextPreviewBytes(utf8Bytes);
  assert.deepEqual(utf8, {
    text: 'Hello 你好 🚀',
    encoding: 'utf-8',
    hadBom: false,
    truncated: false
  });

  // UTF-8 with BOM: stripped on raw bytes before decoding.
  const bomPayload = new TextEncoder().encode('# 标题\n正文');
  const utf8BomBytes = new Uint8Array(3 + bomPayload.length);
  utf8BomBytes.set([0xef, 0xbb, 0xbf], 0);
  utf8BomBytes.set(bomPayload, 3);
  const utf8Bom = FilePreview.decodeTextPreviewBytes(utf8BomBytes);
  assert.deepEqual(utf8Bom, {
    text: '# 标题\n正文',
    encoding: 'utf-8-bom',
    hadBom: true,
    truncated: false
  });
  assert.equal(utf8Bom.text.startsWith('\uFEFF'), false);

  // Defensive BOM strip when a platform decoder somehow emits a single leading \uFEFF.
  const quirkyBom = FilePreview.decodeTextPreviewBytes(utf8BomBytes, {
    encoding: 'utf-8',
    decode: (_enc, raw) => '\uFEFF' + new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw)
  });
  assert.equal(quirkyBom.text, '# 标题\n正文');
  assert.equal(quirkyBom.encoding, 'utf-8-bom');
  assert.equal(quirkyBom.hadBom, true);

  // 2-byte GBK: "你好世界"
  const gbkBytes = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3, 0xca, 0xc0, 0xbd, 0xe7]);
  const gbk = FilePreview.decodeTextPreviewBytes(gbkBytes);
  assert.deepEqual(gbk, {
    text: '你好世界',
    encoding: 'gb18030',
    hadBom: false,
    truncated: false
  });

  // 4-byte GB18030: U+20000 (𠀀 = 95 32 82 36), U+20001 (𠀁 = 95 32 82 37), Euro (80), and 2-byte CJK
  const gb18030Bytes = new Uint8Array([0x95, 0x32, 0x82, 0x36, 0x95, 0x32, 0x82, 0x37, 0x80, 0xc4, 0xe3]);
  const gb18030 = FilePreview.decodeTextPreviewBytes(gb18030Bytes);
  assert.deepEqual(gb18030, {
    text: '𠀀𠀁€你',
    encoding: 'gb18030',
    hadBom: false,
    truncated: false
  });

  // Empty buffer succeeds cleanly.
  assert.deepEqual(FilePreview.decodeTextPreviewBytes(new Uint8Array(0)), {
    text: '',
    encoding: 'utf-8',
    hadBom: false,
    truncated: false
  });
});

test('decodeTextPreviewBytes rejects NUL bytes and corrupted binary sequences across all modes', () => {
  const withNul = new Uint8Array([0x41, 0x42, 0x00, 0x43]);
  for (const encoding of ['auto', 'utf-8', 'gb18030']) {
    assert.throws(() => FilePreview.decodeTextPreviewBytes(withNul, { encoding }), /二进制/);
  }

  // UTF-16LE with BOM + NUL rejected immediately.
  const utf16Le = new Uint8Array([0xff, 0xfe, 0x41, 0x00]);
  assert.throws(() => FilePreview.decodeTextPreviewBytes(utf16Le), /二进制/);

  // Corrupted bytes invalid in both UTF-8 and GB18030 (no NUL).
  const invalidBoth = new Uint8Array([0xff, 0xfe, 0xff]);
  assert.throws(() => FilePreview.decodeTextPreviewBytes(invalidBoth), /二进制|编码/);
  assert.throws(() => FilePreview.decodeTextPreviewBytes(invalidBoth, { encoding: 'utf-8' }), /UTF-8/);
  assert.throws(() => FilePreview.decodeTextPreviewBytes(invalidBoth, { encoding: 'gb18030' }), /GB18030/);
});

test('decodeTextPreviewBytes handles truncated multi-byte boundaries with stream:true and manual overrides', () => {
  // Truncated UTF-8: "你好" is 6 bytes; cap at 5 bytes leaves incomplete trailing sequence.
  const utf8Full = new TextEncoder().encode('你好');
  const utf8Trunc = FilePreview.decodeTextPreviewBytes(utf8Full, { maxBytes: 5 });
  assert.deepEqual(utf8Trunc, {
    text: '你',
    encoding: 'utf-8',
    hadBom: false,
    truncated: true
  });

  // Same 5 bytes without truncation flag MUST reject incomplete trailing sequence.
  assert.throws(() => FilePreview.decodeTextPreviewBytes(utf8Full.subarray(0, 5)), /二进制|编码/);
  assert.equal(FilePreview.decodeTextPreviewBytes(utf8Full.subarray(0, 5), { truncated: true }).text, '你');

  // Truncated 2-byte GBK: "你好" is 4 bytes; cap at 3 bytes -> "你".
  const gbkFull = new Uint8Array([0xc4, 0xe3, 0xba, 0xc3]);
  const gbkTrunc = FilePreview.decodeTextPreviewBytes(gbkFull, { maxBytes: 3 });
  assert.deepEqual(gbkTrunc, {
    text: '你',
    encoding: 'gb18030',
    hadBom: false,
    truncated: true
  });

  // Truncated 4-byte GB18030: "你𠀀" is 2 + 4 = 6 bytes; cap at 5 bytes -> "你".
  const gb4Full = new Uint8Array([0xc4, 0xe3, 0x95, 0x32, 0x82, 0x36]);
  const gb4Trunc = FilePreview.decodeTextPreviewBytes(gb4Full, { maxBytes: 5 });
  assert.deepEqual(gb4Trunc, {
    text: '你',
    encoding: 'gb18030',
    hadBom: false,
    truncated: true
  });

  // Manual override: GBK bytes forced as UTF-8 must fail with Chinese UTF-8 message.
  assert.throws(() => FilePreview.decodeTextPreviewBytes(gbkFull, { encoding: 'utf-8' }), /UTF-8/);

  // Manual override: UTF-8 bytes invalid in GB18030 forced as GB18030 must fail with Chinese GB18030 message.
  const utf8InvalidInGb = new Uint8Array([0xe4, 0xb8, 0xad]); // "中" in UTF-8: 3 bytes, trailing 0xad alone invalid in GB18030
  assert.throws(() => FilePreview.decodeTextPreviewBytes(utf8InvalidInGb, { encoding: 'gb18030' }), /GB18030/);

  // Manual override: GB18030 on valid GBK succeeds and passes stream flag through custom decoder.
  const calls = [];
  const custom = FilePreview.decodeTextPreviewBytes(gbkFull, {
    encoding: 'gb18030',
    truncated: true,
    decode: (enc, buf, stream) => {
      calls.push({ enc, length: buf.length, stream });
      return new TextDecoder(enc, { fatal: true, ignoreBOM: true }).decode(buf, { stream });
    }
  });
  assert.equal(custom.text, '你好');
  assert.equal(custom.encoding, 'gb18030');
  assert.equal(custom.truncated, true);
  assert.deepEqual(calls, [{ enc: 'gb18030', length: 4, stream: true }]);
});

test('ZIP 50 MiB cap: parseContentLengthHeader, checkZipPreviewByteLength, and parseZipEntries', () => {
  assert.equal(FilePreview.FILE_TEXT_PREVIEW_MAX_BYTES, 1024 * 1024);
  assert.equal(FilePreview.ZIP_PREVIEW_MAX_BYTES, 50 * 1024 * 1024);

  assert.equal(FilePreview.parseContentLengthHeader({ 'Content-Length': '52428801' }), 52428801);
  assert.equal(FilePreview.parseContentLengthHeader({ 'content-length': ' 1024 ' }), 1024);
  assert.equal(FilePreview.parseContentLengthHeader({ 'CONTENT-LENGTH': '0' }), 0);
  assert.equal(FilePreview.parseContentLengthHeader({ 'Content-Length': 2048 }), 2048);
  assert.equal(FilePreview.parseContentLengthHeader({ 'Content-Length': ['4096'] }), 4096);

  for (const bad of [
    undefined,
    null,
    [],
    {},
    { 'Content-Length': '' },
    { 'Content-Length': '   ' },
    { 'Content-Length': '-1' },
    { 'Content-Length': '12.5' },
    { 'Content-Length': '123abc' },
    { 'Content-Length': '10, 10' },
    { 'Content-Length': '999999999999999999999999' },
    { 'Content-Length': ['10', '20'] },
    { 'Content-Length': '10', 'content-length': '20' }
  ]) {
    assert.equal(FilePreview.parseContentLengthHeader(bad), undefined, 'expected undefined for ' + JSON.stringify(bad));
  }

  // Exact boundary (50 MiB) is allowed; 50 MiB + 1 throws ZipPreviewTooLargeError.
  assert.doesNotThrow(() => FilePreview.checkZipPreviewByteLength(undefined));
  assert.doesNotThrow(() => FilePreview.checkZipPreviewByteLength(0));
  assert.doesNotThrow(() => FilePreview.checkZipPreviewByteLength(FilePreview.ZIP_PREVIEW_MAX_BYTES));
  assert.throws(
    () => FilePreview.checkZipPreviewByteLength(FilePreview.ZIP_PREVIEW_MAX_BYTES + 1),
    (err) => err instanceof FilePreview.ZipPreviewTooLargeError &&
      FilePreview.isZipPreviewTooLargeError(err) &&
      err.maxBytes === FilePreview.ZIP_PREVIEW_MAX_BYTES &&
      err.actualBytes === FilePreview.ZIP_PREVIEW_MAX_BYTES + 1
  );

  // Defense-in-depth in parseZipEntries rejects buffers > 50 MiB before scanning bytes.
  const oversized = new ArrayBuffer(FilePreview.ZIP_PREVIEW_MAX_BYTES + 1);
  assert.throws(
    () => FilePreview.parseZipEntries(oversized),
    (err) => FilePreview.isZipPreviewTooLargeError(err)
  );
  assert.equal(FilePreview.isZipPreviewTooLargeError(new Error('other')), false);
  assert.equal(FilePreview.isZipPreviewTooLargeError({ name: 'ZipPreviewTooLargeError' }), true);
  assert.equal(FilePreview.isZipPreviewTooLargeError(undefined), false);
});

test('UTF-8 BOM-prefixed Markdown and PR autolinks parse headings, fences, link defs, and offset-0 rewrites (#43894, #43972)', () => {
  // FilePreview.splitMarkdown handles BOM without frontmatter:
  // 1) BOM + heading + link def
  const bomHeadingMd = '\uFEFF# First Heading\n[ref]: https://example.com\n\n' + 'body text '.repeat(20) + '\n\n## Second\nSee [ref].';
  const splitHeading = FilePreview.splitMarkdown(bomHeadingMd, 40);
  assert.equal(splitHeading.chunks[0].text.startsWith('# First Heading'), true);
  assert.ok(splitHeading.definitions.includes('[ref]: https://example.com'));

  // 2) BOM + fenced code block at line 0 must NOT split inside fence
  const bomFenceMd = '\uFEFF```ts\n' + 'const x = 1;\n'.repeat(10) + '# Not a heading\n```\n\n## After\nDone.';
  const splitFence = FilePreview.splitMarkdown(bomFenceMd, 30);
  assert.equal(splitFence.chunks[0].text.startsWith('```ts'), true);
  assert.ok(splitFence.chunks[0].text.includes('# Not a heading\n```'));

  // 3) BOM + link definition at line 0
  const bomDefMd = '\uFEFF[home]: https://t3.codes\n\nParagraph referencing [home].';
  const splitDef = FilePreview.splitMarkdown(bomDefMd, 100);
  assert.equal(splitDef.definitions, '[home]: https://t3.codes');

  // Markdown.markdownDocument recognizes line-0 heading, fence, HR, quote, list, and link def after BOM
  const headingBlocks = Markdown.markdownDocument('\uFEFF# BOM Heading\n\nParagraph');
  assert.equal(headingBlocks[0].kind, 'heading');
  assert.equal(headingBlocks[0].level, 1);
  assert.equal(headingBlocks[0].text, 'BOM Heading');

  const fenceBlocks = Markdown.markdownDocument('\uFEFF```js\nconsole.log(1);\n```');
  assert.equal(fenceBlocks[0].kind, 'code');
  assert.equal(fenceBlocks[0].language, 'js');

  const hrBlocks = Markdown.markdownDocument('\uFEFF---\n\nText');
  assert.equal(hrBlocks[0].kind, 'hr');

  const quoteBlocks = Markdown.markdownDocument('\uFEFF> Quoted text');
  assert.equal(quoteBlocks[0].kind, 'quote');
  assert.equal(quoteBlocks[0].text, 'Quoted text');

  const refBlocks = Markdown.markdownDocument('\uFEFF[site]: https://example.com\n\nVisit [site]');
  assert.equal(refBlocks.length, 1);
  assert.equal(refBlocks[0].kind, 'paragraph');
  assert.equal(refBlocks[0].spans.find(s => s.kind === 'link')?.href, 'https://example.com');

  // Markdown.inlineSpans strips leading BOM at entry
  const spans = Markdown.inlineSpans('\uFEFF**bold** and `code`');
  assert.equal(spans[0].kind, 'strong');
  assert.equal(spans[0].text, 'bold');

  // splitLeadingBom, stripLeadingBom, rewriteLeadingBomPreserving, rewriteLeadingBomWithOffsets (#43972)
  assert.deepEqual(Markdown.splitLeadingBom('\uFEFF#123'), ['\uFEFF', '#123']);
  assert.deepEqual(Markdown.splitLeadingBom('#123'), ['', '#123']);
  assert.equal(Markdown.stripLeadingBom('\uFEFFhello'), 'hello');
  assert.equal(Markdown.stripLeadingBom('hello'), 'hello');

  const rewritten = Markdown.rewriteLeadingBomPreserving('\uFEFF#43972 fixed BOM', (body) =>
    body.replace(/^#(\d+)\b/, '[#$1](https://github.com/org/repo/pull/$1)')
  );
  assert.equal(rewritten, '\uFEFF[#43972](https://github.com/org/repo/pull/43972) fixed BOM');
  // Rendered output parses the rewritten offset-0 link cleanly!
  const prBlocks = Markdown.markdownDocument(rewritten);
  assert.equal(prBlocks[0].kind, 'paragraph');
  assert.equal(prBlocks[0].spans[0].kind, 'link');
  assert.equal(prBlocks[0].spans[0].text, '#43972');
  assert.equal(prBlocks[0].spans[0].href, 'https://github.com/org/repo/pull/43972');

  const withOffsets = Markdown.rewriteLeadingBomWithOffsets('\uFEFF#42 ok', (body) => {
    const link = '[#42](https://example.com/42)';
    const replaced = body.replace(/^#42/, link);
    return {
      markdown: replaced,
      sourceOffset: (offset) => (offset >= link.length ? offset - (link.length - 3) : offset)
    };
  });
  assert.equal(withOffsets.bomLength, 1);
  assert.equal(withOffsets.markdown, '\uFEFF[#42](https://example.com/42) ok');
  // Offset of ' ok' in rewritten string maps back to offset of ' ok' in original '\uFEFF#42 ok' (index 4).
  const okIndex = withOffsets.markdown.indexOf(' ok');
  assert.equal(withOffsets.sourceOffset(okIndex), '\uFEFF#42 ok'.indexOf(' ok'));
  assert.equal(withOffsets.sourceOffset(0), 0);
});

test('FilesPanel review regressions: #14 relative Markdown links preserve suffixes and #17 switchTextEncoding resets fullTextLoading', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../entry/src/main/ets/components/FilesPanel.ets', import.meta.url), 'utf8');
  const switchStart = src.indexOf('private async switchTextEncoding(');
  const switchEnd = src.indexOf('private fileBadgeLabel(', switchStart);
  assert.ok(switchStart > 0 && switchEnd > switchStart);
  const switchBody = src.slice(switchStart, switchEnd);
  const resetMatches = switchBody.match(/this\.fullTextLoading\s*=\s*false;/g) || [];
  assert.ok(resetMatches.length >= 2, 'switchTextEncoding must reset fullTextLoading on both sync and async branches');
  assert.equal(src.includes('resolveRelativeMarkdownLink(this.selectedPath, url)'), true);
  assert.equal(src.includes('onOpenLink: (url: string) => { this.onOpenLink(resolveRelativeMarkdownPath('), false);
});
