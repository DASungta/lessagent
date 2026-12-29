import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { stableHash } from '../protocol/Monogram';
import {
  detectFaviconExtension,
  extractIcoEmbeddedPng,
  PROJECT_FAVICON_CACHE_MAX_BYTES,
  PROJECT_FAVICON_CACHE_MAX_ENTRIES,
  projectFaviconResourceKey,
  resolveSvgColorScheme
} from '../protocol/ProjectFavicon';
import { T3Client } from './T3Client';

export interface ProjectFaviconTargetInput {
  localId: string;
  environmentId: string;
  workspaceRoot: string;
  faviconPath?: string;
}

export interface ProjectFaviconSnapshot {
  status: 'loading' | 'ready' | 'missing' | 'error';
  uri: string;
  revision: string;
}

interface PersistedFaviconEntry {
  key: string;
  environmentId: string;
  cwd: string;
  faviconPath: string;
  revision: string;
  isSvg: boolean;
  lightFileName: string;
  darkFileName: string;
  sizeBytes: number;
  updatedAt: number;
}

interface RuntimeFaviconEntry {
  status: 'ready' | 'missing' | 'error';
  uriLight: string;
  uriDark: string;
  revision: string;
  checkedAt: number;
  expiresAt: number;
  sessionGeneration: number;
  localId: string;
  environmentId: string;
  workspaceRoot: string;
  faviconPath: string;
}

interface QueuedFaviconJob {
  key: string;
  target: ProjectFaviconTargetInput;
  forceRefresh: boolean;
}

const CACHE_SUBDIR: string = 't3-project-favicons';
const INDEX_FILE_NAME: string = 'index.json';
const MAX_CONCURRENT_FETCHES: number = 4;
const READY_REFRESH_INTERVAL_MS: number = 30 * 60 * 1000;
const MISSING_RECHECK_INTERVAL_MS: number = 10 * 60 * 1000;
const ERROR_BACKOFF_MS: number = 30 * 1000;
const INDEX_SAVE_DEBOUNCE_MS: number = 300;

function writeBytesAtomically(filePath: string, data: ArrayBuffer): number {
  const tmpPath = filePath + '.tmp-' + String(Date.now()) + '-' + String(Math.floor(Math.random() * 10000));
  const handle = fileIo.openSync(tmpPath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
  try {
    fileIo.writeSync(handle.fd, data);
    fileIo.fsyncSync(handle.fd);
  } finally {
    fileIo.closeSync(handle);
  }
  try {
    fileIo.renameSync(tmpPath, filePath);
  } catch (_) {
    try { fileIo.unlinkSync(tmpPath); } catch (_) {}
    const direct = fileIo.openSync(filePath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    try {
      fileIo.writeSync(direct.fd, data);
      fileIo.fsyncSync(direct.fd);
    } finally {
      fileIo.closeSync(direct);
    }
  }
  return data.byteLength;
}

function writeUtf8Atomically(filePath: string, content: string): number {
  const encoder = new util.TextEncoder();
  const encoded = encoder.encodeInto(content);
  const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  return writeBytesAtomically(filePath, buffer);
}

function fileExistsNonEmpty(filePath: string): boolean {
  try {
    const stat = fileIo.statSync(filePath);
    return stat.size > 0;
  } catch (_) {
    return false;
  }
}

function safeUnlink(filePath: string): void {
  if (!filePath) return;
  try { fileIo.unlinkSync(filePath); } catch (_) {}
}

function hashFilePrefix(key: string, revision: string): string {
  const h1 = stableHash(key).toString(16).padStart(8, '0');
  const h2 = stableHash(revision + '\u0000' + key).toString(16).padStart(8, '0');
  return 'fav-' + h1 + '-' + h2;
}

export class ProjectFaviconStore {
  private cacheDir: string = '';
  private clientLookup: ((localId: string) => T3Client | undefined) | undefined = undefined;
  private diskEntries: Map<string, PersistedFaviconEntry> = new Map();
  private runtimeEntries: Map<string, RuntimeFaviconEntry> = new Map();
  private listeners: Map<string, Set<() => void>> = new Map();
  private pendingWhenOnline: Map<string, ProjectFaviconTargetInput> = new Map();
  private queuedKeys: Set<string> = new Set();
  private inFlightKeys: Set<string> = new Set();
  private queue: QueuedFaviconJob[] = [];
  private activeFetches: number = 0;
  private brokenUris: Set<string> = new Set();
  private saveTimer: number = 0;

  configure(cacheRootDir: string): void {
    const clean = (cacheRootDir || '').trim().replace(/\/+$/, '');
    if (!clean) return;
    const dir = clean + '/' + CACHE_SUBDIR;
    if (this.cacheDir === dir) return;
    this.cacheDir = dir;
    try { fileIo.mkdirSync(dir); } catch (_) {}
    this.hydrateFromDisk();
  }

  setClientLookup(lookup: (localId: string) => T3Client | undefined): void {
    this.clientLookup = lookup;
  }

  resourceKey(target: ProjectFaviconTargetInput): string {
    return projectFaviconResourceKey(target.environmentId, target.workspaceRoot, target.faviconPath);
  }

  peek(target: ProjectFaviconTargetInput, dark: boolean): ProjectFaviconSnapshot {
    if (!target.environmentId || !target.workspaceRoot) {
      return { status: 'missing', uri: '', revision: '' };
    }
    const key = this.resourceKey(target);
    const entry = this.runtimeEntries.get(key);
    if (entry === undefined) {
      return { status: 'loading', uri: '', revision: '' };
    }
    if (entry.status === 'ready') {
      const uri = dark ? entry.uriDark : entry.uriLight;
      if (uri && !this.brokenUris.has(uri)) {
        return { status: 'ready', uri, revision: entry.revision };
      }
      return { status: 'loading', uri: '', revision: '' };
    }
    if (entry.status === 'missing') {
      return { status: 'missing', uri: '', revision: '' };
    }
    return { status: 'error', uri: '', revision: '' };
  }

  subscribe(target: ProjectFaviconTargetInput, listener: () => void): () => void {
    const key = this.resourceKey(target);
    let set = this.listeners.get(key);
    if (set === undefined) {
      set = new Set<() => void>();
      this.listeners.set(key, set);
    }
    set.add(listener);
    return () => {
      const current = this.listeners.get(key);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(key);
      }
    };
  }

  request(target: ProjectFaviconTargetInput, forceRefresh: boolean = false): void {
    if (!target.localId || !target.environmentId || !target.workspaceRoot) return;
    const key = this.resourceKey(target);
    if (this.inFlightKeys.has(key) || this.queuedKeys.has(key)) return;

    const client = this.clientLookup ? this.clientLookup(target.localId) : undefined;
    if (!client || !client.ready || client.canScope('orchestration:read') === false) {
      this.pendingWhenOnline.set(key, {
        localId: target.localId,
        environmentId: target.environmentId,
        workspaceRoot: target.workspaceRoot,
        faviconPath: target.faviconPath || ''
      });
      return;
    }

    const now = Date.now();
    const gen = client.sessionGeneration;
    const existing = this.runtimeEntries.get(key);
    if (!forceRefresh && existing !== undefined) {
      if (existing.status === 'ready') {
        const sameSession = existing.sessionGeneration === gen && gen > 0;
        const fresh = (now - existing.checkedAt) < READY_REFRESH_INTERVAL_MS &&
          (existing.expiresAt <= 0 || existing.expiresAt > now + 60000);
        if (sameSession && fresh) return;
      } else if (existing.status === 'missing') {
        const sameSession = existing.sessionGeneration === gen && gen > 0;
        if (sameSession && (now - existing.checkedAt) < MISSING_RECHECK_INTERVAL_MS) return;
      } else if (existing.status === 'error') {
        const sameSession = existing.sessionGeneration === gen && gen > 0;
        if (sameSession && (now - existing.checkedAt) < ERROR_BACKOFF_MS) return;
      }
    }

    this.pendingWhenOnline.delete(key);
    this.queuedKeys.add(key);
    this.queue.push({
      key,
      target: {
        localId: target.localId,
        environmentId: target.environmentId,
        workspaceRoot: target.workspaceRoot,
        faviconPath: target.faviconPath || ''
      },
      forceRefresh
    });
    this.drainQueue();
  }

  reportImageError(target: ProjectFaviconTargetInput, failedUri: string): void {
    if (!target.environmentId || !target.workspaceRoot) return;
    const key = this.resourceKey(target);
    const alreadyTried = failedUri.length > 0 && this.brokenUris.has(failedUri);
    if (failedUri) {
      this.brokenUris.add(failedUri);
      if (this.brokenUris.size > 256) {
        this.brokenUris.clear();
        this.brokenUris.add(failedUri);
      }
    }
    this.removeDiskEntry(key);
    const existing = this.runtimeEntries.get(key);
    if (existing && existing.status === 'ready' && (existing.uriLight === failedUri || existing.uriDark === failedUri)) {
      this.runtimeEntries.set(key, {
        status: 'error',
        uriLight: '',
        uriDark: '',
        revision: '',
        checkedAt: Date.now(),
        expiresAt: 0,
        sessionGeneration: existing.sessionGeneration,
        localId: target.localId,
        environmentId: target.environmentId,
        workspaceRoot: target.workspaceRoot,
        faviconPath: target.faviconPath || ''
      });
      this.notify(key);
    }
    if (!alreadyTried) {
      this.request(target, true);
    }
  }

  onEnvironmentReady(localId: string, generation: number): void {
    if (!localId) return;
    const toRetry: ProjectFaviconTargetInput[] = [];
    this.pendingWhenOnline.forEach((target: ProjectFaviconTargetInput, key: string) => {
      if (target.localId === localId) {
        toRetry.push(target);
        this.pendingWhenOnline.delete(key);
      }
    });
    this.runtimeEntries.forEach((entry: RuntimeFaviconEntry, key: string) => {
      if (entry.localId !== localId) return;
      if (entry.sessionGeneration === generation) return;
      const hasListener = (this.listeners.get(key)?.size ?? 0) > 0;
      if (!hasListener) return;
      toRetry.push({
        localId: entry.localId,
        environmentId: entry.environmentId,
        workspaceRoot: entry.workspaceRoot,
        faviconPath: entry.faviconPath
      });
    });
    for (let i = 0; i < toRetry.length; i += 1) {
      this.request(toRetry[i], false);
    }
  }

  clearEnvironment(environmentId: string): void {
    if (!environmentId) return;
    const keysToRemove: string[] = [];
    this.diskEntries.forEach((entry: PersistedFaviconEntry, key: string) => {
      if (entry.environmentId === environmentId) keysToRemove.push(key);
    });
    for (let i = 0; i < keysToRemove.length; i += 1) {
      this.removeDiskEntry(keysToRemove[i]);
    }
    const runtimeRemove: string[] = [];
    this.runtimeEntries.forEach((entry: RuntimeFaviconEntry, key: string) => {
      if (entry.environmentId === environmentId) runtimeRemove.push(key);
    });
    for (let i = 0; i < runtimeRemove.length; i += 1) {
      this.runtimeEntries.delete(runtimeRemove[i]);
      this.notify(runtimeRemove[i]);
    }
    const pendingRemove: string[] = [];
    this.pendingWhenOnline.forEach((target: ProjectFaviconTargetInput, key: string) => {
      if (target.environmentId === environmentId) pendingRemove.push(key);
    });
    for (let i = 0; i < pendingRemove.length; i += 1) {
      this.pendingWhenOnline.delete(pendingRemove[i]);
    }
  }

  private drainQueue(): void {
    while (this.activeFetches < MAX_CONCURRENT_FETCHES && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      this.queuedKeys.delete(job.key);
      if (this.inFlightKeys.has(job.key)) continue;
      this.inFlightKeys.add(job.key);
      this.activeFetches += 1;
      void this.executeJob(job).finally(() => {
        this.inFlightKeys.delete(job.key);
        this.activeFetches -= 1;
        this.drainQueue();
      });
    }
  }

  private async executeJob(job: QueuedFaviconJob): Promise<void> {
    const target = job.target;
    const key = job.key;
    const client = this.clientLookup ? this.clientLookup(target.localId) : undefined;
    if (!client || !client.ready || client.canScope('orchestration:read') === false) {
      this.pendingWhenOnline.set(key, target);
      return;
    }
    const gen = client.sessionGeneration;
    try {
      const resolved = await client.resolveProjectFaviconUrl(target.workspaceRoot, target.faviconPath || '');
      if (resolved.missing) {
        this.removeDiskEntry(key);
        const prev = this.runtimeEntries.get(key);
        this.runtimeEntries.set(key, {
          status: 'missing',
          uriLight: '',
          uriDark: '',
          revision: '',
          checkedAt: Date.now(),
          expiresAt: resolved.expiresAt,
          sessionGeneration: gen,
          localId: target.localId,
          environmentId: target.environmentId,
          workspaceRoot: target.workspaceRoot,
          faviconPath: target.faviconPath || ''
        });
        if (!prev || prev.status !== 'missing') {
          this.notify(key);
        }
        return;
      }

      const cached = this.diskEntries.get(key);
      if (!job.forceRefresh && cached !== undefined && cached.revision === resolved.revision && this.cacheDir) {
        const lightPath = this.cacheDir + '/' + cached.lightFileName;
        const darkPath = this.cacheDir + '/' + cached.darkFileName;
        if (fileExistsNonEmpty(lightPath) && fileExistsNonEmpty(darkPath)) {
          cached.updatedAt = Date.now();
          this.diskEntries.delete(key);
          this.diskEntries.set(key, cached);
          const uriLight = fileUri.getUriFromPath(lightPath);
          const uriDark = fileUri.getUriFromPath(darkPath);
          const prev = this.runtimeEntries.get(key);
          this.runtimeEntries.set(key, {
            status: 'ready',
            uriLight,
            uriDark,
            revision: resolved.revision,
            checkedAt: Date.now(),
            expiresAt: resolved.expiresAt,
            sessionGeneration: gen,
            localId: target.localId,
            environmentId: target.environmentId,
            workspaceRoot: target.workspaceRoot,
            faviconPath: target.faviconPath || ''
          });
          if (!prev || prev.status !== 'ready' || prev.uriLight !== uriLight || prev.uriDark !== uriDark) {
            this.notify(key);
          }
          return;
        }
      }

      const downloaded = await client.downloadProjectFaviconBytes(resolved.url);
      if (!this.cacheDir) {
        this.runtimeEntries.set(key, {
          status: 'ready',
          uriLight: resolved.url,
          uriDark: resolved.url,
          revision: resolved.revision,
          checkedAt: Date.now(),
          expiresAt: resolved.expiresAt,
          sessionGeneration: gen,
          localId: target.localId,
          environmentId: target.environmentId,
          workspaceRoot: target.workspaceRoot,
          faviconPath: target.faviconPath || ''
        });
        this.notify(key);
        return;
      }

      const uint8 = new Uint8Array(downloaded.bytes);
      const ext = detectFaviconExtension(downloaded.contentType, resolved.url, uint8);
      const prefix = hashFilePrefix(key, resolved.revision || resolved.url);
      let isSvg = false;
      let lightFileName = '';
      let darkFileName = '';
      let totalSize = 0;

      if (ext === '.svg') {
        isSvg = true;
        const decoder = util.TextDecoder.create('utf-8', { fatal: false, ignoreBOM: true });
        const rawSvg = decoder.decodeToString(uint8);
        const lightSvg = resolveSvgColorScheme(rawSvg, 'light');
        const darkSvg = resolveSvgColorScheme(rawSvg, 'dark');
        lightFileName = prefix + '-light.svg';
        totalSize += writeUtf8Atomically(this.cacheDir + '/' + lightFileName, lightSvg);
        if (darkSvg !== lightSvg) {
          darkFileName = prefix + '-dark.svg';
          totalSize += writeUtf8Atomically(this.cacheDir + '/' + darkFileName, darkSvg);
        } else {
          darkFileName = lightFileName;
        }
      } else if (ext === '.ico') {
        const embeddedPng = extractIcoEmbeddedPng(uint8);
        if (embeddedPng !== undefined) {
          lightFileName = prefix + '.png';
          darkFileName = lightFileName;
          const pngBuf = embeddedPng.buffer.slice(embeddedPng.byteOffset, embeddedPng.byteOffset + embeddedPng.byteLength);
          totalSize = writeBytesAtomically(this.cacheDir + '/' + lightFileName, pngBuf);
        } else {
          lightFileName = prefix + '.ico';
          darkFileName = lightFileName;
          totalSize = writeBytesAtomically(this.cacheDir + '/' + lightFileName, downloaded.bytes);
        }
      } else {
        lightFileName = prefix + ext;
        darkFileName = lightFileName;
        totalSize = writeBytesAtomically(this.cacheDir + '/' + lightFileName, downloaded.bytes);
      }

      const oldDisk = this.diskEntries.get(key);
      if (oldDisk !== undefined) {
        if (oldDisk.lightFileName && oldDisk.lightFileName !== lightFileName && oldDisk.lightFileName !== darkFileName) {
          safeUnlink(this.cacheDir + '/' + oldDisk.lightFileName);
        }
        if (oldDisk.darkFileName && oldDisk.darkFileName !== oldDisk.lightFileName &&
          oldDisk.darkFileName !== lightFileName && oldDisk.darkFileName !== darkFileName) {
          safeUnlink(this.cacheDir + '/' + oldDisk.darkFileName);
        }
      }

      const persisted: PersistedFaviconEntry = {
        key,
        environmentId: target.environmentId,
        cwd: target.workspaceRoot,
        faviconPath: target.faviconPath || '',
        revision: resolved.revision,
        isSvg,
        lightFileName,
        darkFileName,
        sizeBytes: totalSize,
        updatedAt: Date.now()
      };
      this.diskEntries.delete(key);
      this.diskEntries.set(key, persisted);
      this.trimDiskCache();
      this.scheduleIndexSave();

      const uriLight = fileUri.getUriFromPath(this.cacheDir + '/' + lightFileName);
      const uriDark = fileUri.getUriFromPath(this.cacheDir + '/' + darkFileName);
      this.brokenUris.delete(uriLight);
      this.brokenUris.delete(uriDark);
      this.runtimeEntries.set(key, {
        status: 'ready',
        uriLight,
        uriDark,
        revision: resolved.revision,
        checkedAt: Date.now(),
        expiresAt: resolved.expiresAt,
        sessionGeneration: gen,
        localId: target.localId,
        environmentId: target.environmentId,
        workspaceRoot: target.workspaceRoot,
        faviconPath: target.faviconPath || ''
      });
      this.notify(key);
    } catch (_) {
      const existing = this.runtimeEntries.get(key);
      if (existing && existing.status === 'ready') {
        existing.checkedAt = Date.now();
        return;
      }
      this.runtimeEntries.set(key, {
        status: 'error',
        uriLight: '',
        uriDark: '',
        revision: '',
        checkedAt: Date.now(),
        expiresAt: 0,
        sessionGeneration: gen,
        localId: target.localId,
        environmentId: target.environmentId,
        workspaceRoot: target.workspaceRoot,
        faviconPath: target.faviconPath || ''
      });
      this.notify(key);
    }
  }

  private notify(key: string): void {
    const set = this.listeners.get(key);
    if (!set || set.size === 0) return;
    const callbacks = Array.from(set);
    for (let i = 0; i < callbacks.length; i += 1) {
      try { callbacks[i](); } catch (_) {}
    }
  }

  private removeDiskEntry(key: string): void {
    const entry = this.diskEntries.get(key);
    if (!entry) return;
    this.diskEntries.delete(key);
    if (this.cacheDir) {
      if (entry.lightFileName) safeUnlink(this.cacheDir + '/' + entry.lightFileName);
      if (entry.darkFileName && entry.darkFileName !== entry.lightFileName) {
        safeUnlink(this.cacheDir + '/' + entry.darkFileName);
      }
    }
    this.scheduleIndexSave();
  }

  private trimDiskCache(): void {
    let totalBytes = 0;
    this.diskEntries.forEach((entry: PersistedFaviconEntry) => {
      totalBytes += entry.sizeBytes;
    });
    while (this.diskEntries.size > PROJECT_FAVICON_CACHE_MAX_ENTRIES || totalBytes > PROJECT_FAVICON_CACHE_MAX_BYTES) {
      const oldest = this.diskEntries.entries().next();
      if (oldest.done) break;
      const oldKey = oldest.value[0];
      const oldEntry = oldest.value[1];
      totalBytes -= oldEntry.sizeBytes;
      this.diskEntries.delete(oldKey);
      if (this.cacheDir) {
        if (oldEntry.lightFileName) safeUnlink(this.cacheDir + '/' + oldEntry.lightFileName);
        if (oldEntry.darkFileName && oldEntry.darkFileName !== oldEntry.lightFileName) {
          safeUnlink(this.cacheDir + '/' + oldEntry.darkFileName);
        }
      }
    }
  }

  private hydrateFromDisk(): void {
    if (!this.cacheDir) return;
    const indexPath = this.cacheDir + '/' + INDEX_FILE_NAME;
    try {
      const stat = fileIo.statSync(indexPath);
      if (stat.size <= 0 || stat.size > 512 * 1024) return;
      const handle = fileIo.openSync(indexPath, fileIo.OpenMode.READ_ONLY);
      let rawText = '';
      try {
        const buf = new ArrayBuffer(stat.size);
        const readLen = fileIo.readSync(handle.fd, buf);
        const decoder = util.TextDecoder.create('utf-8', { fatal: false, ignoreBOM: true });
        rawText = decoder.decodeToString(new Uint8Array(buf, 0, readLen));
      } finally {
        fileIo.closeSync(handle);
      }
      const parsed = JSON.parse(rawText) as Object;
      if (!Array.isArray(parsed)) return;
      const rows = parsed as Object[];
      for (let i = 0; i < rows.length; i += 1) {
        const item = rows[i];
        if (item === null || item === undefined || typeof item !== 'object' || Array.isArray(item)) continue;
        const row = item as Record<string, Object>;
        const key = typeof row.key === 'string' ? row.key : '';
        const environmentId = typeof row.environmentId === 'string' ? row.environmentId : '';
        const cwd = typeof row.cwd === 'string' ? row.cwd : '';
        const faviconPath = typeof row.faviconPath === 'string' ? row.faviconPath : '';
        const revision = typeof row.revision === 'string' ? row.revision : '';
        const lightFileName = typeof row.lightFileName === 'string' ? row.lightFileName : '';
        const darkFileName = typeof row.darkFileName === 'string' ? row.darkFileName : lightFileName;
        const sizeBytes = typeof row.sizeBytes === 'number' && Number.isFinite(row.sizeBytes) ? row.sizeBytes : 0;
        const updatedAt = typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : 0;
        if (!key || !environmentId || !cwd || !lightFileName || lightFileName.includes('/') || darkFileName.includes('/')) continue;
        const lightPath = this.cacheDir + '/' + lightFileName;
        const darkPath = this.cacheDir + '/' + darkFileName;
        if (!fileExistsNonEmpty(lightPath) || !fileExistsNonEmpty(darkPath)) continue;
        const entry: PersistedFaviconEntry = {
          key,
          environmentId,
          cwd,
          faviconPath,
          revision,
          isSvg: row.isSvg === true,
          lightFileName,
          darkFileName,
          sizeBytes,
          updatedAt
        };
        this.diskEntries.set(key, entry);
        if (!this.runtimeEntries.has(key)) {
          this.runtimeEntries.set(key, {
            status: 'ready',
            uriLight: fileUri.getUriFromPath(lightPath),
            uriDark: fileUri.getUriFromPath(darkPath),
            revision,
            checkedAt: 0,
            expiresAt: 0,
            sessionGeneration: 0,
            localId: '',
            environmentId,
            workspaceRoot: cwd,
            faviconPath
          });
        }
      }
      this.trimDiskCache();
    } catch (_) {}
  }

  private scheduleIndexSave(): void {
    if (!this.cacheDir || this.saveTimer !== 0) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = 0;
      this.saveIndexSync();
    }, INDEX_SAVE_DEBOUNCE_MS);
  }

  private saveIndexSync(): void {
    if (!this.cacheDir) return;
    try {
      const list: PersistedFaviconEntry[] = [];
      this.diskEntries.forEach((entry: PersistedFaviconEntry) => {
        list.push(entry);
      });
      writeUtf8Atomically(this.cacheDir + '/' + INDEX_FILE_NAME, JSON.stringify(list));
    } catch (_) {}
  }
}

export const projectFaviconStore: ProjectFaviconStore = new ProjectFaviconStore();
