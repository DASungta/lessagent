import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomicSync } from './config.mjs';

const MAX_SENT_KEYS = 4096;
const FRESH_CORRUPT_LOCK_GRACE_MS = 5000;

export function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

export function acquireSingleInstanceLock(lockPath, pid = process.pid, aliveCheck = isProcessAlive, now = () => Date.now()) {
  const resolved = path.resolve(lockPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const payload = JSON.stringify({ pid, startedAt: new Date(now()).toISOString() }) + '\n';

  // P1 #14: Write complete payload to a unique temp file and link atomically so lockPath is never observed half-written.
  const tryAtomicLink = () => {
    const tmpPath = `${resolved}.init.${pid}.${crypto.randomBytes(6).toString('hex')}`;
    const fd = fs.openSync(tmpPath, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, payload, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      fs.linkSync(tmpPath, resolved);
    } finally {
      try { fs.unlinkSync(tmpPath); } catch (_) {}
    }
  };

  try {
    tryAtomicLink();
  } catch (err) {
    if (!err || err.code !== 'EEXIST') throw err;
    let existingPid = 0;
    let parsedOk = false;
    let mtimeMs = 0;
    try {
      const stat = fs.statSync(resolved);
      mtimeMs = stat.mtimeMs;
      const content = fs.readFileSync(resolved, 'utf8');
      const parsed = JSON.parse(content);
      if (parsed && Number.isSafeInteger(parsed.pid) && parsed.pid > 0) {
        existingPid = parsed.pid;
        parsedOk = true;
      }
    } catch (_) {}

    if (parsedOk && existingPid !== pid && aliveCheck(existingPid)) {
      throw new Error(`Another harmony-push-bridge instance is already running (PID ${existingPid})`);
    }
    if (!parsedOk && mtimeMs > 0 && Math.abs(now() - mtimeMs) < FRESH_CORRUPT_LOCK_GRACE_MS) {
      throw new Error('Another harmony-push-bridge instance is currently initializing the lock file');
    }

    // Provably stale PID or aged corrupt lock: remove and retry atomic link once.
    try { fs.unlinkSync(resolved); } catch (_) {}
    try {
      tryAtomicLink();
    } catch (retryErr) {
      if (retryErr && retryErr.code === 'EEXIST') {
        throw new Error('Another harmony-push-bridge instance acquired the lock concurrently');
      }
      throw retryErr;
    }
  }

  let released = false;
  return {
    lockPath: resolved,
    pid,
    release() {
      if (released) return;
      released = true;
      try {
        const content = fs.readFileSync(resolved, 'utf8');
        const parsed = JSON.parse(content);
        if (parsed && parsed.pid === pid) {
          fs.unlinkSync(resolved);
        }
      } catch (_) {}
    }
  };
}

export class BridgeStateStore {
  constructor(statePath) {
    this.statePath = path.resolve(statePath);
    this.sentKeys = new Map();
    this.suspectTokens = new Map();
    this.environments = new Map();
    this.load();
  }

  load() {
    if (!fs.existsSync(this.statePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      if (!raw || typeof raw !== 'object') return;
      if (raw.sentKeys && typeof raw.sentKeys === 'object' && !Array.isArray(raw.sentKeys)) {
        for (const [key, ts] of Object.entries(raw.sentKeys)) {
          if (typeof ts === 'number' && Number.isFinite(ts)) {
            this.sentKeys.set(key, ts);
          }
        }
      }
      if (raw.suspectTokens && typeof raw.suspectTokens === 'object' && !Array.isArray(raw.suspectTokens)) {
        for (const [token, info] of Object.entries(raw.suspectTokens)) {
          if (info && typeof info === 'object') {
            this.suspectTokens.set(token, {
              code: String(info.code || ''),
              reason: String(info.reason || ''),
              markedAt: String(info.markedAt || ''),
              count: Number.isFinite(info.count) ? info.count : 1
            });
          }
        }
      }
      if (raw.environments && typeof raw.environments === 'object' && !Array.isArray(raw.environments)) {
        for (const [envId, info] of Object.entries(raw.environments)) {
          if (info && typeof info === 'object') {
            this.environments.set(envId, { ...info });
          }
        }
      }
    } catch (_) {
      // Corrupt state starts clean rather than crashing the daemon.
    }
  }

  hasSent(dedupeKey) {
    return this.sentKeys.has(dedupeKey);
  }

  markSent(dedupeKey, nowMs = Date.now()) {
    if (this.sentKeys.has(dedupeKey)) {
      this.sentKeys.delete(dedupeKey);
    }
    this.sentKeys.set(dedupeKey, nowMs);
    while (this.sentKeys.size > MAX_SENT_KEYS) {
      const oldest = this.sentKeys.keys().next();
      if (oldest.done) break;
      this.sentKeys.delete(oldest.value);
    }
  }

  isTokenSuspect(token) {
    return this.suspectTokens.has(token);
  }

  markTokenSuspect(token, code, reason, nowIso = new Date().toISOString()) {
    const existing = this.suspectTokens.get(token);
    this.suspectTokens.set(token, {
      code: String(code || '80300007'),
      reason: String(reason || 'token_rejected'),
      markedAt: nowIso,
      count: existing ? existing.count + 1 : 1
    });
  }

  clearTokenSuspect(token) {
    this.suspectTokens.delete(token);
  }

  getSuspectTokens() {
    const out = [];
    for (const [token, info] of this.suspectTokens.entries()) {
      out.push({ token, ...info });
    }
    return out;
  }

  setEnvironmentStatus(environmentId, patch) {
    const prev = this.environments.get(environmentId) || {};
    this.environments.set(environmentId, { ...prev, ...patch });
  }

  getEnvironmentStatus(environmentId) {
    return this.environments.get(environmentId) || null;
  }

  save() {
    const serialized = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      sentKeys: Object.fromEntries(this.sentKeys.entries()),
      suspectTokens: Object.fromEntries(this.suspectTokens.entries()),
      environments: Object.fromEntries(this.environments.entries())
    };
    writeFileAtomicSync(this.statePath, JSON.stringify(serialized, null, 2) + '\n', 0o600);
  }
}
