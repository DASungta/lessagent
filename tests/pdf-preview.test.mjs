import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const pdfPreviewSource = await readFile(
  new URL('../entry/src/main/ets/protocol/PdfPreview.ts', import.meta.url),
  'utf8'
);
const P = await import(data(compile(pdfPreviewSource)));

function encodeAscii(text) {
  return new TextEncoder().encode(text);
}

function toArrayBuffer(text) {
  const bytes = encodeAscii(text);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

test('classifyPdfParseResult maps every ParseResult code and passwordSubmitted flag', () => {
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_SUCCESS, false), { status: 'ready', message: '' });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_SUCCESS, true), { status: 'ready', message: '' });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_PASSWORD, false), {
    status: 'password-required',
    message: '此文件需要密码。'
  });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_PASSWORD, true), {
    status: 'password-incorrect',
    message: '密码错误，请重试。'
  });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_FILE, false), {
    status: 'error',
    message: '无法加载 PDF 文件。'
  });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_FORMAT, false), {
    status: 'error',
    message: '无法渲染此 PDF，文件可能已损坏。'
  });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_HANDLER, true), {
    status: 'error',
    message: '无法渲染此 PDF，文件可能已损坏。'
  });
  assert.deepEqual(P.classifyPdfParseResult(P.PDF_PARSE_ERROR_CERT, false), {
    status: 'error',
    message: '暂不支持此 PDF 的加密证书方式。'
  });
  assert.deepEqual(P.classifyPdfParseResult(99, false), {
    status: 'error',
    message: '无法渲染此 PDF，文件可能已损坏。'
  });
});

test('isOwnedPdfTempName, buildPdfTempFileName, and pdfPreviewDir enforce safe naming and paths', () => {
  const now = 1730000000000;
  const generated = P.buildPdfTempFileName(now, 7, 'AbC9-_/!xyz');
  assert.equal(generated, 'pdf-1730000000000-7-abc9xyz.pdf');
  assert.equal(P.isOwnedPdfTempName(generated), true);

  const shortToken = P.buildPdfTempFileName(now, 0, 'x');
  assert.equal(P.isOwnedPdfTempName(shortToken), true);

  assert.equal(P.isOwnedPdfTempName('pdf-1730000000000-1-abcd.pdf'), true);
  assert.equal(P.isOwnedPdfTempName('pdf-1730000000000123-42-0123456789abcdef.pdf'), true);
  assert.equal(P.isOwnedPdfTempName('../pdf-1730000000000-1-abcd.pdf'), false);
  assert.equal(P.isOwnedPdfTempName('pdf-1730000000000-1-abcd.pdf/x'), false);
  assert.equal(P.isOwnedPdfTempName('pdf-1730000000000-1-abc.pdf'), false);
  assert.equal(P.isOwnedPdfTempName('pdf-1730000000000-1-ABCD.pdf'), false);
  assert.equal(P.isOwnedPdfTempName('secret.pdf'), false);
  assert.equal(P.isOwnedPdfTempName('share-1730000000000-doc.pdf'), false);

  assert.equal(P.pdfPreviewDir('/data/cache'), '/data/cache/t3-pdf-preview');
  assert.equal(P.pdfPreviewDir('/data/cache///'), '/data/cache/t3-pdf-preview');
  assert.equal(P.pdfPreviewDir('   '), '');
  assert.equal(P.pdfPreviewDir('/'), '');
});

test('safePdfRedirectUrl allows only safe URI redirects and blocks LAUNCH and dangerous schemes', () => {
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'https://example.com/docs?q=1#top'), 'https://example.com/docs?q=1#top');
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'http://127.0.0.1:8080/a'), 'http://127.0.0.1:8080/a');
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'mailto:user@example.com?subject=PDF'), 'mailto:user@example.com?subject=PDF');
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, '  https://example.com/trimmed  '), 'https://example.com/trimmed');

  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_LAUNCH, 'https://example.com'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_LAUNCH, '/etc/passwd'), undefined);
  assert.equal(P.safePdfRedirectUrl(0, 'https://example.com'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'file:///etc/passwd'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'javascript:alert(1)'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'data:text/html,hi'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'https://example.com/\r\nX-Inject: 1'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'https://example.com/\u0000'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'mailto:not-an-email'), undefined);
  assert.equal(P.safePdfRedirectUrl(P.PDF_REDIRECT_URI, 'mailto://evil.com/a@b'), undefined);
});

test('detectPdfEncryptedHeader finds /Encrypt in header or trailer without false positives', () => {
  assert.equal(P.detectPdfEncryptedHeader(encodeAscii('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF')), false);
  assert.equal(P.detectPdfEncryptedHeader(encodeAscii('%PDF-1.7\ntrailer << /Size 4 /Encrypt 3 0 R >>\n%%EOF')), true);
  assert.equal(P.detectPdfEncryptedHeader(encodeAscii('%PDF-1.7\ntrailer << /Size 4 /Encrypt<< /Filter /Standard >> >>\n%%EOF')), true);
  assert.equal(P.detectPdfEncryptedHeader(encodeAscii('%PDF-1.7\n<< /EncryptMetadata false /Encrypt null >>\n%%EOF')), false);
  assert.equal(P.detectPdfEncryptedHeader(encodeAscii('not a pdf /Encrypt 3 0 R')), false);

  // Large PDF (> 128 KiB) with /Encrypt placed only in the trailer window.
  const body = new Uint8Array(160 * 1024);
  body.set(encodeAscii('%PDF-1.7\n'), 0);
  const trailer = encodeAscii('\ntrailer\n<< /Size 10 /Encrypt 9 0 R >>\n%%EOF');
  body.set(trailer, body.length - trailer.length);
  assert.equal(P.detectPdfEncryptedHeader(body), true);
});

test('PdfPreviewSession opens unencrypted and owner-password-only PDFs cleanly', async () => {
  const events = [];
  let tempCounter = 0;
  const removed = [];
  const session = new P.PdfPreviewSession({
    download: async (_cwd, filePath) => {
      events.push('download:' + filePath);
      if (filePath.includes('owner')) {
        return toArrayBuffer('%PDF-1.7\ntrailer << /Encrypt 2 0 R >>\n%%EOF');
      }
      return toArrayBuffer('%PDF-1.7\n<< /Type /Catalog >>\n%%EOF');
    },
    writeTemp: () => {
      const p = `/cache/t3-pdf-preview/pdf-1730000000000-${++tempCounter}-abcd.pdf`;
      events.push('write:' + p);
      return p;
    },
    removeTemp: (p) => {
      removed.push(p);
      events.push('remove:' + p);
    },
    loadDocument: async (tempPath, pwd) => {
      events.push(`load:${tempPath}:${pwd.length}`);
      return P.PDF_PARSE_SUCCESS;
    },
    releaseDocument: () => {
      events.push('release');
    }
  });

  const s1 = await session.open({ cwd: '/repo', path: 'docs/plain.pdf' });
  assert.equal(s1.status, 'ready');
  assert.equal(s1.encryptedHint, false);
  assert.equal(s1.hasTempFile, true);

  // Owner-password-only PDF has /Encrypt header yet opens directly with empty password.
  const s2 = await session.open({ cwd: '/repo', path: 'docs/owner-only.pdf' });
  assert.equal(s2.status, 'ready');
  assert.equal(s2.encryptedHint, true);
  assert.equal(removed.length, 1);
  assert.equal(removed[0], '/cache/t3-pdf-preview/pdf-1730000000000-1-abcd.pdf');

  session.dispose();
  assert.equal(removed.length, 2);
  assert.equal(removed[1], '/cache/t3-pdf-preview/pdf-1730000000000-2-abcd.pdf');
  assert.equal(session.currentTempPath(), '');
});

test('PdfPreviewSession enforces releaseDocument before every retry loadDocument and never leaks passwords', async () => {
  const ops = [];
  const stateHistory = [];
  const secretWrong = 'Wrong-Pass-!99';
  const secretRight = 'Ultra-Secret-42!';

  const session = new P.PdfPreviewSession({
    download: async () => toArrayBuffer('%PDF-1.7\ntrailer << /Encrypt 5 0 R >>\n%%EOF'),
    writeTemp: () => '/cache/t3-pdf-preview/pdf-1730000000000-1-a1b2.pdf',
    removeTemp: (p) => ops.push(['remove', p]),
    loadDocument: async (p, pwd) => {
      ops.push(['load', p]);
      if (pwd === secretRight) return P.PDF_PARSE_SUCCESS;
      return P.PDF_PARSE_ERROR_PASSWORD;
    },
    releaseDocument: () => ops.push(['release']),
    onStateChange: (st) => stateHistory.push(st)
  });

  const afterOpen = await session.open({ cwd: '/repo', path: 'locked.pdf' });
  assert.equal(afterOpen.status, 'password-required');
  assert.equal(afterOpen.message, '此文件需要密码。');

  const afterWrong = await session.submitPassword(secretWrong);
  assert.equal(afterWrong.status, 'password-incorrect');
  assert.equal(afterWrong.message, '密码错误，请重试。');

  const afterRight = await session.submitPassword(secretRight);
  assert.equal(afterRight.status, 'ready');
  assert.equal(afterRight.message, '');

  // Verify releaseDocument preceded EVERY loadDocument call (especially retries).
  const loadIndices = ops.map((op, i) => (op[0] === 'load' ? i : -1)).filter((i) => i >= 0);
  assert.equal(loadIndices.length, 3);
  for (const idx of loadIndices) {
    assert.ok(idx > 0 && ops[idx - 1][0] === 'release', `expected release immediately before load at op[${idx}]`);
  }

  // Zero password leakage anywhere in serialized session or emitted states.
  const serialized = JSON.stringify({ session, stateHistory });
  assert.equal(serialized.includes(secretWrong), false);
  assert.equal(serialized.includes(secretRight), false);

  session.dispose();
  assert.equal(ops[ops.length - 2][0], 'release');
  assert.equal(ops[ops.length - 1][0], 'remove');
});

test('PdfPreviewSession handles corrupt files, certificate encryption, and thrown loadDocument without leaking passwords', async () => {
  const secret = 'NeverEchoThisPassword';
  let mode = 'corrupt';
  const session = new P.PdfPreviewSession({
    download: async () => toArrayBuffer('%PDF-1.7\n%%EOF'),
    writeTemp: () => '/cache/t3-pdf-preview/pdf-1730000000000-1-beef.pdf',
    removeTemp: () => {},
    loadDocument: async (_p, pwd) => {
      if (mode === 'corrupt') return P.PDF_PARSE_ERROR_FORMAT;
      if (mode === 'cert') return P.PDF_PARSE_ERROR_CERT;
      if (mode === 'throw-after-pwd') {
        if (!pwd) return P.PDF_PARSE_ERROR_PASSWORD;
        throw new Error('native crash with ' + pwd);
      }
      return P.PDF_PARSE_SUCCESS;
    },
    releaseDocument: () => {}
  });

  const corruptState = await session.open({ cwd: '/repo', path: 'bad.pdf' });
  assert.equal(corruptState.status, 'error');
  assert.equal(corruptState.message, '无法渲染此 PDF，文件可能已损坏。');

  mode = 'cert';
  const certState = await session.open({ cwd: '/repo', path: 'cert.pdf' });
  assert.equal(certState.status, 'error');
  assert.equal(certState.message, '暂不支持此 PDF 的加密证书方式。');

  mode = 'throw-after-pwd';
  const promptState = await session.open({ cwd: '/repo', path: 'crash.pdf' });
  assert.equal(promptState.status, 'password-required');
  const crashState = await session.submitPassword(secret);
  assert.equal(crashState.status, 'error');
  assert.equal(crashState.message.includes(secret), false);
  assert.equal(JSON.stringify(session).includes(secret), false);
});

test('PdfPreviewSession cleans up on in-flight download cancellation, switch race, and dispose', async () => {
  let resolveFirstDownload;
  let resolveSecondDownload;
  const written = [];
  const removed = [];
  const loaded = [];
  let releaseCount = 0;

  const session = new P.PdfPreviewSession({
    download: async (_cwd, filePath) => {
      if (filePath === 'a.pdf') {
        return await new Promise((resolve) => { resolveFirstDownload = resolve; });
      }
      return await new Promise((resolve) => { resolveSecondDownload = resolve; });
    },
    writeTemp: () => {
      const p = `/cache/t3-pdf-preview/pdf-1730000000000-${written.length + 1}-cafe.pdf`;
      written.push(p);
      return p;
    },
    removeTemp: (p) => removed.push(p),
    loadDocument: async (p) => {
      loaded.push(p);
      return P.PDF_PARSE_SUCCESS;
    },
    releaseDocument: () => { releaseCount += 1; }
  });

  // Start opening a.pdf, then immediately switch to b.pdf while a.pdf download is still in flight.
  const firstPromise = session.open({ cwd: '/repo', path: 'a.pdf' });
  const secondPromise = session.open({ cwd: '/repo', path: 'b.pdf' });

  // First download completes AFTER switch: must NOT write temp or loadDocument.
  resolveFirstDownload(toArrayBuffer('%PDF-1.7\n%%EOF'));
  await firstPromise;
  assert.equal(written.length, 0);
  assert.equal(loaded.length, 0);

  // Second download completes and opens cleanly.
  resolveSecondDownload(toArrayBuffer('%PDF-1.7\n%%EOF'));
  const secondState = await secondPromise;
  assert.equal(secondState.status, 'ready');
  assert.deepEqual(written, ['/cache/t3-pdf-preview/pdf-1730000000000-1-cafe.pdf']);
  assert.deepEqual(loaded, ['/cache/t3-pdf-preview/pdf-1730000000000-1-cafe.pdf']);

  // Dispose must release document and remove the active temp file.
  const beforeDisposeReleases = releaseCount;
  session.dispose();
  assert.ok(releaseCount > beforeDisposeReleases);
  assert.deepEqual(removed, ['/cache/t3-pdf-preview/pdf-1730000000000-1-cafe.pdf']);
});

test('PdfPreviewSession cleans up temp file if disposed during in-flight loadDocument', async () => {
  let resolveLoad;
  const removed = [];
  let releaseCount = 0;

  const session = new P.PdfPreviewSession({
    download: async () => toArrayBuffer('%PDF-1.7\n%%EOF'),
    writeTemp: () => '/cache/t3-pdf-preview/pdf-1730000000000-1-dead.pdf',
    removeTemp: (p) => removed.push(p),
    loadDocument: async () => await new Promise((resolve) => { resolveLoad = resolve; }),
    releaseDocument: () => { releaseCount += 1; }
  });

  const pending = session.open({ cwd: '/repo', path: 'slow.pdf' });
  // Wait microtasks until loadDocument is awaiting.
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(typeof resolveLoad, 'function');

  session.dispose();
  assert.deepEqual(removed, ['/cache/t3-pdf-preview/pdf-1730000000000-1-dead.pdf']);
  const releasesAtDispose = releaseCount;

  // Late loadDocument resolution must release again and leave state disposed/idle.
  resolveLoad(P.PDF_PARSE_SUCCESS);
  await pending;
  assert.ok(releaseCount > releasesAtDispose);
  assert.equal(session.getState().status, 'idle');
  assert.equal(session.currentTempPath(), '');
});

test('PdfPreviewSession serializes controller loadDocument/releaseDocument so late load A never overwrites load B or dispose', async () => {
  let tempSeq = 0;
  const deferredLoads = new Map();
  let inFlightLoads = 0;
  let maxConcurrentLoads = 0;
  let currentLoadedPath = null;
  const loadOrder = [];

  const session = new P.PdfPreviewSession({
    download: async (_cwd, filePath) => toArrayBuffer('%PDF-1.7\n% ' + filePath + '\n%%EOF'),
    writeTemp: (bytes) => {
      const text = new TextDecoder().decode(bytes);
      const tag = text.includes('a.pdf') ? 'aaaa' : text.includes('b.pdf') ? 'bbbb' : 'cccc';
      return `/cache/t3-pdf-preview/pdf-1730000000000-${++tempSeq}-${tag}.pdf`;
    },
    removeTemp: () => {},
    loadDocument: async (tempPath) => {
      inFlightLoads += 1;
      maxConcurrentLoads = Math.max(maxConcurrentLoads, inFlightLoads);
      loadOrder.push(tempPath);
      try {
        const code = await new Promise((resolve) => {
          deferredLoads.set(tempPath, resolve);
        });
        if (code === P.PDF_PARSE_SUCCESS) {
          currentLoadedPath = tempPath;
        }
        return code;
      } finally {
        inFlightLoads -= 1;
      }
    },
    releaseDocument: () => {
      currentLoadedPath = null;
    }
  });

  // Start load A and wait until A is awaiting inside loadDocument.
  const openA = session.open({ cwd: '/repo', path: 'a.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(loadOrder.length, 1);
  const pathA = loadOrder[0];
  assert.ok(pathA.includes('aaaa'));
  assert.equal(typeof deferredLoads.get(pathA), 'function');

  // Start load B while A is still pending on the shared controller.
  const openB = session.open({ cwd: '/repo', path: 'b.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  // Load B MUST NOT enter loadDocument concurrently while A is still in flight.
  assert.equal(loadOrder.length, 1);

  // Resolve slow load A later: A must release itself and let B take the controller.
  deferredLoads.get(pathA)(P.PDF_PARSE_SUCCESS);
  await openA;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(loadOrder.length, 2);
  const pathB = loadOrder[1];
  assert.ok(pathB.includes('bbbb'));
  assert.equal(typeof deferredLoads.get(pathB), 'function');

  // Resolve B: controller ends displaying B, never A.
  deferredLoads.get(pathB)(P.PDF_PARSE_SUCCESS);
  const stateB = await openB;
  assert.equal(stateB.status, 'ready');
  assert.equal(currentLoadedPath, pathB);
  assert.equal(maxConcurrentLoads, 1);

  // Supersede B with C while another slow load A2 is pending: queued B2 must be skipped completely.
  loadOrder.length = 0;
  deferredLoads.clear();
  const openA2 = session.open({ cwd: '/repo', path: 'a.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  const pathA2 = loadOrder[0];
  const openB2 = session.open({ cwd: '/repo', path: 'b.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  const openC2 = session.open({ cwd: '/repo', path: 'c.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(loadOrder.length, 1);

  deferredLoads.get(pathA2)(P.PDF_PARSE_SUCCESS);
  await Promise.all([openA2, openB2]);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(loadOrder.length, 2);
  assert.ok(loadOrder[1].includes('cccc'));
  assert.equal(loadOrder.some((p) => p.includes('bbbb')), false);
  deferredLoads.get(loadOrder[1])(P.PDF_PARSE_SUCCESS);
  const stateC = await openC2;
  assert.equal(stateC.status, 'ready');
  assert.equal(currentLoadedPath, loadOrder[1]);
  assert.equal(maxConcurrentLoads, 1);

  // Dispose while a load is pending -> controller must end released after the late load resolves.
  loadOrder.length = 0;
  deferredLoads.clear();
  const openSlow = session.open({ cwd: '/repo', path: 'a.pdf' });
  await new Promise((r) => setTimeout(r, 0));
  const slowPath = loadOrder[0];
  session.dispose();
  deferredLoads.get(slowPath)(P.PDF_PARSE_SUCCESS);
  await openSlow;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(currentLoadedPath, null);
  assert.equal(session.getState().status, 'idle');
});

test('Finding #7: two successive PdfPreviewSessions sharing one controller serialize loads and prevent disposed A from releasing B', async () => {
  const runScenario = async (mode) => {
    const ops = [];
    const deferredLoads = new Map();
    let inFlightLoads = 0;
    let maxConcurrentLoads = 0;
    let currentLoadedPath = null;
    let tempSeq = 0;

    const controller = {
      loadDocument: async (tempPath) => {
        inFlightLoads += 1;
        maxConcurrentLoads = Math.max(maxConcurrentLoads, inFlightLoads);
        ops.push(['load-start', tempPath]);
        try {
          const code = await new Promise((resolve) => {
            deferredLoads.set(tempPath, resolve);
          });
          if (code === P.PDF_PARSE_SUCCESS) {
            currentLoadedPath = tempPath;
          }
          ops.push(['load-end', tempPath]);
          return code;
        } finally {
          inFlightLoads -= 1;
        }
      },
      releaseDocument: () => {
        ops.push(['release']);
        currentLoadedPath = null;
      }
    };

    const coordinator = mode === 'coordinator' ? new P.PdfControllerCoordinator(controller) : undefined;
    const makeSession = () => new P.PdfPreviewSession({
      download: async (_cwd, filePath) => toArrayBuffer('%PDF-1.7\n% ' + filePath + '\n%%EOF'),
      writeTemp: (bytes) => {
        const text = new TextDecoder().decode(bytes);
        const tag = text.includes('a.pdf') ? 'aaaa' : 'bbbb';
        return `/cache/t3-pdf-preview/doc-00000${++tempSeq}-${tag}/document.pdf`;
      },
      removeTemp: () => {},
      ...(coordinator ? { coordinator } : { controller })
    });

    // 1. Session A starts delayed load A.
    const sessionA = makeSession();
    const openA = sessionA.open({ cwd: '/repo', path: 'a.pdf' });
    await new Promise((r) => setTimeout(r, 0));
    const pathA = [...deferredLoads.keys()][0];
    assert.ok(pathA && pathA.includes('aaaa'));

    // 2. Dispose session A while load A is still pending.
    sessionA.dispose();

    // 3. Create session B on the SAME controller and start opening B.
    const sessionB = makeSession();
    const openB = sessionB.open({ cwd: '/repo', path: 'b.pdf' });
    await new Promise((r) => setTimeout(r, 0));

    // Load B MUST NOT start while A is still executing on the shared controller.
    assert.equal(ops.filter((op) => op[0] === 'load-start').length, 1);
    assert.equal(maxConcurrentLoads, 1);

    // 4. Complete delayed load A: A must NOT release after B; B starts strictly after A ends.
    deferredLoads.get(pathA)(P.PDF_PARSE_SUCCESS);
    await openA;
    await new Promise((r) => setTimeout(r, 0));
    const loadStarts = ops.filter((op) => op[0] === 'load-start').map((op) => op[1]);
    assert.equal(loadStarts.length, 2);
    const pathB = loadStarts[1];
    assert.ok(pathB.includes('bbbb'));

    // 5. Complete load B: B is ready, controller holds B, and ZERO releases occur after load B!
    deferredLoads.get(pathB)(P.PDF_PARSE_SUCCESS);
    const stateB = await openB;
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(stateB.status, 'ready');
    assert.equal(currentLoadedPath, pathB);
    assert.equal(maxConcurrentLoads, 1);

    const loadBStartIdx = ops.findIndex((op) => op[0] === 'load-start' && op[1] === pathB);
    assert.ok(loadBStartIdx >= 0);
    const releasesAfterLoadB = ops.slice(loadBStartIdx + 1).filter((op) => op[0] === 'release');
    assert.equal(releasesAfterLoadB.length, 0, 'stale session A must never release controller after session B loads');

    // 6. Late dispose/close on A after B is ready must never release B.
    sessionA.dispose();
    sessionA.close();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(currentLoadedPath, pathB);

    // 7. Disposing B cleanly releases B.
    sessionB.dispose();
    assert.equal(currentLoadedPath, null);
  };

  await runScenario('coordinator');
  await runScenario('controller');

  // Round 3 #7: double dispose() on A via forController path after B opens must NEVER release B's active doc!
  let activePath = null;
  const sharedController = {
    loadDocument: async (p) => { activePath = p; return P.PDF_PARSE_SUCCESS; },
    releaseDocument: () => { activePath = null; }
  };
  const validPdfBytes = toArrayBuffer('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
  const sA = new P.PdfPreviewSession({
    download: async () => validPdfBytes,
    writeTemp: () => '/cache/t3-pdf-preview/doc-r3a001/document.pdf',
    removeTemp: () => {},
    controller: sharedController
  });
  await sA.open({ cwd: '/repo', path: 'a.pdf' });
  assert.equal(activePath, '/cache/t3-pdf-preview/doc-r3a001/document.pdf');
  sA.dispose();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(activePath, null);

  const sB = new P.PdfPreviewSession({
    download: async () => validPdfBytes,
    writeTemp: () => '/cache/t3-pdf-preview/doc-r3b002/document.pdf',
    removeTemp: () => {},
    controller: sharedController
  });
  await sB.open({ cwd: '/repo', path: 'b.pdf' });
  assert.equal(activePath, '/cache/t3-pdf-preview/doc-r3b002/document.pdf');

  // Round 4 #7: repeated close() on live session A is idempotent (no second releaseDocument or duplicate idle emit)
  let liveReleases = 0;
  let idleEmits = 0;
  const sC = new P.PdfPreviewSession({
    download: async () => validPdfBytes,
    writeTemp: () => '/cache/t3-pdf-preview/doc-r4c003/document.pdf',
    removeTemp: () => {},
    onStateChange: (st) => { if (st.status === 'idle') idleEmits += 1; },
    controller: {
      loadDocument: async () => P.PDF_PARSE_SUCCESS,
      releaseDocument: () => { liveReleases += 1; }
    }
  });
  await sC.open({ cwd: '/repo', path: 'c.pdf' });
  const releasesBeforeClose = liveReleases;
  idleEmits = 0;
  sC.close();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(liveReleases, releasesBeforeClose + 1);
  assert.equal(idleEmits, 1);
  // Second close() on already-idle live session must be a complete no-op!
  sC.close();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(liveReleases, releasesBeforeClose + 1, 'repeated close() must not call releaseDocument again');
  assert.equal(idleEmits, 1, 'repeated close() must not re-emit idle');
  sC.dispose();

  // Calling dispose() / close() a SECOND time on already-disposed sA must be a complete no-op!
  sA.dispose();
  sA.close();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(activePath, '/cache/t3-pdf-preview/doc-r3b002/document.pdf', 'second dispose() on stale session A must never release session B');
  sB.dispose();
});

test('PdfPreviewView adheres to API 20+ compatibility and password/lifecycle iron rules', async () => {
  const viewSrc = await readFile(
    new URL('../entry/src/main/ets/components/PdfPreviewView.ets', import.meta.url),
    'utf8'
  );
  assert.equal(viewSrc.includes('loadDocumentFromMemory'), false);
  assert.equal(viewSrc.includes('setNestedScroll'), false);
  assert.ok(viewSrc.includes("from '@kit.PDFKit'"));
  assert.ok(viewSrc.includes('InputType.Password'));
  assert.ok(viewSrc.includes('.enableAutoFill(false)'));
  assert.ok(viewSrc.includes("canIUse('SystemCapability.OfficeService.PDFService.Core')"));
  assert.ok(viewSrc.includes('registerPageCountChangedListener'));
  assert.ok(viewSrc.includes('registerPageChangedListener'));
  assert.ok(viewSrc.includes('registerActionClickListener'));
  assert.ok(viewSrc.includes('safePdfRedirectUrl'));
  assert.ok(viewSrc.includes('Visibility.Hidden'));
  assert.ok(viewSrc.includes('PdfControllerCoordinator'));
  assert.equal(/AppStorage|preferences/i.test(viewSrc), false);
});

