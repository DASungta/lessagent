import { fileIo } from '@kit.CoreFileKit';
import { BusinessError } from '@kit.BasicServicesKit';
import {
  isOwnedPdfSessionDirName,
  isOwnedPdfTempName,
  PDF_PREVIEW_DOCUMENT_NAME,
  PDF_PREVIEW_MAX_BYTES,
  PDF_PREVIEW_SESSION_DIR_PREFIX,
  pdfPreviewDir
} from '../protocol/PdfPreview';

export interface PdfPreviewSweepResult {
  removed: number;
  failed: number;
}

interface PinnedDirectory {
  path: string;
  fd: number;
  stat: fileIo.Stat;
}

interface PinnedPreviewContext {
  root: PinnedDirectory;
  dir: PinnedDirectory;
}

const ERRNO_ENOENT: number = 13900002;
let tempSequence: number = 0;

function isNotFoundError(error: Object): boolean {
  return (error as BusinessError).code === ERRNO_ENOENT;
}

function generateTempToken(): string {
  const high = Math.floor(Math.random() * 0x100000000).toString(36);
  const low = Math.floor(Math.random() * 0x100000000).toString(36);
  return (high + low).replace(/[^a-z0-9]/g, '').slice(0, 12);
}

function closeFdQuietly(fd: number): void {
  if (fd < 0) return;
  try {
    fileIo.closeSync(fd);
  } catch (_) {}
}

function statInoKey(stat: fileIo.Stat): string {
  if (typeof stat.ino === 'bigint' || typeof stat.ino === 'number') {
    return String(stat.ino);
  }
  return '';
}

function sameStatIdentity(expected: fileIo.Stat, actual: fileIo.Stat): boolean {
  const expectedIno = statInoKey(expected);
  const actualIno = statInoKey(actual);
  if (expectedIno && actualIno && expectedIno !== actualIno) {
    return false;
  }
  if (typeof expected.uid === 'number' && typeof actual.uid === 'number' && expected.uid !== actual.uid) {
    return false;
  }
  if (typeof expected.gid === 'number' && typeof actual.gid === 'number' && expected.gid !== actual.gid) {
    return false;
  }
  return true;
}

function openPinnedDirectory(dirPath: string, errorLabel: string): PinnedDirectory {
  const pathStat = fileIo.lstatSync(dirPath);
  if (!pathStat.isDirectory() || pathStat.isSymbolicLink()) {
    throw new Error(errorLabel);
  }
  const readOnlyFlag: number = typeof fileIo.OpenMode.READ_ONLY === 'number' ? fileIo.OpenMode.READ_ONLY : 0;
  const dirFlag: number = typeof fileIo.OpenMode.DIR === 'number' ? fileIo.OpenMode.DIR : 0;
  const noFollowFlag: number = typeof fileIo.OpenMode.NOFOLLOW === 'number' ? fileIo.OpenMode.NOFOLLOW : 0;
  const handle = fileIo.openSync(dirPath, readOnlyFlag | dirFlag | noFollowFlag);
  try {
    const fdStat = fileIo.statSync(handle.fd);
    if (!fdStat.isDirectory() || fdStat.isSymbolicLink() || !sameStatIdentity(pathStat, fdStat)) {
      throw new Error(errorLabel);
    }
    return { path: dirPath, fd: handle.fd, stat: fdStat };
  } catch (error) {
    closeFdQuietly(handle.fd);
    throw error as Error;
  }
}

function verifyPinnedDirectory(pinned: PinnedDirectory, errorLabel: string): void {
  const current = fileIo.lstatSync(pinned.path);
  if (!current.isDirectory() || current.isSymbolicLink() || !sameStatIdentity(pinned.stat, current)) {
    throw new Error(errorLabel);
  }
}

function normalizeCacheRootPath(cacheDir: string): string {
  if (typeof cacheDir !== 'string' || !cacheDir.trim() || /[\u0000-\u001f\u007f]/.test(cacheDir)) {
    throw new Error('PDF 缓存根目录无效');
  }
  const normalized = cacheDir.trim().replace(/\/+$/, '');
  if (!normalized) throw new Error('PDF 缓存根目录无效');
  return normalized;
}

function ensurePinnedPreviewContext(
  cacheDir: string,
  createIfMissing: boolean
): PinnedPreviewContext | undefined {
  const normalized = normalizeCacheRootPath(cacheDir);
  const root = openPinnedDirectory(normalized, 'PDF 缓存根目录类型无效');
  try {
    const dirPath = pdfPreviewDir(normalized);
    if (!dirPath) throw new Error('PDF 临时预览目录无效');
    try {
      const dir = openPinnedDirectory(dirPath, 'PDF 临时预览目录类型无效');
      verifyPinnedDirectory(root, 'PDF 缓存根目录发生变化');
      return { root, dir };
    } catch (error) {
      if (!isNotFoundError(error as Object)) {
        throw error as Error;
      }
      if (!createIfMissing) {
        closeFdQuietly(root.fd);
        return undefined;
      }
      verifyPinnedDirectory(root, 'PDF 缓存根目录发生变化');
      fileIo.mkdirSync(dirPath);
      const dir = openPinnedDirectory(dirPath, 'PDF 临时预览目录创建后校验失败');
      verifyPinnedDirectory(root, 'PDF 缓存根目录发生变化');
      return { root, dir };
    }
  } catch (error) {
    closeFdQuietly(root.fd);
    throw error as Error;
  }
}

function createSessionDir(parentDir: string): string {
  if (typeof fileIo.mkdtempSync === 'function') {
    return fileIo.mkdtempSync(parentDir + '/' + PDF_PREVIEW_SESSION_DIR_PREFIX + 'XXXXXX');
  }
  tempSequence += 1;
  const fallbackName = PDF_PREVIEW_SESSION_DIR_PREFIX + String(Date.now()) + String(tempSequence) + generateTempToken();
  const fallbackDir = parentDir + '/' + fallbackName;
  fileIo.mkdirSync(fallbackDir);
  return fallbackDir;
}

function writeBufferSync(fd: number, bytes: ArrayBuffer): void {
  const total = bytes.byteLength;
  let offset = 0;
  while (offset < total) {
    const slice = offset === 0 ? bytes : bytes.slice(offset);
    const written = fileIo.writeSync(fd, slice);
    if (written <= 0) throw new Error('写入 PDF 临时文件失败');
    offset += written;
  }
  fileIo.fsyncSync(fd);
}

export function writePdfPreviewTempFile(cacheDir: string, bytes: ArrayBuffer): string {
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength <= 0) {
    throw new Error('PDF 预览内容为空');
  }
  if (bytes.byteLength > PDF_PREVIEW_MAX_BYTES) {
    throw new Error('PDF 文件超过 100 MB 预览限制');
  }
  const pinned = ensurePinnedPreviewContext(cacheDir, true);
  if (!pinned) throw new Error('PDF 临时预览目录不可用');

  let sessionDir = '';
  let sessionPin: PinnedDirectory | undefined = undefined;
  let fileFd: number = -1;
  let ownsTargetFile: boolean = false;
  let targetPath: string = '';

  try {
    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');

    sessionDir = createSessionDir(pinned.dir.path);
    const expectedPrefix = pinned.dir.path + '/';
    if (!sessionDir.startsWith(expectedPrefix) || !isOwnedPdfSessionDirName(sessionDir.slice(expectedPrefix.length))) {
      throw new Error('PDF 临时会话目录名无效');
    }

    sessionPin = openPinnedDirectory(sessionDir, 'PDF 临时会话目录校验失败');
    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');

    targetPath = sessionDir + '/' + PDF_PREVIEW_DOCUMENT_NAME;
    try {
      fileIo.lstatSync(targetPath);
      throw new Error('PDF 临时文件路径冲突');
    } catch (error) {
      if (!isNotFoundError(error as Object)) {
        throw error as Error;
      }
    }

    const noFollowFlag: number = typeof fileIo.OpenMode.NOFOLLOW === 'number' ? fileIo.OpenMode.NOFOLLOW : 0;
    // Never pass OpenMode.TRUNC so a raced pre-existing file cannot be truncated before descriptor validation.
    const openMode: number = fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | noFollowFlag;
    const handle = fileIo.openSync(targetPath, openMode);
    fileFd = handle.fd;

    const fdStat = fileIo.statSync(fileFd);
    if (!fdStat.isFile() || fdStat.isSymbolicLink()) {
      throw new Error('PDF 临时文件描述符类型无效');
    }
    if (typeof fdStat.size === 'number' && fdStat.size !== 0) {
      throw new Error('PDF 临时文件已存在且非空');
    }

    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
    verifyPinnedDirectory(sessionPin, 'PDF 临时会话目录发生变化');

    const openedLstat = fileIo.lstatSync(targetPath);
    if (!openedLstat.isFile() || openedLstat.isSymbolicLink() || !sameStatIdentity(fdStat, openedLstat)) {
      throw new Error('PDF 临时文件校验失败');
    }
    ownsTargetFile = true;

    writeBufferSync(fileFd, bytes);
    fileIo.closeSync(fileFd);
    fileFd = -1;

    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
    verifyPinnedDirectory(sessionPin, 'PDF 临时会话目录发生变化');

    const writtenStat = fileIo.lstatSync(targetPath);
    if (
      !writtenStat.isFile() ||
      writtenStat.isSymbolicLink() ||
      !sameStatIdentity(fdStat, writtenStat) ||
      (typeof writtenStat.size === 'number' && writtenStat.size !== bytes.byteLength)
    ) {
      throw new Error('PDF 临时文件校验失败');
    }
    return targetPath;
  } catch (error) {
    closeFdQuietly(fileFd);
    fileFd = -1;
    if (ownsTargetFile && targetPath && sessionPin) {
      try {
        verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
        verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
        verifyPinnedDirectory(sessionPin, 'PDF 临时会话目录发生变化');
        const cleanupStat = fileIo.lstatSync(targetPath);
        if (cleanupStat.isFile() && !cleanupStat.isSymbolicLink()) {
          fileIo.unlinkSync(targetPath);
        }
      } catch (_) {}
    }
    if (sessionPin) {
      closeFdQuietly(sessionPin.fd);
      sessionPin = undefined;
    }
    throw error as Error;
  } finally {
    closeFdQuietly(fileFd);
    if (sessionPin) closeFdQuietly(sessionPin.fd);
    closeFdQuietly(pinned.dir.fd);
    closeFdQuietly(pinned.root.fd);
  }
}

export function removePdfPreviewTempFile(cacheDir: string, filePath: string): void {
  if (!filePath) return;
  if (/[\u0000-\u001f\u007f]/.test(filePath) || filePath.includes('\\') || filePath.includes('..')) {
    throw new Error('PDF 临时文件路径无效');
  }
  const normalizedRoot = normalizeCacheRootPath(cacheDir);
  const expectedDir = pdfPreviewDir(normalizedRoot);
  if (!expectedDir) throw new Error('PDF 临时预览目录无效');
  const prefix = expectedDir + '/';
  if (!filePath.startsWith(prefix)) {
    throw new Error('PDF 临时文件路径越界');
  }
  const relative = filePath.slice(prefix.length);
  const slashIndex = relative.indexOf('/');
  let sessionName = '';
  let fileName = '';
  if (slashIndex >= 0) {
    if (relative.indexOf('/', slashIndex + 1) >= 0) {
      throw new Error('PDF 临时文件归属无效');
    }
    sessionName = relative.slice(0, slashIndex);
    fileName = relative.slice(slashIndex + 1);
    if (!isOwnedPdfSessionDirName(sessionName) || fileName !== PDF_PREVIEW_DOCUMENT_NAME) {
      throw new Error('PDF 临时文件归属无效');
    }
  } else {
    if (!isOwnedPdfTempName(relative)) {
      throw new Error('PDF 临时文件归属无效');
    }
    fileName = relative;
  }

  const pinned = ensurePinnedPreviewContext(cacheDir, false);
  if (!pinned) return;

  let sessionPin: PinnedDirectory | undefined = undefined;
  try {
    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');

    if (sessionName) {
      const sessionDir = pinned.dir.path + '/' + sessionName;
      try {
        sessionPin = openPinnedDirectory(sessionDir, '拒绝删除符号链接或非目录 PDF 会话目录');
      } catch (error) {
        if (isNotFoundError(error as Object)) return;
        throw error as Error;
      }
      verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
      verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');

      const safePath = sessionDir + '/' + fileName;
      let fileExists = true;
      try {
        const stat = fileIo.lstatSync(safePath);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          throw new Error('拒绝删除符号链接或非普通 PDF 临时文件');
        }
      } catch (error) {
        if (isNotFoundError(error as Object)) {
          fileExists = false;
        } else {
          throw error as Error;
        }
      }
      if (fileExists) {
        verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
        verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
        verifyPinnedDirectory(sessionPin, 'PDF 临时会话目录发生变化');
        fileIo.unlinkSync(safePath);
      }

      // HarmonyOS fileIo.rmdirSync is recursive with no non-recursive rmdir primitive;
      // keep the empty 0700 session directory rather than risk recursively deleting a concurrent sibling.
      closeFdQuietly(sessionPin.fd);
      sessionPin = undefined;
      return;
    }

    const safePath = pinned.dir.path + '/' + fileName;
    try {
      const stat = fileIo.lstatSync(safePath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error('拒绝删除符号链接或非普通 PDF 临时文件');
      }
    } catch (error) {
      if (isNotFoundError(error as Object)) return;
      throw error as Error;
    }
    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
    fileIo.unlinkSync(safePath);
  } finally {
    if (sessionPin) closeFdQuietly(sessionPin.fd);
    closeFdQuietly(pinned.dir.fd);
    closeFdQuietly(pinned.root.fd);
  }
}

export function sweepPdfPreviewCache(cacheDir: string): PdfPreviewSweepResult {
  const pinned = ensurePinnedPreviewContext(cacheDir, false);
  if (!pinned) {
    return { removed: 0, failed: 0 };
  }
  let removed = 0;
  let failed = 0;
  try {
    verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
    verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
    const entries = fileIo.listFileSync(pinned.dir.path);
    for (const name of entries) {
      if (isOwnedPdfSessionDirName(name)) {
        const sessionPath = pinned.dir.path + '/' + name;
        let sessionPin: PinnedDirectory | undefined = undefined;
        try {
          verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
          verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
          const stat = fileIo.lstatSync(sessionPath);
          if (!stat.isDirectory() || stat.isSymbolicLink()) {
            failed += 1;
            continue;
          }
          sessionPin = openPinnedDirectory(sessionPath, 'PDF 临时会话目录校验失败');
          const children = fileIo.listFileSync(sessionPath);
          let childFailed = false;
          let removedInSession = 0;
          for (const child of children) {
            if (child !== PDF_PREVIEW_DOCUMENT_NAME && !isOwnedPdfTempName(child)) {
              continue;
            }
            const childPath = sessionPath + '/' + child;
            try {
              verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
              verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
              verifyPinnedDirectory(sessionPin, 'PDF 临时会话目录发生变化');
              const childStat = fileIo.lstatSync(childPath);
              if (!childStat.isFile() || childStat.isSymbolicLink()) {
                childFailed = true;
                continue;
              }
              fileIo.unlinkSync(childPath);
              removedInSession += 1;
            } catch (_) {
              childFailed = true;
            }
          }
          closeFdQuietly(sessionPin.fd);
          sessionPin = undefined;
          removed += removedInSession;
          if (childFailed) {
            failed += 1;
          }
        } catch (_) {
          if (sessionPin) closeFdQuietly(sessionPin.fd);
          failed += 1;
        }
        continue;
      }
      if (!isOwnedPdfTempName(name)) continue;
      const fullPath = pinned.dir.path + '/' + name;
      try {
        verifyPinnedDirectory(pinned.root, 'PDF 缓存根目录发生变化');
        verifyPinnedDirectory(pinned.dir, 'PDF 临时预览目录发生变化');
        const stat = fileIo.lstatSync(fullPath);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          failed += 1;
          continue;
        }
        fileIo.unlinkSync(fullPath);
        removed += 1;
      } catch (_) {
        failed += 1;
      }
    }
    return { removed, failed };
  } finally {
    closeFdQuietly(pinned.dir.fd);
    closeFdQuietly(pinned.root.fd);
  }
}
