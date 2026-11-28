import { url } from '@kit.ArkTS';
import { serverBase } from './Wire';

export interface PairingTarget { base: string; code: string; }

const URL_FORBIDDEN_CHARS = /[\u0000-\u0020\u007f\\]/;
const CODE_FORBIDDEN_CHARS = /[\u0000-\u001f\u007f]/;
const WRAPPER_SCHEME_PATTERN = /^(?:lessagent|t3code):/i;
const EXPLICIT_SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:(?!\d+(?:[/?#]|$))/;

function parseRawUrl(raw: string): url.URL {
  if (!raw || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
    throw new Error('url');
  }
  return new url.URL(EXPLICIT_SCHEME_PATTERN.test(raw) ? raw :
    (/^(\d{1,3}\.){3}\d{1,3}(:\d+)?([/?#]|$)/.test(raw) || raw.startsWith('[') ? 'http://' : 'https://') + raw);
}

function hasParam(params: url.URLParams, key: string): boolean {
  const value = params.get(key);
  return value !== null && value !== undefined;
}

function canonicalOrigin(parsed: url.URL): string {
  if (parsed.username || parsed.password || !parsed.hostname) {
    throw new Error('host');
  }
  let protocol = parsed.protocol;
  if (protocol === 'ws:') protocol = 'http:';
  else if (protocol === 'wss:') protocol = 'https:';
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('scheme');
  }
  return serverBase(protocol + '//' + parsed.host);
}

function validateCredential(credential: string): string {
  if (credential.length > 4096 || CODE_FORBIDDEN_CHARS.test(credential)) {
    throw new Error('code');
  }
  return credential;
}

export function looksLikePairingLink(input: string): boolean {
  const raw = input.trim();
  if (!raw || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
    return false;
  }
  if (WRAPPER_SCHEME_PATTERN.test(raw)) {
    return true;
  }
  try {
    const parsed = parseRawUrl(raw);
    const hash = new url.URLParams(parsed.hash.slice(1));
    return hasParam(parsed.params, 'pairingUrl') ||
      hasParam(parsed.params, 'host') ||
      hasParam(parsed.params, 'token') ||
      hasParam(hash, 'token');
  } catch (_) {
    return false;
  }
}

// Imports a full pairing link (QR/deep link/shared URL); never grants access or opens the URL.
export function parsePairingLink(input: string): PairingTarget {
  let raw = input.trim();
  if (!raw || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
    throw new Error('配对链接无效，请检查后重试');
  }
  try {
    let parsed = parseRawUrl(raw);
    if (parsed.protocol === 'lessagent:' || parsed.protocol === 't3code:') {
      if (parsed.hostname !== 'pair' || (parsed.pathname !== '' && parsed.pathname !== '/')) throw new Error('link');
      raw = parsed.params.get('pairingUrl') || '';
      if (!raw || !/^https?:\/\/|^wss?:\/\//i.test(raw) || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
        throw new Error('link');
      }
      parsed = new url.URL(raw);
    }
    if (parsed.username || parsed.password) throw new Error('host');
    const hash = new url.URLParams(parsed.hash.slice(1));
    const embeddedCode = (hash.get('token') || parsed.params.get('token') || '').trim();
    const hosted = parsed.params.get('host');
    if (hosted && embeddedCode) {
      if (hosted.length > 16384 || URL_FORBIDDEN_CHARS.test(hosted)) throw new Error('host');
      parsed = new url.URL(hosted);
    }
    const base = canonicalOrigin(parsed);
    return { base, code: validateCredential(embeddedCode) };
  } catch (_) {
    throw new Error('配对链接无效，请检查后重试');
  }
}

// Binds form submission strictly to the displayed origin; never follows ?host= or extracts embedded tokens.
export function pairingFormTarget(address: string, code: string = ''): PairingTarget {
  const raw = address.trim();
  if (!raw || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
    throw new Error('配对地址或配对码无效，请检查后重试');
  }
  try {
    const parsed = parseRawUrl(raw);
    if (parsed.protocol === 'lessagent:' || parsed.protocol === 't3code:') {
      throw new Error('scheme');
    }
    const base = canonicalOrigin(parsed);
    return { base, code: validateCredential(code.trim()) };
  } catch (_) {
    throw new Error('配对地址或配对码无效，请检查后重试');
  }
}

export function pairingOriginOf(input: string): string {
  try {
    return pairingFormTarget(input, '').base;
  } catch (_) {
    return '';
  }
}

// Fixed upstream: features/connection/pairing.ts and shared/remote.ts (ad1b136).
// Parsing only fills fields; it never grants access or opens a scanned URL.
export function pairingTarget(input: string, code: string = ''): PairingTarget {
  const explicitCode = code.trim();
  if (!explicitCode) {
    try {
      return parsePairingLink(input);
    } catch (_) {
      throw new Error('配对地址或配对码无效，请检查后重试');
    }
  }
  const raw = input.trim();
  if (!raw || raw.length > 16384 || URL_FORBIDDEN_CHARS.test(raw)) {
    throw new Error('配对地址或配对码无效，请检查后重试');
  }
  try {
    const parsed = parseRawUrl(raw);
    if (parsed.protocol === 'lessagent:' || parsed.protocol === 't3code:') {
      throw new Error('scheme');
    }
    const hash = new url.URLParams(parsed.hash.slice(1));
    const embeddedCode = (hash.get('token') || parsed.params.get('token') || '').trim();
    if (embeddedCode && embeddedCode !== explicitCode) {
      throw new Error('conflict');
    }
    return { base: canonicalOrigin(parsed), code: validateCredential(explicitCode) };
  } catch (_) {
    throw new Error('配对地址或配对码无效，请检查后重试');
  }
}
