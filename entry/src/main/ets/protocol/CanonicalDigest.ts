// Ported from upstream packages/contracts/src/canonicalDigest.ts (73cfeaa6d59).
// Pure ArkTS/TypeScript without external dependencies, matching the 64-bit FNV-1a digest.

export function canonicalizeJson(value: Object | null | undefined): string {
  if (value === null || value === undefined || typeof value !== 'object') {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? 'null' : serialized;
  }
  if (Array.isArray(value)) {
    const items = value as (Object | null | undefined)[];
    const parts: string[] = [];
    for (let index = 0; index < items.length; index += 1) {
      parts.push(canonicalizeJson(items[index]));
    }
    return '[' + parts.join(',') + ']';
  }
  const row = value as Record<string, Object | null | undefined>;
  const keys = Object.keys(row)
    .filter((key: string) => row[key] !== undefined)
    .sort();
  const parts: string[] = [];
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    parts.push(JSON.stringify(key) + ':' + canonicalizeJson(row[key]));
  }
  return '{' + parts.join(',') + '}';
}

/** Deterministic 64-bit FNV-1a hex digest of canonical JSON, safe across Node, web, Hermes, and ArkTS. */
export function canonicalJsonDigest(value: Object | null | undefined): string {
  const canonical = canonicalizeJson(value);
  // 64-bit state as two uint32 halves. Prime is 2^40 + 0x1b3.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (let index = 0; index < canonical.length * 2; index += 1) {
    const code = canonical.charCodeAt(index >>> 1);
    lo = (lo ^ ((index & 1) === 0 ? code & 0xff : code >>> 8)) >>> 0;
    const low = lo * 0x1b3;
    hi = (Math.imul(hi, 0x1b3) + Math.floor(low / 0x100000000) + (lo << 8)) >>> 0;
    lo = low >>> 0;
  }
  return hi.toString(16).padStart(8, '0') + lo.toString(16).padStart(8, '0');
}
