import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cloudUrl } from './load-cloud.mjs';
import { compile, data } from './load-core.mjs';
const cloud = await import(cloudUrl);

const key = 'pk_test_' + Buffer.from('clerk.example.test$').toString('base64');

async function setup() {
  const records = new Map();
  let locked = false;
  let failWrite = '';
  let failRead = '';
  let asyncYield = false;
  const yieldTick = async () => {
    if (asyncYield) await new Promise(resolve => setImmediate(resolve));
  };
  const decodeKey = value => new TextDecoder().decode(value);
  const asset = {
    Tag: { ALIAS: 'alias', SECRET: 'secret', RETURN_TYPE: 'return', ACCESSIBILITY: 'accessibility', CONFLICT_RESOLUTION: 'conflict' },
    ReturnType: { ALL: 'all' },
    Accessibility: { DEVICE_UNLOCKED: 'unlocked' },
    ConflictResolution: { OVERWRITE: 'overwrite' },
    async add(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      const secret = new Uint8Array(tags.get('secret'));
      if (secret.length > 1024) throw Error('HarmonyOS Asset secret limit exceeded: ' + secret.length);
      if (failWrite && name.includes(failWrite)) throw Error('write');
      records.set(name, secret);
    },
    async query(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      if (failRead && name.includes(failRead)) throw Error('read');
      if (!records.has(name)) throw Object.assign(Error('missing'), { code: 24000002 });
      return [new Map([['secret', new Uint8Array(records.get(name))]])];
    },
    async remove(tags) {
      await yieldTick();
      const name = decodeKey(tags.get('alias'));
      if (!records.delete(name)) throw Object.assign(Error('missing'), { code: 24000002 });
    }
  };
  class SessionStore {
    constructor(name) { this.name = name; }
    async load() { const value = records.get(this.name); return value ? JSON.parse(new TextDecoder().decode(value)) : undefined; }
    async save(value) {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      if (bytes.length > 1024) throw Error('凭据超过系统安全存储大小限制，未保存');
      records.set(this.name, bytes);
    }
    async clear() { records.delete(this.name); }
  }
  globalThis.__cloudStores = {
    asset, SessionStore,
    util: { TextEncoder: class { encodeInto(value) { return new TextEncoder().encode(value); } },
      TextDecoder: class { decodeToString(value) { return new TextDecoder().decode(value); } } },
    screenLock: { isScreenLocked: async () => locked },
    BusinessError: class {}, cloud
  };
  const source = (await readFile(new URL('../entry/src/main/ets/storage/CloudStores.ets', import.meta.url), 'utf8'))
    .replace(/^import .*? from .*?;\n/gm, '')
    .replace('class ChunkedAssetStore', 'const { asset, SessionStore, util, screenLock, cloud } = globalThis.__cloudStores;\nconst { base64UrlEncode, cloudAccountSession, cloudEnvironmentToken, pendingSsoSignIn, relayTokenCache } = cloud;\nclass ChunkedAssetStore');
  const module = await import(data(compile(source) + '\n//' + Math.random()));
  return {
    store: new module.CloudSessionStore(),
    ssoStore: new module.PendingSsoStore(),
    relayStore: new module.RelayTokenStore(),
    envStore: new module.CloudEnvironmentTokenStore(),
    RelayTokenStore: module.RelayTokenStore,
    records,
    setLocked: value => locked = value,
    setFailWrite: value => failWrite = value,
    setFailRead: value => failRead = value,
    setAsyncYield: value => asyncYield = value
  };
}

const session = token => ({
  version: 2,
  accountId: 'user-a',
  sessionId: 'sess-a',
  clientToken: token,
  email: 'a@example.test',
  displayName: 'User A',
  publishableKey: key,
  relayUrl: 'https://relay.example.test',
  jwtTemplate: 't3-relay',
  redirectUri: 't3code://app/'
});

test('large Clerk sessions commit only after every chunk reads back exactly', async () => {
  const s = await setup();
  const value = session('T'.repeat(2500));
  await s.store.save(value);
  assert.ok(s.records.has('t3-cloud-account-manifest-v1'));
  const manifest = JSON.parse(new TextDecoder().decode(s.records.get('t3-cloud-account-manifest-v1')));
  assert.ok(manifest.chunks >= 3);
  assert.equal((await s.store.load()).clientToken, value.clientToken);
  await s.store.save(session('U'.repeat(900)));
  assert.equal((await s.store.load()).clientToken, 'U'.repeat(900));
  const left = [...s.records.keys()].filter(name => name.startsWith('t3-cloud-account-session-'));
  assert.equal(left.length, 2);
});

test('failed chunk or manifest writes leave the previous account session readable', async () => {
  const s = await setup();
  await s.store.save(session('OLD'));
  s.setFailRead('t3-cloud-account-session-2-0');
  await assert.rejects(s.store.save(session('NEW'.repeat(500))));
  assert.equal((await s.store.load()).clientToken, 'OLD');
  s.setFailRead('');
  s.setFailWrite('t3-cloud-account-manifest-v1');
  await assert.rejects(s.store.save(session('NEW')));
  assert.equal((await s.store.load()).clientToken, 'OLD');
});

test('locked storage rejects read, write and clear without destroying the committed session', async () => {
  const s = await setup();
  await s.store.save(session('SAFE'));
  s.setLocked(true);
  await assert.rejects(s.store.load(), /解锁/);
  await assert.rejects(s.store.save(session('NEW')), /解锁/);
  await assert.rejects(s.store.clear(), /解锁/);
  s.setLocked(false);
  assert.equal((await s.store.load()).clientToken, 'SAFE');
  await s.store.clear();
  assert.equal(await s.store.load(), undefined);
});

test('PendingSsoStore persists large pending SSO records across chunks and expires stale records', async () => {
  const s = await setup();
  const pending = {
    signInId: 'sia_1',
    strategy: 'oauth_github',
    clientToken: 'tok_' + 'A'.repeat(1400),
    publishableKey: key,
    relayUrl: 'https://relay.example.test',
    jwtTemplate: 't3-relay',
    redirectUri: 't3code://app/',
    createdAt: Date.now()
  };
  await s.ssoStore.save(pending);
  const loaded = await s.ssoStore.load();
  assert.equal(loaded.signInId, 'sia_1');
  assert.equal(loaded.clientToken, pending.clientToken);

  await s.ssoStore.save({ ...pending, createdAt: Date.now() - 20 * 60 * 1000 });
  assert.equal(await s.ssoStore.load(), undefined);
});

test('CloudEnvironmentTokenStore persists >1024-byte DPoP environment tokens across Asset chunks and clears cleanly', async () => {
  const s = await setup();
  const token = {
    environmentId: 'c87d033d-3fe9-4b11-85cb-d6e123456789',
    accountId: 'user_31example',
    label: '奋斗的iMac Pro',
    endpoint: {
      httpBaseUrl: 'https://prod-47d891c41242b05d.t3coderelay.com',
      wsBaseUrl: 'wss://prod-47d891c41242b05d.t3coderelay.com/ws',
      providerKind: 'cloudflare_tunnel'
    },
    accessToken: 'eyJ' + 'B'.repeat(1600),
    expiresAt: Date.now() + 300000,
    thumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde'
  };
  assert.ok(new TextEncoder().encode(JSON.stringify(token)).length > 1024);
  await s.envStore.save(token);
  const loaded = await s.envStore.load(token.environmentId);
  assert.equal(loaded.accessToken, token.accessToken);
  assert.equal(loaded.endpoint.httpBaseUrl, token.endpoint.httpBaseUrl);

  const rotated = { ...token, accessToken: 'eyJ' + 'C'.repeat(1200) };
  await s.envStore.save(rotated);
  assert.equal((await s.envStore.load(token.environmentId)).accessToken, rotated.accessToken);

  await s.envStore.clear(token.environmentId);
  assert.equal(await s.envStore.load(token.environmentId), undefined);
});

test('RelayTokenStore persists >1024-byte relay DPoP tokens across Asset chunks and clears cleanly', async () => {
  const s = await setup();
  const cache = {
    accountId: 'user_31example',
    clientId: 't3-mobile',
    relayUrl: 'https://relay.t3.codes',
    thumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
    scopes: [cloud.RELAY_STATUS_SCOPE, cloud.RELAY_CONNECT_SCOPE],
    accessToken: 'eyJ' + 'R'.repeat(1500),
    expiresAtMillis: Date.now() + 600000
  };
  assert.ok(new TextEncoder().encode(JSON.stringify(cache)).length > 1024);
  await s.relayStore.save(cache);
  assert.equal((await s.relayStore.load()).accessToken, cache.accessToken);
  await s.relayStore.clear();
  assert.equal(await s.relayStore.load(), undefined);
});

test('ChunkedAssetStore serializes concurrent saves, reads, and clears across store instances without chunk corruption', async () => {
  const s = await setup();
  s.setAsyncYield(true);
  const relayCache = (tag) => ({
    accountId: 'user_31example',
    clientId: 't3-mobile',
    relayUrl: 'https://relay.t3.codes',
    thumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
    scopes: [cloud.RELAY_STATUS_SCOPE, cloud.RELAY_CONNECT_SCOPE],
    accessToken: 'eyJ_' + tag + '_' + tag.repeat(1500),
    expiresAtMillis: Date.now() + 600000
  });
  const secondRelayStore = new s.RelayTokenStore();

  // Interleaved concurrent saves from multiple instances + concurrent reads must never fail readback or drop active chunks
  await Promise.all([
    s.relayStore.save(relayCache('A')),
    secondRelayStore.save(relayCache('B')),
    s.relayStore.load(),
    secondRelayStore.save(relayCache('C')),
    s.relayStore.load()
  ]);
  const loaded = await s.relayStore.load();
  assert.ok(loaded);
  assert.ok(['A', 'B', 'C'].some(tag => loaded.accessToken === relayCache(tag).accessToken));
  const manifest = JSON.parse(new TextDecoder().decode(s.records.get('t3-cloud-relay-token-v2-manifest')));
  for (let i = 0; i < manifest.chunks; i++) {
    assert.ok(s.records.has('t3-cloud-relay-token-v2-' + manifest.generation + '-' + i));
  }

  // Concurrent clear + save must not delete newly written generation-1 chunks
  await Promise.all([
    s.relayStore.clear(),
    secondRelayStore.save(relayCache('D'))
  ]);
  const afterClearAndSave = await s.relayStore.load();
  assert.equal(afterClearAndSave?.accessToken, relayCache('D').accessToken);
});

test('disposable token caches self-heal missing chunks and corrupt manifests while preserving lock errors', async () => {
  const s = await setup();
  const relayCache = (tag) => ({
    accountId: 'user_31example',
    clientId: 't3-mobile',
    relayUrl: 'https://relay.t3.codes',
    thumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
    scopes: [cloud.RELAY_STATUS_SCOPE, cloud.RELAY_CONNECT_SCOPE],
    accessToken: 'eyJ_' + tag.repeat(1500),
    expiresAtMillis: Date.now() + 600000
  });
  await s.relayStore.save(relayCache('X'));

  // Locked screen or transient asset read error must reject without wiping stored relay token
  s.setLocked(true);
  await assert.rejects(s.relayStore.load(), /解锁/);
  s.setLocked(false);
  s.setFailRead('t3-cloud-relay-token-v2-1-0');
  await assert.rejects(s.relayStore.load(), /解锁/);
  s.setFailRead('');
  assert.equal((await s.relayStore.load())?.accessToken, relayCache('X').accessToken);

  // Missing chunk (24000002) clears the dangling manifest and returns undefined so callers can re-exchange
  s.records.delete('t3-cloud-relay-token-v2-1-0');
  assert.equal(await s.relayStore.load(), undefined);
  assert.equal(s.records.has('t3-cloud-relay-token-v2-manifest'), false);
  assert.equal(s.records.has('t3-cloud-relay-token-v2-1-1'), false);

  // Corrupt manifest JSON also self-heals on load, clear, and overwrite
  s.records.set('t3-cloud-relay-token-v2-manifest', new TextEncoder().encode('{broken'));
  assert.equal(await s.relayStore.load(), undefined);
  assert.equal(s.records.has('t3-cloud-relay-token-v2-manifest'), false);

  s.records.set('t3-cloud-relay-token-v2-manifest', new TextEncoder().encode('{broken'));
  await s.relayStore.save(relayCache('Y'));
  assert.equal((await s.relayStore.load())?.accessToken, relayCache('Y').accessToken);

  // CloudEnvironmentTokenStore self-heals missing chunks too
  const envToken = {
    environmentId: 'env-corrupt-1',
    accountId: 'user_31example',
    label: 'Mac',
    endpoint: {
      httpBaseUrl: 'https://prod-env.t3coderelay.com',
      wsBaseUrl: 'wss://prod-env.t3coderelay.com/ws',
      providerKind: 'cloudflare_tunnel'
    },
    accessToken: 'eyJ' + 'E'.repeat(1600),
    expiresAt: Date.now() + 300000,
    thumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde'
  };
  await s.envStore.save(envToken);
  const envChunkKey = [...s.records.keys()].find(name => name.startsWith('t3-ce-c-') && name.endsWith('-0'));
  assert.ok(envChunkKey);
  s.records.delete(envChunkKey);
  assert.equal(await s.envStore.load(envToken.environmentId), undefined);
  await s.envStore.save(envToken);
  assert.equal((await s.envStore.load(envToken.environmentId))?.accessToken, envToken.accessToken);
});

test('#42311: ConnectDevicesSeenStore persists watermarks atomically, validates values, and caps at 200 entries', async () => {
  const files = new Map();
  let nextFd = 1;
  const openFds = new Map();
  globalThis.__prefsFileIo = {
    OpenMode: { CREATE: 1, READ_WRITE: 2, TRUNC: 4 },
    openSync(path) {
      const fd = nextFd++;
      openFds.set(fd, { path, chunks: [] });
      return { fd };
    },
    writeSync(fd, content) {
      openFds.get(fd).chunks.push(String(content));
    },
    fsyncSync() {},
    closeSync(file) {
      const entry = openFds.get(file.fd);
      files.set(entry.path, entry.chunks.join(''));
      openFds.delete(file.fd);
    },
    renameSync(from, to) {
      files.set(to, files.get(from));
      files.delete(from);
    },
    readTextSync(path) {
      if (!files.has(path)) throw new Error('ENOENT');
      return files.get(path);
    },
    unlinkSync(path) {
      files.delete(path);
    }
  };
  const prefsSource = (await readFile(new URL('../entry/src/main/ets/storage/CloudPrefsStore.ets', import.meta.url), 'utf8'))
    .replace("import { fileIo } from '@kit.CoreFileKit';", 'const fileIo = globalThis.__prefsFileIo;')
    .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';');
  const prefsMod = await import(data(compile(prefsSource) + '\n//' + Math.random()));
  const store = new prefsMod.ConnectDevicesSeenStore('/data/app');

  assert.equal(store.get('env-1'), undefined);
  assert.equal(store.set('env-1', 0), 0);
  assert.equal(store.get('env-1'), 0);
  assert.equal(store.set('env-1', 5000), 5000);
  // Monotonic watermark never regresses
  assert.equal(store.set('env-1', 3000), 5000);
  assert.equal(store.get('env-1'), 5000);
  // Invalid values ignored
  assert.equal(store.set('env-bad', -1), 0);
  assert.equal(store.set('env-bad', Number.NaN), 0);
  assert.equal(store.get('env-bad'), undefined);

  // Corrupt entries in persisted JSON are filtered out on load
  files.set('/data/app/t3-connect-devices-seen.json', JSON.stringify({
    'env-ok': 1234,
    'env-neg': -5,
    'env-str': 'bad',
    '': 999
  }));
  assert.deepEqual(store.loadAll(), { 'env-ok': 1234 });

  // Clear single environment vs all
  store.set('env-2', 9000);
  store.clear('env-ok');
  assert.equal(store.get('env-ok'), undefined);
  assert.equal(store.get('env-2'), 9000);
  store.clear();
  assert.deepEqual(store.loadAll(), {});

  // Cap at 200 entries keeping the newest watermarks
  const seed = {};
  for (let i = 1; i <= 205; i += 1) seed['env-' + i] = i * 100;
  files.set('/data/app/t3-connect-devices-seen.json', JSON.stringify(seed));
  store.set('env-206', 20600);
  const all = store.loadAll();
  assert.equal(Object.keys(all).length, 200);
  assert.equal(all['env-206'], 20600);
  assert.equal(all['env-1'], undefined);

  delete globalThis.__prefsFileIo;
});
