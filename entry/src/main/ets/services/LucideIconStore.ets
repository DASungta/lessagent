import { fileIo, fileUri } from '@kit.CoreFileKit';
import { resourceManager } from '@kit.LocalizationKit';
import { util } from '@kit.ArkTS';
import { buildLucideDynamicSvg, lucideIconFgHex } from '../protocol/ProjectFavicon';
import { projectIconColorKey } from '../protocol/Monogram';

export interface LucideDynamicSnapshot {
  status: 'loading' | 'ready' | 'missing';
  uri: string;
}

interface ResolvedLucideEntry {
  canonical: string;
  inner: string;
}

const CACHE_SUBDIR: string = 't3-lucide-icons';
const RAWFILE_NAME: string = 'lucide_icons.json';
const MAX_CACHED_URIS: number = 256;

function safeIconToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
}

function writeUtf8Atomically(filePath: string, content: string): void {
  const encoder = new util.TextEncoder();
  const encoded = encoder.encodeInto(content);
  const buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
  const tmpPath = filePath + '.tmp-' + String(Date.now()) + '-' + String(Math.floor(Math.random() * 10000));
  const handle = fileIo.openSync(tmpPath, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
  try {
    fileIo.writeSync(handle.fd, buffer);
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
      fileIo.writeSync(direct.fd, buffer);
      fileIo.fsyncSync(direct.fd);
    } finally {
      fileIo.closeSync(direct);
    }
  }
}

export class LucideIconStore {
  private rm: resourceManager.ResourceManager | undefined = undefined;
  private cacheDir: string = '';
  private catalogLoaded: boolean = false;
  private catalogLoadFailed: boolean = false;
  private catalogLoading: Promise<void> | undefined = undefined;
  private icons: Map<string, string> = new Map();
  private aliases: Map<string, string> = new Map();
  private uriCache: Map<string, string> = new Map();
  private listeners: Map<string, Set<() => void>> = new Map();

  configure(rm: resourceManager.ResourceManager, cacheRootDir: string): void {
    this.rm = rm;
    const clean = (cacheRootDir || '').trim().replace(/\/+$/, '');
    if (clean) {
      this.cacheDir = clean + '/' + CACHE_SUBDIR;
      try { fileIo.mkdirSync(this.cacheDir); } catch (_) {}
    }
  }

  cacheKey(name: string, color: string, dark: boolean): string {
    const cleanName = safeIconToken(name);
    const cleanColor = projectIconColorKey(color) || 'gray';
    return cleanName + ':' + cleanColor + ':' + (dark ? 'dark' : 'light');
  }

  peek(name: string, color: string, dark: boolean): LucideDynamicSnapshot {
    const cleanName = safeIconToken(name);
    if (!cleanName) return { status: 'missing', uri: '' };
    const key = this.cacheKey(cleanName, color, dark);
    const cached = this.uriCache.get(key);
    if (cached !== undefined) {
      return cached ? { status: 'ready', uri: cached } : { status: 'missing', uri: '' };
    }
    if (this.catalogLoadFailed) {
      return { status: 'missing', uri: '' };
    }
    if (this.catalogLoaded) {
      const uri = this.materializeSync(cleanName, color, dark);
      this.rememberUri(key, uri);
      return uri ? { status: 'ready', uri } : { status: 'missing', uri: '' };
    }
    return { status: 'loading', uri: '' };
  }

  subscribe(name: string, color: string, dark: boolean, listener: () => void): () => void {
    const key = this.cacheKey(name, color, dark);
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
      if (current.size === 0) this.listeners.delete(key);
    };
  }

  request(name: string, color: string, dark: boolean): void {
    const cleanName = safeIconToken(name);
    if (!cleanName) return;
    const key = this.cacheKey(cleanName, color, dark);
    if (this.uriCache.has(key) || this.catalogLoadFailed) return;
    if (this.catalogLoaded) {
      const uri = this.materializeSync(cleanName, color, dark);
      this.rememberUri(key, uri);
      this.notify(key);
      return;
    }
    if (!this.rm) return;
    void this.ensureCatalogLoaded().then(() => {
      const uri = this.catalogLoaded ? this.materializeSync(cleanName, color, dark) : '';
      this.rememberUri(key, uri);
      this.notify(key);
    });
  }

  private async ensureCatalogLoaded(): Promise<void> {
    if (this.catalogLoaded || this.catalogLoadFailed) return;
    if (this.catalogLoading !== undefined) {
      await this.catalogLoading;
      return;
    }
    const rm = this.rm;
    if (!rm) return;
    this.catalogLoading = (async (): Promise<void> => {
      try {
        const bytes = await rm.getRawFileContent(RAWFILE_NAME);
        const decoder = util.TextDecoder.create('utf-8', { fatal: false, ignoreBOM: true });
        const text = decoder.decodeToString(bytes);
        const parsed = JSON.parse(text) as Object;
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const root = parsed as Record<string, Object>;
          const rawIcons = root['icons'];
          if (rawIcons !== null && typeof rawIcons === 'object' && !Array.isArray(rawIcons)) {
            const iconMap = rawIcons as Record<string, Object>;
            const keys = Object.keys(iconMap);
            for (let i = 0; i < keys.length; i += 1) {
              const k = keys[i];
              const v = iconMap[k];
              if (typeof v === 'string' && v.length > 0) {
                this.icons.set(k, v);
              }
            }
          }
          const rawAliases = root['aliases'];
          if (rawAliases !== null && typeof rawAliases === 'object' && !Array.isArray(rawAliases)) {
            const aliasMap = rawAliases as Record<string, Object>;
            const keys = Object.keys(aliasMap);
            for (let i = 0; i < keys.length; i += 1) {
              const k = keys[i];
              const v = aliasMap[k];
              if (typeof v === 'string' && v.length > 0) {
                this.aliases.set(k, v);
              }
            }
          }
          this.catalogLoaded = true;
        } else {
          this.catalogLoadFailed = true;
        }
      } catch (_) {
        this.catalogLoadFailed = true;
      } finally {
        this.catalogLoading = undefined;
      }
    })();
    await this.catalogLoading;
  }

  private resolveCanonicalInner(cleanName: string): ResolvedLucideEntry | undefined {
    let target = cleanName;
    if (!this.icons.has(target)) {
      const aliased = this.aliases.get(target);
      if (aliased) target = aliased;
    }
    const inner = this.icons.get(target);
    if (!inner) return undefined;
    return { canonical: target, inner };
  }

  private materializeSync(cleanName: string, color: string, dark: boolean): string {
    if (!this.cacheDir) return '';
    const resolved = this.resolveCanonicalInner(cleanName);
    if (resolved === undefined) return '';
    const cleanColor = projectIconColorKey(color) || 'gray';
    const scheme = dark ? 'dark' : 'light';
    const fileName = 'lc-' + resolved.canonical + '-' + cleanColor + '-' + scheme + '.svg';
    const filePath = this.cacheDir + '/' + fileName;
    try {
      const stat = fileIo.statSync(filePath);
      if (stat.size > 0) {
        return fileUri.getUriFromPath(filePath);
      }
    } catch (_) {}
    try {
      const svg = buildLucideDynamicSvg(resolved.inner, lucideIconFgHex(cleanColor, dark));
      writeUtf8Atomically(filePath, svg);
      return fileUri.getUriFromPath(filePath);
    } catch (_) {
      return '';
    }
  }

  private rememberUri(key: string, uri: string): void {
    this.uriCache.delete(key);
    this.uriCache.set(key, uri);
    while (this.uriCache.size > MAX_CACHED_URIS) {
      const oldest = this.uriCache.keys().next();
      if (oldest.done) break;
      this.uriCache.delete(oldest.value);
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
}

export const lucideIconStore: LucideIconStore = new LucideIconStore();
