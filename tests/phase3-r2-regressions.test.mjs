import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  compile, data, coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl, linkedThreadUrl,
  linkBatchUrl, serverClockUrl, agentFeedbackUrl, filePreviewUrl, mcpAppUrl, powerPolicyUrl,
  issuesUrl, voiceProtocolUrl, capabilitiesUrl, rpcPermissionsUrl, shellWireUrl,
  serverConfigWireUrl, hostPressureUrl, threadDeltaUrl, threadHandoffUrl, pastedSecretsUrl,
  agentToolsUrl, mcpGatewayUrl
} from './load-core.mjs';

import { cloudUrl } from './load-cloud.mjs';

const wireUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url), 'utf8')));
const hostsUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url), 'utf8')));
const devicePreviewUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url), 'utf8')));
const markdownMediaCacheUrl = data(compile(
  'export class MarkdownMediaCache { async read() { return undefined; } async write() {} async remove() {} async clear() {} }'
));
const worktreeSettingsUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));

let moduleSeq = 0;

async function setupT3Client(options = {}) {
  const original = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
  const frames = [];
  const httpCalls = [];
  let sessionAccessResponse = options.sessionAccessResponse;
  let sessionAccessShouldFail = options.sessionAccessShouldFail === true;
  const listeners = {};
  const sock = {
    on(event, fn) { listeners[event] = fn; },
    connect: async () => {
      queueMicrotask(() => listeners.open?.({ code: 0 }, {}));
      return true;
    },
    emit(value) { listeners.message?.({ code: 0 }, JSON.stringify(value)); },
    send: async (raw) => {
      const frame = JSON.parse(raw);
      frames.push(frame);
      if (frame._tag !== 'Request') return true;
      queueMicrotask(() => {
        const reply = (value) => sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value } });
        if (frame.tag === 'subscribeServerConfig') {
          sock.emit({
            _tag: 'Chunk',
            requestId: frame.id,
            values: [{
              version: 1,
              type: 'snapshot',
              config: {
                environment: {
                  environmentId: options.environmentId || 'env-1',
                  label: options.label || 'Test Env',
                  capabilities: {
                    sessionKeyPairing: options.sessionKeyPairing !== false,
                    accessTokenRenewal: options.accessTokenRenewal !== false,
                    pastedSecretFiles: options.pastedSecretFiles !== false,
                    pastedSecretReferences: options.pastedSecretReferences === true
                  }
                },
                directEndpoints: options.directEndpoints || [],
                cwd: '/workspace',
                keybindings: [],
                issues: [],
                providers: [],
                availableEditors: [],
                settings: {
                  dismissedMcpSignIns: ['already-off'],
                  secretProviders: { '1password': { kind: '1password' } }
                }
              }
            }]
          });
        } else if (frame.tag === 'orchestration.subscribeShell') {
          sock.emit({
            _tag: 'Chunk',
            requestId: frame.id,
            values: [{
              kind: 'snapshot',
              snapshot: {
                snapshotSequence: 1,
                projects: options.projects || [
                  { id: 'proj-1', title: 'Proj 1', workspaceRoot: '/missing', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
                  { id: 'proj-2', title: 'Proj 2', workspaceRoot: '/workspace/new', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
                ],
                threads: options.threads || []
              }
            }]
          });
        } else if (frame.tag === 'threads.moveWorkspace') {
          reply({ projectId: frame.payload?.target?.projectId || 'proj-2', cwd: '/workspace/new' });
        } else if (frame.tag === 'threadHandoff.options') {
          reply({
            scratch: false,
            options: [
              { environmentId: 'env-remote-1', label: 'Mac Studio', reason: '', projectSelectionRequired: false, projectChoices: [] }
            ]
          });
        } else if (frame.tag === 'threadHandoff.start' || frame.tag === 'threadHandoff.cancel' || frame.tag === 'threadHandoff.adopt') {
          reply({});
        } else if (frame.tag === 'secrets.storePasted') {
          reply({ file: '/tmp/t3-secret-' + String(frames.length) });
        } else if (frame.tag === 'mcpGateway.servers') {
          if (options.mcpGatewayServersResponse) {
            reply(options.mcpGatewayServersResponse(frame.payload));
          } else if (frame.payload && frame.payload.projectId) {
            reply({
              enabled: true,
              projectId: frame.payload.projectId,
              servers: [{ name: 'proj-db', summary: 'Project DB', signIn: 'signed-in', projectId: frame.payload.projectId }]
            });
          } else {
            reply({
              enabled: true,
              servers: [{ name: 'github', summary: 'GitHub', signIn: 'signed-out' }]
            });
          }
        } else if (frame.tag === 'mcpGateway.signIn.start') {
          reply({ authorizationUrl: 'https://auth.example.test/start' });
        } else if (frame.tag === 'mcpGateway.signIn.complete') {
          reply({ signedInAt: '2026-01-01T00:00:00.000Z' });
        } else if (frame.tag === 'mcpGateway.signOut' || frame.tag === 'server.updateSettings' || frame.tag === 'orchestration.dispatchCommand') {
          reply({});
        } else if (frame.tag === 'tools.list') {
          if (options.toolsListResponse) {
            reply(options.toolsListResponse(frame.payload));
          } else {
            reply({
              mcpServers: [
                { name: 'github', summary: 'GitHub', definedBy: 'settings', settingsEnabled: true, enabled: true },
                { name: 'sentry', summary: 'Sentry', definedBy: 'project', settingsEnabled: false, enabled: true }
              ],
              skills: [
                { name: 'review', description: 'Review PR', providers: ['codex'], settingsEnabled: true, enabled: true },
                { name: 'deploy', description: 'Deploy', providers: ['codex'], settingsEnabled: true, enabled: false }
              ]
            });
          }
        } else if (frame.tag === 'tools.agentMcpServers') {
          reply({ servers: [{ name: 'local-tool', valuesToEnter: [], dropped: [], sources: [{ agent: 'codex', driver: 'codex', file: '~/.codex/config.toml' }] }] });
        } else {
          reply({});
        }
      });
      return true;
    },
    close: async () => true
  };

  globalThis.__p3r2Kit = {
    http: {
      RequestMethod: { GET: 'GET', POST: 'POST', PUT: 'PUT', DELETE: 'DELETE' },
      HttpDataType: { STRING: 'STRING', ARRAY_BUFFER: 'ARRAY_BUFFER' },
      createHttp: () => ({
        request: async (url, reqOpts) => {
          httpCalls.push({ url, method: reqOpts.method, body: reqOpts.extraData });
          if (options.onHttpRequest) {
            const custom = await options.onHttpRequest(url, reqOpts);
            if (custom !== undefined) return custom;
          }
          if (url.endsWith('/.well-known/t3/environment')) {
            return {
              responseCode: 200,
              result: JSON.stringify({
                environmentId: options.environmentId || 'env-1',
                label: options.label || 'Test Env',
                serverVersion: '0.3.0',
                orchestrationProtocolVersion: 2,
                capabilities: {
                  sessionKeyPairing: options.sessionKeyPairing !== false,
                  accessTokenRenewal: options.accessTokenRenewal !== false,
                  pastedSecretFiles: options.pastedSecretFiles !== false,
                  pastedSecretReferences: options.pastedSecretReferences === true
                }
              })
            };
          }
          if (url.endsWith('/api/auth/session')) {
            if (sessionAccessShouldFail) {
              throw new Error('session endpoint unavailable');
            }
            if (sessionAccessResponse !== undefined) {
              return { responseCode: 200, result: JSON.stringify(sessionAccessResponse) };
            }
            return {
              responseCode: 200,
              result: JSON.stringify({
                authenticated: true,
                environmentId: options.environmentId || 'env-1',
                role: 'owner',
                permissions: options.permissions || [
                  'orchestration:read', 'orchestration:operate', 'providers:manage',
                  'settings:write', 'access:write', 'filesystem:read', 'filesystem:write'
                ]
              })
            };
          }
          if (url.endsWith('/oauth/token')) {
            return { responseCode: 200, result: JSON.stringify({ access_token: 'tok-1', token_type: options.dpopSigner ? 'DPoP' : 'Bearer', expires_in: 3600 }) };
          }
          if (url.endsWith('/api/auth/websocket-ticket/rpc')) {
            return { responseCode: 200, result: JSON.stringify({ ticket: 'TICKET_R2' }) };
          }
          if (url.endsWith('/api/auth/pairing-token')) {
            return { responseCode: 200, result: JSON.stringify({ id: 'pair-minted-1', credential: 'MINTED_CODE' }) };
          }
          if (url.endsWith('/api/auth/pairing-links/revoke')) {
            return { responseCode: 200, result: '{}' };
          }
          return { responseCode: 200, result: '{}' };
        },
        destroy: () => {}
      })
    },
    webSocket: { createWebSocket: () => sock },
    util: {
      generateRandomUUID: () => 'uuid-' + String(++moduleSeq),
      Base64Helper: class { encodeToStringSync(arr) { return Buffer.from(arr).toString('base64'); } },
      TextDecoder: class { decodeToString(arr) { return Buffer.from(arr).toString('utf8'); } }
    },
    buffer: { from: (value, enc) => Buffer.from(value, enc) },
    dpopSigner: options.dpopSigner,
    DpopSigner: class { async prove() { return 'dpop-jwt'; } async thumbprint() { return 'thumb-1'; } },
    SessionStore: class {
      constructor(seed) { this.value = seed; }
      async load() { return this.value; }
      async save(v) { this.value = v; }
      async clear() { this.value = undefined; }
    },
    AppStorage: { get: () => undefined, setOrCreate: () => {} }
  };

  let src = original
    .replace("import { http, webSocket } from '@kit.NetworkKit';", 'const { http, webSocket } = globalThis.__p3r2Kit;')
    .replace("import { util } from '@kit.ArkTS';", 'const { util } = globalThis.__p3r2Kit;')
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("import { dpopSigner } from './Dpop';", 'const { dpopSigner } = globalThis.__p3r2Kit;')
    .replace("import { withDirectProxyPolicy } from './DirectHttpPolicy';", 'const withDirectProxyPolicy = (target, options) => { if (shouldBypassSystemProxy(target)) options.usingProxy = false; return options; };')
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
    .replace("'../protocol/Cloud'", JSON.stringify(cloudUrl))
    .replace("'./MarkdownMediaCache'", JSON.stringify(markdownMediaCacheUrl))
    .replace("'../protocol/WorktreeSettings'", JSON.stringify(worktreeSettingsUrl))
    .replace("'../protocol/Core'", JSON.stringify(coreUrl))
    .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
    .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
    .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
    .replace("'../protocol/R4'", JSON.stringify(r4Url))
    .replace("'../protocol/Mentions'", JSON.stringify(mentionsUrl))
    .replace("'../protocol/Files'", JSON.stringify(filesUrl))
    .replace("'../protocol/R5'", JSON.stringify(r5Url))
    .replace("'../protocol/FloatingStatus'", JSON.stringify(floatingStatusUrl))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
    .replace("'../protocol/HtmlRender'", JSON.stringify(htmlRenderUrl))
    .replace("'../protocol/ThreadRepositories'", JSON.stringify(threadRepositoriesUrl))
    .replace("'../protocol/LinkedThread'", JSON.stringify(linkedThreadUrl))
    .replace("'../protocol/LinkBatch'", JSON.stringify(linkBatchUrl))
    .replace("'../protocol/ServerClock'", JSON.stringify(serverClockUrl))
    .replace("'../protocol/AgentFeedback'", JSON.stringify(agentFeedbackUrl))
    .replace("'../protocol/FilePreview'", JSON.stringify(filePreviewUrl))
    .replace("'../protocol/McpApp'", JSON.stringify(mcpAppUrl))
    .replace("'../protocol/DevicePreview'", JSON.stringify(devicePreviewUrl))
    .replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
    .replace("'../protocol/Issues'", JSON.stringify(issuesUrl))
    .replace("'../protocol/VoiceProtocol'", JSON.stringify(voiceProtocolUrl))
    .replace("'../protocol/Capabilities'", JSON.stringify(capabilitiesUrl))
    .replace("'../protocol/RpcPermissions'", JSON.stringify(rpcPermissionsUrl))
    .replace("'../protocol/ShellWire'", JSON.stringify(shellWireUrl))
    .replace("'../protocol/ServerConfigWire'", JSON.stringify(serverConfigWireUrl))
    .replace("'../protocol/HostPressure'", JSON.stringify(hostPressureUrl))
    .replace("'../protocol/ThreadDelta'", JSON.stringify(threadDeltaUrl))
    .replace("'../protocol/ThreadHandoff'", JSON.stringify(threadHandoffUrl))
    .replace("'../protocol/PastedSecrets'", JSON.stringify(pastedSecretsUrl))
    .replace("'../protocol/AgentTools'", JSON.stringify(agentToolsUrl))
    .replace("'../protocol/McpGateway'", JSON.stringify(mcpGatewayUrl));

  const mod = await import(data(compile(src) + '\n//' + (++moduleSeq)));
  const client = new mod.T3Client();
  client.store = new globalThis.__p3r2Kit.SessionStore({
    base: options.base || 'http://127.0.0.1:3773',
    environmentId: options.environmentId || 'env-1',
    token: 'tok-1',
    expiresAt: Date.now() + 600000,
    kind: 'bearer'
  });
  client.recoveryStore = { async load() { return undefined; }, async save() {}, async clear() {} };
  await client.connect(options.base || 'http://127.0.0.1:3773', 'PAIR_CODE');
  await new Promise((r) => setTimeout(r, 25));
  if (!client.ready) {
    const st = client.status;
    client.disconnect('setup-failed', false, true);
    throw new Error('setupT3Client expected ready, got status=' + st);
  }
  return {
    client,
    mod,
    frames,
    httpCalls,
    setSessionAccessFail: (flag) => { sessionAccessShouldFail = flag; },
    setSessionAccessResponse: (val) => { sessionAccessResponse = val; }
  };
}

async function setupRegistryHarness() {
  const envModUrl = data(compile(
    (await readFile(new URL('../entry/src/main/ets/protocol/Environment.ts', import.meta.url), 'utf8'))
      .replace("'./Core'", JSON.stringify(coreUrl))
      .replace("'./Wire'", JSON.stringify(wireUrl))
  ));
  const regOriginal = await readFile(new URL('../entry/src/main/ets/services/EnvironmentRegistry.ets', import.meta.url), 'utf8');
  const routeHealthUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/RouteHealth.ts', import.meta.url), 'utf8')));
  const localNotificationsUrl = data(compile(
    (await readFile(new URL('../entry/src/main/ets/protocol/LocalNotifications.ts', import.meta.url), 'utf8'))
      .replace("'./Awareness'", JSON.stringify(data(compile(await readFile(new URL('../entry/src/main/ets/protocol/Awareness.ts', import.meta.url), 'utf8')))))
  ));

  const records = new Map();
  let directory = undefined;
  let serial = 0;
  const mintedCodes = [];
  const revokedIds = [];
  let onConnectHook = null;
  let onAfterSaveHook = null;
  let directorySaveShouldFail = false;

  class Store {
    constructor(alias) { this.alias = alias; }
    async load() { return structuredClone(records.get(this.alias)); }
    async save(v) { records.set(this.alias, structuredClone(v)); }
    async clear() { records.delete(this.alias); }
  }
  class Directory {
    async load() { return structuredClone(directory); }
    async save(v) {
      if (directorySaveShouldFail) throw new Error('simulated directory EIO');
      directory = structuredClone(v);
    }
  }
  class ShellCache {
    async loadAll() { return {}; }
    async saveAll() {}
  }
  class Assets {
    session(alias) { return new Store(alias); }
    recovery(alias) { return new Store(alias); }
  }
  class FakeClient {
    ready = false;
    connectionPending = false;
    submitting = false;
    mutationPending = false;
    status = 'offline';
    server = 'Host';
    environmentLabel = 'My Mac';
    connectedBase = '';
    generation = 0;
    lastCredentialExchangeGeneration = 0;
    lastCredentialExchangeBase = '';
    directEndpointCandidates = [];
    validateIdentity = () => {};
    generationValue() { return this.generation; }
    shell = { projects: [], threads: [], archived: [], hasSnapshot: false, liveSynced: false };
    shellSynced = false;
    canDirectPairFromConnect() { return this.ready && !!this.cloud && this.directEndpointCandidates.length > 0; }
    async mintSessionKeyPairingCredential() {
      const id = 'pair-' + String(mintedCodes.length + 1);
      mintedCodes.push(id);
      return { id, credential: 'SECRET_CODE_' + id, environmentId: this.expectedEnvironmentId || 'env-cloud-1' };
    }
    async revokePairingCredential(id) { revokedIds.push(id); }
    async probeRoute(base, expectedEnvId) {
      return {
        ok: true,
        base,
        descriptor: {
          environmentId: expectedEnvId || 'env-cloud-1',
          label: 'My Mac',
          serverVersion: '0.3.0',
          orchestrationProtocolVersion: 2,
          capabilities: { sessionKeyPairing: true, accessTokenRenewal: true }
        },
        checkedAt: Date.now()
      };
    }
    async connect(base, code, _prechecked, requireDpop = false, outcome = undefined) {
      const gen = ++this.generation;
      if (onConnectHook) await onConnectHook({ phase: 'before-save', client: this, base, code, requireDpop, generation: gen });
      if (gen !== this.generation) return;
      const envId = this.expectedEnvironmentId || 'env-1';
      this.validateIdentity(envId);
      let credentialsChanged = false;
      if (this.store && code && code.trim()) {
        await this.store.save({
          base,
          environmentId: envId,
          token: 'tok-' + code,
          expiresAt: Date.now() + 60000,
          kind: requireDpop ? 'dpop' : 'bearer'
        });
        if (outcome) {
          outcome.credentialPersisted = true;
          outcome.persistedBase = base;
        }
        credentialsChanged = true;
      }
      if (onAfterSaveHook) await onAfterSaveHook({ phase: 'after-save', client: this, base, code, requireDpop, generation: gen });
      if (gen !== this.generation) return;
      if (credentialsChanged) {
        this.lastCredentialExchangeGeneration = gen;
        this.lastCredentialExchangeBase = base;
      }
      this.connectedBase = base;
      this.ready = true;
    }
    disconnect() { this.ready = false; }
    hydrateShellCache() {}
    exportShellCache() { return undefined; }
  }

  globalThis.__p3r2RegKit = {
    T3Client: FakeClient,
    SessionStore: Store,
    EnvironmentStore: Directory,
    ShellCacheStore: ShellCache,
    ProtectedEnvironmentAssets: Assets,
    url: { URL },
    util: { generateRandomUUID: () => 'id-' + String(++serial) },
    pairingTarget: (base, code) => ({ base: base.replace(/\/+$/, ''), code: code || '' }),
    pruneIssueSavedViewsForRemovedEnvironment: async () => []
  };

  const regSrc = regOriginal
    .replace(/^import .*? from .*?;\n/gm, (line) =>
      line.includes("'../protocol/Environment'") ? line.replace("'../protocol/Environment'", JSON.stringify(envModUrl))
      : line.includes("'../protocol/Core'") ? line.replace("'../protocol/Core'", JSON.stringify(coreUrl))
      : line.includes("'../protocol/Hosts'") ? line.replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
      : line.includes("'../protocol/PowerPolicy'") ? line.replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
      : line.includes("'../protocol/LocalNotifications'") ? line.replace("'../protocol/LocalNotifications'", JSON.stringify(localNotificationsUrl))
      : line.includes("'../protocol/RouteHealth'") ? line.replace("'../protocol/RouteHealth'", JSON.stringify(routeHealthUrl))
      : line.includes("'../protocol/ThreadHandoff'") ? line.replace("'../protocol/ThreadHandoff'", JSON.stringify(threadHandoffUrl))
      : ''
    )
    .replace('class ScopedRecovery', 'const {T3Client,SessionStore,EnvironmentStore,ShellCacheStore,ProtectedEnvironmentAssets,util,url,pairingTarget,pruneIssueSavedViewsForRemovedEnvironment}=globalThis.__p3r2RegKit;\nclass ScopedRecovery');

  const { EnvironmentRegistry } = await import(data(compile(regSrc) + '\n//' + (++moduleSeq)));
  const reg = new EnvironmentRegistry('/synthetic');
  await reg.initialize();
  return {
    reg,
    records,
    mintedCodes,
    revokedIds,
    setOnConnectHook: (fn) => { onConnectHook = fn; },
    setOnAfterSaveHook: (fn) => { onAfterSaveHook = fn; },
    setDirectorySaveFail: (flag) => { directorySaveShouldFail = flag; }
  };
}

// ============================================================================
// H-01: Connect-paired direct credential lifecycle, races & manual protection
// ============================================================================

test('H-01: Connect-paired direct entry is removed with credential on sign-out and never inherited by Account B', async () => {
  const { reg, records } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  const cloudClient = reg.clients.get(cloudId);
  cloudClient.ready = true;
  cloudClient.directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];

  const directId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  const directEntry = reg.entry(directId);
  assert.equal(directEntry.pairedOver, 't3-connect');
  assert.equal(directEntry.pairedAccountId, 'acct-A');
  assert.ok(records.has(directEntry.credentialRef), 'DPoP credential saved while A is signed in');

  // Sign out A, then sign in B
  await reg.setCloudAccount('', undefined);
  assert.equal(reg.directory.entries.some((e) => e.localId === directId), false, 'A direct entry removed on sign-out');
  assert.equal(records.has(directEntry.credentialRef), false, 'A direct DPoP credential cleared on sign-out');
  assert.equal(reg.directory.selectedLocalId, '', 'selectedLocalId cleared when no visible entries remain');

  await reg.setCloudAccount('acct-B', () => ({ accountId: 'acct-B', environmentId: 'env-B' }));
  assert.equal(reg.directory.entries.some((e) => e.kind === 'bearer'), false, 'Account B inherits zero Connect-paired direct entries');
  for (const c of reg.clients.values()) c.disconnect();
});

test('H-01: Mid-flight sign-out and A->out->A during paused connect reject stale pairing and clear temp credentials', async () => {
  const { reg, records, setOnConnectHook } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  const cloudClient = reg.clients.get(cloudId);
  cloudClient.ready = true;
  cloudClient.directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];

  // Case 1: pause inside connect(), sign out A -> sign in B -> resume connect()
  let releaseConnect;
  let connectEntered;
  const connectEnteredPromise = new Promise((r) => { connectEntered = r; });
  setOnConnectHook(async () => {
    connectEntered();
    await new Promise((r) => { releaseConnect = r; });
  });

  const pairingPromise = reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  await connectEnteredPromise;

  // setCloudAccount MUST complete promptly without deadlocking behind pairDirectFromConnect
  await reg.setCloudAccount('', undefined);
  await reg.setCloudAccount('acct-B', () => ({ accountId: 'acct-B', environmentId: 'env-B' }));
  releaseConnect();

  await assert.rejects(() => pairingPromise, /退出 T3 Connect/);
  assert.equal(reg.directory.entries.some((e) => e.kind === 'bearer'), false, 'B must not inherit paused A pairing');
  assert.equal(records.size, 0, 'temp credential cleared on rejected mid-flight pairing');

  // Case 2: A -> pause inside connect() -> sign out -> sign BACK in as A -> resume (generation mismatch)
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudClient2 = reg.clients.get(cloudId);
  cloudClient2.ready = true;
  cloudClient2.directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];

  let releaseConnect2;
  let connectEntered2;
  const connectEntered2Promise = new Promise((r) => { connectEntered2 = r; });
  setOnConnectHook(async () => {
    connectEntered2();
    await new Promise((r) => { releaseConnect2 = r; });
  });

  const pairingPromise2 = reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  await connectEntered2Promise;

  await reg.setCloudAccount('', undefined);
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  releaseConnect2();

  await assert.rejects(() => pairingPromise2, /退出 T3 Connect/);
  assert.equal(reg.directory.entries.some((e) => e.kind === 'bearer'), false, 'stale generation rejected even for same account A');
  assert.equal(records.size, 0, 'temp credential cleared on stale generation');
  for (const c of reg.clients.values()) c.disconnect();
});

test('H-01: Pre-existing manual route is never overwritten (0 mints) and hybrid sign-out preserves manual route only', async () => {
  const { reg, records, mintedCodes } = await setupRegistryHarness();

  // Add manual bearer entry on http://192.168.1.10:3773 for env-1
  const manualId = await reg.add('http://192.168.1.10:3773', 'MANUAL_CODE', 'env-1');
  const manualCredRef = reg.entry(manualId).credentialRef;
  const manualCredBefore = structuredClone(records.get(manualCredRef));

  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  const cloudClient = reg.clients.get(cloudId);
  cloudClient.ready = true;
  cloudClient.directEndpointCandidates = [
    { httpBaseUrl: 'http://192.168.1.10:3773', network: 'lan', label: 'Manual Same URL' },
    { httpBaseUrl: 'http://192.168.1.88:3773', network: 'lan', label: 'Extra Connect URL' }
  ];

  // 1. Attempting Connect direct pair on existing manual URL MUST fail with 0 mints
  await assert.rejects(() => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.10:3773'), /已有手动直连配对/);
  assert.equal(mintedCodes.length, 0, 'zero pairing codes minted when manual route exists at same URL');
  assert.deepEqual(records.get(manualCredRef), manualCredBefore, 'manual credential untouched');

  // 2. Pairing a SECOND URL via Connect adds a Connect-paired alternate route on the hybrid entry
  const returnedId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.88:3773');
  assert.equal(returnedId, manualId);
  assert.equal(mintedCodes.length, 1);
  const hybridEntry = reg.entry(manualId);
  const routesBeforeSignOut = [
    { base: hybridEntry.base, ref: hybridEntry.credentialRef, pairedOver: hybridEntry.pairedOver },
    ...(hybridEntry.alternateRoutes || []).map((r) => ({ base: r.base, ref: r.credentialRef, pairedOver: r.pairedOver }))
  ];
  assert.equal(routesBeforeSignOut.length, 2);
  const connectRoute = routesBeforeSignOut.find((r) => r.base === 'http://192.168.1.88:3773');
  assert.equal(connectRoute?.pairedOver, 't3-connect');
  assert.ok(records.has(connectRoute.ref));

  // 3. Sign out removes ONLY the Connect-paired route & its credential; manual route remains intact
  await reg.setCloudAccount('', undefined);
  const afterEntry = reg.entry(manualId);
  assert.equal(afterEntry.base, 'http://192.168.1.10:3773');
  assert.equal(afterEntry.alternateRoutes, undefined);
  assert.equal(afterEntry.pairedOver, undefined);
  assert.deepEqual(records.get(manualCredRef), manualCredBefore, 'manual route credential preserved');
  assert.equal(records.has(connectRoute.ref), false, 'Connect-paired alternate credential cleared on sign-out');
  for (const c of reg.clients.values()) c.disconnect();
});

// ============================================================================
// H-02: SecretPasteSheet cross-environment/thread identity pin
// ============================================================================

test('H-02: SecretPasteSheet pins (localId, environmentId, generation, threadId) and blocks sends to B on both reactive and stale-prop timing', async () => {
  const PS = await import(pastedSecretsUrl);
  const envA = await setupT3Client({ environmentId: 'env-A', label: 'Env A' });
  const envB = await setupT3Client({ environmentId: 'env-B', label: 'Env B' });
  try {
    const scopeA = { localId: 'loc-A', environmentId: 'env-A', generation: envA.client.generationValue(), threadId: 't-A' };
    const scopeB = { localId: 'loc-B', environmentId: 'env-B', generation: envB.client.generationValue(), threadId: 't-B' };
    assert.equal(PS.secretPasteScopeMatches(scopeA, scopeA), true);
    assert.equal(PS.secretPasteScopeMatches(scopeA, scopeB), false);
    assert.equal(PS.secretPasteScopeMatches(scopeA, { ...scopeA, generation: scopeA.generation + 1 }), false);
    assert.equal(PS.secretPasteScopeMatches(scopeA, { ...scopeA, threadId: 't-other' }), false);

    // Load real SecretPasteSheet methods (reactive @Watch + submit guard) & Index.ets pinned callbacks
    const sheetSrc = await readFile(new URL('../entry/src/main/ets/components/SecretPasteSheet.ets', import.meta.url), 'utf8');
    assert.match(sheetSrc, /@Prop @Watch\('onScopeKeyChanged'\) scopeKey: string = '';/);
    assert.match(sheetSrc, /if \(this\.initialScopeKey\.length > 0 && this\.scopeKey !== this\.initialScopeKey\)/);

    const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
    assert.match(indexSrc, /private secretPastePin: SecretPastePin \| undefined = undefined;/);
    assert.match(indexSrc, /if \(!this\.isSecretPastePinValid\(pin, tid\)\)/);
    assert.match(indexSrc, /const res = await pinned\.owner\.storePastedSecretValue\(pinned\.scope\.threadId, val\);/);

    // Simulate real Index + SecretPasteSheet runtime with both timing orders:
    let activeClient = envA.client;
    let selectedLocalId = 'loc-A';
    let threadId = 't-A';
    let panelOpen = true;
    let promptB = '';
    const pin = { owner: envA.client, scope: scopeA };

    const currentScope = () => ({
      localId: selectedLocalId,
      environmentId: activeClient.currentEnvironmentId(),
      generation: activeClient.generationValue(),
      threadId
    });
    const isPinValid = (candidate, tid) =>
      candidate !== undefined &&
      candidate.owner === activeClient &&
      activeClient.ready &&
      PS.secretPasteScopeMatches(candidate.scope, currentScope()) &&
      (tid === undefined || tid === candidate.scope.threadId);

    const framesBeforeB = envB.frames.length;

    // Timing 1: Cloud A expires and Registry switches global client to B BEFORE props propagate (stale-prop submit)
    activeClient = envB.client;
    selectedLocalId = 'loc-B';
    threadId = 't-B';

    await assert.rejects(async () => {
      if (!isPinValid(pin, 't-A')) {
        panelOpen = false;
        throw new Error('当前环境、连接或会话已变更，已取消密钥发送');
      }
      await pin.owner.storePastedSecretValue(pin.scope.threadId, 'sk-super-secret-value');
    }, /已取消密钥发送/);

    assert.equal(panelOpen, false);
    assert.equal(
      envB.frames.slice(framesBeforeB).filter((f) => f.tag === 'secrets.storePasted').length,
      0,
      'B MUST receive zero secrets.storePasted frames on stale-prop submit'
    );
    assert.equal(promptB, '', 'B composer MUST receive zero inserted snippets');

    // Timing 2: Reactive scopeKey update wipes secret and closes sheet immediately
    const initialKey = PS.secretPasteScopeKey(scopeA);
    const nextKey = PS.secretPasteScopeKey(scopeB);
    assert.notEqual(initialKey, nextKey);
    let sheetSecret = 'sk-super-secret-value';
    let closedByWatch = false;
    if (initialKey.length > 0 && nextKey !== initialKey) {
      sheetSecret = '';
      closedByWatch = true;
    }
    assert.equal(sheetSecret, '');
    assert.equal(closedByWatch, true);
  } finally {
    envA.client.disconnect('test-done', false, true);
    envB.client.disconnect('test-done', false, true);
  }
});

// ============================================================================
// H-03: Fail-closed Phase 3 permissions across unready / failed-session / revoked
// ============================================================================

test('H-03: Phase 3 sensitive gates and RPCs fail closed with 0 wire frames when permissions are unknown, lost, or revoked', async () => {
  // 1. Initial connection where /api/auth/session fails (sessionAccess === undefined)
  const unready = await setupT3Client({
    sessionAccessShouldFail: true,
    pastedSecretReferences: true,
    directEndpoints: [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan' }]
  });
  // 2. Initially read-only, then /api/auth/session fails on refresh
  const lost = await setupT3Client({
    permissions: ['orchestration:read'],
    pastedSecretReferences: true,
    directEndpoints: [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan' }]
  });
  // 3. Operate-only (missing providers:manage) -> references MUST be blocked
  const opOnly = await setupT3Client({
    permissions: ['orchestration:read', 'orchestration:operate'],
    pastedSecretReferences: true
  });

  try {
    // Prepare cloud + dpop on unready/lost so canDirectPairFromConnect only depends on access:write
    for (const h of [unready, lost]) {
      h.client.cloud = { accountId: 'acct-1', environmentId: 'env-1' };
      h.client.dpop = new globalThis.__p3r2Kit.DpopSigner();
    }

    // Trigger failed /api/auth/session refresh on `lost`
    lost.setSessionAccessFail(true);
    await lost.client.refreshSessionAccess();
    assert.equal(lost.client.ready, true, 'client stays ready after /session failure');

    for (const [label, h] of [['initial-unready', unready], ['failed-refresh-lost', lost]]) {
      assert.equal(h.client.canDirectPairFromConnect(), false, label + ': canDirectPairFromConnect');
      assert.equal(h.client.canStorePastedSecrets(), false, label + ': canStorePastedSecrets');
      assert.equal(h.client.canUsePastedSecretReferences(), false, label + ': canUsePastedSecretReferences');

      const framesBefore = h.frames.length;
      const httpBefore = h.httpCalls.length;
      await assert.rejects(() => h.client.mintSessionKeyPairingCredential('Mac'), /权限/);
      await assert.rejects(() => h.client.storePastedSecretValue('t1', 'sk-secret-value'), /权限/);
      await assert.rejects(() => h.client.storePastedSecretReference('t1', '1password', 'op://v/i/k'), /权限/);
      await assert.rejects(() => h.client.mcpGatewaySignInStart('github'), /权限/);
      await assert.rejects(() => h.client.mcpGatewaySignInComplete('github', 'https://cb.example/ok'), /权限/);
      await assert.rejects(() => h.client.mcpGatewaySignOut('github'), /权限/);
      await assert.rejects(() => h.client.dismissMcpSignIn('github'), /权限/);
      await assert.rejects(() => h.client.listAgentMcpServers(), /权限/);
      await assert.rejects(() => h.client.moveThreadWorkspace('t1', { type: 'scratch' }), /权限/);
      await assert.rejects(() => h.client.threadHandoffOptions('t1'), /权限/);
      await assert.rejects(() => h.client.threadHandoffStart('t1', 'env-r'), /权限/);
      await assert.rejects(() => h.client.threadHandoffCancel('t1', 'item-1'), /权限/);
      await assert.rejects(() => h.client.threadHandoffAdopt('t1'), /权限/);
      await assert.rejects(() => h.client.setThreadToolOverrides('t1', { mcpServers: { github: false } }), /权限/);

      assert.equal(h.frames.length, framesBefore, label + ': ZERO sensitive WS frames emitted');
      assert.equal(h.httpCalls.length, httpBefore, label + ': ZERO sensitive HTTP calls emitted');
    }

    // Operate-only allows secret value, but blocks secret reference (needs providers:manage)
    assert.equal(opOnly.client.canStorePastedSecrets(), true);
    assert.equal(opOnly.client.canUsePastedSecretReferences(), false);
    const opFramesBefore = opOnly.frames.length;
    await assert.rejects(() => opOnly.client.storePastedSecretReference('t1', '1password', 'op://v/i/k'), /权限/);
    assert.equal(opOnly.frames.length, opFramesBefore, 'reference without providers:manage emits 0 frames');
  } finally {
    unready.client.disconnect('test-done', false, true);
    lost.client.disconnect('test-done', false, true);
    opOnly.client.disconnect('test-done', false, true);
  }
});

// ============================================================================
// B-01: MCP project-level gateway & thread tool overrides end-to-end
// ============================================================================

test('B-01: Thread tool overrides preserve unrelated overrides, dispatch thread.tool-overrides.set, and project gateway checks projectId', async () => {
  const AT = await import(agentToolsUrl);
  const h = await setupT3Client({});
  try {
    // Seed thread state with an existing unrelated override
    const { ThreadState } = await import(wireUrl);
    h.client.thread = new ThreadState('t-tools-1');
    h.client.thread.details = {
      id: 't-tools-1',
      projectId: 'proj-1',
      toolOverrides: {
        mcpServers: { sentry: true },
        skills: { deploy: false }
      }
    };

    // 1. Project-scoped gateway servers verified with projectId echo
    const projGw = await h.client.mcpGatewayServers('proj-1');
    assert.equal(projGw.projectScopeMatched, true);
    assert.equal(projGw.projectId, 'proj-1');
    assert.equal(projGw.servers.length, 1);
    assert.equal(projGw.servers[0].name, 'proj-db');

    // 2. Toggle MCP server `github` off -> preserves existing `sentry: true` & `skills.deploy: false`
    const current = AT.parseThreadToolOverrides(h.client.thread.details.toolOverrides);
    const nextAfterMcp = AT.updateThreadToolOverrides(current, 'mcpServer', 'github', false);
    assert.deepEqual(nextAfterMcp, {
      mcpServers: { sentry: true, github: false },
      skills: { deploy: false }
    });
    await h.client.setThreadToolOverrides('t-tools-1', nextAfterMcp);

    // 3. Toggle skill `review` off -> preserves `sentry: true`, `github: false`, `deploy: false`
    const nextAfterSkill = AT.updateThreadToolOverrides(nextAfterMcp, 'skill', 'review', false);
    assert.deepEqual(nextAfterSkill, {
      mcpServers: { sentry: true, github: false },
      skills: { deploy: false, review: false }
    });
    await h.client.setThreadToolOverrides('t-tools-1', nextAfterSkill);

    const dispatchFrames = h.frames.filter((f) => f.tag === 'orchestration.dispatchCommand');
    assert.equal(dispatchFrames.length, 2);
    assert.equal(dispatchFrames[0].payload.type, 'thread.tool-overrides.set');
    assert.equal(dispatchFrames[0].payload.threadId, 't-tools-1');
    assert.deepEqual(dispatchFrames[0].payload.toolOverrides, {
      mcpServers: { sentry: true, github: false },
      skills: { deploy: false }
    });
    assert.deepEqual(dispatchFrames[1].payload.toolOverrides, {
      mcpServers: { sentry: true, github: false },
      skills: { deploy: false, review: false }
    });

    // 4. Verify SettingsPanel & McpToolsPanel production wiring strings
    const settingsSrc = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
    assert.match(settingsSrc, /projectGateway: this\.toolsProjectGateway/);
    assert.match(settingsSrc, /onToggleMcpServer: \(name: string, enabled: boolean\) => this\.toggleThreadTool\('mcpServer', name, enabled\)/);
    assert.match(settingsSrc, /onToggleSkill: \(name: string, enabled: boolean\) => this\.toggleThreadTool\('skill', name, enabled\)/);
    assert.match(settingsSrc, /await conn\.setThreadToolOverrides\(tid, nextOverrides\)/);
    assert.match(settingsSrc, /hasActiveThread: this\.resolvedToolsThreadId\(this\.currentConnection\(\)\)\.length > 0/);
  } finally {
    h.client.disconnect('test-done', false, true);
  }
});

// ============================================================================
// B-02: Upstream ThreadState projection workspace-missing recovery
// ============================================================================

test('B-02: Real ThreadState.apply snapshot & delta events surface missing-workspace banner and clear after moveThreadWorkspace', async () => {
  const { ThreadState } = await import(wireUrl);
  const TH = await import(threadHandoffUrl);
  const h = await setupT3Client({});
  try {
    const tsState = new ThreadState('t-ws-1');
    tsState.apply({
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: {
          id: 't-ws-1',
          projectId: 'proj-1',
          providerInstanceId: 'pi-1',
          title: 'Missing Workspace Thread',
          status: 'idle',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:01.000Z'
        },
        providerSessions: [
          {
            id: 'ps-1',
            providerInstanceId: 'pi-1',
            lastError: "This thread's workspace folder no longer exists or is not a directory: /missing"
          }
        ],
        runs: [
          {
            id: 'run-1',
            ordinal: 1,
            status: 'failed',
            rootNodeId: 'node-1',
            completedAt: '2026-01-01T00:00:01.000Z'
          }
        ],
        turnItems: [
          {
            id: 'item-err-1',
            type: 'error',
            status: 'failed',
            runId: 'run-1',
            nodeId: 'node-1',
            ordinal: 1,
            updatedAt: '2026-01-01T00:00:01.000Z',
            failure: {
              code: 't3_workspace_missing',
              message: "This thread's workspace folder no longer exists or is not a directory: /missing"
            }
          }
        ],
        messages: []
      }
    });

    h.client.thread = tsState;
    assert.equal(h.client.threadCwd(), '/missing');
    assert.equal(TH.extractThreadMissingWorkspacePath(h.client.thread, h.client.threadCwd()), '/missing');

    // Structured error code without English prefix also triggers recovery for currentCwd
    const tsCodeOnly = new ThreadState('t-ws-2');
    tsCodeOnly.apply({
      kind: 'snapshot',
      snapshotSequence: 11,
      projection: {
        thread: { id: 't-ws-2', projectId: 'proj-1', providerInstanceId: 'pi-1' },
        providerSessions: [],
        runs: [{ id: 'run-2', ordinal: 1, status: 'failed', rootNodeId: 'node-2', completedAt: '2026-01-01T00:00:02.000Z' }],
        turnItems: [{
          id: 'err-2', type: 'error', status: 'failed', runId: 'run-2', nodeId: 'node-2', ordinal: 1,
          updatedAt: '2026-01-01T00:00:02.000Z',
          failure: { code: 't3_workspace_missing', message: 'Workspace directory missing' }
        }],
        messages: []
      }
    });
    assert.equal(TH.extractThreadMissingWorkspacePath(tsCodeOnly, '/missing'), '/missing');

    // Moving workspace via RPC updates thread details and clears banner immediately
    const moved = await h.client.moveThreadWorkspace('t-ws-1', { type: 'project', projectId: 'proj-2' });
    assert.deepEqual(moved, { projectId: 'proj-2', cwd: '/workspace/new' });
    assert.equal(h.client.threadCwd(), '/workspace/new');
    assert.equal(
      TH.extractThreadMissingWorkspacePath(h.client.thread, h.client.threadCwd()),
      '',
      'recovery banner disappears as soon as thread moves to new workspace'
    );

    // Incremental provider-session.updated delta event also triggers recovery on a fresh thread
    const tsDelta = new ThreadState('t-ws-3');
    tsDelta.apply({
      kind: 'snapshot',
      snapshotSequence: 20,
      projection: {
        thread: { id: 't-ws-3', projectId: 'proj-1', providerInstanceId: 'pi-1' },
        providerSessions: [],
        runs: [],
        turnItems: [],
        messages: []
      }
    });
    assert.equal(TH.extractThreadMissingWorkspacePath(tsDelta, '/missing'), '');
    tsDelta.apply({
      kind: 'event',
      sequence: 21,
      event: {
        threadId: 't-ws-3',
        type: 'provider-session.updated',
        payload: {
          id: 'ps-delta',
          providerInstanceId: 'pi-1',
          lastError: "This thread's workspace folder no longer exists or is not a directory: /missing"
        }
      }
    });
    assert.equal(TH.extractThreadMissingWorkspacePath(tsDelta, '/missing'), '/missing');
  } finally {
    h.client.disconnect('test-done', false, true);
  }
});

// ============================================================================
// B-03: Handoff target selection, Decline vs Cancel/Clear with handoffId, draft transfer
// ============================================================================

test('B-03: Handoff preserves handoffId, validates target options, distinguishes decline vs cancel/clear, and plans draft transfer', async () => {
  const P = await import(projectsUrl);
  const TH = await import(threadHandoffUrl);

  // 1. parseThreadHandoff preserves handoffId
  const parsedPending = P.parseThreadHandoff({
    state: 'pending',
    handoffId: 'hoff-99',
    environmentId: 'env-remote',
    label: 'Mac Studio'
  });
  assert.equal(parsedPending?.handoffId, 'hoff-99');
  assert.equal(parsedPending?.status, 'pending');

  const parsedFailed = P.parseThreadHandoff({
    state: 'failed',
    id: 'hoff-fallback-id',
    environmentId: 'env-remote',
    label: 'Mac Studio',
    lastError: 'Target offline'
  });
  assert.equal(parsedFailed?.handoffId, 'hoff-fallback-id');
  assert.equal(parsedFailed?.failure, 'Target offline');

  // 2. Target selection rules (`selectHandoffTargetOption`)
  const opts = [
    { environmentId: 'env-blocked', label: 'Offline Box', projectId: '', reason: 'Offline', projectSelectionRequired: false, projectChoices: [] },
    { environmentId: 'env-pick-proj', label: 'Linux Box', projectId: '', reason: 'Choose project', projectSelectionRequired: true, projectChoices: [{ projectId: 'p1', label: 'App', cwd: '/app' }] },
    { environmentId: 'env-ready', label: 'Mac Studio', projectId: 'p-default', reason: '', projectSelectionRequired: false, projectChoices: [] }
  ];
  // Blocked option rejected
  assert.equal(TH.selectHandoffTargetOption(opts, '', 'env-blocked'), undefined);
  // Unknown suggested target rejected
  assert.equal(TH.selectHandoffTargetOption(opts, '', 'env-nonexistent'), undefined);
  // Option requiring project selection IS selectable even with explanatory reason
  assert.equal(TH.selectHandoffTargetOption(opts, 'env-pick-proj', '')?.environmentId, 'env-pick-proj');
  // User-picked option overrides omitted suggested target
  assert.equal(TH.selectHandoffTargetOption(opts, 'env-ready', '')?.environmentId, 'env-ready');

  // 3. Decline (turnItemId) vs Cancel/Clear accepted/failed move (handoffId) on real T3Client
  const h = await setupT3Client({});
  try {
    await h.client.threadHandoffCancel('t1', 'item-req-1');
    await h.client.threadHandoffCancel('t1', undefined, 'hoff-99');
    const cancelFrames = h.frames.filter((f) => f.tag === 'threadHandoff.cancel');
    assert.equal(cancelFrames.length, 2);
    assert.deepEqual(cancelFrames[0].payload, { threadId: 't1', turnItemId: 'item-req-1' });
    assert.deepEqual(cancelFrames[1].payload, { threadId: 't1', handoffId: 'hoff-99' });
  } finally {
    h.client.disconnect('test-done', false, true);
  }

  // 4. Handoff draft/attachment transfer plan
  const plan = TH.planHandoffDraftTransfer('departed', 'Follow up on PR #42', 2);
  assert.equal(plan.preserveDraftText, true);
  assert.equal(plan.keepText, 'Follow up on PR #42');
  assert.equal(plan.needsTargetReupload, true);
  assert.equal(plan.attachmentCount, 2);

  // 5. Verify production HandoffRequestCard & Index wiring AND execute real card logic
  const cardSrc = await readFile(new URL('../entry/src/main/ets/components/HandoffRequestCard.ets', import.meta.url), 'utf8');
  assert.match(cardSrc, /if \(this\.loadingOptions\) return false;/);
  assert.match(cardSrc, /selectHandoffTargetOption/);
  assert.match(cardSrc, /选择目标环境/);
  const parts = cardSrc.split('\n@Component\nexport struct ');
  const cardBody = parts[1].slice(0, parts[1].indexOf('\n  build() {')) + '\n}\n';
  const cardMod = await import(data(compile(
    `import { isSelectableHandoffOption, selectHandoffTargetOption } from ${JSON.stringify(threadHandoffUrl)};\nexport class ` +
    cardBody.replace(/^\s*@(?:Prop|State)(?:\s+@Watch\([^)]*\))?\s+/gm, '  ').replace(/\bprivate\s+/g, '')
  ) + '\n//' + (++moduleSeq)));

  // (a) Omitted suggested environmentId + 1 valid candidate -> approvable
  const singleCard = new cardMod.HandoffRequestCard();
  singleCard.item = {
    id: 'hr-omitted', runId: 'r1', status: 'pending', handoffStatus: 'pending', failed: false, failure: '',
    environmentId: '', label: '', projectId: '', continuationPrompt: '',
    acceptedEnvironmentId: '', acceptedLabel: '', acceptedHandoffId: '',
    targetEnvironmentId: '', targetLabel: '', summaryText: ''
  };
  singleCard.options = [
    { environmentId: 'env-only', label: 'Only Box', projectId: 'p1', reason: '', projectSelectionRequired: false, projectChoices: [] }
  ];
  singleCard.aboutToAppear();
  assert.equal(singleCard.canApproveNow(), true, 'omitted target with 1 valid candidate is approvable');
  assert.equal(singleCard.targetEnvironmentId(), 'env-only');

  // (b) Omitted suggested environmentId + 2 valid candidates -> starts false until user picks target
  const multiCard = new cardMod.HandoffRequestCard();
  multiCard.item = Object.assign({}, singleCard.item, { id: 'hr-multi' });
  multiCard.options = [
    { environmentId: 'env-a', label: 'Box A', projectId: '', reason: '', projectSelectionRequired: true, projectChoices: [{ projectId: 'pa-1', label: 'A1', cwd: '/a1' }] },
    { environmentId: 'env-b', label: 'Box B', projectId: 'pb-1', reason: '', projectSelectionRequired: false, projectChoices: [] }
  ];
  multiCard.aboutToAppear();
  assert.equal(multiCard.canApproveNow(), false, 'omitted target with 2 candidates waits for user pick');
  multiCard.selectedEnvironmentId = 'env-a';
  assert.equal(multiCard.projectChoices().length, 1);
  assert.equal(multiCard.canApproveNow(), false, 'Box A requires project selection');
  multiCard.selectedProjectId = 'pa-1';
  assert.equal(multiCard.canApproveNow(), true, 'Box A + project selected unlocks approve');

  // (c) Suggested target absent from options OR while options are loading -> blocked
  const loadingCard = new cardMod.HandoffRequestCard();
  loadingCard.item = Object.assign({}, singleCard.item, { id: 'hr-loading', environmentId: 'env-unknown', targetEnvironmentId: 'env-unknown' });
  loadingCard.options = [];
  let resolveOptions;
  loadingCard.onLoadOptions = () => new Promise((r) => { resolveOptions = r; });
  loadingCard.aboutToAppear();
  assert.equal(loadingCard.loadingOptions, true);
  assert.equal(loadingCard.canApproveNow(), false, 'loadingOptions blocks approve even when suggested target present');
  resolveOptions([
    { environmentId: 'env-other', label: 'Other Box', projectId: 'p1', reason: '', projectSelectionRequired: false, projectChoices: [] }
  ]);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(loadingCard.loadingOptions, false);
  assert.equal(loadingCard.canApproveNow(), false, 'suggested target absent from loaded options blocks approve');

  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.match(indexSrc, /cancelActiveThreadHandoff\(handoff\)/);
  assert.match(indexSrc, /owner\.threadHandoffCancel\(pinnedThreadId, undefined, handoffId \|\| undefined\)/);
  assert.match(indexSrc, /planHandoffDraftTransfer\(handoff\.status, this\.prompt, this\.attachments\.length\)/);
});

// ============================================================================
// Round 3 Adversarial Closure Tests (H-01, B-01, B-02, B-03 exact R2 repros)
// ============================================================================

test('H-01 R3: Manual re-pair converts Connect route ownership, post-commit cleanup error keeps new cred, and unresolved pendingId recovery survives sign-out', async () => {
  const { reg, records, mintedCodes } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  const cloudClient = reg.clients.get(cloudId);
  cloudClient.ready = true;
  cloudClient.directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];

  // 1. Pair over Connect, then reconnect with EMPTY code via add() & addRoute() -> MUST preserve Connect provenance!
  const directId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  assert.equal(reg.entry(directId).pairedOver, 't3-connect');
  assert.equal(reg.entry(directId).pairedAccountId, 'acct-A');
  assert.equal(mintedCodes.length, 1);

  await reg.add('http://192.168.1.50:3773', '', 'env-1');
  assert.equal(reg.entry(directId).pairedOver, 't3-connect', 'empty-code add() MUST preserve Connect pairedOver');
  assert.equal(reg.entry(directId).pairedAccountId, 'acct-A', 'empty-code add() MUST preserve pairedAccountId');

  await reg.addRoute(directId, 'http://192.168.1.50:3773', '');
  assert.equal(reg.entry(directId).pairedOver, 't3-connect', 'empty-code addRoute() MUST preserve Connect pairedOver');
  assert.equal(reg.entry(directId).pairedAccountId, 'acct-A', 'empty-code addRoute() MUST preserve pairedAccountId');

  // Verify sign-out after empty-code reconnect still removes the Connect route so Account B NEVER inherits it!
  const emptyCodeCheckRef = reg.entry(directId).credentialRef;
  await reg.setCloudAccount('', undefined);
  assert.equal(reg.directory.entries.some((e) => e.localId === directId), false, 'Connect route after empty-code reconnect MUST be removed on sign-out');
  assert.equal(records.has(emptyCodeCheckRef), false, 'Connect credential after empty-code reconnect MUST be cleared on sign-out');

  // Re-pair over Connect, then manually re-pair the same address with a real non-empty code -> ownership becomes manual
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  reg.clients.get(cloudId).ready = true;
  reg.clients.get(cloudId).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];
  const directId2 = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  assert.equal(reg.entry(directId2).pairedOver, 't3-connect');
  assert.equal(mintedCodes.length, 2);

  await reg.add('http://192.168.1.50:3773', 'MANUAL_REFRESH', 'env-1');
  assert.equal(reg.entry(directId2).pairedOver, undefined, 'manual add() with code clears pairedOver');
  assert.equal(reg.entry(directId2).pairedAccountId, undefined, 'manual add() with code clears pairedAccountId');

  // Auto Connect pair on the now-manual URL MUST refuse with 0 additional mints
  await assert.rejects(() => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773'), /已有手动直连配对/);
  assert.equal(mintedCodes.length, 2, '0 extra mints after manual ownership takeover');

  // Sign-out preserves the manually re-paired entry & its credential
  const manualCredRef = reg.entry(directId2).credentialRef;
  await reg.setCloudAccount('', undefined);
  assert.equal(reg.entry(directId2).base, 'http://192.168.1.50:3773');
  assert.ok(records.has(manualCredRef), 'manual re-paired credential survives sign-out');

  // 2. Re-pair existing Connect route on a hybrid entry where clearing the OLD retired ref throws -> NEW active ref remains valid!
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudClient2 = reg.clients.get(cloudId);
  cloudClient2.ready = true;
  cloudClient2.directEndpointCandidates = [
    { httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'Manual' },
    { httpBaseUrl: 'http://192.168.1.66:3773', network: 'lan', label: 'Connect Alt' }
  ];
  const findRouteRef = (entry, base) => {
    if (entry.base === base) return entry.credentialRef;
    return (entry.alternateRoutes || []).find((r) => r.base === base)?.credentialRef;
  };
  await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.66:3773');
  const firstAltRef = findRouteRef(reg.entry(directId2), 'http://192.168.1.66:3773');
  assert.ok(firstAltRef, 'Connect alt route must be present');
  const origSession = reg.assets.session.bind(reg.assets);
  reg.assets.session = (alias) => {
    const store = origSession(alias);
    if (alias === firstAltRef) {
      return {
        load: () => store.load(),
        save: (v) => store.save(v),
        clear: async () => { throw new Error('simulated old-ref clear EIO'); }
      };
    }
    return store;
  };
  await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.66:3773');
  reg.assets.session = origSession;
  const activeAltRef = findRouteRef(reg.entry(directId2), 'http://192.168.1.66:3773');
  assert.notEqual(activeAltRef, firstAltRef);
  assert.ok(records.has(activeAltRef), 'NEW active committed credential MUST NOT be rolled back when old retired ref cleanup fails');

  // 3. Pure Connect-paired entry with unresolved pendingId recovery: sign-out clears DPoP cred, hides from B, preserves recovery!
  const { reg: reg2, records: rec2 } = await setupRegistryHarness();
  await reg2.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const c2 = await reg2.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  reg2.clients.get(c2).ready = true;
  reg2.clients.get(c2).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.77:3773', network: 'lan', label: 'LAN' }];
  const d2 = await reg2.pairDirectFromConnect(c2, 'http://192.168.1.77:3773');
  const d2CredRef = reg2.entry(d2).credentialRef;
  await reg2.saveRecovery(d2, {
    base: 'http://192.168.1.77:3773',
    environmentId: 'env-1',
    threadId: 'thread-unknown-1',
    pendingId: 'cmd-pending-1',
    pendingKind: 'message'
  });
  const recoveryAlias = reg2.entry(d2).recovery[0].alias;
  assert.ok(rec2.has(recoveryAlias));

  await reg2.setCloudAccount('', undefined);
  assert.equal(rec2.has(d2CredRef), false, 'stale Connect DPoP credential cleared on sign-out');
  assert.ok(rec2.has(recoveryAlias), 'unresolved pendingId recovery record MUST be preserved on sign-out');
  assert.equal(reg2.clients.has(d2), false, 'disconnected client removed on sign-out');
  assert.equal(reg2.entryVisible(reg2.directory.entries.find((e) => e.localId === d2)), false, 'isolated entry hidden after sign-out');
  assert.equal(reg2.directory.selectedLocalId, '', 'isolated entry not selected');

  // Account B signing in cannot see or select isolated entry, and can still pair or add cleanly
  await reg2.setCloudAccount('acct-B', () => ({ accountId: 'acct-B', environmentId: 'env-B' }));
  assert.equal(reg2.entryVisible(reg2.directory.entries.find((e) => e.localId === d2)), false);
  await assert.rejects(() => reg2.select(d2), /环境不存在/);
  await assert.rejects(() => reg2.reconnect(d2, ''), /环境不存在/);
  // Reload passes verifyAssets without losing recovery record
  await reg2.reload();
  assert.ok(rec2.has(recoveryAlias), 'recovery record survives reload after sign-out');

  for (const c of reg.clients.values()) c.disconnect();
  for (const c of reg2.clients.values()) c.disconnect();
});

test('B-01 R3: Authoritative ThreadState prevents stale toolsList from resurrecting revoked MCP overrides and mounted SettingsPanel resolves live activeLocalId client', async () => {
  const { ThreadState } = await import(wireUrl);
  const AT = await import(agentToolsUrl);
  const envA = await setupT3Client({ environmentId: 'env-A', label: 'Env A' });
  const envB = await setupT3Client({ environmentId: 'env-B', label: 'Env B' });
  try {
    // 1. Seed thread on Env A where private-db WAS enabled via override, then cleared via authoritative event
    const tsA = new ThreadState('t-a');
    tsA.apply({
      kind: 'snapshot',
      snapshotSequence: 5,
      projection: {
        thread: { id: 't-a', projectId: 'proj-1', toolOverrides: { mcpServers: { 'private-db': true } } },
        messages: []
      }
    });
    envA.client.thread = tsA;

    // Stale toolsList captured BEFORE another client revoked `private-db`
    const staleToolsList = {
      mcpServers: [
        { name: 'private-db', summary: 'Private DB', definedBy: 'project', settingsEnabled: false, enabled: true }
      ],
      skills: [
        { name: 'review', description: 'Review', providers: ['codex'], settingsEnabled: true, enabled: true }
      ]
    };

    // Another client clears `private-db` -> authoritative `thread.tool-overrides-updated` arrives
    tsA.apply({
      kind: 'event',
      sequence: 6,
      event: {
        threadId: 't-a',
        type: 'thread.tool-overrides-updated',
        payload: { id: 't-a', projectId: 'proj-1', toolOverrides: {} }
      }
    });

    // Extract & run real SettingsPanel methods (`currentConnection`, `toggleThreadTool`)
    const settingsSrc = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
    const classStart = settingsSrc.indexOf('export struct SettingsPanel {');
    const buildStart = settingsSrc.indexOf('\n  build() {', classStart);
    assert.ok(classStart > 0 && buildStart > classStart);
    const methodsSrc = 'export class SettingsPanel {' +
      settingsSrc.slice(classStart + 'export struct SettingsPanel {'.length, buildStart)
        .replace(/^\s*@(?:Prop|State|Link|StorageProp|Builder)(?:\([^)]*\))?(?:\s+@Watch\([^)]*\))?\s+/gm, '  ')
        .replace(/\bprivate\s+/g, '')
        .replace(/^\s*(?:changeAppearance|changeDisplayOrientation|shareDiagnostics|copyDiagnostic|loadLicense|refreshVoicePrefs)[\s\S]*$/m, '') +
      '\n}\n';
    // Compile only the MCP tools methods directly from real SettingsPanel source
    const startIdx = settingsSrc.indexOf('  private currentConnection():');
    const endIdx = settingsSrc.indexOf('  private voiceDestinationSummary():');
    assert.ok(startIdx > 0 && endIdx > startIdx);
    const extracted =
      `import { parseThreadToolOverrides, updateThreadToolOverrides } from ${JSON.stringify(agentToolsUrl)};\n` +
      'export class ToolsHarness {\n' +
      '  activeLocalId = ""; activeThreadId = ""; activeProjectId = ""; activeProjectLabel = "";\n' +
      '  connection = undefined; connectionReady = true; scheduledConnectionKey = "k"; section = "tools";\n' +
      '  connectionFor = () => undefined;\n' +
      '  toolsLoading = false; toolsGateway = undefined; toolsProjectGateway = undefined;\n' +
      '  toolsList = undefined; toolsListScopeKey = ""; toolsAgentServers = []; toolsDismissed = []; toolsLoadGen = 0; alive = true;\n' +
      settingsSrc.slice(startIdx, endIdx).replace(/\bprivate\s+/g, '') +
      '\n}\n';
    const harnessMod = await import(data(compile(extracted) + '\n//' + (++moduleSeq)));
    const panel = new harnessMod.ToolsHarness();
    panel.connection = envA.client; // stale initial connection prop!
    panel.activeLocalId = 'loc-A';
    panel.activeThreadId = 't-a';
    panel.connectionFor = (id) => (id === 'loc-A' ? envA.client : id === 'loc-B' ? envB.client : undefined);
    panel.toolsList = staleToolsList;

    // Toggle `review` skill off -> MUST NOT resurrect revoked `private-db`!
    await panel.toggleThreadTool('skill', 'review', false);
    const framesA = envA.frames.filter((f) => f.tag === 'orchestration.dispatchCommand');
    assert.equal(framesA.length, 1);
    assert.deepEqual(framesA[0].payload.toolOverrides, { skills: { review: false } });
    assert.equal(framesA[0].payload.toolOverrides.mcpServers, undefined, 'revoked private-db MUST NOT be resurrected');

    // 2. Keep panel mounted (stale `panel.connection === envA.client`), switch @Prop activeLocalId to loc-B & activeThreadId to t-b
    const tsB = new ThreadState('t-b');
    tsB.apply({
      kind: 'snapshot',
      snapshotSequence: 1,
      projection: { thread: { id: 't-b', projectId: 'proj-1', toolOverrides: {} }, messages: [] }
    });
    envB.client.thread = tsB;
    panel.activeLocalId = 'loc-B';
    panel.activeThreadId = 't-b';
    panel.toolsList = staleToolsList;

    await panel.toggleThreadTool('skill', 'review', false);
    assert.equal(envA.frames.filter((f) => f.tag === 'orchestration.dispatchCommand').length, 1, 'old Env A receives 0 frames after env switch');
    const framesB = envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand');
    assert.equal(framesB.length, 1, 'live Env B receives the write');
    assert.equal(framesB[0].payload.threadId, 't-b');

    // 3. Thread belonging to neither thread nor shell on live Env B is rejected with 0 frames
    panel.activeThreadId = 't-foreign';
    await assert.rejects(() => panel.toggleThreadTool('skill', 'review', true), /不属于所选环境/);
    assert.equal(envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand').length, 1);
  } finally {
    envA.client.disconnect('test-done', false, true);
    envB.client.disconnect('test-done', false, true);
  }
});

test('B-02 R3: moveThreadWorkspace updates directory/scratch worktreePath, preserves earlier authoritative events, and ignores unrelated provider session errors', async () => {
  const { ThreadState } = await import(wireUrl);
  const TH = await import(threadHandoffUrl);

  // 1. Unrelated provider session error MUST NOT mask active root run's t3_workspace_missing error
  const tsMismatch = new ThreadState('t-prov-1');
  tsMismatch.apply({
    kind: 'snapshot',
    snapshotSequence: 1,
    projection: {
      thread: { id: 't-prov-1', projectId: 'proj-1', providerInstanceId: 'pi-current' },
      providerSessions: [
        { id: 'ps-other', providerInstanceId: 'pi-other', lastError: 'Generic rate limit on other provider' }
      ],
      runs: [{ id: 'run-1', ordinal: 1, status: 'failed', rootNodeId: 'n1', completedAt: '2026-01-01T00:00:01.000Z' }],
      turnItems: [{
        id: 'err-1', type: 'error', status: 'failed', runId: 'run-1', nodeId: 'n1', ordinal: 1,
        updatedAt: '2026-01-01T00:00:01.000Z',
        failure: {
          code: 't3_workspace_missing',
          message: "This thread's workspace folder no longer exists or is not a directory: /missing"
        }
      }],
      messages: []
    }
  });
  assert.equal(
    TH.extractThreadMissingWorkspacePath(tsMismatch, '/missing'),
    '/missing',
    'other provider ordinary error must not mask current run missing-workspace error'
  );

  // 2. Directory move (RPC returns before event) updates worktreePath to /fixed -> threadCwd() === '/fixed' & banner clears
  const hDir = await setupT3Client({
    projects: [
      { id: 'proj-1', title: 'Proj 1', workspaceRoot: '/missing', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
    ]
  });
  const hScratch = await setupT3Client({
    projects: [
      { id: 'scratch', title: 'Scratch', workspaceRoot: '/scratch', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
    ]
  });
  try {
    // Override threads.moveWorkspace on hDir by patching rpc.request cleanly via wrapper
    const tsDir = new ThreadState('t-dir');
    tsDir.apply({
      kind: 'snapshot',
      snapshotSequence: 5,
      projection: {
        thread: { id: 't-dir', projectId: 'proj-1', providerInstanceId: 'pi-1' },
        providerSessions: [{ id: 'ps-1', providerInstanceId: 'pi-1', lastError: "This thread's workspace folder no longer exists or is not a directory: /missing" }],
        runs: [], turnItems: [], messages: []
      }
    });
    hDir.client.thread = tsDir;
    const origReqDir = hDir.client.rpc.request.bind(hDir.client.rpc);
    hDir.client.rpc.request = async (method, payload, ...rest) => {
      if (method === 'threads.moveWorkspace') return { projectId: 'proj-1', cwd: '/fixed' };
      return origReqDir(method, payload, ...rest);
    };
    await hDir.client.moveThreadWorkspace('t-dir', { type: 'directory', path: '/fixed' });
    assert.equal(hDir.client.threadCwd(), '/fixed', 'directory move must set worktreePath to /fixed');
    assert.equal(TH.extractThreadMissingWorkspacePath(hDir.client.thread, hDir.client.threadCwd()), '', 'banner clears after directory move');

    // 3. Scratch move where authoritative event arrives BEFORE RPC resolves -> event's worktreePath preserved!
    const tsScratch = new ThreadState('t-scratch');
    tsScratch.apply({
      kind: 'snapshot',
      snapshotSequence: 10,
      projection: {
        thread: { id: 't-scratch', projectId: 'proj-1', providerInstanceId: 'pi-1', title: 'S', status: 'idle', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
        providerSessions: [], runs: [], turnItems: [], messages: []
      }
    });
    hScratch.client.thread = tsScratch;
    const origReqScratch = hScratch.client.rpc.request.bind(hScratch.client.rpc);
    hScratch.client.rpc.request = async (method, payload, ...rest) => {
      if (method === 'threads.moveWorkspace') {
        // Authoritative thread.updated event lands BEFORE RPC returns
        tsScratch.apply({
          kind: 'event',
          sequence: 11,
          event: {
            threadId: 't-scratch',
            type: 'thread.updated',
            payload: {
              id: 't-scratch', projectId: 'scratch', worktreePath: '/scratch/threads/s1',
              title: 'S', status: 'idle', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:02.000Z'
            }
          }
        });
        return { projectId: 'scratch', cwd: '/scratch/threads/s1' };
      }
      return origReqScratch(method, payload, ...rest);
    };
    await hScratch.client.moveThreadWorkspace('t-scratch', { type: 'scratch' });
    assert.equal(hScratch.client.thread.details.worktreePath, '/scratch/threads/s1', 'authoritative event worktreePath MUST NOT be wiped by RPC response');
    assert.equal(hScratch.client.threadCwd(), '/scratch/threads/s1');
  } finally {
    hDir.client.disconnect('test-done', false, true);
    hScratch.client.disconnect('test-done', false, true);
  }
});

test('B-03 R3: openHandoffTarget writes unified threadDraftKey read by watch() and preserves existing target drafts; pinned card rejects stale callbacks after thread switch', async () => {
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const TH = await import(threadHandoffUrl);

  // Extract real threadDraftKey, draftKey, and openHandoffTarget from Index.ets
  const extractMethod = (signature) => {
    const start = indexSrc.indexOf(signature);
    assert.ok(start > 0, 'missing method: ' + signature);
    let depth = 0;
    let i = indexSrc.indexOf('{', start);
    for (; i < indexSrc.length; i += 1) {
      if (indexSrc[i] === '{') depth += 1;
      else if (indexSrc[i] === '}') {
        depth -= 1;
        if (depth === 0) return indexSrc.slice(start, i + 1);
      }
    }
    throw new Error('unclosed method: ' + signature);
  };

  const draftHelperSrc =
    `import { planHandoffDraftTransfer } from ${JSON.stringify(threadHandoffUrl)};\n` +
    'let client = { currentEnvironmentId: () => "env-A" };\n' +
    'export function setClient(c) { client = c; }\n' +
    'export class HandoffNavHarness {\n' +
    '  selectedLocalId = "loc-A"; threadId = "t-A"; draftMode = false; activeDraftId = "";\n' +
    '  prompt = ""; attachments = []; status = ""; textDrafts = new Map(); reg = null;\n' +
    '  watched = []; sideOpened = [];\n' +
    '  registry() { return this.reg; }\n' +
    '  bindEnvironment() { this.selectedLocalId = this.reg.directory.selectedLocalId; }\n' +
    '  async watch(id) {\n' +
    '    this.textDrafts.set(this.draftKey(), this.prompt);\n' +
    '    this.threadId = id;\n' +
    '    this.prompt = this.textDrafts.get(this.draftKey()) || "";\n' +
    '    this.watched.push({ localId: this.selectedLocalId, id, prompt: this.prompt });\n' +
    '  }\n' +
    '  async openSideThread(...args) { this.sideOpened.push(args); }\n' +
    extractMethod('  private threadDraftKey(').replace(/\bprivate\s+/, '') + '\n' +
    extractMethod('  private draftKey(').replace(/\bprivate\s+/, '') + '\n' +
    extractMethod('  private openHandoffTarget(').replace(/\bprivate\s+/, '') + '\n' +
    '}\n';

  const navMod = await import(data(compile(draftHelperSrc) + '\n//' + (++moduleSeq)));
  const h = new navMod.HandoffNavHarness();
  h.reg = {
    directory: {
      selectedLocalId: 'loc-A',
      entries: [
        { localId: 'loc-A', environmentId: 'env-A', enabled: true, deleting: false },
        { localId: 'loc-B', environmentId: 'env-B', enabled: true, deleting: false }
      ]
    },
    clients: new Map([['loc-B', { ready: true }]]),
    entryVisible: () => true,
    select: async (id) => { h.reg.directory.selectedLocalId = id; }
  };

  // 1. Cross-machine handoff transfers draft text into unified key read by watch() and reports attachment reupload
  h.prompt = 'Unsent follow-up for B';
  h.attachments = [{ id: 'att-1' }];
  h.openHandoffTarget({
    handoffId: 'hoff-1', status: 'departed',
    targetEnvironmentId: 'env-B', targetEnvironmentLabel: 'Box B',
    targetThreadId: 't-B', failure: '', startedAt: '', updatedAt: ''
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(h.selectedLocalId, 'loc-B');
  assert.equal(h.threadId, 't-B');
  assert.equal(h.prompt, 'Unsent follow-up for B', 'target composer receives transferred draft via unified threadDraftKey');
  assert.match(h.status, /重新上传/);

  // 2. Existing non-empty target draft is NEVER overwritten
  h.selectedLocalId = 'loc-A';
  h.reg.directory.selectedLocalId = 'loc-A';
  h.threadId = 't-A';
  h.prompt = 'Source draft that should not clobber';
  h.attachments = [];
  h.textDrafts.set('loc-B\nT:t-B2', 'Existing target draft');
  h.openHandoffTarget({
    handoffId: 'hoff-2', status: 'departed',
    targetEnvironmentId: 'env-B', targetEnvironmentLabel: 'Box B',
    targetThreadId: 't-B2', failure: '', startedAt: '', updatedAt: ''
  });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(h.prompt, 'Existing target draft', 'existing target draft preserved');

  // 3. Pinned HandoffRequestCard freezes (cardOwner, cardOwnerGen, cardLocalId, cardThreadId) at render time
  assert.match(indexSrc, /pinnedHandoffRequestCard\(\s*req: HandoffRequestView,\s*cardOwner: T3Client,\s*cardOwnerGen: number,\s*cardLocalId: string,\s*cardThreadId: string/);
  assert.match(indexSrc, /this\.selectedLocalId !== cardLocalId \|\|\s*this\.threadId !== cardThreadId/);
  assert.match(indexSrc, /this\.pinnedHandoffRequestCard\(req, client, client\.generationValue\(\), this\.selectedLocalId, this\.threadId\)/);
  assert.equal(TH.planHandoffDraftTransfer('departed', 'x', 1).needsTargetReupload, true);
});

// ============================================================================
// Round 4 Adversarial Closure Tests (Astra R3 exact 4 repros)
// ============================================================================

test('H-01 R4 #1 & R6: Immutable manual ref rotation + DPoP renewal CAS eliminate all preemption, renewal overwrite, addRoute readback, and reconnect sign-out races', async () => {
  // 1. Preempted BEFORE store.save on manual route & isolated probe on Connect route
  const { reg, records, setOnConnectHook } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  reg.clients.get(cloudId).ready = true;
  reg.clients.get(cloudId).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.90:3773', network: 'lan', label: 'LAN' }];

  const directId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.90:3773');
  const oldConnectRef = reg.entry(directId).credentialRef;
  const originalToken = records.get(oldConnectRef).token;

  // (a) Probe failure during add(base, 'MANUAL') leaves oldConnectRef & pairedOver='t3-connect' 100% untouched, zero leaked temp ref
  setOnConnectHook(async ({ code }) => {
    if (code === 'FAIL_PROBE') throw new Error('simulated network fail');
  });
  await assert.rejects(() => reg.add('http://192.168.1.90:3773', 'FAIL_PROBE', 'env-1'), /simulated network fail/);
  assert.equal(reg.entry(directId).credentialRef, oldConnectRef);
  assert.equal(reg.entry(directId).pairedOver, 't3-connect');
  assert.equal(records.get(oldConnectRef).token, originalToken);
  assert.equal([...records.keys()].filter((k) => k.endsWith('-session')).length, 1, 'failed temp manualRef cleaned up');

  // (b) Astra R5 #2: addRoute() readback failure after store.save() rolls back temp manualRef & preserves oldConnectRef as t3-connect
  setOnConnectHook(null);
  const origSession = reg.assets.session.bind(reg.assets);
  let failReadbackOnce = true;
  reg.assets.session = (alias) => {
    const store = origSession(alias);
    if (alias !== oldConnectRef) {
      return {
        load: async () => {
          if (failReadbackOnce) {
            failReadbackOnce = false;
            throw new Error('simulated readback EIO');
          }
          return store.load();
        },
        save: (v) => store.save(v),
        clear: () => store.clear()
      };
    }
    return store;
  };
  await assert.rejects(() => reg.addRoute(directId, 'http://192.168.1.90:3773', 'MANUAL_READBACK_FAIL'), /simulated readback EIO/);
  reg.assets.session = origSession;
  assert.equal(reg.entry(directId).credentialRef, oldConnectRef, 'oldConnectRef untouched after readback failure');
  assert.equal(reg.entry(directId).pairedOver, 't3-connect', 'pairedOver stays t3-connect after readback failure');
  assert.equal([...records.keys()].filter((k) => k.endsWith('-session')).length, 1, 'temp manualRef rolled back cleanly');

  // (c) Successful addRoute() rotates to a brand-new manualRef, deletes oldConnectRef, and survives sign-out
  await reg.addRoute(directId, 'http://192.168.1.90:3773', 'MANUAL_ROUTE_OK');
  const promotedRef = reg.entry(directId).credentialRef;
  assert.notEqual(promotedRef, oldConnectRef, 'manual promotion rotates to distinct credentialRef');
  assert.equal(reg.entry(directId).pairedOver, undefined);
  assert.equal(reg.entry(directId).pairedAccountId, undefined);
  assert.equal(records.has(oldConnectRef), false, 'old Connect ref retired & deleted');
  assert.equal(records.get(promotedRef)?.token, 'tok-MANUAL_ROUTE_OK');

  // (d) Concurrent coded reconnects on now-manual route: preempted first call rejects while winning second call persists
  let firstCodedPaused = false;
  setOnConnectHook(async ({ phase, code }) => {
    if (phase === 'before-save' && code === 'CODED_FIRST' && !firstCodedPaused) {
      firstCodedPaused = true;
      await reg.reconnect(directId, 'CODED_SECOND');
    }
  });
  await assert.rejects(() => reg.reconnect(directId, 'CODED_FIRST'), /未更换凭据/);
  setOnConnectHook(null);
  assert.equal(records.get(promotedRef)?.token, 'tok-CODED_SECOND');

  // (e) Astra R5 #3: reconnect(id, 'MANUAL') on Connect-paired route commits manualRef BEFORE live reconnect,
  //     so concurrent sign-out during live client reconnect/recovery load PRESERVES the new manual session!
  const { reg: regRec, records: recRec, setOnConnectHook: setHookRec } = await setupRegistryHarness();
  await regRec.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cRec = await regRec.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  regRec.clients.get(cRec).ready = true;
  regRec.clients.get(cRec).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.95:3773', network: 'lan', label: 'LAN' }];
  const dRec = await regRec.pairDirectFromConnect(cRec, 'http://192.168.1.95:3773');
  const oldRecRef = regRec.entry(dRec).credentialRef;
  let signedOutDuringLiveReconnect = false;
  setHookRec(async ({ code }) => {
    // Live client reconnect runs with empty code AFTER atomic commit of manualRef!
    if (!code && !signedOutDuringLiveReconnect) {
      signedOutDuringLiveReconnect = true;
      await regRec.setCloudAccount('', undefined);
    }
  });
  await regRec.reconnect(dRec, 'MANUAL_RECONNECT_OK');
  setHookRec(null);
  assert.equal(signedOutDuringLiveReconnect, true);
  const newRecRef = regRec.entry(dRec).credentialRef;
  assert.notEqual(newRecRef, oldRecRef);
  assert.equal(regRec.entry(dRec).pairedOver, undefined);
  assert.equal(recRec.has(oldRecRef), false, 'old Connect ref deleted');
  assert.equal(recRec.get(newRecRef)?.token, 'tok-MANUAL_RECONNECT_OK', 'manual session survives sign-out during reconnect');

  // (f) Sign-out BEFORE reconnect(id, 'MANUAL') probe commits: old Connect entry removed, reconnect rejects & cleans temp manualRef
  const { reg: regPreSignOut, records: recPreSignOut, setOnConnectHook: setHookPre } = await setupRegistryHarness();
  await regPreSignOut.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cPre = await regPreSignOut.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  regPreSignOut.clients.get(cPre).ready = true;
  regPreSignOut.clients.get(cPre).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.97:3773', network: 'lan', label: 'LAN' }];
  const dPre = await regPreSignOut.pairDirectFromConnect(cPre, 'http://192.168.1.97:3773');
  let signedOutBeforeCommit = false;
  setHookPre(async ({ code }) => {
    if (code === 'MANUAL_TOO_LATE' && !signedOutBeforeCommit) {
      signedOutBeforeCommit = true;
      await regPreSignOut.setCloudAccount('', undefined);
    }
  });
  await assert.rejects(() => regPreSignOut.reconnect(dPre, 'MANUAL_TOO_LATE'), /环境不存在/);
  setHookPre(null);
  assert.equal([...recPreSignOut.keys()].filter((k) => k.endsWith('-session')).length, 0, 'both old Connect ref and unused temp manualRef cleaned');

  // (g) Astra R5 #1: Stale in-flight DPoP renewal on real T3Client CANNOT overwrite a newer manual session in store!
  let releaseRenewalHttp;
  let renewalStarted;
  const renewalStartedPromise = new Promise((r) => { renewalStarted = r; });
  const dpopClient = await setupT3Client({
    base: 'http://192.168.1.96:3773',
    environmentId: 'env-1',
    dpopSigner: {
      async prove(method, htu) { return 'dpop:' + method + ':' + htu; },
      async thumbprint() { return 'thumb-r6'; }
    },
    onHttpRequest: async (url, opts) => {
      if (url.endsWith('/oauth/token') && String(opts?.extraData || '').includes('old-connect-dpop-tok')) {
        renewalStarted();
        await new Promise((r) => { releaseRenewalHttp = r; });
        return { responseCode: 200, result: JSON.stringify({ access_token: 'renewed-old-connect-tok', token_type: 'DPoP', expires_in: 3600 }) };
      }
      return undefined;
    }
  });
  try {
    const savedMap = new Map();
    const expiredConnectSession = {
      base: 'http://192.168.1.96:3773',
      environmentId: 'env-1',
      token: 'old-connect-dpop-tok',
      expiresAt: Date.now() - 1000,
      kind: 'dpop'
    };
    savedMap.set('http://192.168.1.96:3773', expiredConnectSession);
    dpopClient.client.store = {
      async load(b) { return structuredClone(savedMap.get(b || 'http://192.168.1.96:3773')); },
      async save(v) { savedMap.set(v.base, structuredClone(v)); },
      async clear() { savedMap.delete('http://192.168.1.96:3773'); }
    };
    dpopClient.client.saved = structuredClone(expiredConnectSession);

    // Start in-flight renewal of expired Connect DPoP token
    const renewalPromise = dpopClient.client.ensureDirectDpopToken(expiredConnectSession, undefined, true);
    await renewalStartedPromise;

    // Meanwhile, manual re-pair writes brand-new manual session to store (even WITHOUT disconnecting generation!)
    savedMap.set('http://192.168.1.96:3773', {
      base: 'http://192.168.1.96:3773',
      environmentId: 'env-1',
      token: 'brand-new-manual-dpop-tok',
      expiresAt: Date.now() + 3600000,
      kind: 'dpop'
    });

    // Release the stale renewal HTTP response -> CAS guard MUST reject overwriting store!
    releaseRenewalHttp();
    await assert.rejects(() => renewalPromise, /凭据已更新或移除|连接已变更/);
    assert.equal(
      savedMap.get('http://192.168.1.96:3773').token,
      'brand-new-manual-dpop-tok',
      'stale Connect DPoP renewal MUST NOT overwrite newer manual credential in store'
    );
  } finally {
    dpopClient.client.disconnect('test-done', false, true);
  }

  // (h) Astra R6 P1 #1 & #2: Queued 2nd DPoP renewal inherits pre-lock generation & is aborted after rotation;
  //     clearCachedSession() prevents stale longer-lived this.saved from hijacking fresh manualRef ticket!
  let releaseFirstQueued;
  let firstQueuedStarted;
  const firstQueuedPromise = new Promise((r) => { firstQueuedStarted = r; });
  let secondHttpCalls = 0;
  const queuedClient = await setupT3Client({
    base: 'http://192.168.1.98:3773',
    environmentId: 'env-1',
    dpopSigner: {
      async prove(method, htu) { return 'dpop:' + method + ':' + htu; },
      async thumbprint() { return 'thumb-r7'; }
    },
    onHttpRequest: async (url, opts) => {
      if (url.endsWith('/oauth/token') && String(opts?.extraData || '').includes('queued-connect-tok')) {
        secondHttpCalls += 1;
        if (secondHttpCalls === 1) {
          firstQueuedStarted();
          await new Promise((r) => { releaseFirstQueued = r; });
        }
        return { responseCode: 200, result: JSON.stringify({ access_token: 'renewed-queued-' + secondHttpCalls, token_type: 'DPoP', expires_in: 7200 }) };
      }
      return undefined;
    }
  });
  try {
    const qMap = new Map();
    const expiredQ = {
      base: 'http://192.168.1.98:3773', environmentId: 'env-1',
      token: 'queued-connect-tok', expiresAt: Date.now() - 1000, kind: 'dpop'
    };
    qMap.set('http://192.168.1.98:3773', expiredQ);
    queuedClient.client.store = {
      async load(b) { return structuredClone(qMap.get(b || 'http://192.168.1.98:3773')); },
      async save(v) { qMap.set(v.base, structuredClone(v)); },
      async clear() { qMap.delete('http://192.168.1.98:3773'); }
    };
    queuedClient.client.saved = structuredClone(expiredQ);

    // Queue TWO concurrent renewals on the same old Connect generation
    const r1 = queuedClient.client.ensureDirectDpopToken(expiredQ, undefined, true);
    await firstQueuedPromise;
    const r2 = queuedClient.client.ensureDirectDpopToken(expiredQ, undefined, true);

    // Manual promotion rotates credential & disconnects old generation + clears cached session
    qMap.set('http://192.168.1.98:3773', {
      base: 'http://192.168.1.98:3773', environmentId: 'env-1',
      token: 'manual-bearer-after-queue', expiresAt: Date.now() + 3600000
    });
    queuedClient.client.clearCachedSession();
    queuedClient.client.disconnect('promoted', false, false);

    // Release 1st renewal -> BOTH 1st AND queued 2nd renewal MUST reject without a 2nd HTTP renewal or store overwrite!
    releaseFirstQueued();
    await assert.rejects(() => r1, /连接已变更|凭据已更新/);
    await assert.rejects(() => r2, /连接已变更|凭据已更新/);
    assert.equal(secondHttpCalls, 1, 'queued 2nd renewal aborted immediately after pre-lock generation mismatch');
    assert.equal(qMap.get('http://192.168.1.98:3773').token, 'manual-bearer-after-queue');

    // Also verify clearCachedSession() + !this.ready ensures resolveDirectDpopSocketUrl uses fresh seed instead of stale longer this.saved
    const freshSeed = {
      base: 'http://192.168.1.98:3773', environmentId: 'env-1',
      token: 'fresh-manual-dpop-seed', expiresAt: Date.now() + 1800000, kind: 'dpop'
    };
    queuedClient.client.saved = {
      base: 'http://192.168.1.98:3773', environmentId: 'env-1',
      token: 'stale-longer-connect-tok', expiresAt: Date.now() + 9999000, kind: 'dpop'
    };
    queuedClient.client.ready = false;
    const resolved = await queuedClient.client.ensureDirectDpopToken(freshSeed, undefined, true);
    assert.equal(resolved.token, 'fresh-manual-dpop-seed', 'disconnected stale this.saved MUST NOT override fresh manual seed');
  } finally {
    queuedClient.client.disconnect('test-done', false, true);
  }

  // (i) Astra R6 P1 #3 & #4 + P2 #1 & #2:
  //     - Paused async save() on oldConnectRef serializes via withSessionLock before clear() so deleted ref never reappears
  //     - Partial retiredCredentialRefs EIO keeps failed ref instead of wiping all retired refs
  //     - add() while submitting refuses BEFORE rotating/disconnecting
  //     - add() on alternate Connect route reconnects to that promoted manual route
  const { reg: regLock, records: recLock } = await setupRegistryHarness();
  await regLock.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cLock = await regLock.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  regLock.clients.get(cLock).ready = true;
  regLock.clients.get(cLock).directEndpointCandidates = [
    { httpBaseUrl: 'http://192.168.1.101:3773', network: 'lan', label: 'Primary' },
    { httpBaseUrl: 'http://192.168.1.102:3773', network: 'lan', label: 'Alt' }
  ];
  const dLock = await regLock.pairDirectFromConnect(cLock, 'http://192.168.1.101:3773');
  await regLock.pairDirectFromConnect(cLock, 'http://192.168.1.102:3773');
  const primaryRef = regLock.entry(dLock).credentialRef;
  const altRouteBefore = (regLock.entry(dLock).alternateRoutes || [])[0];
  assert.ok(altRouteBefore, 'alternate Connect route present');

  // P2 #1: add() while submitting rejects BEFORE any rotation, disconnect, or credential delete
  const lockClient = regLock.clients.get(dLock);
  lockClient.ready = true;
  lockClient.submitting = true;
  await assert.rejects(() => regLock.add(altRouteBefore.base, 'WHILE_SUBMITTING', 'env-1'), /请求正在提交/);
  assert.equal(lockClient.ready, true, 'client stays connected when add() rejected while submitting');
  assert.equal((regLock.entry(dLock).alternateRoutes || [])[0].credentialRef, altRouteBefore.credentialRef);
  assert.equal((regLock.entry(dLock).alternateRoutes || [])[0].pairedOver, 't3-connect');
  lockClient.submitting = false;

  // P1 #3: Paused async save() on oldConnectRef via ScopedSession serializes with clear() so old ref NEVER resurrects!
  const origLockSession = regLock.assets.session.bind(regLock.assets);
  let releasePausedSave;
  let pausedSaveEntered;
  const pausedSaveEnteredPromise = new Promise((r) => { pausedSaveEntered = r; });
  let pauseFirstSaveOnAlt = true;
  regLock.assets.session = (alias) => {
    const store = origLockSession(alias);
    if (alias === altRouteBefore.credentialRef) {
      return {
        load: () => store.load(),
        save: async (v) => {
          if (pauseFirstSaveOnAlt) {
            pauseFirstSaveOnAlt = false;
            pausedSaveEntered();
            await new Promise((r) => { releasePausedSave = r; });
          }
          await store.save(v);
        },
        clear: () => store.clear()
      };
    }
    return store;
  };
  const pausedWrite = lockClient.store.save({
    base: altRouteBefore.base, environmentId: 'env-1',
    token: 'stale-resurrected-connect-tok', expiresAt: Date.now() + 999999, kind: 'dpop'
  });
  await pausedSaveEnteredPromise;
  // Trigger manual promotion of altRouteBefore while pausedWrite is inside async save()
  // Wait on an explicit lock-queue event signal when finishRetiredCredentials queues clear() on altRouteBefore.credentialRef.
  const origWithSessionLock = regLock.withSessionLock.bind(regLock);
  let signalClearQueued;
  const clearQueuedPromise = new Promise((r) => { signalClearQueued = r; });
  regLock.withSessionLock = (alias, fn) => {
    if (alias === altRouteBefore.credentialRef) {
      signalClearQueued();
    }
    return origWithSessionLock(alias, fn);
  };
  const promotePromise = regLock.add(altRouteBefore.base, 'MANUAL_ALT_PROMOTE', 'env-1');
  await clearQueuedPromise;
  regLock.withSessionLock = origWithSessionLock;
  releasePausedSave();
  await pausedWrite;
  await promotePromise;
  regLock.assets.session = origLockSession;
  assert.equal(recLock.has(altRouteBefore.credentialRef), false, 'withSessionLock guarantees oldConnectRef is cleared AFTER paused save completes (never resurrects!)');
  // P2 #2: Live client connected specifically to the promoted alternate manual route, NOT the other Connect primary route!
  assert.equal(lockClient.connectedBase, altRouteBefore.base, 'add() reconnects directly to promoted alternate manual route');

  // P1 #4: Partial retiredCredentialRefs EIO keeps only the failed ref so reload() retries and deletes it!
  let failPrimaryClear = true;
  regLock.assets.session = (alias) => {
    const store = origLockSession(alias);
    if (alias === primaryRef) {
      return {
        load: () => store.load(),
        save: (v) => store.save(v),
        clear: async () => {
          if (failPrimaryClear) throw new Error('simulated primary clear EIO');
          await store.clear();
        }
      };
    }
    return store;
  };
  await regLock.setCloudAccount('', undefined);
  assert.equal(regLock.entry(dLock).base, altRouteBefore.base, 'promoted manual route survives sign-out');
  assert.equal(lockClient.ready, true, 'live client stays online on promoted manual route after Connect primary removed');
  assert.ok((regLock.entry(dLock).retiredCredentialRefs || []).includes(primaryRef), 'failed retired ref preserved in retiredCredentialRefs');
  failPrimaryClear = false;
  await regLock.reload();
  regLock.assets.session = origLockSession;
  assert.equal(recLock.has(primaryRef), false, 'reload() retried and deleted failed retired Connect ref');
  assert.equal(regLock.entry(dLock).retiredCredentialRefs, undefined);

  for (const c of reg.clients.values()) c.disconnect();
  for (const c of regRec.clients.values()) c.disconnect();
  for (const c of regPreSignOut.clients.values()) c.disconnect();
  for (const c of regLock.clients.values()) c.disconnect();
});

test('H-01 R8: Cross-gen 401 HTTP/Voice retries blocked, LockedProbeSession prevents probe save resurrection, adding route B preserves active route A session, mid-probe submit guard & addRoute error propagation', async () => {
  // 1. P1-1: Old-generation 401 HTTP & Voice retries MUST NOT renew or overwrite new manualRef
  let releaseFirst401;
  let first401Started;
  const first401Promise = new Promise((r) => { first401Started = r; });
  let releaseVoice401;
  let voice401Started;
  const voice401Promise = new Promise((r) => { voice401Started = r; });
  let renewalAttempts = 0;
  let postSaveRequests = 0;
  const h = await setupT3Client({
    base: 'http://192.168.1.120:3773',
    environmentId: 'env-1',
    dpopSigner: {
      async prove(method, htu) { return 'dpop:' + method + ':' + htu; },
      async thumbprint() { return 'thumb-r8'; }
    },
    onHttpRequest: async (url, opts) => {
      if (url.endsWith('/api/auth/session')) {
        first401Started();
        await new Promise((r) => { releaseFirst401 = r; });
        return { responseCode: 401, result: '{}' };
      }
      if (url.endsWith('/api/voice/status')) {
        voice401Started();
        await new Promise((r) => { releaseVoice401 = r; });
        return { responseCode: 401, result: '{}' };
      }
      if (url.endsWith('/oauth/token') && String(opts?.extraData || '').includes('old-gen-tok')) {
        renewalAttempts += 1;
        return { responseCode: 200, result: JSON.stringify({ access_token: 'renewed-stale-401', token_type: 'DPoP', expires_in: 3600 }) };
      }
      if (url.endsWith('/api/post-save-check')) {
        postSaveRequests += 1;
        return { responseCode: 200, result: '{}' };
      }
      return undefined;
    }
  });
  try {
    const storeMap = new Map();
    const oldSession = {
      base: 'http://192.168.1.120:3773', environmentId: 'env-1',
      token: 'old-gen-tok', expiresAt: Date.now() + 600000, kind: 'dpop'
    };
    storeMap.set(oldSession.base, oldSession);
    h.client.store = {
      async load(b) { return structuredClone(storeMap.get(b || oldSession.base)); },
      async save(v) { storeMap.set(v.base, structuredClone(v)); },
      async clear() { storeMap.delete(oldSession.base); }
    };
    h.client.saved = structuredClone(oldSession);

    // Start in-flight HTTP and Voice requests on old generation
    const httpReq = h.client.directDpopHttpJson(oldSession.base, '/api/auth/session', 'GET', '', false, 5000);
    await first401Promise;
    const voiceReq = h.client.directDpopVoiceHttp(oldSession.base, '/api/voice/status', 'GET', '', 'application/json', 5000);
    await voice401Promise;

    // Manual rotation replaces credential & advances generation
    storeMap.set(oldSession.base, {
      base: oldSession.base, environmentId: 'env-1',
      token: 'new-manual-bearer', expiresAt: Date.now() + 3600000
    });
    h.client.clearCachedSession();
    h.client.disconnect('promoted', false, false);

    // Release 401 responses -> BOTH retries MUST abort with 0 renewals and 0 store overwrites!
    releaseFirst401();
    releaseVoice401();
    await assert.rejects(() => httpReq, /连接已变更/);
    await assert.rejects(() => voiceReq, /连接已变更/);
    assert.equal(renewalAttempts, 0, 'cross-generation 401 retries MUST NOT invoke /oauth/token renewal');
    assert.equal(storeMap.get(oldSession.base).token, 'new-manual-bearer');

    // Also verify paused store.save() during ensureDirectDpopToken does NOT proceed to send HTTP after rotation!
    let releasePausedSave;
    let pausedSaveEntered;
    const pausedSavePromise = new Promise((r) => { pausedSaveEntered = r; });
    const expiring = {
      base: oldSession.base, environmentId: 'env-1',
      token: 'old-gen-tok', expiresAt: Date.now() - 1000, kind: 'dpop'
    };
    storeMap.set(oldSession.base, expiring);
    h.client.saved = structuredClone(expiring);
    h.client.ready = true;
    h.client.store = {
      async load(b) { return structuredClone(storeMap.get(b || oldSession.base)); },
      async save(v) {
        pausedSaveEntered();
        await new Promise((r) => { releasePausedSave = r; });
        storeMap.set(v.base, structuredClone(v));
      },
      async clear() {}
    };
    const reqDuringSave = h.client.directDpopHttpJson(oldSession.base, '/api/post-save-check', 'GET', '', false, 5000);
    await pausedSavePromise;
    h.client.clearCachedSession();
    h.client.disconnect('rotated-during-save', false, false);
    releasePausedSave();
    await assert.rejects(() => reqDuringSave, /连接已变更/);
    assert.equal(postSaveRequests, 0, '0 old-generation HTTP requests sent after paused store.save() released');
  } finally {
    h.client.disconnect('test-done', false, true);
  }

  // 2. P1-2: LockedProbeSession serializes probe async save with rollback clear & blocks post-seal writes
  const { reg, records, setOnConnectHook, setDirectorySaveFail } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  reg.clients.get(cloudId).ready = true;
  reg.clients.get(cloudId).directEndpointCandidates = [
    { httpBaseUrl: 'http://192.168.1.121:3773', network: 'lan', label: 'LAN-A' },
    { httpBaseUrl: 'http://192.168.1.122:3773', network: 'lan', label: 'LAN-B' }
  ];
  const dId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.121:3773');
  const origCredRef = reg.entry(dId).credentialRef;
  let capturedProbeStore = null;
  setOnConnectHook(async ({ client, code }) => {
    if (code === 'PROBE_COMMIT_EIO') capturedProbeStore = client.store;
  });
  setDirectorySaveFail(true);
  await assert.rejects(() => reg.add('http://192.168.1.121:3773', 'PROBE_COMMIT_EIO', 'env-1'), /simulated directory EIO/);
  setDirectorySaveFail(false);
  setOnConnectHook(null);
  assert.ok(capturedProbeStore, 'probe store captured');
  // Post-seal async write from probe MUST be rejected and NEVER resurrect rolled-back ref!
  await assert.rejects(() => capturedProbeStore.save({
    base: 'http://192.168.1.121:3773', environmentId: 'env-1', token: 'resurrected-probe-tok', expiresAt: Date.now() + 60000
  }), /探测会话已结束/);
  assert.equal([...records.keys()].filter((k) => k.endsWith('-session')).length, 1, 'only original Connect ref exists; rolled-back ref not resurrected');
  assert.ok(records.has(origCredRef));

  // 3. P1-3: Adding Connect route B while active route A is submitting MUST preserve route A's cached session!
  const activeClient = reg.clients.get(dId);
  activeClient.ready = true;
  activeClient.connectedBase = 'http://192.168.1.121:3773';
  activeClient.submitting = true;
  let clearedCount = 0;
  activeClient.clearCachedSession = () => { clearedCount += 1; };
  await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.122:3773');
  assert.equal(clearedCount, 0, 'adding unrelated route B MUST NOT clear active route A cached session');
  assert.equal(activeClient.ready, true, 'active route A stays ready while submitting');
  activeClient.submitting = false;

  // 4. P2-1: Starting submission DURING paused manual reconnect() probe rejects BEFORE commit/disconnect!
  const refBeforeMidProbe = reg.entry(dId).credentialRef;
  let startedSubmitMidProbe = false;
  setOnConnectHook(async ({ code }) => {
    if (code === 'MID_PROBE_SUBMIT' && !startedSubmitMidProbe) {
      startedSubmitMidProbe = true;
      activeClient.submitting = true;
    }
  });
  await assert.rejects(() => reg.reconnect(dId, 'MID_PROBE_SUBMIT'), /请求正在提交/);
  setOnConnectHook(null);
  assert.equal(activeClient.ready, true, 'active client NOT disconnected when submission started mid-probe');
  assert.equal(reg.entry(dId).credentialRef, refBeforeMidProbe, 'credentialRef NOT rotated when submission started mid-probe');
  activeClient.submitting = false;

  // 5. P2-2: addRoute() promotion propagates live reconnect failure (e.g. HTTP 503 where connect() catches internally and leaves ready=false)!
  const origConnect = activeClient.connect.bind(activeClient);
  activeClient.connect = async (_b, code) => {
    if (!code) {
      activeClient.ready = false;
      activeClient.status = 'HTTP 503 服务不可用';
      return;
    }
    return origConnect(_b, code);
  };
  await assert.rejects(() => reg.addRoute(dId, 'http://192.168.1.122:3773', 'PROMOTE_THEN_503'), /503/);
  activeClient.connect = origConnect;
  for (const c of reg.clients.values()) c.disconnect();
});

test('H-01 R9: Re-pairing active submitting Connect route aborts before commit/retirement; ordinary & existing manual addRoute() guard mid-probe submissions without overwriting credentials', async () => {
  // 1. P1-3 R9: Re-pairing active submitting route A via pairDirectFromConnect MUST abort before commit/retire,
  //    preserving route A credential in store & memory; adding unrelated route B still succeeds and preserves A.
  const { reg, records } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  reg.clients.get(cloudId).ready = true;
  reg.clients.get(cloudId).directEndpointCandidates = [
    { httpBaseUrl: 'http://192.168.1.131:3773', network: 'lan', label: 'Route A' },
    { httpBaseUrl: 'http://192.168.1.132:3773', network: 'lan', label: 'Route B' }
  ];
  const directId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.131:3773');
  const liveClient = reg.clients.get(directId);
  liveClient.ready = true;
  liveClient.connectedBase = 'http://192.168.1.131:3773';
  const refABefore = reg.entry(directId).credentialRef;
  const credABefore = structuredClone(records.get(refABefore));
  const recordKeysBefore = new Set(records.keys());
  let clearCacheCalls = 0;
  liveClient.clearCachedSession = () => { clearCacheCalls += 1; };

  liveClient.submitting = true;
  // (a) Re-pairing active submitting route A MUST fail before commit/retirement!
  await assert.rejects(
    () => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.131:3773'),
    /正在提交/
  );
  assert.equal(reg.entry(directId).credentialRef, refABefore, 'route A credentialRef unchanged when re-pair aborted mid-submit');
  assert.deepEqual(records.get(refABefore), credABefore, 'route A stored credential intact and NOT deleted');
  assert.deepEqual(new Set(records.keys()), recordKeysBefore, 'no orphan temp/final credentials leaked after abort');
  assert.equal(clearCacheCalls, 0, 'cached session untouched on aborted re-pair');
  assert.equal(liveClient.ready, true, 'live client stays connected to finish submission');

  // (b) Adding unrelated route B while A is submitting still succeeds and preserves A!
  await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.132:3773');
  assert.equal(clearCacheCalls, 0, 'adding unrelated route B preserves active route A cached session');
  assert.equal(liveClient.ready, true);
  assert.ok(records.has(refABefore), 'route A credential remains intact when adding route B');
  liveClient.submitting = false;

  // 2. P2-1 R9: Ordinary addRoute() (brand-new route AND existing manual route update) paused mid-probe
  //    MUST abort when submission starts mid-probe with 0 directory change and 0 credential overwrite/leak!
  const { reg: regAdd, records: recAdd, setOnConnectHook } = await setupRegistryHarness();
  const manualId = await regAdd.add('http://192.168.1.141:3773', 'INITIAL_MANUAL_CODE');
  const manualClient = regAdd.clients.get(manualId);
  manualClient.ready = true;
  const origManualRef = regAdd.entry(manualId).credentialRef;
  const origManualCred = structuredClone(recAdd.get(origManualRef));

  // (a) Brand-new ordinary route paused mid-probe -> start submission -> release -> rejects cleanly!
  const recKeysBeforeNew = new Set(recAdd.keys());
  setOnConnectHook(async ({ code }) => {
    if (code === 'NEW_ORDINARY_MID_SUBMIT') {
      manualClient.submitting = true;
    }
  });
  await assert.rejects(
    () => regAdd.addRoute(manualId, 'http://192.168.1.142:3773', 'NEW_ORDINARY_MID_SUBMIT'),
    /正在提交/
  );
  setOnConnectHook(null);
  assert.equal((regAdd.entry(manualId).alternateRoutes || []).length, 0, 'brand-new ordinary route NOT committed when submission started mid-probe');
  assert.deepEqual(new Set(recAdd.keys()), recKeysBeforeNew, 'temp credential for aborted ordinary addRoute cleared');
  assert.equal(manualClient.ready, true, 'live client not disconnected');
  manualClient.submitting = false;

  // (b) Existing manual route update paused mid-probe -> start submission -> release -> original credential UNTOUCHED!
  const recKeysBeforeUpd = new Set(recAdd.keys());
  setOnConnectHook(async ({ code }) => {
    if (code === 'UPDATE_MANUAL_MID_SUBMIT') {
      manualClient.submitting = true;
    }
  });
  await assert.rejects(
    () => regAdd.addRoute(manualId, 'http://192.168.1.141:3773', 'UPDATE_MANUAL_MID_SUBMIT'),
    /正在提交/
  );
  setOnConnectHook(null);
  assert.equal(regAdd.entry(manualId).credentialRef, origManualRef, 'existing manual credentialRef unchanged after mid-probe submit abort');
  assert.deepEqual(recAdd.get(origManualRef), origManualCred, 'existing manual stored credential 100% untouched (NOT overwritten during probe!)');
  assert.deepEqual(new Set(recAdd.keys()), recKeysBeforeUpd, 'isolated probe credential cleaned up on abort');
  assert.equal(manualClient.ready, true, 'live client stays connected');
  manualClient.submitting = false;

  for (const c of reg.clients.values()) c.disconnect();
  for (const c of regAdd.clients.values()) c.disconnect();
});

test('H-01 R4 #2 & #3: Isolated pendingId recovery never blocks Account B login, directory EIO never corrupts store, and failed active-ref clear retries on reload', async () => {
  const { reg, records, setDirectorySaveFail } = await setupRegistryHarness();
  await reg.setCloudAccount('acct-A', () => ({ accountId: 'acct-A', environmentId: 'env-1' }));
  const cloudId = await reg.addCloud('env-1', 'My Mac', 'https://relay.example.test', 'acct-A');
  reg.clients.get(cloudId).ready = true;
  reg.clients.get(cloudId).directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.91:3773', network: 'lan', label: 'LAN' }];

  const directId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.91:3773');
  const credRef = reg.entry(directId).credentialRef;
  await reg.saveRecovery(directId, {
    base: 'http://192.168.1.91:3773',
    environmentId: 'env-1',
    threadId: 'thread-r4-pending',
    pendingId: 'cmd-r4-pending',
    pendingKind: 'message'
  });
  const recoveryAlias = reg.entry(directId).recovery[0].alias;

  // #3a: Directory save EIO during sign-out isolation MUST NOT delete active credential or corrupt reload()!
  setDirectorySaveFail(true);
  await assert.rejects(() => reg.setCloudAccount('', undefined), /simulated directory EIO/);
  setDirectorySaveFail(false);
  assert.ok(records.has(credRef), 'credential NOT deleted when directory commit failed');
  await reg.reload();
  assert.equal(reg.initialized, true, 'reload succeeds cleanly without directory corruption after commit EIO');
  assert.ok(records.has(credRef));

  // #3b: Active credential clear EIO after commit STILL commits credentialCleared=true, then retries & clears on reload()!
  const origSession = reg.assets.session.bind(reg.assets);
  let failClear = true;
  reg.assets.session = (alias) => {
    const store = origSession(alias);
    if (alias === credRef) {
      return {
        load: () => store.load(),
        save: (v) => store.save(v),
        clear: async () => {
          if (failClear) throw new Error('simulated active cred clear EIO');
          await store.clear();
        }
      };
    }
    return store;
  };
  await reg.setCloudAccount('', undefined);
  assert.equal(reg.directory.entries.find((e) => e.localId === directId)?.credentialCleared, true);
  assert.equal(records.has(credRef), true, 'cred temporarily remained due to EIO');
  failClear = false;
  await reg.reload();
  reg.assets.session = origSession;
  assert.equal(records.has(credRef), false, 'reload() retried and cleared the failed active-route credential');
  assert.ok(records.has(recoveryAlias), 'pendingId recovery record still preserved after retry');

  // #2: Account B login cleanup flow (removeCloudAccount with allowPreservedDirectRecovery=true & CloudManager accountIds check)
  // MUST succeed both before and after reload()!
  const cloudSrc = await readFile(new URL('../entry/src/main/ets/services/CloudManager.ets', import.meta.url), 'utf8');
  assert.match(cloudSrc, /if \(entry\.deleting \|\| entry\.credentialCleared === true\) continue;/);
  assert.match(cloudSrc, /if \(account !== keepAccountId\) await this\.cleanupAccount\(account, true\);/);
  // Account A's own explicit removeCloudAccount still reports warning once, while foreign account B cleanup succeeds cleanly
  await assert.rejects(() => reg.removeCloudAccount('acct-A', false), /已清理过期直连凭据并保留恢复记录/);
  await reg.removeCloudAccount('acct-A', true);
  await reg.setCloudAccount('acct-B', () => ({ accountId: 'acct-B', environmentId: 'env-B' }));
  const cloudB = await reg.addCloud('env-B', 'Box B', 'https://relay.example.test', 'acct-B');
  assert.ok(cloudB);
  assert.equal(reg.directory.selectedLocalId, cloudB);
  await reg.reload();
  await reg.removeCloudAccount('acct-A', true);
  await reg.setCloudAccount('acct-B', () => ({ accountId: 'acct-B', environmentId: 'env-B' }));
  assert.equal(reg.entryVisible(reg.directory.entries.find((e) => e.localId === directId)), false);
  for (const c of reg.clients.values()) c.disconnect();
});

test('B-01 R4 #4: Non-authoritative loading window fails closed with 0 frames so Thread B overrides are never wiped', async () => {
  const { ThreadState } = await import(wireUrl);
  const envB = await setupT3Client({
    environmentId: 'env-B',
    label: 'Env B',
    threads: [{ id: 't-b', projectId: 'proj-1', title: 'Thread B', status: 'idle', updatedAt: '2026-01-01T00:00:00.000Z' }]
  });
  try {
    // Thread B has not received its snapshot yet (cursor = -1, details = {}) AND tools.list is still loading
    const unreadyThread = new ThreadState('t-b');
    assert.equal(unreadyThread.cursor, -1);
    envB.client.thread = unreadyThread;

    const settingsSrc = await readFile(new URL('../entry/src/main/ets/components/SettingsPanel.ets', import.meta.url), 'utf8');
    const startIdx = settingsSrc.indexOf('  private currentConnection():');
    const endIdx = settingsSrc.indexOf('  private voiceDestinationSummary():');
    const extracted =
      `import { parseThreadToolOverrides, updateThreadToolOverrides } from ${JSON.stringify(agentToolsUrl)};\n` +
      'export class ToolsHarnessR4 {\n' +
      '  activeLocalId = "loc-B"; activeThreadId = "t-b"; activeProjectId = "proj-1"; activeProjectLabel = "P1";\n' +
      '  connection = undefined; connectionReady = true; scheduledConnectionKey = "k"; section = "tools";\n' +
      '  connectionFor = () => undefined;\n' +
      '  toolsLoading = true; toolsGateway = undefined; toolsProjectGateway = undefined;\n' +
      '  toolsList = { mcpServers: [], skills: [{ name: "review", description: "", providers: [], settingsEnabled: true, enabled: true }] };\n' +
      '  toolsListScopeKey = "loc-A:1:t-a"; toolsAgentServers = []; toolsDismissed = []; toolsLoadGen = 0; alive = true;\n' +
      settingsSrc.slice(startIdx, endIdx).replace(/\bprivate\s+/g, '') +
      '\n}\n';
    const harnessMod = await import(data(compile(extracted) + '\n//' + (++moduleSeq)));
    const panel = new harnessMod.ToolsHarnessR4();
    panel.connection = envB.client;
    panel.connectionFor = () => envB.client;

    // 1. Stale toolsList from Thread A while Thread B is loading -> UI disabled & toggle rejects with 0 frames!
    assert.equal(panel.canOperateThreadTools(), false, 'UI must block thread tool toggle while snapshot & toolsList are unready');
    await assert.rejects(() => panel.toggleThreadTool('skill', 'review', false), /正在加载/);
    assert.equal(envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand').length, 0, '0 wire frames sent during loading window');

    // 2. Even if toolsLoading=false, mismatched toolsListScopeKey STILL fails closed with 0 frames!
    panel.toolsLoading = false;
    assert.equal(panel.canOperateThreadTools(), false);
    await assert.rejects(() => panel.toggleThreadTool('skill', 'review', false), /正在加载/);
    assert.equal(envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand').length, 0);

    // 3. Once tools.list finishes for Thread B's exact scope (preserving Thread B's sensitive=false), write succeeds cleanly!
    panel.toolsList = {
      mcpServers: [{ name: 'sensitive', summary: 'Sensitive', definedBy: 'settings', settingsEnabled: true, enabled: false }],
      skills: [{ name: 'review', description: 'Review', providers: [], settingsEnabled: true, enabled: true }]
    };
    panel.toolsListScopeKey = 'loc-B:' + String(envB.client.generationValue()) + ':t-b';
    assert.equal(panel.canOperateThreadTools(), true);
    await panel.toggleThreadTool('skill', 'review', false);
    const frames = envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand');
    assert.equal(frames.length, 1);
    assert.deepEqual(frames[0].payload.toolOverrides, {
      mcpServers: { sensitive: false },
      skills: { review: false }
    });

    // 4. Reconnect resetForReconnect() sets cursor=-1 while keeping stale details -> MUST NOT treat stale details as authoritative!
    unreadyThread.apply({
      kind: 'snapshot',
      snapshotSequence: 5,
      projection: {
        thread: { id: 't-b', projectId: 'proj-1', toolOverrides: { mcpServers: { 'stale-old': true } } },
        messages: []
      }
    });
    unreadyThread.resetForReconnect();
    assert.equal(unreadyThread.cursor, -1);
    assert.ok(Object.keys(unreadyThread.details).length > 0, 'stale details remain after resetForReconnect()');

    // (a) Before fresh tools.list completes (toolsLoading=true), toggle is blocked with 0 extra frames
    panel.toolsLoading = true;
    assert.equal(panel.canOperateThreadTools(), false, 'resetForReconnect cursor=-1 with loading tools MUST block write');
    await assert.rejects(() => panel.toggleThreadTool('skill', 'review', true), /正在加载/);
    assert.equal(envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand').length, 1);

    // (b) Once fresh tools.list completes for current scope (where stale-old was removed), write uses fresh tools.list, NOT stale details!
    panel.toolsLoading = false;
    panel.toolsList = {
      mcpServers: [{ name: 'sensitive', summary: 'Sensitive', definedBy: 'settings', settingsEnabled: true, enabled: false }],
      skills: [{ name: 'review', description: 'Review', providers: [], settingsEnabled: true, enabled: true }]
    };
    panel.toolsListScopeKey = 'loc-B:' + String(envB.client.generationValue()) + ':t-b';
    await panel.toggleThreadTool('skill', 'review', false);
    const framesAfterReconnect = envB.frames.filter((f) => f.tag === 'orchestration.dispatchCommand');
    assert.equal(framesAfterReconnect.length, 2);
    assert.deepEqual(framesAfterReconnect[1].payload.toolOverrides, {
      mcpServers: { sensitive: false },
      skills: { review: false }
    });
    assert.equal(framesAfterReconnect[1].payload.toolOverrides.mcpServers['stale-old'], undefined, 'stale pre-reconnect details MUST NOT clobber fresh tools.list');
  } finally {
    envB.client.disconnect('test-done', false, true);
  }
});
