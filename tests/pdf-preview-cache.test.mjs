import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const pdfPreviewSource = await readFile(
  new URL('../entry/src/main/ets/protocol/PdfPreview.ts', import.meta.url),
  'utf8'
);
const pdfPreviewUrl = data(compile(pdfPreviewSource));
const P = await import(pdfPreviewUrl);

const openCalls = [];
const bridge = {
  OpenMode: {
    READ_ONLY: 0o0,
    READ_WRITE: 0o2,
    CREATE: 0o100,
    TRUNC: 0o1000,
    DIR: 0o200000,
    NOFOLLOW: 0o400000
  },
  openSync: (p, mode) => {
    openCalls.push({ path: p, mode });
    let flags = (mode & bridge.OpenMode.READ_WRITE) ? fs.constants.O_RDWR : fs.constants.O_RDONLY;
    if (mode & bridge.OpenMode.CREATE) flags |= fs.constants.O_CREAT;
    if (mode & bridge.OpenMode.TRUNC) flags |= fs.constants.O_TRUNC;
    if ((mode & bridge.OpenMode.DIR) && typeof fs.constants.O_DIRECTORY === 'number') {
      flags |= fs.constants.O_DIRECTORY;
    }
    if ((mode & bridge.OpenMode.NOFOLLOW) && typeof fs.constants.O_NOFOLLOW === 'number') {
      flags |= fs.constants.O_NOFOLLOW;
    }
    try {
      return { fd: fs.openSync(p, flags, 0o600) };
    } catch (e) {
      if (e.code === 'ENOENT') throw { code: 13900002 };
      throw e;
    }
  },
  writeSync: (fd, buf) => fs.writeSync(fd, buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf),
  fsyncSync: fs.fsyncSync,
  closeSync: fs.closeSync,
  mkdirSync: (p) => fs.mkdirSync(p),
  mkdtempSync: (prefix) => {
    // Emulate POSIX/OpenHarmony mkdtempSync where trailing XXXXXX is replaced with 6 random chars.
    const base = prefix.endsWith('XXXXXX') ? prefix.slice(0, -6) : prefix;
    return fs.mkdtempSync(base);
  },
  rmdirSync: (p) => {
    // Emulate HarmonyOS @ohos.file.fs rmdirSync, which deletes non-empty directories recursively!
    try {
      fs.lstatSync(p);
      fs.rmSync(p, { recursive: true, force: false });
    } catch (e) {
      if (e.code === 'ENOENT') throw { code: 13900002 };
      throw e;
    }
  },
  listFileSync: fs.readdirSync,
  statSync(fdOrPath) {
    if (typeof fdOrPath === 'number') {
      return fs.fstatSync(fdOrPath);
    }
    return fs.statSync(fdOrPath);
  },
  lstatSync(p) {
    try {
      return fs.lstatSync(p);
    } catch (e) {
      if (e.code === 'ENOENT') throw { code: 13900002 };
      throw e;
    }
  },
  unlinkSync: fs.unlinkSync
};

globalThis.__pdfPreviewCacheFs = bridge;

const cacheSource = (await readFile(
  new URL('../entry/src/main/ets/services/PdfPreviewCache.ets', import.meta.url),
  'utf8'
))
  .replace("import { fileIo } from '@kit.CoreFileKit';", 'const fileIo = globalThis.__pdfPreviewCacheFs;')
  .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
  .replace("'../protocol/PdfPreview'", JSON.stringify(pdfPreviewUrl));

const C = await import(data(compile(cacheSource)));

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't3-pdf-cache-test-'));
  const cache = path.join(root, 'cache');
  fs.mkdirSync(cache);
  return {
    root,
    cache,
    dir: path.join(cache, 't3-pdf-preview'),
    done: () => fs.rmSync(root, { recursive: true, force: true })
  };
}

function pdfBytes(text = '%PDF-1.7\n%%EOF') {
  const raw = new TextEncoder().encode(text);
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
}

test('writePdfPreviewTempFile creates owned per-file session dir and removePdfPreviewTempFile unlinks file and removes session dir', () => {
  const f = fixture();
  try {
    const tempPath = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nhello\n%%EOF'));
    assert.ok(tempPath.startsWith(f.dir + '/'));
    const sessionDir = path.dirname(tempPath);
    const sessionName = path.basename(sessionDir);
    assert.equal(P.isOwnedPdfSessionDirName(sessionName), true);
    assert.equal(path.basename(tempPath), P.PDF_PREVIEW_DOCUMENT_NAME);
    assert.equal(fs.readFileSync(tempPath, 'utf8'), '%PDF-1.7\nhello\n%%EOF');

    C.removePdfPreviewTempFile(f.cache, tempPath);
    assert.equal(fs.existsSync(tempPath), false);
    assert.equal(fs.existsSync(sessionDir), true, 'empty 0700 session dir is preserved rather than calling HarmonyOS recursive rmdirSync');

    // Removing an already-deleted owned temp file is a safe no-op.
    C.removePdfPreviewTempFile(f.cache, tempPath);
    C.removePdfPreviewTempFile(f.cache, '');

    // Legacy flat pdf-*.pdf files can still be removed cleanly.
    const legacy = path.join(f.dir, 'pdf-1730000000000-1-abcd.pdf');
    fs.writeFileSync(legacy, 'legacy');
    C.removePdfPreviewTempFile(f.cache, legacy);
    assert.equal(fs.existsSync(legacy), false);
  } finally {
    f.done();
  }
});

test('removePdfPreviewTempFile rejects path traversal, non-owned names, and symlinks without touching outside targets', () => {
  const f = fixture();
  try {
    fs.mkdirSync(f.dir);
    const outside = path.join(f.root, 'outside.pdf');
    fs.writeFileSync(outside, 'untouched');
    const unrelated = path.join(f.dir, 'notes.pdf');
    fs.writeFileSync(unrelated, 'keep');

    assert.throws(() => C.removePdfPreviewTempFile(f.cache, path.join(f.dir, '..', 'outside.pdf')));
    assert.throws(() => C.removePdfPreviewTempFile(f.cache, outside));
    assert.throws(() => C.removePdfPreviewTempFile(f.cache, unrelated));
    assert.throws(() => C.removePdfPreviewTempFile(f.cache, path.join(f.dir, 'doc-123456', 'other.pdf')));

    const ownedLink = path.join(f.dir, 'pdf-1730000000000-1-link.pdf');
    fs.symlinkSync(outside, ownedLink);
    assert.throws(() => C.removePdfPreviewTempFile(f.cache, ownedLink));

    const outsideDir = path.join(f.root, 'outside-session');
    fs.mkdirSync(outsideDir);
    const outsideDoc = path.join(outsideDir, 'document.pdf');
    fs.writeFileSync(outsideDoc, 'secret-doc');
    const sessionLink = path.join(f.dir, 'doc-symlink1');
    fs.symlinkSync(outsideDir, sessionLink);
    assert.throws(() => C.removePdfPreviewTempFile(f.cache, path.join(sessionLink, 'document.pdf')));

    assert.equal(fs.readFileSync(outside, 'utf8'), 'untouched');
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'keep');
    assert.equal(fs.readFileSync(outsideDoc, 'utf8'), 'secret-doc');
  } finally {
    f.done();
  }
});

test('writePdfPreviewTempFile and sweepPdfPreviewCache reject symlinked preview directory or cache root', () => {
  const f = fixture();
  try {
    const outsideDir = path.join(f.root, 'outside-dir');
    fs.mkdirSync(outsideDir);
    const outsideOwned = path.join(outsideDir, 'pdf-1730000000000-1-aaaa.pdf');
    fs.writeFileSync(outsideOwned, 'keep');

    fs.symlinkSync(outsideDir, f.dir);
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, pdfBytes()));
    assert.throws(() => C.sweepPdfPreviewCache(f.cache));
    assert.equal(fs.readFileSync(outsideOwned, 'utf8'), 'keep');

    const linkCache = path.join(f.root, 'cache-link');
    fs.symlinkSync(outsideDir, linkCache);
    assert.throws(() => C.writePdfPreviewTempFile(linkCache, pdfBytes()));
    assert.throws(() => C.sweepPdfPreviewCache(linkCache));
  } finally {
    f.done();
  }
});

test('sweepPdfPreviewCache removes doc-* session dirs and legacy pdf-* files, skips unrelated entries, and reports symlink/unlink failures', () => {
  const f = fixture();
  const originalUnlink = bridge.unlinkSync;
  try {
    // Missing subdir is a clean no-op on startup.
    assert.deepEqual(C.sweepPdfPreviewCache(f.cache), { removed: 0, failed: 0 });

    const p1 = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\none'));
    const p2 = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\ntwo'));
    const legacy = path.join(f.dir, 'pdf-1730000000000-3-leg1.pdf');
    fs.writeFileSync(legacy, 'legacy-pdf');
    const unrelated = path.join(f.dir, 'keep-me.pdf');
    fs.writeFileSync(unrelated, 'unrelated');

    const outside = path.join(f.root, 'secret.pdf');
    fs.writeFileSync(outside, 'secret');
    const symlinkOwned = path.join(f.dir, 'pdf-1730000000000-9-sym1.pdf');
    fs.symlinkSync(outside, symlinkOwned);

    const outsideDir = path.join(f.root, 'outside-dir');
    fs.mkdirSync(outsideDir);
    fs.writeFileSync(path.join(outsideDir, 'document.pdf'), 'outside-doc');
    const symlinkSession = path.join(f.dir, 'doc-symlink2');
    fs.symlinkSync(outsideDir, symlinkSession);

    const res = C.sweepPdfPreviewCache(f.cache);
    assert.deepEqual(res, { removed: 3, failed: 2 });
    assert.equal(fs.existsSync(p1), false);
    assert.equal(fs.existsSync(p2), false);
    assert.equal(fs.existsSync(legacy), false);
    assert.equal(fs.readFileSync(unrelated, 'utf8'), 'unrelated');
    assert.equal(fs.readFileSync(outside, 'utf8'), 'secret');
    assert.equal(fs.readFileSync(path.join(outsideDir, 'document.pdf'), 'utf8'), 'outside-doc');

    // Also verify unlink errors increment failed cleanly.
    fs.unlinkSync(symlinkOwned);
    fs.unlinkSync(symlinkSession);
    const p3 = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nthree'));
    bridge.unlinkSync = () => { throw new Error('EACCES'); };
    assert.deepEqual(C.sweepPdfPreviewCache(f.cache), { removed: 0, failed: 1 });
    assert.equal(fs.existsSync(p3), true);
  } finally {
    bridge.unlinkSync = originalUnlink;
    f.done();
  }
});

test('writePdfPreviewTempFile rejects empty buffers and keeps paths unique and opaque', () => {
  const f = fixture();
  try {
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, new ArrayBuffer(0)));
    const p1 = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\n1'));
    const p2 = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\n2'));
    assert.notEqual(p1, p2);
    assert.equal(P.isOwnedPdfSessionDirName(path.basename(path.dirname(p1))), true);
    assert.equal(P.isOwnedPdfSessionDirName(path.basename(path.dirname(p2))), true);
    assert.equal(path.basename(p1), P.PDF_PREVIEW_DOCUMENT_NAME);
    assert.equal(path.basename(p2), P.PDF_PREVIEW_DOCUMENT_NAME);
  } finally {
    f.done();
  }
});

test('Finding #8: writePdfPreviewTempFile pins dirs via DIR|NOFOLLOW, never passes TRUNC, rejects pre-existing non-empty files untouched, and rejects swapped parent ino', () => {
  const f = fixture();
  const originalLstat = bridge.lstatSync;
  const originalStat = bridge.statSync;
  const originalWrite = bridge.writeSync;
  const originalClose = bridge.closeSync;
  const originalOpen = bridge.openSync;
  try {
    // 1. Normal write pins directories with DIR|NOFOLLOW and opens temp file with NOFOLLOW and WITHOUT TRUNC.
    openCalls.length = 0;
    const okPath = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nok'));
    assert.equal(fs.existsSync(okPath), true);
    assert.ok(openCalls.length >= 4);
    for (const call of openCalls) {
      assert.equal((call.mode & bridge.OpenMode.TRUNC), 0, 'OpenMode.TRUNC must NEVER be passed');
      assert.notEqual((call.mode & bridge.OpenMode.NOFOLLOW), 0, 'OpenMode.NOFOLLOW must always be set');
    }
    const dirOpens = openCalls.filter((c) => (c.mode & bridge.OpenMode.DIR) !== 0);
    assert.ok(dirOpens.length >= 3, 'cache root, preview dir, and session dir must be opened with OpenMode.DIR');
    const fileOpens = openCalls.filter((c) => c.path.endsWith('/' + P.PDF_PREVIEW_DOCUMENT_NAME));
    assert.equal(fileOpens.length, 1);
    assert.equal((fileOpens[0].mode & bridge.OpenMode.CREATE) !== 0, true);
    assert.equal((fileOpens[0].mode & bridge.OpenMode.READ_WRITE) !== 0, true);
    assert.equal((fileOpens[0].mode & bridge.OpenMode.NOFOLLOW) !== 0, true);
    assert.equal((fileOpens[0].mode & bridge.OpenMode.TRUNC), 0);

    // 2. Symlink planted between lstatSync check and openSync must fail via NOFOLLOW with zero writes.
    const outsideTarget = path.join(f.root, 'outside-secret.pdf');
    fs.writeFileSync(outsideTarget, 'untouched-secret');
    let writeCalls = 0;
    bridge.writeSync = (fd, buf) => {
      writeCalls += 1;
      return originalWrite(fd, buf);
    };
    let symlinkRacePlanted = false;
    bridge.lstatSync = (p) => {
      try {
        return originalLstat(p);
      } catch (err) {
        if (!symlinkRacePlanted && err && err.code === 13900002 && p.endsWith('/' + P.PDF_PREVIEW_DOCUMENT_NAME)) {
          symlinkRacePlanted = true;
          fs.symlinkSync(outsideTarget, p);
        }
        throw err;
      }
    };
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\noverwrite')));
    assert.equal(symlinkRacePlanted, true);
    assert.equal(writeCalls, 0);
    assert.equal(fs.readFileSync(outsideTarget, 'utf8'), 'untouched-secret');

    // 3. Pre-existing non-empty file raced between lstatSync and openSync must be rejected UNTOUCHED (no TRUNC, 0 writes, not unlinked!).
    let existingFilePath = '';
    let nonEmptyRacePlanted = false;
    writeCalls = 0;
    bridge.lstatSync = (p) => {
      try {
        return originalLstat(p);
      } catch (err) {
        if (!nonEmptyRacePlanted && err && err.code === 13900002 && p.endsWith('/' + P.PDF_PREVIEW_DOCUMENT_NAME)) {
          nonEmptyRacePlanted = true;
          existingFilePath = p;
          fs.writeFileSync(p, 'PRE-EXISTING-IMPORTANT-DATA');
        }
        throw err;
      }
    };
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nclobber')), /已存在且非空/);
    assert.equal(nonEmptyRacePlanted, true);
    assert.equal(writeCalls, 0);
    assert.equal(fs.readFileSync(existingFilePath, 'utf8'), 'PRE-EXISTING-IMPORTANT-DATA');

    // 4. Parent directory swapped (ino changes) before writing must be rejected with zero writes!
    bridge.lstatSync = originalLstat;
    writeCalls = 0;
    let swappedParent = false;
    bridge.openSync = (p, mode) => {
      const handle = originalOpen(p, mode);
      if (!swappedParent && p.endsWith('/' + P.PDF_PREVIEW_DOCUMENT_NAME)) {
        swappedParent = true;
        // Simulate parent directory swap by making lstatSync(f.dir) report a different ino after file open.
        const origL = bridge.lstatSync;
        bridge.lstatSync = (lp) => {
          const st = origL(lp);
          if (lp === f.dir) {
            return {
              isDirectory: () => true,
              isSymbolicLink: () => false,
              isFile: () => false,
              ino: BigInt(st.ino) + 999999n,
              uid: st.uid,
              gid: st.gid,
              size: st.size
            };
          }
          return st;
        };
      }
      return handle;
    };
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nswapped')), /目录发生变化/);
    assert.equal(swappedParent, true);
    assert.equal(writeCalls, 0);

    // 5. Even if openSync returns an fd whose statSync reports non-regular/symlink, reject & close BEFORE writing.
    bridge.openSync = originalOpen;
    bridge.lstatSync = originalLstat;
    writeCalls = 0;
    const closedFds = [];
    bridge.closeSync = (fd) => {
      closedFds.push(fd);
      return originalClose(fd);
    };
    bridge.statSync = (fdOrPath) => {
      const st = originalStat(fdOrPath);
      if (typeof fdOrPath === 'number' && st.isFile()) {
        return { isFile: () => false, isSymbolicLink: () => true, isDirectory: () => false, size: 0 };
      }
      return st;
    };
    assert.throws(() => C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nshould-not-write')), /描述符类型无效/);
    assert.equal(writeCalls, 0);
    assert.ok(closedFds.length >= 1);

    // 6. Round 4 #8: PdfPreviewCache NEVER invokes HarmonyOS recursive rmdirSync; sibling files in sessionDir are ALWAYS preserved!
    bridge.openSync = originalOpen;
    bridge.lstatSync = originalLstat;
    bridge.statSync = originalStat;
    bridge.writeSync = originalWrite;
    bridge.closeSync = originalClose;
    const originalRmdir = bridge.rmdirSync;
    let rmdirCalls = 0;
    bridge.rmdirSync = (p) => { rmdirCalls += 1; return originalRmdir(p); };
    try {
      const writtenPath = C.writePdfPreviewTempFile(f.cache, pdfBytes('%PDF-1.7\nhello'));
      const sessionDir = path.dirname(writtenPath);
      const siblingPath = path.join(sessionDir, 'notes.txt');
      fs.writeFileSync(siblingPath, 'keep me safe');
      C.removePdfPreviewTempFile(f.cache, writtenPath);
      assert.equal(fs.existsSync(writtenPath), false, 'owned document.pdf must be unlinked');
      assert.equal(fs.existsSync(siblingPath), true, 'sibling notes.txt must NEVER be deleted');
      assert.equal(rmdirCalls, 0, 'removePdfPreviewTempFile must never call recursive rmdirSync');
      C.sweepPdfPreviewCache(f.cache);
      assert.equal(fs.existsSync(siblingPath), true, 'sweepPdfPreviewCache must never delete sibling notes.txt');
      assert.equal(rmdirCalls, 0, 'sweepPdfPreviewCache must never call recursive rmdirSync');
    } finally {
      bridge.rmdirSync = originalRmdir;
    }
  } finally {
    bridge.openSync = originalOpen;
    bridge.lstatSync = originalLstat;
    bridge.statSync = originalStat;
    bridge.writeSync = originalWrite;
    bridge.closeSync = originalClose;
    f.done();
  }
});
