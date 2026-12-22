import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  compile, data,
  coreUrl, projectsUrl, composerUrl, r4Url, mentionsUrl, filesUrl, r5Url,
  floatingStatusUrl, markdownUrl, htmlRenderUrl, threadRepositoriesUrl,
  linkedThreadUrl, linkBatchUrl, serverClockUrl, agentFeedbackUrl,
  filePreviewUrl, mcpAppUrl, powerPolicyUrl, issuesUrl, voiceProtocolUrl,
  capabilitiesUrl, rpcPermissionsUrl, shellWireUrl, serverConfigWireUrl,
  hostPressureUrl, threadDeltaUrl, relayHostRequestsUrl, threadHandoffUrl,
  pastedSecretsUrl, agentToolsUrl, mcpGatewayUrl
} from './load-core.mjs';
import { cloudUrl } from './load-cloud.mjs';

const require = createRequire(import.meta.url);
const deveco = process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents';
const ts = require(deveco + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const hostsUrl = new URL('../entry/src/main/ets/protocol/Hosts.ts', import.meta.url).href;
const clientOriginal = await readFile(new URL('../entry/src/main/ets/services/T3Client.ets', import.meta.url), 'utf8');
const relayOriginal = await readFile(new URL('../entry/src/main/ets/services/CloudRelay.ets', import.meta.url), 'utf8');
const devicePreviewUrl = data(compile(await readFile(new URL('../entry/src/main/ets/protocol/DevicePreview.ts', import.meta.url), 'utf8')));
const markdownMediaCacheUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/services/MarkdownMediaCache.ets', import.meta.url), 'utf8'))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
));
const worktreeSettingsUrl = data(compile(
  (await readFile(new URL('../entry/src/main/ets/protocol/WorktreeSettings.ts', import.meta.url), 'utf8'))
    .replace("'./Wire'", JSON.stringify(wireUrl))
));

const RHR = await import(relayHostRequestsUrl);
let seq = 0;

async function setupT3Client(options = {}) {
  const frames = [];
  const httpCalls = [];
  const kit = {
    util: {
      generateRandomUUID: () => 'p3-' + String(++seq),
      TextDecoder: {
        create: (enc, opts) => {
          const dec = new TextDecoder(enc || 'utf-8', opts);
          return { decodeToString: (bytes, decodeOpts) => dec.decode(bytes, decodeOpts) };
        }
      }
    },
    http: {
      RequestMethod: { GET: 'GET', POST: 'POST', DELETE: 'DELETE' },
      HttpDataType: { STRING: 'string', ARRAY_BUFFER: 'arraybuffer' },
      createHttp: () => ({
        request: async (url, reqOpts) => {
          httpCalls.push({ url, method: reqOpts?.method, extraData: reqOpts?.extraData, header: reqOpts?.header });
          if (url.endsWith('/.well-known/t3/environment')) {
            return {
              responseCode: 200,
              result: JSON.stringify({
                environmentId: options.environmentId || 'env-p3',
                label: 'Phase 3 Host',
                serverVersion: '0.3.0',
                orchestrationProtocolVersion: 2,
                capabilities: options.descriptorCapabilities || {
                  sessionKeyPairing: true,
                  accessTokenRenewal: true
                }
              })
            };
          }
          if (url.endsWith('/oauth/token')) {
            const hasDpop = !!(reqOpts?.header && (reqOpts.header.DPoP || reqOpts.header.dpop));
            return {
              responseCode: 200,
              result: JSON.stringify({
                access_token: 'TOK_P3',
                token_type: hasDpop ? 'DPoP' : 'Bearer',
                expires_in: 3600
              })
            };
          }
          if (url.endsWith('/api/auth/session')) {
            return {
              responseCode: 200,
              result: JSON.stringify({
                authenticated: true,
                permissions: options.permissions || [
                  'orchestration:read',
                  'orchestration:operate',
                  'providers:manage',
                  'settings:write',
                  'access:write'
                ]
              })
            };
          }
          if (url.endsWith('/api/auth/websocket-ticket/rpc')) {
            return { responseCode: 200, result: JSON.stringify({ ticket: 'TICKET_P3' }) };
          }
          return { responseCode: 200, result: JSON.stringify({}) };
        },
        destroy: () => {}
      })
    },
    webSocket: {
      createWebSocket: () => {
        const listeners = {};
        const sock = {
          on: (type, cb) => { listeners[type] = cb; },
          close: async () => true,
          connect: async () => {
            queueMicrotask(() => listeners.open?.({ code: 0 }, {}));
            return true;
          },
          emit: (value) => listeners.message?.({ code: 0 }, JSON.stringify(value)),
          send: async (raw) => {
            const frame = JSON.parse(raw);
            frames.push(frame);
            if (frame._tag !== 'Request') return true;
            queueMicrotask(() => {
              if (options.onRequest && options.onRequest(frame, sock) === 'handled') return;
              if (frame.tag === 'subscribeServerConfig') {
                sock.emit({
                  _tag: 'Chunk',
                  requestId: frame.id,
                  values: [{
                    version: 1,
                    type: 'snapshot',
                    config: {
                      environment: {
                        environmentId: options.environmentId || 'env-p3',
                        capabilities: options.capabilities || {
                          sessionKeyPairing: true,
                          accessTokenRenewal: true,
                          pastedSecretReferences: options.pastedSecretReferences === true
                        }
                      },
                      directEndpoints: options.directEndpoints || [
                        { httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'Office LAN' }
                      ],
                      providers: [],
                      settings: options.settings || { dismissedMcpSignIns: ['already-off'], secretProviders: { '1password': { kind: 'op' } } }
                    }
                  }]
                });
              } else if (frame.tag === 'orchestration.subscribeShell') {
                sock.emit({
                  _tag: 'Chunk',
                  requestId: frame.id,
                  values: [{ kind: 'snapshot', snapshotSequence: 1, projects: [], threads: [] }]
                });
              } else if (frame.tag === 'threads.moveWorkspace') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { projectId: 'proj-target', cwd: '/workspace/target' } } });
              } else if (frame.tag === 'threadHandoff.options') {
                sock.emit({
                  _tag: 'Exit',
                  requestId: frame.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      scratch: true,
                      options: [{
                        environmentId: 'env-remote',
                        label: 'Remote Mac',
                        projectId: null,
                        reason: null,
                        projectSelectionRequired: true,
                        projectChoices: [{ projectId: 'proj-r1', label: 'App', cwd: '/repo/app' }]
                      }]
                    }
                  }
                });
              } else if (frame.tag === 'threadHandoff.start' || frame.tag === 'threadHandoff.cancel' || frame.tag === 'threadHandoff.adopt') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { ok: true } } });
              } else if (frame.tag === 'secrets.storePasted') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { file: '/tmp/t3-secret-1' } } });
              } else if (frame.tag === 'mcpGateway.servers') {
                const body = frame.payload || {};
                sock.emit({
                  _tag: 'Exit',
                  requestId: frame.id,
                  exit: {
                    _tag: 'Success',
                    value: options.mcpGatewayServersResponse
                      ? options.mcpGatewayServersResponse(body)
                      : { enabled: true, servers: [{ name: 'github', signIn: 'signed-in' }] }
                  }
                });
              } else if (frame.tag === 'mcpGateway.signIn.start') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { authorizationUrl: 'https://auth.example.com/oauth' } } });
              } else if (frame.tag === 'mcpGateway.signIn.complete') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { signedInAt: '2026-12-21T00:00:00Z' } } });
              } else if (frame.tag === 'mcpGateway.signOut' || frame.tag === 'server.updateSettings' || frame.tag === 'orchestration.dispatchCommand') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: {} } });
              } else if (frame.tag === 'tools.list') {
                sock.emit({
                  _tag: 'Exit',
                  requestId: frame.id,
                  exit: {
                    _tag: 'Success',
                    value: {
                      mcpServers: [{ name: 'github', summary: 'https://mcp.example.com', definedBy: 'settings', settingsEnabled: true, enabled: true }],
                      skills: [{ name: 'deploy', providers: ['codex'], settingsEnabled: true, enabled: true }]
                    }
                  }
                });
              } else if (frame.tag === 'tools.agentMcpServers') {
                sock.emit({ _tag: 'Exit', requestId: frame.id, exit: { _tag: 'Success', value: { servers: [] } } });
              }
            });
            return true;
          }
        };
        return sock;
      }
    },
    dpopSigner: options.dpopSigner
  };

  globalThis.__nativeKit = kit;
  const source = clientOriginal
    .replace("import { http, webSocket } from '@kit.NetworkKit';", 'const { http, webSocket } = globalThis.__nativeKit;')
    .replace("import { util } from '@kit.ArkTS';", 'const { util } = globalThis.__nativeKit;')
    .replace("import { BusinessError } from '@kit.BasicServicesKit';", '')
    .replace("import { dpopSigner } from './Dpop';", 'const { dpopSigner } = globalThis.__nativeKit;')
    .replace("import { withDirectProxyPolicy } from './DirectHttpPolicy';", 'const withDirectProxyPolicy = (target, options) => { if (shouldBypassSystemProxy(target)) options.usingProxy = false; return options; };')
    .replace("'../protocol/DevicePreview'", JSON.stringify(devicePreviewUrl))
    .replace("'../protocol/Wire'", JSON.stringify(wireUrl))
    .replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
    .replace("'../protocol/Core'", JSON.stringify(coreUrl))
    .replace("'../protocol/Cloud'", JSON.stringify(cloudUrl))
    .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
    .replace("'../protocol/ThreadRepositories'", JSON.stringify(threadRepositoriesUrl))
    .replace("'../protocol/LinkedThread'", JSON.stringify(linkedThreadUrl))
    .replace("'../protocol/LinkBatch'", JSON.stringify(linkBatchUrl))
    .replace("'../protocol/Composer'", JSON.stringify(composerUrl))
    .replace("'../protocol/FloatingStatus'", JSON.stringify(floatingStatusUrl))
    .replace("'../protocol/Files'", JSON.stringify(filesUrl))
    .replace("'../protocol/Markdown'", JSON.stringify(markdownUrl))
    .replace("'./MarkdownMediaCache'", JSON.stringify(markdownMediaCacheUrl))
    .replace("'../protocol/WorktreeSettings'", JSON.stringify(worktreeSettingsUrl))
    .replace("'../protocol/HtmlRender'", JSON.stringify(htmlRenderUrl))
    .replace("'../protocol/ServerClock'", JSON.stringify(serverClockUrl))
    .replace("'../protocol/AgentFeedback'", JSON.stringify(agentFeedbackUrl))
    .replace("'../protocol/FilePreview'", JSON.stringify(filePreviewUrl))
    .replace("'../protocol/McpApp'", JSON.stringify(mcpAppUrl))
    .replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
    .replace("'../protocol/R5'", JSON.stringify(r5Url))
    .replace("'../protocol/R4'", JSON.stringify(r4Url))
    .replace("'../protocol/Mentions'", JSON.stringify(mentionsUrl))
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

  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const { T3Client } = await import(data(compiled + '\n// p3-' + (++seq)));
  const client = new T3Client();
  await client.connect('http://127.0.0.1:3773', 'PAIR_CODE');
  await new Promise((r) => setTimeout(r, 25));
  return { client, frames, httpCalls };
}

test('CloudRelay host requests verify thumbprint locally, block tampered approvals, and map conflict errors', async () => {
  const calls = [];
  class Failure extends Error {
    constructor(status, value) { super('http ' + status); this.status = status; this.value = value; }
  }
  const pem = '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\n-----END PUBLIC KEY-----';
  const validThumb = RHR.hostKeyThumbprint(pem);
  const validRaw = {
    requestId: 'hr_0123456789abcdef01',
    status: 'pending',
    environmentId: 'env-new',
    environmentPublicKey: pem,
    hostKeyThumbprint: validThumb,
    managedTunnelsEnabled: true,
    reported: { hostName: 'MacMini', platform: 'darwin', arch: 'arm64', version: '0.2.0' },
    observed: { country: 'US', city: 'SF', asOrganization: 'TestISP', ip: '203.0.113.9' },
    createdAt: '2026-12-21T00:00:00Z',
    lastSeenAt: '2026-12-21T00:01:00Z',
    expiresAt: '2026-12-21T00:15:00Z',
    decidedAt: null
  };
  const tamperedRaw = { ...validRaw, requestId: 'hr_tampered0000000001', hostKeyThumbprint: 'BAD_THUMBPRINT' };

  globalThis.__p3Relay = {
    http: { RequestMethod: { GET: 'GET', POST: 'POST', DELETE: 'DELETE' } },
    Failure,
    cloudHttp: async (url, method, headers, body) => {
      calls.push({ url, method, headers, body });
      if (url.endsWith('/v1/client/host-requests')) {
        return { status: 200, value: { requests: [validRaw, tamperedRaw] }, headers: {} };
      }
      if (url.includes('/approve')) {
        return { status: 200, value: { ...validRaw, status: 'approved' }, headers: {} };
      }
      if (url.includes('/reject')) {
        throw new Failure(409, { code: 'host_request_conflict', status: 'linked', traceId: 'tr-1' });
      }
      return { status: 200, value: {}, headers: {} };
    }
  };
  const src = relayOriginal
    .replace("import { http } from '@kit.NetworkKit';", 'const { http } = globalThis.__p3Relay;')
    .replace("from '../protocol/Wire';", 'from ' + JSON.stringify(wireUrl) + ';')
    .replace("from '../protocol/Cloud';", 'from ' + JSON.stringify(cloudUrl) + ';')
    .replace("from '../protocol/RelayHostRequests';", 'from ' + JSON.stringify(relayHostRequestsUrl) + ';')
    .replace("import { CloudHttpFailure, CloudHttpResult, cloudHttp } from './CloudHttp';",
      'const { Failure: CloudHttpFailure, cloudHttp } = globalThis.__p3Relay;')
    .replace("import { DpopSigner } from './Dpop';", 'const DpopSigner = Object;')
    .replace("import { RelayTokenStore } from '../storage/CloudStores';", 'const RelayTokenStore = Object;');
  const mod = await import(data(compile(src) + '\n//' + (++seq)));
  const relay = new mod.CloudRelay(
    { clerk: { publishableKey: '', jwtTemplate: 't3-relay', oauthClientId: '', redirectUri: '' }, relay: { url: 'https://relay.example.test' } },
    'acct-1',
    async () => 'CLERK_TOK',
    () => true,
    { thumbprint: async () => 't', prove: async () => 'p' },
    { async load() { return undefined; }, async save() {}, async clear() {} }
  );

  const listed = await relay.listHostRequests();
  assert.equal(listed.length, 2);
  assert.equal(listed[0].thumbprintVerified, true);
  assert.equal(listed[0].observedLabel, 'SF, US · TestISP');
  assert.ok(!listed[0].observedLabel.includes('203.0.113.9'));
  assert.equal(listed[1].thumbprintVerified, false);
  assert.equal(listed[1].verificationCode, '');

  // Tampered request cannot be approved and sends zero HTTP requests
  const beforeTampered = calls.length;
  await assert.rejects(() => relay.approveHostRequest(listed[1]), /未经核验|禁止批准/);
  assert.equal(calls.length, beforeTampered);

  // Verified request pins computed thumbprint in approve body
  const approved = await relay.approveHostRequest(listed[0]);
  assert.equal(approved.status, 'approved');
  assert.equal(JSON.parse(calls[calls.length - 1].body).hostKeyThumbprint, validThumb);

  // Conflict maps to localized Chinese message mentioning current status
  await assert.rejects(() => relay.rejectHostRequest(listed[0].requestId), /已链接/);
});

test('T3Client Phase 3 RPCs enforce permissions, projectId guard, pasted secret reference cap, and DPoP requirement', async () => {
  // 1. Read-only permissions block mutating RPCs with ZERO wire frames
  const ro = await setupT3Client({
    permissions: ['orchestration:read'],
    pastedSecretReferences: false
  });
  let rw = undefined;
  try {
  const beforeFrames = ro.frames.length;
  await assert.rejects(() => ro.client.moveThreadWorkspace('t1', { type: 'scratch' }), /权限/);
  await assert.rejects(() => ro.client.threadHandoffStart('t1', 'env-r'), /权限/);
  await assert.rejects(() => ro.client.threadHandoffCancel('t1', 'item-1'), /权限/);
  await assert.rejects(() => ro.client.threadHandoffAdopt('t1'), /权限/);
  await assert.rejects(() => ro.client.storePastedSecretValue('t1', 'sk-test-secret'), /权限/);
  await assert.rejects(() => ro.client.mcpGatewaySignInStart('github'), /权限/);
  await assert.rejects(() => ro.client.mcpGatewaySignOut('github'), /权限/);
  await assert.rejects(() => ro.client.listAgentMcpServers(), /权限/);
  await assert.rejects(() => ro.client.setThreadToolOverrides('t1', { mcpServers: { github: false } }), /权限/);
  assert.equal(ro.frames.length, beforeFrames, 'denied Phase 3 RPCs must emit zero wire frames');

  // 2. Authorized client executes workspace move, handoff, MCP Gateway projectId guard, tools, and pasted secrets
  rw = await setupT3Client({
    pastedSecretReferences: false,
    mcpGatewayServersResponse: () => ({ enabled: true, servers: [{ name: 'env-only', signIn: 'signed-in' }] })
  });
  const moved = await rw.client.moveThreadWorkspace('t1', { type: 'project', projectId: 'proj-target' });
  assert.deepEqual(moved, { projectId: 'proj-target', cwd: '/workspace/target' });

  const opts = await rw.client.threadHandoffOptions('t1');
  assert.equal(opts.scratch, true);
  assert.equal(opts.options[0].projectSelectionRequired, true);
  assert.equal(opts.options[0].projectChoices[0].projectId, 'proj-r1');

  // Older server ignoring projectId must NOT attribute env-only server to project
  const projServers = await rw.client.mcpGatewayServers('proj-1');
  assert.equal(projServers.projectScopeMatched, false);
  assert.deepEqual(projServers.servers, []);

  // Pasted secret value works; reference rejected when pastedSecretReferences capability is false
  const stored = await rw.client.storePastedSecretValue('t1', 'my-secret-value');
  assert.equal(stored.file, '/tmp/t3-secret-1');
  await assert.rejects(
    () => rw.client.storePastedSecretReference('t1', '1password', 'op://vault/item/key'),
    /不支持密钥提供方引用/
  );

  // Dismiss MCP sign-in updates local serverSettings cache immediately
  await rw.client.dismissMcpSignIn('linear');
  assert.deepEqual(rw.client.dismissedMcpSignInServers(), ['already-off', 'linear']);

  // requireDpop=true without dpopSigner refuses BEFORE posting /oauth/token
  const tokenCallsBefore = rw.httpCalls.filter((c) => c.url.endsWith('/oauth/token')).length;
  await rw.client.connect('http://127.0.0.1:3773', 'ONE_TIME_CODE', undefined, true);
  assert.equal(rw.client.ready, false);
  assert.match(rw.client.status, /DPoP/);
  const tokenCallsAfter = rw.httpCalls.filter((c) => c.url.endsWith('/oauth/token')).length;
  assert.equal(tokenCallsAfter, tokenCallsBefore, 'requireDpop must never send pairing code without DPoP proof');
  } finally {
    ro.client.disconnect('test-done', false, true);
    if (rw) rw.client.disconnect('test-done', false, true);
  }
});

test('EnvironmentRegistry.pairDirectFromConnect probes identity pre-mint, enforces DPoP, and revokes unused code on failure', async () => {
  const envMod = data(compile(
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
  let probeEnvId = 'env-cloud-1';
  let probeCaps = { sessionKeyPairing: true, accessTokenRenewal: true };
  let connectShouldFail = false;
  let savedKind = 'dpop';
  let mintedCodes = [];
  let revokedIds = [];
  let connectRequireDpopFlags = [];

  class Store {
    constructor(alias) { this.alias = alias; }
    async load() { return structuredClone(records.get(this.alias)); }
    async save(v) { records.set(this.alias, structuredClone(v)); }
    async clear() { records.delete(this.alias); }
  }
  class Directory {
    async load() { return structuredClone(directory); }
    async save(v) { directory = structuredClone(v); }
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
    mutationPending = false;
    status = 'offline';
    server = 'Host';
    environmentLabel = 'My Mac';
    directEndpointCandidates = [];
    validateIdentity = () => {};
    shell = { projects: [], threads: [], archived: [], hasSnapshot: false, liveSynced: false };
    shellSynced = false;
    canDirectPairFromConnect() { return this.ready && !!this.cloud && this.directEndpointCandidates.length > 0; }
    async mintSessionKeyPairingCredential() {
      const id = 'pair-' + String(mintedCodes.length + 1);
      mintedCodes.push(id);
      return { id, credential: 'SECRET_PAIR_' + id, environmentId: 'env-cloud-1' };
    }
    async revokePairingCredential(id) { revokedIds.push(id); }
    async probeRoute(base, expectedEnvId) {
      if (expectedEnvId && expectedEnvId !== probeEnvId) {
        return { ok: false, base, error: '服务器身份已变化，未发送配对凭据', checkedAt: Date.now() };
      }
      return {
        ok: true,
        base,
        descriptor: { environmentId: probeEnvId, label: 'My Mac', serverVersion: '0.3.0', orchestrationProtocolVersion: 2, capabilities: probeCaps },
        checkedAt: Date.now()
      };
    }
    async connect(base, code, _prechecked, requireDpop = false) {
      connectRequireDpopFlags.push(Boolean(requireDpop));
      if (connectShouldFail) {
        this.ready = false;
        this.status = 'handshake-failed';
        return;
      }
      this.validateIdentity(probeEnvId);
      if (this.store && code) {
        await this.store.save({ base, environmentId: probeEnvId, token: 'dpop-tok', expiresAt: Date.now() + 60000, kind: savedKind });
      }
      this.connectedBase = base;
      this.ready = true;
    }
    disconnect() { this.ready = false; }
    hydrateShellCache() {}
    exportShellCache() { return undefined; }
  }

  globalThis.__p3RegKit = {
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
      line.includes("'../protocol/Environment'") ? line.replace("'../protocol/Environment'", JSON.stringify(envMod))
      : line.includes("'../protocol/Core'") ? line.replace("'../protocol/Core'", JSON.stringify(coreUrl))
      : line.includes("'../protocol/Hosts'") ? line.replace("'../protocol/Hosts'", JSON.stringify(hostsUrl))
      : line.includes("'../protocol/PowerPolicy'") ? line.replace("'../protocol/PowerPolicy'", JSON.stringify(powerPolicyUrl))
      : line.includes("'../protocol/LocalNotifications'") ? line.replace("'../protocol/LocalNotifications'", JSON.stringify(localNotificationsUrl))
      : line.includes("'../protocol/RouteHealth'") ? line.replace("'../protocol/RouteHealth'", JSON.stringify(routeHealthUrl))
      : line.includes("'../protocol/ThreadHandoff'") ? line.replace("'../protocol/ThreadHandoff'", JSON.stringify(threadHandoffUrl))
      : ''
    )
    .replace('class ScopedRecovery', 'const {T3Client,SessionStore,EnvironmentStore,ShellCacheStore,ProtectedEnvironmentAssets,util,url,pairingTarget,pruneIssueSavedViewsForRemovedEnvironment}=globalThis.__p3RegKit;\nclass ScopedRecovery');
  const { EnvironmentRegistry } = await import(data(compile(regSrc) + '\n//' + (++seq)));
  const reg = new EnvironmentRegistry('/synthetic');
  await reg.initialize();
  await reg.setCloudAccount('acct-1', () => ({ environmentId: 'env-cloud-1' }));
  const cloudId = await reg.addCloud('env-cloud-1', 'My Mac', 'https://tunnel.example.com', 'acct-1');
  const cloudClient = reg.clients.get(cloudId);
  cloudClient.ready = true;
  cloudClient.directEndpointCandidates = [{ httpBaseUrl: 'http://192.168.1.50:3773', network: 'lan', label: 'LAN' }];

  // 1. Unadvertised URL is refused BEFORE minting
  await assert.rejects(() => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.99:3773'), /T3 Connect 发现的直连地址/);
  assert.equal(mintedCodes.length, 0);

  // 2. Wrong identity during pre-mint probe refuses BEFORE minting
  probeEnvId = 'env-attacker';
  await assert.rejects(() => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773'), /服务器身份已变化/);
  assert.equal(mintedCodes.length, 0);

  // 3. Direct connect failure after mint revokes the unused pairing credential
  probeEnvId = 'env-cloud-1';
  connectShouldFail = true;
  await assert.rejects(() => reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773'), /handshake-failed/);
  assert.deepEqual(mintedCodes, ['pair-1']);
  assert.deepEqual(revokedIds, ['pair-1']);
  assert.equal(connectRequireDpopFlags[0], true);

  // 4. Successful DPoP direct pairing creates coexisting bearer entry without revoking
  connectShouldFail = false;
  savedKind = 'dpop';
  const bearerId = await reg.pairDirectFromConnect(cloudId, 'http://192.168.1.50:3773');
  assert.ok(bearerId && bearerId !== cloudId);
  assert.equal(reg.entry(bearerId).kind, 'bearer');
  assert.equal(reg.entry(bearerId).environmentId, 'env-cloud-1');
  assert.deepEqual(revokedIds, ['pair-1']);
  for (const c of reg.clients.values()) c.disconnect();
});
