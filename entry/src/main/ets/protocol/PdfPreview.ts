export const PDF_PARSE_SUCCESS: number = 0;
export const PDF_PARSE_ERROR_FILE: number = 1;
export const PDF_PARSE_ERROR_FORMAT: number = 2;
export const PDF_PARSE_ERROR_PASSWORD: number = 3;
export const PDF_PARSE_ERROR_HANDLER: number = 4;
export const PDF_PARSE_ERROR_CERT: number = 5;

export const PDF_REDIRECT_LAUNCH: number = 4;
export const PDF_REDIRECT_URI: number = 6;

export const PDF_PREVIEW_MAX_BYTES: number = 100 * 1024 * 1024;
export const PDF_PREVIEW_SUBDIR: string = 't3-pdf-preview';
export const PDF_PREVIEW_SESSION_DIR_PREFIX: string = 'doc-';
export const PDF_PREVIEW_DOCUMENT_NAME: string = 'document.pdf';

const OWNED_PDF_TEMP_NAME_RE: RegExp = /^pdf-[0-9]{13,16}-[0-9]+-[a-z0-9]{4,16}\.pdf$/;
const OWNED_PDF_SESSION_DIR_RE: RegExp = /^doc-[A-Za-z0-9_-]{6,32}$/;
const PDF_HEADER_SCAN_WINDOW: number = 64 * 1024;
const PDF_MAGIC_BYTES: number[] = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PDF_ENCRYPT_MARKER: number[] = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]; // /Encrypt
const MAX_REDIRECT_URL_LENGTH: number = 4096;

export type PdfPreviewStatus =
  | 'idle'
  | 'loading'
  | 'password-required'
  | 'password-incorrect'
  | 'unlocking'
  | 'ready'
  | 'error';

export interface PdfParseClassification {
  status: PdfPreviewStatus;
  message: string;
}

export interface PdfPreviewTarget {
  cwd: string;
  path: string;
  cacheScope?: string;
}

export interface PdfPreviewSessionState {
  status: PdfPreviewStatus;
  message: string;
  encryptedHint: boolean;
  hasTempFile: boolean;
}

export interface PdfControllerLike {
  loadDocument: (tempPath: string, password: string) => Promise<number>;
  releaseDocument: () => void;
}

export interface PdfControllerLoadResult {
  stale: boolean;
  code: number;
}

export interface PdfPreviewSessionHost {
  download: (cwd: string, path: string) => Promise<ArrayBuffer>;
  writeTemp: (bytes: ArrayBuffer) => string;
  removeTemp: (tempPath: string) => void;
  coordinator?: PdfControllerCoordinator;
  controller?: PdfControllerLike;
  loadDocument?: (tempPath: string, password: string) => Promise<number>;
  releaseDocument?: () => void;
  onStateChange?: (state: PdfPreviewSessionState) => void;
}

export function classifyPdfParseResult(result: number, passwordSubmitted: boolean): PdfParseClassification {
  if (result === PDF_PARSE_SUCCESS) {
    return { status: 'ready', message: '' };
  }
  if (result === PDF_PARSE_ERROR_PASSWORD) {
    if (passwordSubmitted) {
      return { status: 'password-incorrect', message: '密码错误，请重试。' };
    }
    return { status: 'password-required', message: '此文件需要密码。' };
  }
  if (result === PDF_PARSE_ERROR_FILE) {
    return { status: 'error', message: '无法加载 PDF 文件。' };
  }
  if (result === PDF_PARSE_ERROR_CERT) {
    return { status: 'error', message: '暂不支持此 PDF 的加密证书方式。' };
  }
  if (result === PDF_PARSE_ERROR_FORMAT || result === PDF_PARSE_ERROR_HANDLER) {
    return { status: 'error', message: '无法渲染此 PDF，文件可能已损坏。' };
  }
  return { status: 'error', message: '无法渲染此 PDF，文件可能已损坏。' };
}

export function isOwnedPdfTempName(name: string): boolean {
  if (typeof name !== 'string') return false;
  return OWNED_PDF_TEMP_NAME_RE.test(name);
}

export function isOwnedPdfSessionDirName(name: string): boolean {
  if (typeof name !== 'string') return false;
  return OWNED_PDF_SESSION_DIR_RE.test(name);
}

export function buildPdfTempFileName(now: number, seq: number, token: string): string {
  const safeNow = Number.isFinite(now) && now >= 1000000000000 && now <= 9999999999999999
    ? Math.floor(now)
    : Math.max(1000000000000, Math.floor(Date.now()));
  const safeSeq = Number.isFinite(seq) && seq >= 0 ? Math.floor(seq) : 0;
  const rawToken = typeof token === 'string' ? token.toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const sliced = rawToken.slice(0, 16);
  const safeToken = sliced.length >= 4 ? sliced : (sliced + '0000').slice(0, 4);
  return 'pdf-' + safeNow + '-' + safeSeq + '-' + safeToken + '.pdf';
}

export function pdfPreviewDir(cacheDir: string): string {
  if (typeof cacheDir !== 'string') return '';
  const trimmed = cacheDir.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed + '/' + PDF_PREVIEW_SUBDIR;
}

function isValidSafeHttpUrl(url: string): boolean {
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return false;
  const schemeEnd = url.indexOf('://');
  const rest = url.slice(schemeEnd + 3);
  let authorityEnd = rest.length;
  for (const sep of ['/', '?', '#']) {
    const idx = rest.indexOf(sep);
    if (idx >= 0 && idx < authorityEnd) authorityEnd = idx;
  }
  const authority = rest.slice(0, authorityEnd);
  if (!authority || authority.includes('\\')) return false;
  const at = authority.lastIndexOf('@');
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  if (!hostPort) return false;
  if (hostPort.startsWith('[')) {
    const close = hostPort.indexOf(']');
    if (close <= 1) return false;
    const host = hostPort.slice(1, close);
    if (!/^[a-fA-F0-9:]+$/.test(host)) return false;
    const after = hostPort.slice(close + 1);
    if (after) {
      if (!/^:\d{1,5}$/.test(after)) return false;
      const port = Number(after.slice(1));
      if (port < 1 || port > 65535) return false;
    }
    return true;
  }
  const colon = hostPort.indexOf(':');
  if (colon >= 0 && hostPort.indexOf(':', colon + 1) >= 0) return false;
  const host = colon >= 0 ? hostPort.slice(0, colon) : hostPort;
  if (!host || host === '.' || host === '..' || /[\\/@?#<>"{}|^`\[\]\s]/.test(host)) return false;
  if (colon >= 0) {
    const portStr = hostPort.slice(colon + 1);
    if (!/^\d{1,5}$/.test(portStr)) return false;
    const port = Number(portStr);
    if (port < 1 || port > 65535) return false;
  }
  return true;
}

function isValidSafeMailtoUrl(url: string): boolean {
  if (!/^mailto:[^\s]+$/i.test(url)) return false;
  const rest = url.slice('mailto:'.length);
  if (!rest || rest.startsWith('//') || rest.includes('\\')) return false;
  const q = rest.indexOf('?');
  const recipient = q >= 0 ? rest.slice(0, q) : rest;
  if (!recipient) return false;
  const at = recipient.indexOf('@');
  if (at <= 0 || at >= recipient.length - 1) return false;
  return true;
}

export function safePdfRedirectUrl(actionType: number, content: string): string | undefined {
  if (actionType !== PDF_REDIRECT_URI) return undefined;
  if (typeof content !== 'string') return undefined;
  if (/[\u0000-\u001f\u007f]/.test(content)) return undefined;
  const trimmed = content.trim();
  if (!trimmed || trimmed.length > MAX_REDIRECT_URL_LENGTH) return undefined;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://') || lower.startsWith('http://')) {
    return isValidSafeHttpUrl(trimmed) ? trimmed : undefined;
  }
  if (lower.startsWith('mailto:')) {
    return isValidSafeMailtoUrl(trimmed) ? trimmed : undefined;
  }
  return undefined;
}

function isPdfWhitespace(byte: number): boolean {
  return byte === 0x00 || byte === 0x09 || byte === 0x0a || byte === 0x0c || byte === 0x0d || byte === 0x20;
}

function isPdfDigit(byte: number): boolean {
  return byte >= 0x30 && byte <= 0x39;
}

function isPdfDelimiterOrWs(byte: number): boolean {
  return (
    isPdfWhitespace(byte) ||
    byte === 0x28 || // (
    byte === 0x29 || // )
    byte === 0x3c || // <
    byte === 0x3e || // >
    byte === 0x5b || // [
    byte === 0x5d || // ]
    byte === 0x7b || // {
    byte === 0x7d || // }
    byte === 0x2f || // /
    byte === 0x25 // %
  );
}

function containsBytes(haystack: Uint8Array, start: number, end: number, needle: number[]): boolean {
  const limit = end - needle.length;
  for (let i = start; i <= limit; i += 1) {
    let matched = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

function hasEncryptDictInRange(bytes: Uint8Array, start: number, end: number): boolean {
  const limit = end - PDF_ENCRYPT_MARKER.length;
  for (let i = start; i <= limit; i += 1) {
    let matched = true;
    for (let j = 0; j < PDF_ENCRYPT_MARKER.length; j += 1) {
      if (bytes[i + j] !== PDF_ENCRYPT_MARKER[j]) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    let cursor = i + PDF_ENCRYPT_MARKER.length;
    if (cursor >= end) continue;
    // Inline dictionary directly adjacent: /Encrypt<<...>>
    if (cursor + 1 < end && bytes[cursor] === 0x3c && bytes[cursor + 1] === 0x3c) {
      return true;
    }
    // Must be followed by PDF whitespace so names like /EncryptMetadata or /Encrypted do not match.
    if (!isPdfWhitespace(bytes[cursor])) continue;
    while (cursor < end && isPdfWhitespace(bytes[cursor])) cursor += 1;
    if (cursor >= end) continue;
    // Inline dictionary after whitespace: /Encrypt << ... >>
    if (cursor + 1 < end && bytes[cursor] === 0x3c && bytes[cursor + 1] === 0x3c) {
      return true;
    }
    // Indirect object reference: /Encrypt <obj> <gen> R
    if (isPdfDigit(bytes[cursor])) {
      while (cursor < end && isPdfDigit(bytes[cursor])) cursor += 1;
      if (cursor >= end || !isPdfWhitespace(bytes[cursor])) continue;
      while (cursor < end && isPdfWhitespace(bytes[cursor])) cursor += 1;
      if (cursor >= end || !isPdfDigit(bytes[cursor])) continue;
      while (cursor < end && isPdfDigit(bytes[cursor])) cursor += 1;
      if (cursor >= end || !isPdfWhitespace(bytes[cursor])) continue;
      while (cursor < end && isPdfWhitespace(bytes[cursor])) cursor += 1;
      if (cursor < end && bytes[cursor] === 0x52) {
        const nextIdx = cursor + 1;
        if (nextIdx >= end || isPdfDelimiterOrWs(bytes[nextIdx])) {
          return true;
        }
      }
    }
  }
  return false;
}

export function detectPdfEncryptedHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < PDF_MAGIC_BYTES.length) return false;
  const magicEnd = Math.min(bytes.byteLength, 1024);
  if (!containsBytes(bytes, 0, magicEnd, PDF_MAGIC_BYTES)) return false;
  const headEnd = Math.min(bytes.byteLength, PDF_HEADER_SCAN_WINDOW);
  if (hasEncryptDictInRange(bytes, 0, headEnd)) return true;
  if (bytes.byteLength > PDF_HEADER_SCAN_WINDOW) {
    const tailStart = Math.max(0, bytes.byteLength - PDF_HEADER_SCAN_WINDOW);
    if (hasEncryptDictInRange(bytes, tailStart, bytes.byteLength)) return true;
  }
  return false;
}

const controllerCoordinators: Map<PdfControllerLike, PdfControllerCoordinator> = new Map();

export class PdfControllerCoordinator {
  private readonly controller: PdfControllerLike;
  private readonly registeredInMap: boolean;
  private queue: Promise<void> = Promise.resolve();
  private pendingCount: number = 0;
  private ownerToken: number = 0;
  private ownerActive: boolean = false;

  constructor(controller: PdfControllerLike, registeredInMap: boolean = false) {
    this.controller = controller;
    this.registeredInMap = registeredInMap;
  }

  static forController(controller: PdfControllerLike): PdfControllerCoordinator {
    const existing = controllerCoordinators.get(controller);
    if (existing) return existing;
    const created = new PdfControllerCoordinator(controller, true);
    controllerCoordinators.set(controller, created);
    return created;
  }

  claimOwnership(): number {
    this.ownerToken += 1;
    this.ownerActive = true;
    return this.ownerToken;
  }

  releaseOwnership(ownerToken: number): void {
    if (ownerToken === this.ownerToken) {
      this.ownerActive = false;
      this.maybeCleanupMap();
    }
  }

  currentOwner(): number {
    return this.ownerToken;
  }

  private safeRelease(): void {
    try {
      this.controller.releaseDocument();
    } catch (_) {}
  }

  private maybeCleanupMap(): void {
    if (this.registeredInMap && this.pendingCount === 0 && !this.ownerActive) {
      if (controllerCoordinators.get(this.controller) === this) {
        controllerCoordinators.delete(this.controller);
      }
    }
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.pendingCount += 1;
    const run = async (): Promise<T> => {
      try {
        return await task();
      } finally {
        this.pendingCount -= 1;
        this.maybeCleanupMap();
      }
    };
    const next = this.queue.then(run, run);
    this.queue = next.then(
      () => {},
      () => {}
    );
    return next;
  }

  enqueueLoad(
    ownerToken: number,
    isStillCurrent: () => boolean,
    tempPath: string,
    password: string
  ): Promise<PdfControllerLoadResult> {
    return this.enqueue<PdfControllerLoadResult>(async (): Promise<PdfControllerLoadResult> => {
      if (ownerToken !== this.ownerToken || !isStillCurrent()) {
        return { stale: true, code: -1 };
      }
      this.safeRelease();
      try {
        const code = await this.controller.loadDocument(tempPath, password);
        if (ownerToken !== this.ownerToken) {
          return { stale: true, code: -1 };
        }
        if (!isStillCurrent()) {
          this.safeRelease();
          return { stale: true, code: -1 };
        }
        return { stale: false, code: Number(code) };
      } catch (error) {
        if (ownerToken !== this.ownerToken) {
          return { stale: true, code: -1 };
        }
        if (!isStillCurrent()) {
          this.safeRelease();
          return { stale: true, code: -1 };
        }
        throw error as Error;
      }
    });
  }

  enqueueRelease(ownerToken: number, shouldRelease?: () => boolean): Promise<void> {
    if (ownerToken !== this.ownerToken) {
      return Promise.resolve();
    }
    if (this.pendingCount === 0) {
      if (!shouldRelease || shouldRelease()) {
        this.safeRelease();
      }
      return Promise.resolve();
    }
    return this.enqueue<void>(async (): Promise<void> => {
      if (ownerToken !== this.ownerToken) {
        return;
      }
      if (shouldRelease && !shouldRelease()) {
        return;
      }
      this.safeRelease();
    });
  }

  releaseIfUnowned(): Promise<void> {
    const snapshotOwner = this.ownerToken;
    if (this.pendingCount === 0) {
      if (!this.ownerActive && snapshotOwner === this.ownerToken) {
        this.safeRelease();
      }
      return Promise.resolve();
    }
    return this.enqueue<void>(async (): Promise<void> => {
      if (!this.ownerActive && snapshotOwner === this.ownerToken) {
        this.safeRelease();
      }
    });
  }
}

export class PdfPreviewSession {
  private readonly host: PdfPreviewSessionHost;
  private readonly coordinator: PdfControllerCoordinator;
  private readonly ownerToken: number;
  private seq: number = 0;
  private disposed: boolean = false;
  private tempPath: string = '';
  private lastTarget: PdfPreviewTarget | undefined = undefined;
  private state: PdfPreviewSessionState = {
    status: 'idle',
    message: '',
    encryptedHint: false,
    hasTempFile: false
  };

  constructor(host: PdfPreviewSessionHost) {
    this.host = host;
    if (host.coordinator) {
      this.coordinator = host.coordinator;
    } else if (host.controller) {
      this.coordinator = PdfControllerCoordinator.forController(host.controller);
    } else {
      const loadFn = host.loadDocument;
      const releaseFn = host.releaseDocument;
      if (!loadFn || !releaseFn) {
        throw new Error('PdfPreviewSession 需要 coordinator、controller 或 loadDocument/releaseDocument');
      }
      this.coordinator = new PdfControllerCoordinator({
        loadDocument: loadFn,
        releaseDocument: releaseFn
      });
    }
    this.ownerToken = this.coordinator.claimOwnership();
  }

  getState(): PdfPreviewSessionState {
    return {
      status: this.state.status,
      message: this.state.message,
      encryptedHint: this.state.encryptedHint,
      hasTempFile: this.state.hasTempFile
    };
  }

  currentTempPath(): string {
    return this.tempPath;
  }

  private emitState(next: PdfPreviewSessionState): void {
    this.state = {
      status: next.status,
      message: next.message,
      encryptedHint: next.encryptedHint,
      hasTempFile: next.hasTempFile
    };
    if (this.host.onStateChange) {
      this.host.onStateChange(this.getState());
    }
  }

  private safeRemoveTemp(targetPath: string): void {
    if (!targetPath) return;
    try {
      this.host.removeTemp(targetPath);
    } catch (_) {}
  }

  private enqueueRelease(seqSnapshot: number): void {
    void this.coordinator.enqueueRelease(
      this.ownerToken,
      (): boolean => this.disposed || this.seq === seqSnapshot
    );
  }

  private cleanupActiveDocument(seqSnapshot: number): void {
    this.enqueueRelease(seqSnapshot);
    const oldTemp = this.tempPath;
    this.tempPath = '';
    if (oldTemp) {
      this.safeRemoveTemp(oldTemp);
    }
  }

  private async runLoad(
    seq: number,
    targetTempPath: string,
    password: string,
    passwordSubmitted: boolean
  ): Promise<PdfPreviewSessionState> {
    const isStillCurrent = (): boolean =>
      !this.disposed && seq === this.seq && this.tempPath === targetTempPath;
    try {
      const result = await this.coordinator.enqueueLoad(
        this.ownerToken,
        isStillCurrent,
        targetTempPath,
        password
      );
      if (result.stale || !isStillCurrent()) {
        return this.getState();
      }
      const classified = classifyPdfParseResult(result.code, passwordSubmitted);
      this.emitState({
        status: classified.status,
        message: classified.message,
        encryptedHint: this.state.encryptedHint || result.code === PDF_PARSE_ERROR_PASSWORD,
        hasTempFile: this.tempPath.length > 0
      });
      return this.getState();
    } catch (_) {
      if (!isStillCurrent()) {
        return this.getState();
      }
      // Never leak raw error strings or password material into state/UI.
      this.emitState({
        status: 'error',
        message: '无法渲染此 PDF，文件可能已损坏。',
        encryptedHint: this.state.encryptedHint,
        hasTempFile: this.tempPath.length > 0
      });
      return this.getState();
    }
  }

  async open(target: PdfPreviewTarget): Promise<PdfPreviewSessionState> {
    if (this.disposed) return this.getState();
    const seq = ++this.seq;
    this.lastTarget = {
      cwd: target.cwd,
      path: target.path,
      cacheScope: target.cacheScope
    };
    this.cleanupActiveDocument(seq);
    if (!target.path || !target.path.trim()) {
      this.emitState({
        status: 'error',
        message: '无法加载 PDF 文件。',
        encryptedHint: false,
        hasTempFile: false
      });
      return this.getState();
    }
    this.emitState({
      status: 'loading',
      message: '',
      encryptedHint: false,
      hasTempFile: false
    });
    let bytes: ArrayBuffer;
    try {
      bytes = await this.host.download(target.cwd, target.path);
    } catch (_) {
      if (this.disposed || seq !== this.seq) return this.getState();
      this.emitState({
        status: 'error',
        message: '无法加载 PDF 文件。',
        encryptedHint: false,
        hasTempFile: false
      });
      return this.getState();
    }
    if (this.disposed || seq !== this.seq) {
      return this.getState();
    }
    if (!bytes || bytes.byteLength <= 0) {
      this.emitState({
        status: 'error',
        message: '无法加载 PDF 文件。',
        encryptedHint: false,
        hasTempFile: false
      });
      return this.getState();
    }
    if (bytes.byteLength > PDF_PREVIEW_MAX_BYTES) {
      this.emitState({
        status: 'error',
        message: 'PDF 文件超过 100 MB 预览限制，请保存或分享查看。',
        encryptedHint: false,
        hasTempFile: false
      });
      return this.getState();
    }
    const encryptedHint = detectPdfEncryptedHeader(new Uint8Array(bytes));
    let writtenPath = '';
    try {
      writtenPath = this.host.writeTemp(bytes);
    } catch (_) {
      if (this.disposed || seq !== this.seq) return this.getState();
      this.emitState({
        status: 'error',
        message: '无法准备 PDF 临时预览文件。',
        encryptedHint,
        hasTempFile: false
      });
      return this.getState();
    }
    if (this.disposed || seq !== this.seq) {
      this.safeRemoveTemp(writtenPath);
      return this.getState();
    }
    this.tempPath = writtenPath;
    this.emitState({
      status: 'loading',
      message: '',
      encryptedHint,
      hasTempFile: true
    });
    return this.runLoad(seq, writtenPath, '', false);
  }

  async submitPassword(password: string): Promise<PdfPreviewSessionState> {
    if (this.disposed || !this.tempPath) return this.getState();
    if (this.state.status === 'loading' || this.state.status === 'unlocking') {
      return this.getState();
    }
    const currentTemp = this.tempPath;
    const seq = ++this.seq;
    this.emitState({
      status: 'unlocking',
      message: '',
      encryptedHint: this.state.encryptedHint,
      hasTempFile: true
    });
    return this.runLoad(seq, currentTemp, password, true);
  }

  async retry(): Promise<PdfPreviewSessionState> {
    if (this.disposed || !this.lastTarget) return this.getState();
    return this.open(this.lastTarget);
  }

  close(): void {
    if (this.disposed) return;
    if (this.state.status === 'idle' && !this.tempPath) return;
    this.seq += 1;
    this.cleanupActiveDocument(this.seq);
    this.emitState({
      status: 'idle',
      message: '',
      encryptedHint: false,
      hasTempFile: false
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.seq += 1;
    this.cleanupActiveDocument(this.seq);
    this.coordinator.releaseOwnership(this.ownerToken);
    this.state = {
      status: 'idle',
      message: '',
      encryptedHint: false,
      hasTempFile: false
    };
  }
}
