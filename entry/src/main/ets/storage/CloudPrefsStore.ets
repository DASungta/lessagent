import { fileIo } from '@kit.CoreFileKit';
import { CloudConfigOverride, parseCloudConfigOverride } from '../protocol/Cloud';

function writeTextAtomic(path: string, content: string): void {
  const temp = path + '.tmp';
  const file = fileIo.openSync(temp, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
  try {
    fileIo.writeSync(file.fd, content);
    fileIo.fsyncSync(file.fd);
  } finally {
    fileIo.closeSync(file);
  }
  fileIo.renameSync(temp, path);
}

// Public non-secret deployment override (Relay URL, Clerk Publishable Key, JWT template).
export class CloudConfigOverrideStore {
  private path: string;
  constructor(filesDir: string) {
    this.path = filesDir + '/t3-cloud-config-override.json';
  }

  load(): CloudConfigOverride | undefined {
    try {
      const raw = fileIo.readTextSync(this.path);
      if (!raw.trim()) return undefined;
      return parseCloudConfigOverride(JSON.parse(raw) as Object);
    } catch (_) {
      return undefined;
    }
  }

  save(value: CloudConfigOverride): CloudConfigOverride {
    const checked = parseCloudConfigOverride(value as Object);
    writeTextAtomic(this.path, JSON.stringify(checked));
    return checked;
  }

  clear(): void {
    try { fileIo.unlinkSync(this.path); } catch (_) {}
  }
}

// Tracks per-account "Don't show T3 Connect onboarding again" opt-outs.
export class CloudOnboardingStore {
  private path: string;
  constructor(filesDir: string) {
    this.path = filesDir + '/t3-cloud-onboarding-optout.json';
  }

  private loadIds(): string[] {
    try {
      const raw = fileIo.readTextSync(this.path);
      const parsed = JSON.parse(raw) as Object;
      if (!Array.isArray(parsed)) return [];
      const ids: string[] = [];
      for (const item of parsed as Object[]) {
        if (typeof item === 'string' && item.trim() && !ids.includes(item.trim())) ids.push(item.trim());
      }
      return ids;
    } catch (_) {
      return [];
    }
  }

  isOptedOut(accountId: string): boolean {
    if (!accountId.trim()) return false;
    return this.loadIds().includes(accountId.trim());
  }

  optOut(accountId: string): void {
    const trimmed = accountId.trim();
    if (!trimmed) return;
    const ids = this.loadIds();
    if (!ids.includes(trimmed)) {
      ids.push(trimmed);
      writeTextAtomic(this.path, JSON.stringify(ids.slice(-32)));
    }
  }
}

const MAX_CONNECT_DEVICES_SEEN_ENTRIES = 200;
const MAX_BOUNDARY_THUMBPRINTS = 512;

export interface StoredConnectDevicesWatermark {
  seenThrough: number;
  boundaryThumbprints: string[];
  boundaryOverflowed?: boolean;
}

// Persists per-host watermark (approvedAt epoch ms + boundary thumbprints) for online T3 Connect new-device alerts.
export class ConnectDevicesSeenStore {
  private path: string;
  constructor(filesDir: string) {
    this.path = filesDir + '/t3-connect-devices-seen.json';
  }

  loadWatermarks(): Record<string, StoredConnectDevicesWatermark> {
    try {
      const raw = fileIo.readTextSync(this.path);
      if (!raw.trim()) return {};
      const parsed = JSON.parse(raw) as Object;
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const row = parsed as Record<string, Object>;
      const result: Record<string, StoredConnectDevicesWatermark> = {};
      let count = 0;
      for (const key of Object.keys(row)) {
        if (count >= MAX_CONNECT_DEVICES_SEEN_ENTRIES) break;
        const trimmed = key.trim();
        const value = row[key];
        if (!trimmed) continue;
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
          result[trimmed] = { seenThrough: value, boundaryThumbprints: [] };
          count += 1;
        } else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          const entry = value as Record<string, Object>;
          const ts = entry.seenThrough;
          if (typeof ts !== 'number' || !Number.isFinite(ts) || ts < 0) continue;
          const overflowed = entry.boundaryOverflowed === true;
          const tps: string[] = [];
          if (!overflowed && Array.isArray(entry.boundaryThumbprints)) {
            for (const item of entry.boundaryThumbprints as Object[]) {
              if (typeof item === 'string' && item.trim() && !tps.includes(item.trim())) {
                tps.push(item.trim());
              }
            }
          }
          if (overflowed || tps.length > MAX_BOUNDARY_THUMBPRINTS) {
            result[trimmed] = { seenThrough: ts, boundaryThumbprints: [], boundaryOverflowed: true };
          } else {
            result[trimmed] = { seenThrough: ts, boundaryThumbprints: tps };
          }
          count += 1;
        }
      }
      return result;
    } catch (_) {
      return {};
    }
  }

  loadAll(): Record<string, number> {
    const watermarks = this.loadWatermarks();
    const result: Record<string, number> = {};
    for (const key of Object.keys(watermarks)) {
      result[key] = watermarks[key].seenThrough;
    }
    return result;
  }

  get(environmentId: string): number | undefined {
    const trimmed = environmentId.trim();
    if (!trimmed) return undefined;
    const all = this.loadWatermarks();
    const entry = all[trimmed];
    return entry && Number.isFinite(entry.seenThrough) ? entry.seenThrough : undefined;
  }

  setWatermark(
    environmentId: string,
    seenThrough: number,
    boundaryThumbprints: string[] = [],
    boundaryOverflowed: boolean = false
  ): StoredConnectDevicesWatermark {
    const trimmed = environmentId.trim();
    if (!trimmed || typeof seenThrough !== 'number' || !Number.isFinite(seenThrough) || seenThrough < 0) {
      return { seenThrough: 0, boundaryThumbprints: [] };
    }
    const all = this.loadWatermarks();
    const prev = all[trimmed];
    const cleanNew: string[] = [];
    for (const tp of boundaryThumbprints) {
      const clean = tp.trim();
      if (clean && !cleanNew.includes(clean)) cleanNew.push(clean);
    }
    let next: StoredConnectDevicesWatermark;
    if (!prev || seenThrough > prev.seenThrough) {
      if (boundaryOverflowed || cleanNew.length > MAX_BOUNDARY_THUMBPRINTS) {
        next = { seenThrough, boundaryThumbprints: [], boundaryOverflowed: true };
      } else {
        next = { seenThrough, boundaryThumbprints: cleanNew };
      }
    } else if (seenThrough === prev.seenThrough) {
      if (prev.boundaryOverflowed === true || boundaryOverflowed) {
        next = { seenThrough: prev.seenThrough, boundaryThumbprints: [], boundaryOverflowed: true };
      } else {
        const merged = prev.boundaryThumbprints.slice();
        for (const tp of cleanNew) {
          if (!merged.includes(tp)) merged.push(tp);
        }
        if (merged.length > MAX_BOUNDARY_THUMBPRINTS) {
          next = { seenThrough: prev.seenThrough, boundaryThumbprints: [], boundaryOverflowed: true };
        } else {
          next = { seenThrough: prev.seenThrough, boundaryThumbprints: merged };
        }
      }
    } else {
      next = prev;
    }
    all[trimmed] = next;
    const keys = Object.keys(all);
    if (keys.length > MAX_CONNECT_DEVICES_SEEN_ENTRIES) {
      keys.sort((left: string, right: string) => all[right].seenThrough - all[left].seenThrough);
      keys.length = MAX_CONNECT_DEVICES_SEEN_ENTRIES;
    }
    const bounded: Record<string, StoredConnectDevicesWatermark> = {};
    for (const key of keys) bounded[key] = all[key];
    writeTextAtomic(this.path, JSON.stringify(bounded));
    return next;
  }

  set(environmentId: string, seenThrough: number): number {
    return this.setWatermark(environmentId, seenThrough, []).seenThrough;
  }

  clear(environmentId?: string): void {
    if (environmentId === undefined) {
      try { fileIo.unlinkSync(this.path); } catch (_) {}
      return;
    }
    const trimmed = environmentId.trim();
    if (!trimmed) return;
    const all = this.loadWatermarks();
    if (!Object.keys(all).includes(trimmed)) return;
    const next: Record<string, StoredConnectDevicesWatermark> = {};
    for (const key of Object.keys(all)) {
      if (key !== trimmed) next[key] = all[key];
    }
    writeTextAtomic(this.path, JSON.stringify(next));
  }
}
