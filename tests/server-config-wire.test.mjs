import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  applyServerConfigCheckStampsUpdate,
  applyServerConfigDiscoveryUpdate,
  applyServerProviderCheckStamps,
  applyServerProviderDeltas,
  applyServerSettingsWirePatch,
  buildSubscribeServerConfigPayload,
  canonicalJsonDigest,
  decodeSparseServerSettings,
  expandCompactServerConfig,
  expandProviderModelCapabilities,
  expandSnapshotUnchangedConfig,
  serverConfigSnapshotDigest
} from '../entry/src/main/ets/protocol/ServerConfigWire.ts';
import { canonicalJsonDigest as existingCanonicalJsonDigest } from '../entry/src/main/ets/protocol/CanonicalDigest.ts';

function resolveUndefinedSentinel(value, sentinel) {
  if (value === sentinel) return undefined;
  if (Array.isArray(value)) return value.map((item) => resolveUndefinedSentinel(item, sentinel));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveUndefinedSentinel(v, sentinel);
    }
    return out;
  }
  return value;
}

const SAMPLE_DEFAULTS = {
  promptSuggestionsEnabled: true,
  defaultAutoPull: false,
  worktreesDirectory: '',
  storageCleanup: {
    worktreeOnMerge: false,
    worktreeOnDelete: true,
    logsAfterDays: 30
  },
  observability: {
    otlpTracesUrl: '',
    otlpMetricsUrl: ''
  },
  projectSettingsOverrides: {},
  projectAutoPullOverrides: {},
  projectAgentBrowserAccessOverrides: {},
  projectScriptOverrides: {}
};

function makeBaseProvider(overrides = {}) {
  return {
    instanceId: 'codex',
    driver: 'codex',
    enabled: true,
    installed: true,
    version: '1.0.0',
    status: 'ready',
    auth: { status: 'authenticated' },
    checkedAt: '2026-06-01T12:00:00.000Z',
    models: [
      {
        slug: 'gpt-5',
        name: 'GPT-5',
        isCustom: false,
        capabilities: {
          optionDescriptors: [{ id: 'reasoningEffort', kind: 'enum', options: ['low', 'high'] }]
        }
      }
    ],
    slashCommands: [{ name: 'compact' }],
    skills: [{ name: 'deploy', path: '/skills/deploy', enabled: true }],
    usageLimits: {
      checkedAt: '2026-06-01T12:00:00.000Z',
      windows: [{ id: 'session', kind: 'session', label: 'Session', usedPercent: 25 }]
    },
    versionAdvisory: {
      status: 'current',
      currentVersion: '1.0.0',
      latestVersion: '1.0.0',
      updateCommand: null,
      canUpdate: false,
      checkedAt: '2026-06-01T12:00:00.000Z',
      message: null
    },
    ...overrides
  };
}

function makeBaseConfig(overrides = {}) {
  return {
    environment: {
      environmentId: 'env-1',
      label: 'Studio',
      platform: { os: 'linux', arch: 'x64' },
      serverVersion: '1.0.0',
      capabilities: { hostPressure: true }
    },
    auth: { policy: 'loopback-browser', bootstrapMethods: [], sessionMethods: [] },
    cwd: '/tmp',
    keybindingsConfigPath: '/tmp/keybindings.json',
    keybindings: [],
    issues: [],
    providers: [makeBaseProvider()],
    availableEditors: ['zed'],
    observability: { logsDirectoryPath: '/tmp/logs', localTracingEnabled: false },
    settings: { ...SAMPLE_DEFAULTS },
    ...overrides
  };
}

test('canonicalJsonDigest matches upstream pinned Unicode vector and all phase1 golden vectors', async () => {
  assert.equal(canonicalJsonDigest({ a: 1, b: { y: 'é漢', x: 'hi' } }), '2c7090e5b78e7f0d');
  assert.equal(canonicalJsonDigest({ b: { x: 'hi', y: 'é漢' }, a: 1 }), '2c7090e5b78e7f0d');
  assert.equal(
    canonicalJsonDigest({ a: 1, ignored: undefined }),
    canonicalJsonDigest({ a: 1 })
  );

  const golden = JSON.parse(
    await readFile(new URL('./upstream-golden/phase1-vectors.json', import.meta.url), 'utf8')
  );
  for (const vec of golden.sections.canonicalDigest) {
    const input = resolveUndefinedSentinel(vec.input, golden.undefinedSentinel);
    const actual = canonicalJsonDigest(input);
    assert.equal(actual, vec.expected, `vector ${vec.id}`);
    assert.equal(actual, existingCanonicalJsonDigest(input), `matches CanonicalDigest.ts for ${vec.id}`);
  }
});

test('serverConfigSnapshotDigest excludes transient/stream fields and normalizes provider stamps and catalogDigest', () => {
  const providerWithDigest = makeBaseProvider({ catalogDigest: 'cat-1' });
  const base = makeBaseConfig({
    providers: [providerWithDigest],
    serverTime: '2026-06-01T12:00:00.000Z'
  });
  const baseDigest = serverConfigSnapshotDigest(base);
  assert.match(baseDigest, /^[0-9a-f]{16}$/);

  const withTransientAndLoadedCatalog = makeBaseConfig({
    serverTime: '2026-06-01T12:09:00.000Z',
    lastEventLoopStall: { detectedAt: '2026-06-01T12:08:00.000Z', durationMs: 2500, cpuCount: 8 },
    environmentThemes: [{ id: 'nord', name: 'Nord', appearance: 'dark' }],
    usageLimitSources: [{ id: 'hub', checkedAt: '2026-06-01T12:09:00.000Z', accounts: [] }],
    hostPressure: { memory: 'severe', cpu: 'none', io: 'none', disk: 'none', diskFreeBytes: null, heaviestAgents: [] },
    providers: [
      makeBaseProvider({
        catalogDigest: 'cat-1',
        loadedCatalogDigest: 'cat-1',
        checkedAt: '2026-06-01T12:09:00.000Z',
        slashCommands: [{ name: 'compact' }, { name: 'review' }],
        skills: [{ name: 'extra', path: '/extra', enabled: true }],
        usageLimits: { ...providerWithDigest.usageLimits, checkedAt: '2026-06-01T12:09:00.000Z' },
        versionAdvisory: { ...providerWithDigest.versionAdvisory, checkedAt: null }
      })
    ]
  });
  assert.equal(serverConfigSnapshotDigest(withTransientAndLoadedCatalog), baseDigest);

  // Changing catalogDigest invalidates the digest.
  const changedCatalog = makeBaseConfig({
    providers: [makeBaseProvider({ catalogDigest: 'cat-2' })]
  });
  assert.notEqual(serverConfigSnapshotDigest(changedCatalog), baseDigest);

  // Without catalogDigest, slashCommands and skills ARE part of the digest.
  const noDigestA = makeBaseConfig({ providers: [makeBaseProvider({ slashCommands: [{ name: 'a' }] })] });
  const noDigestB = makeBaseConfig({ providers: [makeBaseProvider({ slashCommands: [{ name: 'b' }] })] });
  assert.notEqual(serverConfigSnapshotDigest(noDigestA), serverConfigSnapshotDigest(noDigestB));
});

test('expandProviderModelCapabilities and expandCompactServerConfig expand models, workspaceSnapshots, and sparseSettings', () => {
  const descriptors = [{ id: 'reasoningEffort', kind: 'enum', options: ['low', 'high'] }];
  const profiles = { p0: descriptors };
  const providers = [
    makeBaseProvider({
      models: [
        { slug: 'm1', name: 'M1', isCustom: false, capabilities: { optionProfileId: 'p0', supportsVision: true } },
        { slug: 'm2', name: 'M2', isCustom: false, capabilities: { optionProfileId: 'missing' } }
      ],
      workspaceSnapshots: [
        {
          cwd: '/repo',
          checkedAt: '2026-06-01T12:00:00.000Z',
          slashCommands: [],
          skills: [],
          models: [
            { slug: 'ws-m1', name: 'WS M1', isCustom: false, capabilities: { optionProfileId: 'p0' } }
          ]
        }
      ]
    })
  ];

  // Unchanged profiles === undefined returns original reference.
  assert.equal(expandProviderModelCapabilities(providers, undefined), providers);

  const compactRaw = {
    ...makeBaseConfig(),
    providers,
    modelCapabilityProfiles: profiles,
    keybindingsOverridesOnly: true,
    sparseSettings: {
      defaultAutoPull: true,
      storageCleanup: { logsAfterDays: 14 },
      projectSettingsOverrides: {
        'proj-1': { defaultAutoPull: true, enableAgentBrowserAccess: false }
      }
    }
  };
  delete compactRaw.settings;

  const expanded = expandCompactServerConfig(compactRaw, SAMPLE_DEFAULTS);
  assert.equal('sparseSettings' in expanded, false);
  assert.equal('modelCapabilityProfiles' in expanded, false);
  assert.equal('keybindingsOverridesOnly' in expanded, false);
  assert.deepEqual(expanded.providers[0].models[0].capabilities, {
    supportsVision: true,
    optionDescriptors: descriptors
  });
  assert.deepEqual(expanded.providers[0].models[1].capabilities, {});
  assert.deepEqual(expanded.providers[0].workspaceSnapshots[0].models[0].capabilities, {
    optionDescriptors: descriptors
  });

  assert.equal(expanded.settings.defaultAutoPull, true);
  assert.equal(expanded.settings.promptSuggestionsEnabled, true);
  assert.deepEqual(expanded.settings.storageCleanup, {
    worktreeOnMerge: false,
    worktreeOnDelete: true,
    logsAfterDays: 14
  });
  assert.deepEqual(expanded.settings.projectAutoPullOverrides, { 'proj-1': true });
  assert.deepEqual(expanded.settings.projectAgentBrowserAccessOverrides, { 'proj-1': false });

  // Missing both settings and sparseSettings throws.
  const broken = makeBaseConfig();
  delete broken.settings;
  assert.throws(() => expandCompactServerConfig(broken), /settings or sparseSettings/);

  // Explicit empty sparseSettings still enables promptSuggestionsEnabled by default.
  assert.equal(decodeSparseServerSettings({}).promptSuggestionsEnabled, true);
});

test('expandSnapshotUnchangedConfig strips stale stream-only/transient fields and stamps fresh metadata', () => {
  const cached = makeBaseConfig({
    serverTime: '2026-06-01T12:00:00.000Z',
    lastEventLoopStall: { detectedAt: '2026-06-01T11:59:00.000Z', durationMs: 3000, cpuCount: 4 },
    environmentThemes: [{ id: 'stale', name: 'Stale', appearance: 'dark' }],
    usageLimitSources: [{ id: 'stale-hub', checkedAt: '2026-06-01T12:00:00.000Z', accounts: [] }],
    hostPressure: { memory: 'severe', cpu: 'none', io: 'none', disk: 'none', diskFreeBytes: null, heaviestAgents: [] },
    providers: [
      makeBaseProvider({
        catalogDigest: 'cat-1',
        loadedCatalogDigest: 'cat-1',
        slashCommands: [{ name: 'compact' }, { name: 'review' }]
      })
    ]
  });

  const rebuilt = expandSnapshotUnchangedConfig(cached, {
    version: 1,
    type: 'snapshotUnchanged',
    serverTime: '2026-06-01T12:10:00.000Z',
    providerCheckStamps: [
      {
        instanceId: 'codex',
        checkedAt: '2026-06-01T12:10:00.000Z',
        usageLimitsCheckedAt: '2026-06-01T12:10:00.000Z',
        versionAdvisoryCheckedAt: null
      }
    ]
  });

  assert.equal('environmentThemes' in rebuilt, false);
  assert.equal('usageLimitSources' in rebuilt, false);
  assert.equal('hostPressure' in rebuilt, false);
  assert.equal('lastEventLoopStall' in rebuilt, false);
  assert.equal(rebuilt.serverTime, '2026-06-01T12:10:00.000Z');
  assert.equal(rebuilt.providers[0].checkedAt, '2026-06-01T12:10:00.000Z');
  assert.equal(rebuilt.providers[0].usageLimits.checkedAt, '2026-06-01T12:10:00.000Z');
  assert.equal(rebuilt.providers[0].versionAdvisory.checkedAt, null);
  assert.equal(rebuilt.providers[0].loadedCatalogDigest, 'cat-1');
  assert.deepEqual(rebuilt.providers[0].slashCommands, [{ name: 'compact' }, { name: 'review' }]);
});

test('applyServerProviderDeltas expands profiles first, merges omitted lists, and drops unrecoverable deltas', () => {
  const prev = [makeBaseProvider({ instanceId: 'codex' })];
  const descriptors = [{ id: 'effort', kind: 'enum', options: ['high'] }];
  const deltas = [
    {
      instanceId: 'codex',
      driver: 'codex',
      enabled: true,
      installed: true,
      version: '1.1.0',
      status: 'ready',
      auth: { status: 'authenticated' },
      checkedAt: '2026-06-01T12:05:00.000Z',
      models: [{ slug: 'gpt-5.1', name: 'GPT-5.1', isCustom: false, capabilities: { optionProfileId: 'p0' } }]
      // slashCommands & skills omitted -> inherited from prev
    },
    {
      instanceId: 'unknown-new',
      driver: 'claudeAgent',
      enabled: true,
      installed: true,
      version: '1.0.0',
      status: 'ready',
      auth: { status: 'unknown' },
      checkedAt: '2026-06-01T12:05:00.000Z'
      // models/slashCommands/skills omitted with no baseline -> dropped
    }
  ];

  const merged = applyServerProviderDeltas(prev, deltas, { p0: descriptors });
  assert.equal(merged.length, 1);
  assert.equal(merged[0].version, '1.1.0');
  assert.deepEqual(merged[0].models[0].capabilities, { optionDescriptors: descriptors });
  assert.deepEqual(merged[0].slashCommands, prev[0].slashCommands);
  assert.deepEqual(merged[0].skills, prev[0].skills);
});

test('applyServerSettingsWirePatch handles set, nested sparse merge, reset to defaults, and legacy project overrides', () => {
  const initial = decodeSparseServerSettings(
    {
      defaultAutoPull: true,
      worktreesDirectory: '/custom/wt',
      storageCleanup: { worktreeOnMerge: true, logsAfterDays: 7 },
      projectSettingsOverrides: { 'p1': { defaultAutoPull: true } }
    },
    SAMPLE_DEFAULTS
  );

  // Partial nested update resets omitted nested sub-fields back to defaults.
  const updated = applyServerSettingsWirePatch(
    initial,
    {
      set: {
        storageCleanup: { logsAfterDays: 14 },
        projectSettingsOverrides: { 'p1': { defaultAutoPull: false } }
      },
      reset: ['defaultAutoPull', 'worktreesDirectory']
    },
    SAMPLE_DEFAULTS
  );

  assert.equal(updated.defaultAutoPull, false);
  assert.equal(updated.worktreesDirectory, '');
  assert.deepEqual(updated.storageCleanup, {
    worktreeOnMerge: false,
    worktreeOnDelete: true,
    logsAfterDays: 14
  });
  assert.deepEqual(updated.projectAutoPullOverrides, { 'p1': false });

  // Without defaults, reset deletes keys cleanly.
  const noDefaults = applyServerSettingsWirePatch(
    { foo: 1, bar: 2 },
    { set: { baz: 3 }, reset: ['foo'] }
  );
  assert.deepEqual(noDefaults, { bar: 2, baz: 3 });
});

test('applyServerConfigDiscoveryUpdate and applyServerConfigCheckStampsUpdate merge deltas and preserve references', () => {
  const baseProviders = [
    makeBaseProvider({ instanceId: 'codex' }),
    makeBaseProvider({ instanceId: 'claudeAgent', driver: 'claudeAgent' })
  ];
  const baseSources = [
    {
      id: 'hub',
      checkedAt: '2026-06-01T12:00:00.000Z',
      accounts: [
        { id: 'acc-1', usageLimits: { checkedAt: '2026-06-01T12:00:00.000Z', windows: [] } },
        { id: 'acc-2', usageLimits: { checkedAt: '2026-06-01T12:00:00.000Z', windows: [] } }
      ]
    }
  ];
  const config = makeBaseConfig({ providers: baseProviders, usageLimitSources: baseSources });

  const afterDiscovery = applyServerConfigDiscoveryUpdate(config, {
    availableEditors: ['file-manager', 'zed'],
    shellRevealInFileManager: true,
    shellRevealInFileManagerKind: 'finder',
    remoteOpenTargets: [{ kind: 'mdns', host: 'studio.local' }],
    directEndpoints: [{ kind: 'tailnet', httpBaseUrl: 'https://studio.ts.net/' }]
  });
  assert.deepEqual(afterDiscovery.availableEditors, ['file-manager', 'zed']);
  assert.equal(afterDiscovery.shellRevealInFileManager, true);
  assert.equal(afterDiscovery.shellRevealInFileManagerKind, 'finder');
  assert.equal(afterDiscovery.providers, baseProviders);

  // Repeated identical discovery preserves exact config reference.
  const repeatedDiscovery = applyServerConfigDiscoveryUpdate(afterDiscovery, {
    directEndpoints: [{ kind: 'tailnet', httpBaseUrl: 'https://studio.ts.net/' }]
  });
  assert.equal(repeatedDiscovery, afterDiscovery);

  // Updating availableEditors without reveal fields clears stale reveal fields.
  const clearedReveal = applyServerConfigDiscoveryUpdate(afterDiscovery, {
    availableEditors: ['zed']
  });
  assert.equal('shellRevealInFileManager' in clearedReveal, false);
  assert.equal('shellRevealInFileManagerKind' in clearedReveal, false);

  // Check stamps update both providers and usageLimitSources while preserving untouched refs.
  const stamped = applyServerConfigCheckStampsUpdate(config, {
    providers: [
      {
        instanceId: 'codex',
        checkedAt: '2026-06-01T12:05:00.000Z',
        usageLimitsCheckedAt: '2026-06-01T12:05:00.000Z',
        versionAdvisoryCheckedAt: '2026-06-01T12:05:00.000Z'
      }
    ],
    usageLimitSources: [
      {
        id: 'hub',
        checkedAt: '2026-06-01T12:05:00.000Z',
        accounts: [{ index: 99, id: 'acc-1', checkedAt: '2026-06-01T12:05:00.000Z' }]
      }
    ]
  });
  assert.equal(stamped.providers[0].checkedAt, '2026-06-01T12:05:00.000Z');
  assert.equal(stamped.providers[0].models, baseProviders[0].models);
  assert.equal(stamped.providers[1], baseProviders[1]);
  assert.equal(stamped.usageLimitSources[0].checkedAt, '2026-06-01T12:05:00.000Z');
  assert.equal(stamped.usageLimitSources[0].accounts[0].usageLimits.checkedAt, '2026-06-01T12:05:00.000Z');
  assert.equal(stamped.usageLimitSources[0].accounts[1], baseSources[0].accounts[1]);

  // No-op check stamp preserves exact config reference.
  const noOpStamp = applyServerConfigCheckStampsUpdate(stamped, {
    providers: [{ instanceId: 'codex', checkedAt: '2026-06-01T12:05:00.000Z' }]
  });
  assert.equal(noOpStamp, stamped);
  assert.equal(applyServerProviderCheckStamps(baseProviders, []), baseProviders);
});

test('buildSubscribeServerConfigPayload enforces safe defaults and independent sparseSettings opt-in', () => {
  const defaults = buildSubscribeServerConfigPayload({});
  assert.deepEqual(defaults, {
    workspaceSnapshotsOnDemand: true,
    providerStatusDeltas: true,
    omitKeybindings: true,
    modelCapabilityProfiles: true,
    discoveryDeltas: true,
    checkStampDeltas: true,
    hostPressure: true,
    sparseSettings: false
  });
  assert.equal('settingsDefaultsDigest' in defaults, false);

  // Requesting sparseSettings: true WITHOUT a verified settingsDefaultsDigest stays false!
  const missingDigest = buildSubscribeServerConfigPayload({ sparseSettings: true });
  assert.equal(missingDigest.sparseSettings, false);
  assert.equal('settingsDefaultsDigest' in missingDigest, false);

  // Providing a verified digest opts in cleanly and passes knownConfigDigest.
  const optedIn = buildSubscribeServerConfigPayload({
    knownConfigDigest: ' 0123456789abcdef ',
    sparseSettings: true,
    settingsDefaultsDigest: 'fedcba9876543210'
  });
  assert.equal(optedIn.knownConfigDigest, '0123456789abcdef');
  assert.equal(optedIn.sparseSettings, true);
  assert.equal(optedIn.settingsDefaultsDigest, 'fedcba9876543210');

  // Explicit sparseSettings: false keeps it off even if a digest was supplied.
  const optedOut = buildSubscribeServerConfigPayload({
    sparseSettings: false,
    settingsDefaultsDigest: 'fedcba9876543210'
  });
  assert.equal(optedOut.sparseSettings, false);
  assert.equal('settingsDefaultsDigest' in optedOut, false);
});

test('ServerConfigWire.ts adheres to ArkTS strict rules (no any, unknown, Object.hasOwn)', async () => {
  const source = await readFile(
    new URL('../entry/src/main/ets/protocol/ServerConfigWire.ts', import.meta.url),
    'utf8'
  );
  assert.equal(/\bany\b/.test(source), false);
  assert.equal(/\bunknown\b/.test(source), false);
  assert.equal(/Object\.hasOwn\b/.test(source), false);
});
