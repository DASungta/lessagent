// Ported from upstream packages/shared/src/hostRequest.ts and
// packages/contracts/src/relayHostRequests.ts (73cfeaa6d59).
// Pure ArkTS API 20 / TypeScript module without Node/Web Crypto, TextEncoder, or BigInt.
import { optionalRecord } from './Wire';

export type RelayHostRequestStatus =
  | 'pending'
  | 'approved'
  | 'linked'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export interface RelayHostRequestReported {
  hostName: string;
  platform: string;
  arch: string;
  version: string;
}

export interface RelayHostRequestObserved {
  country: string | null;
  city: string | null;
  asOrganization: string | null;
}

export interface RelayHostRequestView {
  requestId: string;
  status: string;
  environmentId: string;
  environmentPublicKey: string;
  hostKeyThumbprint: string;
  computedThumbprint: string | null;
  thumbprintVerified: boolean;
  verificationCode: string;
  managedTunnelsEnabled: boolean;
  reported: RelayHostRequestReported;
  observed: RelayHostRequestObserved | null;
  observedLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

const HOST_REQUEST_ID_PATTERN: RegExp = /^hr_[A-Za-z0-9_-]{16,64}$/;
const VALID_STATUSES: string[] = [
  'pending',
  'approved',
  'linked',
  'rejected',
  'cancelled',
  'expired'
];

// Crockford Base32: omits I, L, O, U so codes are unambiguous when read aloud.
const CROCKFORD_BASE32_ALPHABET: string = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BASE64URL_ALPHABET: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// RFC 6234 / FIPS 180-4 SHA-256 round constants.
const SHA256_K: number[] = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

function rotr32(value: number, bits: number): number {
  return ((value >>> bits) | (value << (32 - bits))) >>> 0;
}

/** Pure-TS WHATWG UTF-8 encoder (handles multi-byte code points, surrogate pairs, and unpaired surrogates). */
export function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];
  const len = input.length;
  for (let i = 0; i < len; i += 1) {
    const unit = input.charCodeAt(i);
    if (unit < 0x80) {
      bytes.push(unit);
    } else if (unit < 0x800) {
      bytes.push(0xc0 | (unit >>> 6));
      bytes.push(0x80 | (unit & 0x3f));
    } else if (unit >= 0xd800 && unit <= 0xdbff) {
      if (i + 1 < len) {
        const next = input.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          const cp = 0x10000 + ((unit - 0xd800) << 10) + (next - 0xdc00);
          bytes.push(0xf0 | (cp >>> 18));
          bytes.push(0x80 | ((cp >>> 12) & 0x3f));
          bytes.push(0x80 | ((cp >>> 6) & 0x3f));
          bytes.push(0x80 | (cp & 0x3f));
          i += 1;
          continue;
        }
      }
      // Unpaired high surrogate -> U+FFFD replacement character.
      bytes.push(0xef, 0xbf, 0xbd);
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      // Unpaired low surrogate -> U+FFFD replacement character.
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(0xe0 | (unit >>> 12));
      bytes.push(0x80 | ((unit >>> 6) & 0x3f));
      bytes.push(0x80 | (unit & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

/** Pure-TS RFC 6234 SHA-256 over Uint8Array. */
export function sha256(data: Uint8Array): Uint8Array {
  const len = data.length;
  const paddedLen = ((len + 9 + 63) >>> 6) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(data, 0);
  padded[len] = 0x80;

  // 64-bit big-endian bit length without BigInt.
  const bitLenHi = Math.floor(len / 0x20000000) >>> 0;
  const bitLenLo = (len << 3) >>> 0;
  padded[paddedLen - 8] = (bitLenHi >>> 24) & 0xff;
  padded[paddedLen - 7] = (bitLenHi >>> 16) & 0xff;
  padded[paddedLen - 6] = (bitLenHi >>> 8) & 0xff;
  padded[paddedLen - 5] = bitLenHi & 0xff;
  padded[paddedLen - 4] = (bitLenLo >>> 24) & 0xff;
  padded[paddedLen - 3] = (bitLenLo >>> 16) & 0xff;
  padded[paddedLen - 2] = (bitLenLo >>> 8) & 0xff;
  padded[paddedLen - 1] = bitLenLo & 0xff;

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const idx = offset + i * 4;
      w[i] = (
        (padded[idx] << 24) |
        (padded[idx + 1] << 16) |
        (padded[idx + 2] << 8) |
        padded[idx + 3]
      ) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = (rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3)) >>> 0;
      const s1 = (rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const s1 = (rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25)) >>> 0;
      const ch = ((e & f) ^ ((~e) & g)) >>> 0;
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = (rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const words: number[] = [h0, h1, h2, h3, h4, h5, h6, h7];
  for (let i = 0; i < 8; i += 1) {
    const word = words[i];
    out[i * 4] = (word >>> 24) & 0xff;
    out[i * 4 + 1] = (word >>> 16) & 0xff;
    out[i * 4 + 2] = (word >>> 8) & 0xff;
    out[i * 4 + 3] = word & 0xff;
  }
  return out;
}

export function sha256Utf8(input: string): Uint8Array {
  return sha256(encodeUtf8(input));
}

function base64CharValue(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;   // A-Z
  if (code >= 97 && code <= 122) return code - 71;  // a-z
  if (code >= 48 && code <= 57) return code + 4;    // 0-9
  if (code === 43) return 62;                       // +
  if (code === 47) return 63;                       // /
  return -1;
}

/** Strict RFC 4648 Base64 decoder matching Effect Base64.decode semantics. */
export function decodeBase64Strict(input: string): Uint8Array | null {
  const len = input.length;
  if (len === 0) return new Uint8Array(0);
  if (len % 4 === 1) return null;

  let pad = 0;
  if (input.charCodeAt(len - 1) === 61) {
    if (len % 4 !== 0) return null;
    pad = 1;
    if (len >= 2 && input.charCodeAt(len - 2) === 61) {
      pad = 2;
    }
  }

  const dataLen = len - pad;
  if (dataLen === 0 || dataLen % 4 === 1) return null;

  const fullGroups = Math.floor(dataLen / 4);
  const rem = dataLen % 4;
  const outLen = fullGroups * 3 + (rem === 2 ? 1 : rem === 3 ? 2 : 0);
  const out = new Uint8Array(outLen);

  let inPos = 0;
  let outPos = 0;
  for (let g = 0; g < fullGroups; g += 1) {
    const a = base64CharValue(input.charCodeAt(inPos));
    const b = base64CharValue(input.charCodeAt(inPos + 1));
    const c = base64CharValue(input.charCodeAt(inPos + 2));
    const d = base64CharValue(input.charCodeAt(inPos + 3));
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    out[outPos] = (triple >>> 16) & 0xff;
    out[outPos + 1] = (triple >>> 8) & 0xff;
    out[outPos + 2] = triple & 0xff;
    inPos += 4;
    outPos += 3;
  }

  if (rem === 2) {
    const a = base64CharValue(input.charCodeAt(inPos));
    const b = base64CharValue(input.charCodeAt(inPos + 1));
    if (a < 0 || b < 0) return null;
    out[outPos] = ((a << 2) | (b >>> 4)) & 0xff;
  } else if (rem === 3) {
    const a = base64CharValue(input.charCodeAt(inPos));
    const b = base64CharValue(input.charCodeAt(inPos + 1));
    const c = base64CharValue(input.charCodeAt(inPos + 2));
    if (a < 0 || b < 0 || c < 0) return null;
    out[outPos] = ((a << 2) | (b >>> 4)) & 0xff;
    out[outPos + 1] = (((b & 0x0f) << 4) | (c >>> 2)) & 0xff;
  }

  return out;
}

/** RFC 4648 Base64Url encoder without '=' padding. */
export function base64UrlEncode(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  let out = '';
  let i = 0;
  for (; i + 2 < len; i += 3) {
    const triple = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out += BASE64URL_ALPHABET.charAt((triple >>> 18) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((triple >>> 12) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((triple >>> 6) & 0x3f);
    out += BASE64URL_ALPHABET.charAt(triple & 0x3f);
  }
  const rem = len - i;
  if (rem === 1) {
    const b0 = bytes[i];
    out += BASE64URL_ALPHABET.charAt((b0 >>> 2) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((b0 << 4) & 0x3f);
  } else if (rem === 2) {
    const pair = (bytes[i] << 8) | bytes[i + 1];
    out += BASE64URL_ALPHABET.charAt((pair >>> 10) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((pair >>> 4) & 0x3f);
    out += BASE64URL_ALPHABET.charAt((pair << 2) & 0x3f);
  }
  return out;
}

/** Base64Url SHA-256 of the key's SPKI DER bytes. Returns null when PEM does not decode cleanly. */
export function hostKeyThumbprint(publicKeyPem: string): string | null {
  const body = publicKeyPem
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  if (body.length === 0) return null;
  const der = decodeBase64Strict(body);
  return der !== null ? base64UrlEncode(sha256(der)) : null;
}

/** Masks an address for display, e.g. `t***@example.com`. */
export function maskHostRequestAddress(address: string): string {
  const at = address.lastIndexOf('@');
  if (at <= 0) return '***';
  return address.charAt(0) + '***' + address.slice(at);
}

/** Normalized recipient email digest matching upstream `hostRequestAddressDigest`. */
export function hostRequestAddressDigest(address: string): string {
  return base64UrlEncode(sha256Utf8('t3-host-request-address-v1:' + address.trim().toLowerCase()));
}

/**
 * 40-bit Crockford Base32 verification code (`XXXX-XXXX`) derived from
 * `SHA-256("t3-host-request-code-v1:" + requestId + ":" + hostKeyThumbprint)` first 5 bytes.
 */
export function hostRequestCode(requestId: string, hostKeyThumbprintValue: string): string {
  const digest = sha256Utf8('t3-host-request-code-v1:' + requestId + ':' + hostKeyThumbprintValue);
  const b0 = digest[0];
  const b1 = digest[1];
  const b2 = digest[2];
  const b3 = digest[3];
  const b4 = digest[4];

  const c0 = (b0 >>> 3) & 0x1f;
  const c1 = ((b0 & 0x07) << 2) | (b1 >>> 6);
  const c2 = (b1 >>> 1) & 0x1f;
  const c3 = ((b1 & 0x01) << 4) | (b2 >>> 4);
  const c4 = ((b2 & 0x0f) << 1) | (b3 >>> 7);
  const c5 = (b3 >>> 2) & 0x1f;
  const c6 = ((b3 & 0x03) << 3) | (b4 >>> 5);
  const c7 = b4 & 0x1f;

  return (
    CROCKFORD_BASE32_ALPHABET.charAt(c0) +
    CROCKFORD_BASE32_ALPHABET.charAt(c1) +
    CROCKFORD_BASE32_ALPHABET.charAt(c2) +
    CROCKFORD_BASE32_ALPHABET.charAt(c3) +
    '-' +
    CROCKFORD_BASE32_ALPHABET.charAt(c4) +
    CROCKFORD_BASE32_ALPHABET.charAt(c5) +
    CROCKFORD_BASE32_ALPHABET.charAt(c6) +
    CROCKFORD_BASE32_ALPHABET.charAt(c7)
  );
}

/** Re-verifies thumbprint and returns the verification code, or null if unverified/tampered. */
export function verifiedHostRequestCode(request: RelayHostRequestView): string | null {
  if (!request.thumbprintVerified) return null;
  if (!HOST_REQUEST_ID_PATTERN.test(request.requestId)) return null;
  const computed = hostKeyThumbprint(request.environmentPublicKey);
  if (computed === null || computed !== request.hostKeyThumbprint) return null;
  if (request.computedThumbprint !== null && request.computedThumbprint !== computed) return null;
  const code = hostRequestCode(request.requestId, computed);
  if (request.verificationCode.length > 0 && request.verificationCode !== code) return null;
  return code;
}

/** Formats observed network location (`city, country · asOrganization`). Never emits any IP address. */
export function hostRequestObservedLabel(
  observed: RelayHostRequestObserved | null | undefined
): string {
  if (observed === null || observed === undefined) return '';
  const city = typeof observed.city === 'string' ? observed.city.trim() : '';
  const country = typeof observed.country === 'string' ? observed.country.trim() : '';
  const asOrg = typeof observed.asOrganization === 'string' ? observed.asOrganization.trim() : '';
  const locationParts: string[] = [];
  if (city.length > 0) locationParts.push(city);
  if (country.length > 0) locationParts.push(country);
  const location = locationParts.join(', ');
  const parts: string[] = [];
  if (location.length > 0) parts.push(location);
  if (asOrg.length > 0) parts.push(asOrg);
  return parts.join(' · ');
}

function readTrimmedNonEmpty(value: Object | undefined, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) return '';
  return trimmed;
}

function readNullableString(value: Object | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseReported(value: Object | undefined): RelayHostRequestReported | undefined {
  const row = optionalRecord(value);
  if (!row) return undefined;
  const hostName = readTrimmedNonEmpty(row.hostName, 128);
  const platform = readTrimmedNonEmpty(row.platform, 32);
  const arch = readTrimmedNonEmpty(row.arch, 32);
  const version = readTrimmedNonEmpty(row.version, 64);
  if (!hostName || !platform || !arch || !version) return undefined;
  return { hostName, platform, arch, version };
}

function parseObserved(value: Object | undefined): RelayHostRequestObserved | null | undefined {
  if (value === undefined || value === null) return null;
  const row = optionalRecord(value);
  if (!row) return undefined;
  // Explicitly extract ONLY country, city, and asOrganization; drop any unexpected fields (e.g. IP).
  return {
    country: readNullableString(row.country),
    city: readNullableString(row.city),
    asOrganization: readNullableString(row.asOrganization)
  };
}

export function parseRelayHostRequest(raw: Object): RelayHostRequestView | undefined {
  const row = optionalRecord(raw);
  if (!row) return undefined;

  const requestId = typeof row.requestId === 'string' ? row.requestId.trim() : '';
  if (!HOST_REQUEST_ID_PATTERN.test(requestId)) return undefined;

  const status = typeof row.status === 'string' ? row.status : '';
  if (!VALID_STATUSES.includes(status)) return undefined;

  const environmentId = readTrimmedNonEmpty(row.environmentId, 256);
  const environmentPublicKey = typeof row.environmentPublicKey === 'string'
    ? row.environmentPublicKey.trim()
    : '';
  const claimedThumbprint = readTrimmedNonEmpty(row.hostKeyThumbprint, 256);
  if (!environmentId || !environmentPublicKey || !claimedThumbprint) return undefined;

  const reported = parseReported(row.reported);
  if (!reported) return undefined;

  const observed = parseObserved(row.observed);
  if (observed === undefined) return undefined;

  const managedTunnelsEnabled = row.managedTunnelsEnabled === true;
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt.trim() : '';
  const lastSeenAt = typeof row.lastSeenAt === 'string' ? row.lastSeenAt.trim() : '';
  const expiresAt = typeof row.expiresAt === 'string' ? row.expiresAt.trim() : '';
  const decidedAt = readNullableString(row.decidedAt);

  const computedThumbprint = hostKeyThumbprint(environmentPublicKey);
  const thumbprintVerified = computedThumbprint !== null && computedThumbprint === claimedThumbprint;
  const verificationCode = thumbprintVerified && computedThumbprint !== null
    ? hostRequestCode(requestId, computedThumbprint)
    : '';

  return {
    requestId,
    status,
    environmentId,
    environmentPublicKey,
    hostKeyThumbprint: claimedThumbprint,
    computedThumbprint,
    thumbprintVerified,
    verificationCode,
    managedTunnelsEnabled,
    reported,
    observed,
    observedLabel: hostRequestObservedLabel(observed),
    createdAt,
    lastSeenAt,
    expiresAt,
    decidedAt
  };
}

export function parseRelayHostRequestsResponse(raw: Object): RelayHostRequestView[] {
  const root = optionalRecord(raw);
  if (!root || !Array.isArray(root.requests)) return [];
  const items = root.requests as Object[];
  const result: RelayHostRequestView[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const parsed = parseRelayHostRequest(items[i]);
    if (parsed !== undefined) result.push(parsed);
  }
  return result;
}

/** Builds the approve payload pinning the verified thumbprint; throws if unverified or not pending. */
export function buildApproveHostRequestPayload(
  request: RelayHostRequestView
): Record<string, Object> {
  if (request.status !== 'pending') {
    throw new Error('仅待批准状态的主机请求可以批准');
  }
  if (!request.thumbprintVerified || !request.computedThumbprint) {
    throw new Error('主机公钥与指纹未经核验，禁止批准此请求');
  }
  const recomputed = hostKeyThumbprint(request.environmentPublicKey);
  if (
    recomputed === null ||
    recomputed !== request.computedThumbprint ||
    recomputed !== request.hostKeyThumbprint
  ) {
    throw new Error('主机公钥指纹核验失败，禁止批准此请求');
  }
  const payload: Record<string, Object> = {};
  payload['hostKeyThumbprint'] = recomputed;
  return payload;
}

export function relayHostRequestStatusLabel(status: string): string {
  if (status === 'pending') return '待批准';
  if (status === 'approved') return '已批准';
  if (status === 'linked') return '已链接';
  if (status === 'rejected') return '已拒绝';
  if (status === 'cancelled') return '已取消';
  if (status === 'expired') return '已过期';
  return status || '未知状态';
}

export function relayHostRequestErrorMessage(
  status: number,
  code: string,
  reason: string,
  conflictStatus?: string
): string {
  if (code === 'host_request_invalid') {
    if (reason === 'invalid_proof') return '主机签名证明无效或已过期，请让主机重新发起请求';
    if (reason === 'invalid_address') return '主机请求的账号邮箱地址无效';
    if (reason === 'key_mismatch') return '主机公钥指纹不匹配，请刷新后重新核对验证码';
    return '主机请求无效，请刷新后重试';
  }
  if (code === 'host_request_not_found') {
    return '未找到该主机请求，可能已过期或已被处理';
  }
  if (code === 'host_request_conflict') {
    if (conflictStatus && VALID_STATUSES.includes(conflictStatus)) {
      return '该主机请求已处于「' + relayHostRequestStatusLabel(conflictStatus) + '」状态，无法执行此操作';
    }
    return '该主机请求状态已变更，请刷新列表后查看';
  }
  if (code === 'host_request_rate_limited') {
    return '待处理的主机请求过多，请稍后再试';
  }
  if (status === 404) return '未找到该主机请求，可能已过期或已被处理';
  if (status === 409) {
    if (conflictStatus && VALID_STATUSES.includes(conflictStatus)) {
      return '该主机请求已处于「' + relayHostRequestStatusLabel(conflictStatus) + '」状态，无法执行此操作';
    }
    return '该主机请求状态已变更，请刷新列表后查看';
  }
  if (status === 429) return '待处理的主机请求过多，请稍后再试';
  if (status === 401 || status === 403) return 'T3 Connect 登录凭据无效或已过期，请重新登录';
  if (status >= 500) return '中继服务暂时不可用，请稍后重试';
  return '主机请求操作失败，请稍后重试';
}
