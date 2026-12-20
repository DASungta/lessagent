import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = data(compile(
  await readFile(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url), 'utf8')
));
const capabilitiesSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/Capabilities.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const capabilitiesUrl = data(compile(capabilitiesSource));

const rpcPermissionsSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/RpcPermissions.ts', import.meta.url), 'utf8')
)
  .replace("'./Wire'", JSON.stringify(wireUrl))
  .replace("'./Capabilities'", JSON.stringify(capabilitiesUrl));
const rpcPermissionsUrl = data(compile(rpcPermissionsSource));

const Capabilities = await import(capabilitiesUrl);
const RpcPermissions = await import(rpcPermissionsUrl);

// ---------------------------------------------------------------------------
// P0-01: PeerLinks availability & managedPolicy.limits.linkedEnvironments
// ---------------------------------------------------------------------------

test('resolvePeerLinksAvailability handles missing and unsupported configs', () => {
  for (const input of [undefined, null, {}, { environment: {} }, { environment: { capabilities: {} } }]) {
    assert.deepEqual(Capabilities.resolvePeerLinksAvailability(input), {
      available: false,
      supported: false,
      policyDisabled: false,
      legacySetting: undefined,
      supportsLegacyToggle: false
    });
    assert.equal(Capabilities.offersPeerLinksFromConfig(input), false);
  }

  assert.deepEqual(
    Capabilities.resolvePeerLinksAvailability({
      environment: { capabilities: { peerLinks: false } },
      settings: { linkedEnvironmentsEnabled: true }
    }),
    {
      available: false,
      supported: false,
      policyDisabled: false,
      legacySetting: true,
      supportsLegacyToggle: true
    }
  );
});

test('resolvePeerLinksAvailability enables new servers omitting linkedEnvironmentsEnabled unless policy disables it', () => {
  const newServerConfig = {
    environment: { environmentId: 'env-new', capabilities: { peerLinks: true } },
    settings: { workflowsEnabled: true }
  };
  assert.deepEqual(Capabilities.resolvePeerLinksAvailability(newServerConfig), {
    available: true,
    supported: true,
    policyDisabled: false,
    legacySetting: undefined,
    supportsLegacyToggle: false
  });
  assert.equal(Capabilities.offersPeerLinksFromConfig(newServerConfig), true);

  const policyAllowedConfig = {
    environment: { capabilities: { peerLinks: true } },
    settings: {},
    managedPolicy: { organization: 'Acme', lockedSettings: [], limits: { linkedEnvironments: true } }
  };
  assert.equal(Capabilities.offersPeerLinksFromConfig(policyAllowedConfig), true);
  assert.equal(Capabilities.resolvePeerLinksAvailability(policyAllowedConfig).policyDisabled, false);

  const policyOmittedLimitConfig = {
    environment: { capabilities: { peerLinks: true } },
    settings: {},
    managedPolicy: { organization: 'Acme', lockedSettings: [], limits: {} }
  };
  assert.equal(Capabilities.offersPeerLinksFromConfig(policyOmittedLimitConfig), true);

  const policyDisabledConfig = {
    environment: { capabilities: { peerLinks: true } },
    settings: {},
    managedPolicy: { organization: 'Acme', lockedSettings: [], limits: { linkedEnvironments: false } }
  };
  assert.deepEqual(Capabilities.resolvePeerLinksAvailability(policyDisabledConfig), {
    available: false,
    supported: true,
    policyDisabled: true,
    legacySetting: undefined,
    supportsLegacyToggle: false
  });
  assert.equal(Capabilities.offersPeerLinksFromConfig(policyDisabledConfig), false);
});

test('resolvePeerLinksAvailability honors legacy settings.linkedEnvironmentsEnabled toggle and policy override', () => {
  const legacyEnabled = {
    environment: { capabilities: { peerLinks: true } },
    settings: { linkedEnvironmentsEnabled: true }
  };
  assert.deepEqual(Capabilities.resolvePeerLinksAvailability(legacyEnabled), {
    available: true,
    supported: true,
    policyDisabled: false,
    legacySetting: true,
    supportsLegacyToggle: true
  });
  assert.equal(Capabilities.offersPeerLinksFromConfig(legacyEnabled), true);

  const legacyDisabled = {
    environment: { capabilities: { peerLinks: true } },
    settings: { linkedEnvironmentsEnabled: false }
  };
  assert.deepEqual(Capabilities.resolvePeerLinksAvailability(legacyDisabled), {
    available: false,
    supported: true,
    policyDisabled: false,
    legacySetting: false,
    supportsLegacyToggle: true
  });
  assert.equal(Capabilities.offersPeerLinksFromConfig(legacyDisabled), false);

  const legacyEnabledButPolicyDisabled = {
    environment: { capabilities: { peerLinks: true } },
    settings: { linkedEnvironmentsEnabled: true },
    managedPolicy: { organization: 'Acme', lockedSettings: [], limits: { linkedEnvironments: false } }
  };
  assert.deepEqual(Capabilities.resolvePeerLinksAvailability(legacyEnabledButPolicyDisabled), {
    available: false,
    supported: true,
    policyDisabled: true,
    legacySetting: true,
    supportsLegacyToggle: true
  });
  assert.equal(Capabilities.offersPeerLinksFromConfig(legacyEnabledButPolicyDisabled), false);
});

// ---------------------------------------------------------------------------
// P0-02: peerLinkPairingCodes capability, mint payload, and response check
// ---------------------------------------------------------------------------

test('supportsPeerLinkPairingCodes accepts capabilities, descriptor, and full server config', () => {
  assert.equal(Capabilities.supportsPeerLinkPairingCodes(undefined), false);
  assert.equal(Capabilities.supportsPeerLinkPairingCodes(null), false);
  assert.equal(Capabilities.supportsPeerLinkPairingCodes({}), false);
  assert.equal(Capabilities.supportsPeerLinkPairingCodes({ peerLinkPairingCodes: true }), true);
  assert.equal(Capabilities.supportsPeerLinkPairingCodes({ peerLinkPairingCodes: false }), false);
  assert.equal(Capabilities.supportsPeerLinkPairingCodes({ peerLinkPairingCodes: 'true' }), false);
  assert.equal(
    Capabilities.supportsPeerLinkPairingCodes({ capabilities: { peerLinkPairingCodes: true } }),
    true
  );
  assert.equal(
    Capabilities.supportsPeerLinkPairingCodes({ capabilities: { peerLinkPairingCodes: false } }),
    false
  );
  assert.equal(
    Capabilities.supportsPeerLinkPairingCodes({
      environment: { environmentId: 'env-1', capabilities: { peerLinkPairingCodes: true } }
    }),
    true
  );
  assert.equal(
    Capabilities.supportsPeerLinkPairingCodes({
      descriptor: { capabilities: { peerLinkPairingCodes: true } }
    }),
    true
  );
});

test('peerLinkMcpScopes aligns with upstream AuthMcpClientAccess scopes and rejects invalid access', () => {
  assert.deepEqual(Capabilities.peerLinkMcpScopes('read-only'), ['orchestration:read']);
  assert.deepEqual(Capabilities.peerLinkMcpScopes('approval-required'), [
    'orchestration:read',
    'orchestration:operate'
  ]);
  assert.deepEqual(Capabilities.peerLinkMcpScopes('auto-accept-edits'), [
    'orchestration:read',
    'orchestration:operate'
  ]);
  assert.deepEqual(Capabilities.peerLinkMcpScopes('auto'), [
    'orchestration:read',
    'orchestration:operate'
  ]);
  assert.deepEqual(Capabilities.peerLinkMcpScopes('full-access'), [
    'orchestration:read',
    'orchestration:operate',
    'settings:write',
    'source-control:write'
  ]);
  assert.throws(() => Capabilities.peerLinkMcpScopes(''));
  assert.throws(() => Capabilities.peerLinkMcpScopes('admin'));
});

test('buildPeerLinkPairingMintPayload builds dedicated peer-link payload and legacy fallback without bindToSessionKey', () => {
  const dedicated = Capabilities.buildPeerLinkPairingMintPayload('auto', 'LessAgent link', true);
  assert.deepEqual(dedicated, {
    label: 'LessAgent link',
    access: 'auto',
    purpose: 'peer-link'
  });
  assert.equal('bindToSessionKey' in dedicated, false);
  assert.equal('scopes' in dedicated, false);

  const defaultLabel = Capabilities.buildPeerLinkPairingMintPayload('read-only', '   ', true);
  assert.deepEqual(defaultLabel, {
    label: 'T3 Code link',
    access: 'read-only',
    purpose: 'peer-link'
  });

  const legacyDefault = Capabilities.buildPeerLinkPairingMintPayload('full-access', 'LessAgent link', false);
  assert.deepEqual(legacyDefault, {
    label: 'LessAgent link',
    scopes: [
      'orchestration:read',
      'orchestration:operate',
      'settings:write',
      'source-control:write'
    ]
  });
  assert.equal('purpose' in legacyDefault, false);
  assert.equal('bindToSessionKey' in legacyDefault, false);

  const customScopes = ['orchestration:read'];
  const legacyCustom = Capabilities.buildPeerLinkPairingMintPayload('auto', 'Link', false, customScopes);
  assert.deepEqual(legacyCustom, {
    label: 'Link',
    scopes: ['orchestration:read']
  });
  customScopes.push('mutated');
  assert.deepEqual(legacyCustom.scopes, ['orchestration:read']);

  const legacyEmptyScopes = Capabilities.buildPeerLinkPairingMintPayload('read-only', 'Link', false, []);
  assert.deepEqual(legacyEmptyScopes, {
    label: 'Link',
    scopes: ['orchestration:read']
  });

  assert.throws(() => Capabilities.buildPeerLinkPairingMintPayload('invalid-access', 'Link', true));
  assert.throws(() => Capabilities.buildPeerLinkPairingMintPayload('invalid-access', 'Link', false));
});

test('validatePeerLinkPairingResponse validates dedicated and legacy responses and rejects mismatches or reusable codes', () => {
  const dedicated = Capabilities.validatePeerLinkPairingResponse(
    {
      id: 'pair-1',
      credential: 'SYNTHETIC-PEER-CODE',
      expiresAt: '2026-12-21T00:00:00.000Z',
      purpose: 'peer-link',
      access: 'approval-required'
    },
    'approval-required',
    'env-peer-1',
    true
  );
  assert.deepEqual(dedicated, {
    credential: 'SYNTHETIC-PEER-CODE',
    purpose: 'peer-link',
    access: 'approval-required',
    environmentId: 'env-peer-1',
    oneTime: true
  });

  const withMatchingEnv = Capabilities.validatePeerLinkPairingResponse(
    {
      credential: 'CODE-OK',
      purpose: 'peer-link',
      access: 'auto',
      environmentId: 'env-1',
      oneTime: true,
      singleUse: true,
      reusable: false
    },
    'auto',
    'env-1',
    true
  );
  assert.equal(withMatchingEnv.environmentId, 'env-1');
  assert.equal(withMatchingEnv.oneTime, true);

  const legacy = Capabilities.validatePeerLinkPairingResponse(
    { id: 'pair-2', credential: 'LEGACY-CODE', expiresAt: '2026-12-21T00:00:00.000Z' },
    'auto',
    'env-legacy',
    false
  );
  assert.deepEqual(legacy, {
    credential: 'LEGACY-CODE',
    purpose: '',
    access: '',
    environmentId: 'env-legacy',
    oneTime: true
  });

  // Invalid credential shapes
  assert.throws(() => Capabilities.validatePeerLinkPairingResponse(null, 'auto', 'env-1', true));
  assert.throws(() => Capabilities.validatePeerLinkPairingResponse({}, 'auto', 'env-1', true));
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: '   ', purpose: 'peer-link', access: 'auto' },
      'auto',
      'env-1',
      true
    )
  );
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: 'BAD\nCODE', purpose: 'peer-link', access: 'auto' },
      'auto',
      'env-1',
      true
    )
  );

  // Environment mismatch
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: 'SECRET_NO_LEAK', purpose: 'peer-link', access: 'auto', environmentId: 'env-other' },
      'auto',
      'env-expected',
      true
    ),
    (err) => !String(err.message).includes('SECRET_NO_LEAK')
  );

  // Missing or wrong purpose / access in dedicated mode
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: 'SECRET_NO_LEAK', access: 'auto' },
      'auto',
      'env-1',
      true
    ),
    (err) => !String(err.message).includes('SECRET_NO_LEAK')
  );
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: 'CODE-1', purpose: 'startup', access: 'auto' },
      'auto',
      'env-1',
      true
    )
  );
  assert.throws(() =>
    Capabilities.validatePeerLinkPairingResponse(
      { credential: 'CODE-1', purpose: 'peer-link', access: 'read-only' },
      'full-access',
      'env-1',
      true
    )
  );

  // Non-one-time responses rejected in dedicated mode
  for (const nonOneTime of [
    { oneTime: false },
    { singleUse: false },
    { reusable: true },
    { multiUse: true },
    { maxUses: 2 }
  ]) {
    assert.throws(() =>
      Capabilities.validatePeerLinkPairingResponse(
        Object.assign({ credential: 'CODE-REUSABLE', purpose: 'peer-link', access: 'auto' }, nonOneTime),
        'auto',
        'env-1',
        true
      )
    );
  }
});

// ---------------------------------------------------------------------------
// P0-06: CLIENT_GUARDED_RPC_SCOPES, containsSecretReference, carriesProjectScripts
// ---------------------------------------------------------------------------

test('CLIENT_GUARDED_RPC_SCOPES covers upstream guarded RPCs and additional HarmonyOS-enforced RPCs', () => {
  const scopes = RpcPermissions.CLIENT_GUARDED_RPC_SCOPES;
  assert.equal(scopes['projects.writeFile'], 'filesystem:write');
  assert.equal(scopes['tools.agentMcpServers'], 'providers:manage');
  assert.equal(scopes['mcpGateway.signIn.start'], 'providers:manage');
  assert.equal(scopes['mcpGateway.signIn.complete'], 'providers:manage');
  assert.equal(scopes['mcpGateway.signOut'], 'providers:manage');
  assert.equal(scopes['threadHandoff.start'], 'orchestration:operate');
  assert.equal(scopes['threadHandoff.cancel'], 'orchestration:operate');
  assert.equal(scopes['threadHandoff.adopt'], 'orchestration:operate');
  assert.equal(scopes['secrets.storePasted'], 'orchestration:operate');
  assert.equal(scopes['server.checkSecretSource'], 'settings:write');
  assert.equal(scopes['workspace.approveLayoutCommands'], 'terminal:operate');
  assert.equal(scopes['workflows.saveDefinition'], 'terminal:operate');
  assert.equal(scopes['workflows.deleteDefinition'], 'terminal:operate');
  assert.equal(scopes['preview.stopLocalServer'], 'terminal:operate');
  assert.equal(scopes['server.reclaimDatabaseSpace'], 'environment:maintain');
  assert.equal(scopes['guestShare.create'], 'access:write');
  assert.equal(scopes['agentFeedback.answerRequest'], 'orchestration:operate');
});

test('containsSecretReference recursively detects valid SecretReference objects and rejects invalid shapes', () => {
  assert.equal(RpcPermissions.containsSecretReference(undefined), false);
  assert.equal(RpcPermissions.containsSecretReference(null), false);
  assert.equal(RpcPermissions.containsSecretReference({ token: 'literal-secret' }), false);
  assert.equal(
    RpcPermissions.containsSecretReference({
      provider: '1Password',
      reference: 'op://Private/OpenAI/credential'
    }),
    true
  );
  assert.equal(
    RpcPermissions.containsSecretReference({
      simlockDeviceHosts: [
        {
          id: 'simlock_1',
          agentToken: { provider: 'personal_vault-1', reference: 'op://Vault/Item/field' }
        }
      ]
    }),
    true
  );

  // Invalid slugs / references per packages/contracts/src/secretReference.ts
  assert.equal(
    RpcPermissions.containsSecretReference({ provider: 'My Vault', reference: 'op://a/b' }),
    false
  );
  assert.equal(
    RpcPermissions.containsSecretReference({ provider: 'personal', reference: '   ' }),
    false
  );
  assert.equal(
    RpcPermissions.containsSecretReference({ provider: 'personal', reference: 'line1\nline2' }),
    false
  );
  assert.equal(
    RpcPermissions.containsSecretReference({ provider: 'personal', reference: 'x'.repeat(1025) }),
    false
  );

  // Cyclic graph safety
  const cyclic = { name: 'root' };
  cyclic.self = cyclic;
  assert.equal(RpcPermissions.containsSecretReference(cyclic), false);
});

test('carriesProjectScripts checks defaultProjectScripts, projectScriptOverrides, and projectSettingsOverrides', () => {
  const script = [{ id: 'setup', name: 'Setup', command: 'pnpm install' }];
  assert.equal(RpcPermissions.carriesProjectScripts({}), false);
  assert.equal(RpcPermissions.carriesProjectScripts({ defaultAutoPull: true }), false);
  assert.equal(RpcPermissions.carriesProjectScripts({ defaultProjectScripts: [] }), true);
  assert.equal(RpcPermissions.carriesProjectScripts({ defaultProjectScripts: script }), true);
  assert.equal(RpcPermissions.carriesProjectScripts({ projectScriptOverrides: { p1: null } }), false);
  assert.equal(RpcPermissions.carriesProjectScripts({ projectScriptOverrides: { p1: script } }), true);
  assert.equal(
    RpcPermissions.carriesProjectScripts({ projectSettingsOverrides: { p1: { defaultAutoPull: true } } }),
    false
  );
  assert.equal(
    RpcPermissions.carriesProjectScripts({ projectSettingsOverrides: { p1: { defaultProjectScripts: script } } }),
    true
  );
});

// ---------------------------------------------------------------------------
// P0-06: Settings patch, settings update (empty patch + providerInstanceMutation), project mutation
// ---------------------------------------------------------------------------

test('requiredScopesForServerSettingsPatch splits settings, providers, access, secret references, and scripts', () => {
  assert.deepEqual(RpcPermissions.requiredScopesForServerSettingsPatch({}), ['settings:write']);
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({ defaultRuntimeMode: 'auto' }),
    ['settings:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({ requireConnectDeviceApproval: false }),
    ['access:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({ enablePreviewTunnel: true }),
    ['access:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({ autoUpdateProviders: true }),
    ['providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      secretProviders: { personal: { kind: 'onepassword', label: 'Personal' } }
    }),
    ['providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      secretProviders: { personal: null }
    }),
    ['settings:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      removeProjectMcpServer: { projectId: 'p1', name: 'docs' }
    }),
    ['settings:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      simlockDeviceHosts: [
        {
          id: 'gw',
          agentToken: { provider: 'personal', reference: 'op://Private/OpenAI/credential' }
        }
      ]
    }),
    ['settings:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      projectSettingsOverrides: { p1: { mcpServers: { docs: { enabled: false } } } }
    }),
    ['settings:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      projectSettingsOverrides: {
        p1: { mcpServers: { docs: { transport: { type: 'stdio', command: 'docs-mcp' } } } }
      }
    }),
    ['settings:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      defaultProjectScripts: [{ id: 'setup', name: 'Setup', command: 'echo ok' }]
    }),
    ['settings:write', 'orchestration:operate']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForServerSettingsPatch({
      projectScriptOverrides: { p1: null }
    }),
    ['settings:write']
  );
});

test('requiredScopesForSettingsUpdate handles empty patch + providerInstanceMutation vs mixed patch', () => {
  const providerInstanceMutation = { operation: 'remove', instanceId: 'codex_work' };

  // Upstream RpcAuthorization.ts:300-306: empty patch + providerInstanceMutation -> ONLY providers:manage
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({ patch: {}, providerInstanceMutation }),
    ['providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({
      patch: { defaultRuntimeMode: undefined },
      providerInstanceMutation
    }),
    ['providers:manage']
  );

  // Non-empty patch + providerInstanceMutation -> deduplicated union with providers:manage
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({
      patch: { defaultRuntimeMode: 'full-access' },
      providerInstanceMutation
    }),
    ['settings:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({
      patch: { enablePreviewTunnel: false },
      providerInstanceMutation
    }),
    ['access:write', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({
      patch: { autoUpdateProviders: true },
      providerInstanceMutation
    }),
    ['providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate({ patch: {} }),
    ['settings:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForSettingsUpdate(undefined),
    ['settings:write']
  );
});

test('requiredScopesForProjectMutation requires settings:write only when non-delete mutation carries scripts', () => {
  assert.deepEqual(
    RpcPermissions.requiredScopesForProjectMutation({
      type: 'project.update',
      commandId: 'cmd-1',
      projectId: 'proj-1'
    }),
    ['orchestration:operate']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForProjectMutation({
      type: 'project.update',
      commandId: 'cmd-1',
      projectId: 'proj-1',
      scripts: []
    }),
    ['orchestration:operate', 'settings:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForProjectMutation({
      type: 'project.create',
      commandId: 'cmd-2',
      projectId: 'proj-2',
      scripts: [{ id: 's1', name: 'Build', command: 'pnpm build' }]
    }),
    ['orchestration:operate', 'settings:write']
  );
  assert.deepEqual(
    RpcPermissions.requiredScopesForProjectMutation({
      type: 'project.delete',
      commandId: 'cmd-3',
      projectId: 'proj-1',
      scripts: []
    }),
    ['orchestration:operate']
  );
});

// ---------------------------------------------------------------------------
// P0-06: clientRpcRequiredScopes dynamic/composite rules & tri-state evaluator
// ---------------------------------------------------------------------------

test('clientRpcRequiredScopes covers all composite and dynamic RPC permission rules', () => {
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('projects.writeFile'), ['filesystem:write']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('guestShare.create', { threadId: 't1' }), [
    'access:write',
    'orchestration:read'
  ]);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('server.checkSecretSource'), [
    'settings:write',
    'providers:manage'
  ]);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('server.retryResourceTelemetry'), [
    'environment:maintain',
    'diagnostics:read'
  ]);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('tools.agentMcpServers'), ['providers:manage']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('mcpGateway.signIn.start'), ['providers:manage']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('mcpGateway.signIn.complete'), ['providers:manage']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('mcpGateway.signOut'), ['providers:manage']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('threadHandoff.start'), ['orchestration:operate']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('threadHandoff.cancel'), ['orchestration:operate']);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('threadHandoff.adopt'), ['orchestration:operate']);

  // secrets.storePasted: value vs reference
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('secrets.storePasted', { threadId: 't1', value: 'sk-123' }),
    ['orchestration:operate']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('secrets.storePasted', {
      threadId: 't1',
      reference: { provider: 'personal', reference: 'op://Private/Key/val' }
    }),
    ['orchestration:operate', 'providers:manage']
  );

  // secrets.answerRequest: reference vs save/decline (even if save values reuse provider/reference keys)
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('secrets.answerRequest', {
      threadId: 't1',
      turnItemId: 'i1',
      answer: { type: 'save', values: { provider: 'personal', reference: 'typed-value' } }
    }),
    ['orchestration:operate']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('secrets.answerRequest', {
      threadId: 't1',
      turnItemId: 'i1',
      answer: {
        type: 'reference',
        reference: { provider: 'personal', reference: 'op://Private/Key/val' }
      }
    }),
    ['orchestration:operate', 'providers:manage']
  );

  // server.updateSettings & projects.mutate delegation
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('server.updateSettings', {
      patch: {},
      providerInstanceMutation: { operation: 'remove', instanceId: 'codex' }
    }),
    ['providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('projects.mutate', {
      type: 'project.update',
      commandId: 'c1',
      projectId: 'p1',
      scripts: []
    }),
    ['orchestration:operate', 'settings:write']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('projects.mutate', {
      type: 'project.update',
      commandId: 'c1',
      projectId: 'p1'
    }),
    ['orchestration:operate']
  );

  // git.preparePullRequestThread & git.runStackedAction
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('git.preparePullRequestThread', {
      mode: 'worktree',
      threadId: 't1'
    }),
    ['source-control:write', 'orchestration:operate']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('git.preparePullRequestThread', {
      mode: 'local',
      threadId: 't1'
    }),
    ['source-control:write']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('git.runStackedAction', {
      threadId: 't1',
      action: 'create_pr'
    }),
    ['source-control:write', 'orchestration:read']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('git.runStackedAction', {
      threadId: 't1',
      action: 'commit_push_pr'
    }),
    ['source-control:write', 'orchestration:read']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('git.runStackedAction', {
      threadId: 't1',
      action: 'commit_push'
    }),
    ['source-control:write']
  );

  // peerLinks.pairLink
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('peerLinks.pairLink', {
      environmentId: 'env-2',
      access: 'read-only'
    }),
    ['access:write', 'orchestration:read']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('peerLinks.pairLink', {
      environmentId: 'env-2',
      access: 'full-access'
    }),
    [
      'access:write',
      'orchestration:read',
      'orchestration:operate',
      'settings:write',
      'source-control:write'
    ]
  );

  // assets.createUrl
  for (const fsResource of [
    { _tag: 'workspace-file', threadId: 't1', path: 'a.txt' },
    { _tag: 'media-file', threadId: 't1', path: '/repo/a.png' },
    { _tag: 'draft-workspace-file', cwd: '/repo', path: 'a.txt' },
    { _tag: 'native-app-icon', app: { _tag: 'app-path', path: '/Applications/App.app' } }
  ]) {
    assert.deepEqual(
      RpcPermissions.clientRpcRequiredScopes('assets.createUrl', { resource: fsResource }),
      ['filesystem:read']
    );
  }
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('assets.createUrl', {
      resource: { _tag: 'attachment', attachmentId: 'att-1' }
    }),
    ['orchestration:read']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('assets.createUrl', {
      resource: { _tag: 'native-app-icon', app: { _tag: 'app-id', appId: 'com.apple.calculator' } }
    }),
    ['orchestration:read']
  );

  // device.simlockIdentity / device.easAccount / server.listTextGeneratorModels with secret reference
  const ref = { provider: 'personal', reference: 'op://Private/Token/value' };
  for (const method of ['device.simlockIdentity', 'device.easAccount', 'server.listTextGeneratorModels']) {
    assert.deepEqual(
      RpcPermissions.clientRpcRequiredScopes(method, { gatewayUrl: 'https://example.test', token: 'literal' }),
      ['settings:write']
    );
    assert.deepEqual(
      RpcPermissions.clientRpcRequiredScopes(method, { gatewayUrl: 'https://example.test', token: ref }),
      ['settings:write', 'providers:manage']
    );
  }

  // /logout prompt via orchestration.dispatchCommand
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('orchestration.dispatchCommand', {
      type: 'message.dispatch',
      text: ' /LOGOUT ',
      attachments: []
    }),
    ['orchestration:operate', 'providers:manage']
  );
  assert.deepEqual(
    RpcPermissions.clientRpcRequiredScopes('orchestration.dispatchCommand', {
      type: 'message.dispatch',
      text: '/logout',
      attachments: [{ id: 'a1' }]
    }),
    ['orchestration:operate']
  );

  // Unknown method and prototype keys
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('unknown.method'), []);
  assert.deepEqual(RpcPermissions.clientRpcRequiredScopes('toString'), []);
});

test('evaluateRpcPermission returns tri-state allowed / denied / unknown verdicts', () => {
  // Allowed when all required scopes grant true
  assert.deepEqual(
    RpcPermissions.evaluateRpcPermission('guestShare.create', { threadId: 't1' }, () => true),
    {
      status: 'allowed',
      requiredScopes: ['access:write', 'orchestration:read'],
      missingScopes: [],
      unknownScopes: []
    }
  );

  // Denied when any required scope returns false (even if others are true or undefined)
  assert.deepEqual(
    RpcPermissions.evaluateRpcPermission(
      'guestShare.create',
      { threadId: 't1' },
      (scope) => (scope === 'access:write' ? false : undefined)
    ),
    {
      status: 'denied',
      requiredScopes: ['access:write', 'orchestration:read'],
      missingScopes: ['access:write'],
      unknownScopes: ['orchestration:read']
    }
  );

  // Unknown when no scope is false and at least one is undefined
  assert.deepEqual(
    RpcPermissions.evaluateRpcPermission(
      'server.checkSecretSource',
      {},
      (scope) => (scope === 'settings:write' ? true : undefined)
    ),
    {
      status: 'unknown',
      requiredScopes: ['settings:write', 'providers:manage'],
      missingScopes: [],
      unknownScopes: ['providers:manage']
    }
  );

  // Unguarded method is allowed with empty scope lists
  assert.deepEqual(
    RpcPermissions.evaluateRpcPermission('unknown.rpc', undefined, () => false),
    {
      status: 'allowed',
      requiredScopes: [],
      missingScopes: [],
      unknownScopes: []
    }
  );
});
