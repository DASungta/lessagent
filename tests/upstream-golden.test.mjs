/**
 * 100% Offline Cross-Repo Golden Fixture Verification Suite (G06 / L-02).
 *
 * Reads ONLY checked-in fixtures under `tests/upstream-golden/` and local Harmony
 * modules under `entry/src/main/ets/protocol/`. Never invokes `git` and never
 * touches any external repository.
 *
 * Run:
 *   node --experimental-strip-types --test tests/upstream-golden.test.mjs
 *
 * Enable strict Harmony implementation parity across all modules (after Batch 8A/8B merge):
 *   1. Flip `STRICT_HARMONY_PARITY` below from `false` to `true`, OR
 *   2. Run `HARMONY_GOLDEN_STRICT=1 node --experimental-strip-types --test tests/upstream-golden.test.mjs`
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const EXPECTED_UPSTREAM_SHA = '73cfeaa6d59afc7fd9d2eb82b65f8df523428893';

// === 1-LINE INTEGRATION SWITCH (Batch 8A/8B) ===
// Flip `false` -> `true` once R5.ts, Awareness.ts, ScheduledTasks.ts,
// CanonicalDigest.ts, and RpcPermissions.ts are all synced to 73cfeaa6d59.
const STRICT_HARMONY_PARITY = process.env.HARMONY_GOLDEN_STRICT !== '0';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, '..');
const GOLDEN_DIR = path.join(TEST_DIR, 'upstream-golden');
const PROTOCOL_DIR = path.join(REPO_ROOT, 'entry', 'src', 'main', 'ets', 'protocol');
const PROTOCOL_DIR_URL = pathToFileURL(PROTOCOL_DIR + path.sep).href;

const MANIFEST_PATH = path.join(GOLDEN_DIR, 'manifest.json');
const PHASE1_PATH = path.join(GOLDEN_DIR, 'phase1-vectors.json');
const PHASE2_PATH = path.join(GOLDEN_DIR, 'phase2-vectors.json');
const PHASE3_PATH = path.join(GOLDEN_DIR, 'phase3-vectors.json');
const PHASE4_PATH = path.join(GOLDEN_DIR, 'phase4-vectors.json');
const PHASE5_PATH = path.join(GOLDEN_DIR, 'phase5-vectors.json');

function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

function countSectionVectors(section) {
  if (Array.isArray(section)) return section.length;
  if (section !== null && typeof section === 'object') {
    let total = 0;
    for (const value of Object.values(section)) {
      if (Array.isArray(value)) total += value.length;
    }
    return total;
  }
  return 0;
}

function materializeUndefined(value, sentinel) {
  if (value === sentinel) return undefined;
  if (Array.isArray(value)) return value.map((item) => materializeUndefined(item, sentinel));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = materializeUndefined(v, sentinel);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Offline Harmony Protocol Module Loader (uses local load-core compiler if
// available, with built-in stripTypeScriptTypes fallback for self-contained files)
// ---------------------------------------------------------------------------
let protocolHooksInstalled = false;
let tsCompiler = null;

async function ensureProtocolHooks() {
  if (protocolHooksInstalled) return;
  protocolHooksInstalled = true;

  try {
    const loadCore = await import('./load-core.mjs');
    if (typeof loadCore.compile === 'function') {
      tsCompiler = loadCore.compile;
    }
  } catch {
    // Fallback to Node 22 built-in stripTypeScriptTypes for standalone TS files.
    tsCompiler = null;
  }

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(PROTOCOL_DIR_URL) &&
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        !/\.[a-z0-9]+$/i.test(specifier)
      ) {
        const parentPath = fileURLToPath(context.parentURL);
        const candidate = path.resolve(path.dirname(parentPath), `${specifier}.ts`);
        if (existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith(PROTOCOL_DIR_URL) && url.endsWith('.ts')) {
        const raw = readFileSync(fileURLToPath(url), 'utf8');
        const compiled = tsCompiler
          ? tsCompiler(raw)
          : stripTypeScriptTypes(raw, { mode: 'transform', sourceUrl: url });
        return { format: 'module', source: compiled, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

async function tryLoadHarmonyModule(fileName) {
  const fullPath = path.join(PROTOCOL_DIR, fileName);
  if (!existsSync(fullPath)) {
    return { status: 'missing_file', fileName, module: null };
  }
  await ensureProtocolHooks();
  try {
    const mod = await import(pathToFileURL(fullPath).href);
    return { status: 'loaded', fileName, module: mod };
  } catch (error) {
    return { status: 'load_error', fileName, module: null, error };
  }
}

async function findHarmonyModuleWithExport(candidateFiles, exportName) {
  for (const fileName of candidateFiles) {
    const loaded = await tryLoadHarmonyModule(fileName);
    if (loaded.status === 'loaded' && typeof loaded.module[exportName] === 'function') {
      return { fileName, module: loaded.module };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Load fixtures once (pure local fs read)
// ---------------------------------------------------------------------------
const manifestRaw = readFileSync(MANIFEST_PATH, 'utf8');
const manifest = JSON.parse(manifestRaw);

const phase1Raw = readFileSync(PHASE1_PATH, 'utf8');
const phase1 = JSON.parse(phase1Raw);

const phase2Raw = readFileSync(PHASE2_PATH, 'utf8');
const phase2 = JSON.parse(phase2Raw);

const phase3Raw = readFileSync(PHASE3_PATH, 'utf8');
const phase3 = JSON.parse(phase3Raw);

const phase4Raw = readFileSync(PHASE4_PATH, 'utf8');
const phase4 = JSON.parse(phase4Raw);

const phase5Raw = readFileSync(PHASE5_PATH, 'utf8');
const phase5 = JSON.parse(phase5Raw);

// ---------------------------------------------------------------------------
// 1. Manifest & Fixture Integrity (always strict)
// ---------------------------------------------------------------------------
test('manifest.json pins upstream SHA 73cfeaa6d59 and passes SHA-256 + count integrity', () => {
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.upstreamSha, EXPECTED_UPSTREAM_SHA);
  assert.equal(manifest.generatedBy, 'scripts/generate-upstream-golden.mjs');
  assert.equal(manifestRaw, `${JSON.stringify(manifest, null, 2)}\n`);

  assert.ok(Array.isArray(manifest.upstreamSources) && manifest.upstreamSources.length > 0);
  const sortedSources = [...manifest.upstreamSources].sort();
  assert.deepEqual(manifest.upstreamSources, sortedSources);
  assert.equal(new Set(manifest.upstreamSources).size, manifest.upstreamSources.length);
  for (const src of manifest.upstreamSources) {
    assert.ok(!src.startsWith('/') && !src.includes('..'), `invalid relative source path: ${src}`);
    assert.match(
      manifest.upstreamSourceDigests?.[src] ?? '',
      /^[0-9a-f]{64}$/,
      `missing or invalid source sha256 for ${src}`,
    );
  }

  assert.ok(Array.isArray(manifest.suites) && manifest.suites.length > 0);
  let totalCount = 0;

  for (const suite of manifest.suites) {
    const suitePath = path.join(GOLDEN_DIR, suite.file);
    assert.ok(existsSync(suitePath), `declared suite file missing: ${suite.file}`);

    const raw = readFileSync(suitePath, 'utf8');
    const parsed = JSON.parse(raw);

    assert.equal(raw, `${JSON.stringify(parsed, null, 2)}\n`, `${suite.file} must use deterministic 2-space JSON`);
    assert.equal(sha256Hex(raw), suite.sha256, `${suite.file} sha256 mismatch`);
    assert.equal(parsed.upstreamSha, manifest.upstreamSha, `${suite.file} upstreamSha mismatch`);
    assert.equal(parsed.suiteId, suite.id, `${suite.file} suiteId mismatch`);

    const recomputedCounts = {};
    let suiteTotal = 0;
    for (const [sectionName, sectionValue] of Object.entries(parsed.sections)) {
      const count = countSectionVectors(sectionValue);
      recomputedCounts[sectionName] = count;
      suiteTotal += count;
    }

    assert.deepEqual(recomputedCounts, suite.countsBySection, `${suite.file} countsBySection mismatch`);
    assert.deepEqual(recomputedCounts, parsed.countsBySection, `${suite.file} internal countsBySection mismatch`);
    assert.equal(suiteTotal, suite.vectorCount, `${suite.file} vectorCount mismatch`);
    assert.equal(suiteTotal, parsed.vectorCount, `${suite.file} internal vectorCount mismatch`);
    totalCount += suiteTotal;
  }

  assert.equal(totalCount, manifest.totalVectorCount);
});

test('golden fixtures contain zero real user secrets, emails, or machine-specific paths', () => {
  const sensitivePatterns = [
    { name: 'macOS user path', regex: /\/Users\/[A-Za-z0-9._-]+/ },
    { name: 'Linux home path', regex: /\/home\/[A-Za-z0-9._-]+/ },
    { name: 'Windows user path', regex: /[A-Z]:\\Users\\/i },
    { name: 'GitHub token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
    { name: 'API secret key', regex: /\bsk-[A-Za-z0-9]{20,}\b/ },
    { name: 'Bearer token', regex: /Bearer\s+[A-Za-z0-9._-]{20,}/ },
    { name: 'Private key PEM', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { name: 'Personal email', regex: /[A-Za-z0-9._%+-]+@(?:gmail|icloud|outlook|qq|163|hotmail)\.com/i },
  ];

  const filesToScan = [
    { name: 'manifest.json', content: manifestRaw },
    ...manifest.suites.map((suite) => ({
      name: suite.file,
      content: readFileSync(path.join(GOLDEN_DIR, suite.file), 'utf8'),
    })),
  ];

  for (const file of filesToScan) {
    for (const rule of sensitivePatterns) {
      assert.ok(
        !rule.regex.test(file.content),
        `Sensitive pattern (${rule.name}) detected in tests/upstream-golden/${file.name}`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 2. Phase 1 Vector Self-Consistency & Required Coverage (always strict)
// ---------------------------------------------------------------------------
test('phase1 canonicalDigest vectors satisfy pinned Unicode digest and structural invariants', () => {
  const vectors = phase1.sections.canonicalDigest;
  const byId = new Map(vectors.map((v) => [v.id, v]));

  assert.ok(vectors.length >= 15);
  for (const vector of vectors) {
    assert.match(vector.expected, /^[0-9a-f]{16}$/, `invalid hex digest for ${vector.id}`);
  }

  const pinned = byId.get('upstream_pinned_unicode');
  assert.ok(pinned);
  assert.deepEqual(pinned.input, { a: 1, b: { y: 'é漢', x: 'hi' } });
  assert.equal(pinned.expected, '2c7090e5b78e7f0d');
  assert.equal(byId.get('upstream_pinned_unicode_reordered_keys')?.expected, '2c7090e5b78e7f0d');

  assert.equal(byId.get('nested_key_order_a')?.expected, byId.get('nested_key_order_b')?.expected);
  assert.equal(
    byId.get('deeply_nested_reordered_a')?.expected,
    byId.get('deeply_nested_reordered_b')?.expected,
  );
  assert.notEqual(
    byId.get('array_order_forward')?.expected,
    byId.get('array_order_reversed')?.expected,
  );
  assert.equal(byId.get('primitive_undefined')?.expected, byId.get('primitive_null')?.expected);
  assert.equal(
    byId.get('object_undefined_property_omitted')?.expected,
    byId.get('object_without_undefined_property')?.expected,
  );
  assert.equal(
    byId.get('array_undefined_element_as_null')?.expected,
    byId.get('array_null_element')?.expected,
  );
});

test('phase1 changedFileKind vectors cover >=25 paths and all required edge cases', () => {
  const classify = phase1.sections.changedFileKind.classify;
  assert.ok(classify.length >= 25, `expected >= 25 paths, got ${classify.length}`);

  const byPath = new Map(classify.map((v) => [v.path, v]));
  assert.equal(byPath.size, classify.length, 'duplicate paths in changedFileKind.classify');

  const requiredExpectations = [
    ['test.js', 'tests'],
    ['spec.ts', 'tests'],
    ['tests.py', 'tests'],
    ['src/a.cy.ts', 'tests'],
    ['src/a.test-d.ts', 'tests'],
    ['src/Latest.java', 'code'],
    ['src/FooTest.java', 'tests'],
    ['pnpm-lock.yaml', 'generated'],
    ['src/__mocks__/user.ts', 'mocks'],
    ['README.md', 'docs'],
    ['CMakeLists.txt', 'code'],
    ['src/index.ts', 'code'],
    ['src/foo_spec.rb', 'tests'],
    ['conftest.py', 'tests'],
    ['vitest.setup.ts', 'tests'],
  ];

  for (const [filePath, expectedKind] of requiredExpectations) {
    const entry = byPath.get(filePath);
    assert.ok(entry, `missing required changedFileKind path: ${filePath}`);
    assert.equal(entry.expectedKind, expectedKind, `unexpected kind for ${filePath}`);
  }

  const kindsSeen = new Set();
  for (const entry of classify) {
    kindsSeen.add(entry.expectedKind);
    assert.equal(
      entry.expectedIsTest,
      entry.expectedKind === 'tests' || entry.expectedKind === 'mocks',
      `isTestChangedFile invariant failed for ${entry.path}`,
    );
  }
  assert.deepEqual(
    [...kindsSeen].sort(),
    ['code', 'docs', 'generated', 'mocks', 'tests'],
    'all 5 ChangedFileKind buckets must be covered',
  );

  for (const summary of phase1.sections.changedFileKind.summarize) {
    const totalInAdd = summary.files.reduce((acc, f) => acc + f.additions, 0);
    const totalInDel = summary.files.reduce((acc, f) => acc + f.deletions, 0);
    const totalOutAdd = Object.values(summary.expected).reduce((acc, b) => acc + b.additions, 0);
    const totalOutDel = Object.values(summary.expected).reduce((acc, b) => acc + b.deletions, 0);
    assert.equal(totalOutAdd, totalInAdd);
    assert.equal(totalOutDel, totalInDel);
  }
});

test('phase1 scheduledTask vectors cover all reportedScheduledRunStatus combinations', () => {
  const vectors = phase1.sections.scheduledTask.reportedScheduledRunStatus;
  const byId = new Map(vectors.map((v) => [v.id, v]));

  assert.equal(byId.get('succeeded_queued_true')?.expected, 'queued');
  assert.equal(byId.get('succeeded_in_progress_true')?.expected, 'running');
  assert.equal(byId.get('succeeded_queued_precedes_in_progress')?.expected, 'queued');
  assert.equal(byId.get('succeeded_plain')?.expected, 'succeeded');
  assert.equal(byId.get('failed_plain')?.expected, 'failed');
  assert.equal(byId.get('failed_ignores_queued_and_in_progress')?.expected, 'failed');
  assert.equal(byId.get('running_plain')?.expected, 'running');
  assert.equal(byId.get('never_plain')?.expected, 'never');
});

test('phase1 agentAwareness vectors cover all 6 behavioral rules and tie-breaking invariants', () => {
  const { projectThreadAwarenessV2, subagentUserWait, turnItemCanChangeUserWait } =
    phase1.sections.agentAwareness;

  const rulesCovered = new Set([
    ...projectThreadAwarenessV2.map((v) => v.rule),
    ...subagentUserWait.map((v) => v.rule),
  ]);
  for (const rule of [
    'R1_quiet',
    'R2_delegatedFrom',
    'R3_subagentUserWait',
    'R4_sideChatNeedsUserAction',
    'R5_priority',
    'R6_backgroundWaitKey',
  ]) {
    assert.ok(rulesCovered.has(rule), `missing agentAwareness rule coverage: ${rule}`);
  }

  const projById = new Map(projectThreadAwarenessV2.map((v) => [v.id, v]));
  const subById = new Map(subagentUserWait.map((v) => [v.id, v]));

  // Rule 1
  assert.equal(projById.get('r1_quiet_suppresses_completed')?.expected, null);
  assert.equal(projById.get('r1_quiet_preserves_user_input_request')?.expected?.phase, 'waiting_for_input');

  // Rule 2
  assert.equal(projById.get('r2_delegated_suppresses_completed')?.expected, null);
  assert.equal(projById.get('r2_delegated_suppresses_failed')?.expected, null);
  assert.equal(projById.get('r2_delegated_null_still_reports_completed')?.expected?.phase, 'completed');
  assert.equal(projById.get('r2_delegated_preserves_user_input')?.expected?.phase, 'waiting_for_input');

  // Rule 3
  assert.deepEqual(subById.get('r3_subagent_user_only_input_survives_after_run_ends')?.expected, {
    id: 'req-link-card',
    waitsForInput: true,
  });
  assert.equal(subById.get('r3_provider_native_subagent_excluded_even_with_user_only_and_bg')?.expected, null);

  // Rule 4
  assert.deepEqual(subById.get('r4_side_chat_bubbles_background_needs_user_action')?.expected, {
    id: 'background:login',
    waitsForInput: true,
  });
  assert.equal(subById.get('r4_side_chat_ignores_command_approval_request')?.expected, null);
  assert.equal(subById.get('r4_side_chat_ignores_user_only_input_request')?.expected, null);

  // Rule 5
  assert.equal(
    projById.get('r5_own_approval_beats_background_and_subagent')?.expected?.phase,
    'waiting_for_approval',
  );
  assert.equal(
    projById.get('r5_own_background_wait_beats_subagent_approval')?.expected?.phase,
    'waiting_for_input',
  );
  assert.equal(
    projById.get('r5_subagent_approval_beats_parent_running')?.expected?.phase,
    'waiting_for_approval',
  );

  // Rule 6 (order-independent tie-breaker + dated vs undated format)
  assert.equal(projById.get('r6_top_level_background_undated')?.expectedBackgroundWaitId, 'background:device-login');
  assert.equal(
    projById.get('r6_top_level_background_tiebreak_lexicographic_ab')?.expectedBackgroundWaitId,
    'background:task-b@2026-06-01T12:30:00.000Z',
  );
  assert.equal(
    projById.get('r6_top_level_background_tiebreak_lexicographic_ab')?.expectedBackgroundWaitId,
    projById.get('r6_top_level_background_tiebreak_lexicographic_ba')?.expectedBackgroundWaitId,
  );
  assert.deepEqual(subById.get('r6_subagent_background_same_timestamp_tiebreak_ab')?.expected, {
    id: 'background:task-b@2026-06-01T12:30:00.000Z',
    waitsForInput: true,
  });
  assert.deepEqual(
    subById.get('r6_subagent_background_same_timestamp_tiebreak_ab')?.expected,
    subById.get('r6_subagent_background_same_timestamp_tiebreak_ba')?.expected,
  );
  assert.deepEqual(subById.get('r6_subagent_background_undated_key')?.expected, {
    id: 'background:login',
    waitsForInput: true,
  });

  assert.ok(turnItemCanChangeUserWait.length >= 5);
});

test('phase1 rpcPermissions vectors cover all required RPC, settings patch, and project mutation rules', () => {
  const {
    clientRpcRequiredScopes,
    requiredScopesForServerSettingsPatch,
    requiredScopesForProjectMutation,
  } = phase1.sections.rpcPermissions;

  const methodsSeen = new Set(clientRpcRequiredScopes.map((v) => v.method));
  for (const method of [
    'guestShare.create',
    'server.checkSecretSource',
    'secrets.storePasted',
    'mcpGateway.signIn.start',
    'threadHandoff.start',
    'git.preparePullRequestThread',
    'git.runStackedAction',
    'peerLinks.pairLink',
  ]) {
    assert.ok(methodsSeen.has(method), `missing clientRpcRequiredScopes coverage for ${method}`);
  }

  const rpcById = new Map(clientRpcRequiredScopes.map((v) => [v.id, v]));
  assert.deepEqual(rpcById.get('guest_share_create')?.expectedScopes, [
    'access:write',
    'orchestration:read',
  ]);
  assert.deepEqual(rpcById.get('server_check_secret_source')?.expectedScopes, [
    'settings:write',
    'providers:manage',
  ]);
  assert.deepEqual(rpcById.get('git_prepare_pr_thread_worktree_with_thread')?.expectedScopes, [
    'source-control:write',
    'orchestration:operate',
  ]);
  assert.deepEqual(rpcById.get('git_run_stacked_action_create_pr_with_thread')?.expectedScopes, [
    'source-control:write',
    'orchestration:read',
  ]);
  assert.deepEqual(rpcById.get('peer_links_pair_link_full_access')?.expectedScopes, [
    'access:write',
    'orchestration:read',
    'orchestration:operate',
    'settings:write',
    'source-control:write',
  ]);

  const patchById = new Map(requiredScopesForServerSettingsPatch.map((v) => [v.id, v]));
  assert.deepEqual(patchById.get('normal_setting_only')?.expectedScopes, ['settings:write']);
  assert.deepEqual(patchById.get('provider_instances_only')?.expectedScopes, ['providers:manage']);
  assert.deepEqual(patchById.get('require_connect_device_approval_only')?.expectedScopes, [
    'access:write',
  ]);
  assert.deepEqual(patchById.get('enable_preview_tunnel_only')?.expectedScopes, ['access:write']);
  assert.deepEqual(patchById.get('mcp_servers_only')?.expectedScopes, ['providers:manage']);
  assert.deepEqual(
    patchById.get('project_settings_overrides_mcp_toggle_without_transport')?.expectedScopes,
    ['settings:write'],
  );
  assert.deepEqual(
    patchById.get('project_settings_overrides_mcp_server_with_transport')?.expectedScopes,
    ['settings:write', 'providers:manage'],
  );
  assert.deepEqual(patchById.get('normal_setting_carrying_secret_reference')?.expectedScopes, [
    'settings:write',
    'providers:manage',
  ]);
  assert.deepEqual(patchById.get('default_project_scripts')?.expectedScopes, [
    'settings:write',
    'orchestration:operate',
  ]);
  assert.deepEqual(
    patchById.get('secret_providers_delete_null_requires_settings_and_providers')?.expectedScopes,
    ['settings:write', 'providers:manage'],
  );

  const mutById = new Map(requiredScopesForProjectMutation.map((v) => [v.id, v]));
  assert.deepEqual(mutById.get('project_delete')?.expectedScopes, ['orchestration:operate']);
  assert.deepEqual(mutById.get('project_update_without_scripts')?.expectedScopes, [
    'orchestration:operate',
  ]);
  assert.deepEqual(mutById.get('project_update_with_scripts')?.expectedScopes, [
    'orchestration:operate',
    'settings:write',
  ]);
  assert.deepEqual(mutById.get('project_create_with_scripts')?.expectedScopes, [
    'orchestration:operate',
    'settings:write',
  ]);
});

// ---------------------------------------------------------------------------
// 3. Harmony Implementation Parity Helpers (ready for Batch 8A/8B strict gate)
// ---------------------------------------------------------------------------

/**
 * Compares Harmony's `canonicalJsonDigest` against all golden canonicalDigest vectors.
 */
export function collectCanonicalDigestDiffs(vectors, mod, undefinedSentinel, tracker) {
  const diffs = [];
  for (const vector of vectors) {
    const input = vector.usesUndefinedSentinel
      ? materializeUndefined(vector.input, undefinedSentinel)
      : vector.input;
    const actual = mod.canonicalJsonDigest(input);
    if (tracker) tracker.consumed += 1;
    if (actual !== vector.expected) {
      diffs.push({ id: vector.id, actual, expected: vector.expected });
    }
  }
  return diffs;
}

/**
 * Compares Harmony's `R5.ts` (`classifyChangedFile`, `isTestChangedFile`, and
 * `summarizeChangedFiles`) against all golden changedFileKind vectors with zero silent skips.
 */
export function collectChangedFileKindDiffs(section, mod, tracker) {
  const diffs = [];
  for (const vector of section.classify) {
    const actualKind = mod.classifyChangedFile(vector.path);
    const actualIsTest = mod.isTestChangedFile(vector.path);
    if (tracker) tracker.consumed += 1;
    if (actualKind !== vector.expectedKind) {
      diffs.push({
        id: `classify:${vector.path}`,
        actual: actualKind,
        expected: vector.expectedKind,
      });
    }
    if (actualIsTest !== vector.expectedIsTest) {
      diffs.push({
        id: `isTest:${vector.path}`,
        actual: actualIsTest,
        expected: vector.expectedIsTest,
      });
    }
  }
  for (const summary of section.summarize) {
    const actual = mod.summarizeChangedFiles(summary.files);
    if (tracker) tracker.consumed += 1;
    if (JSON.stringify(actual) !== JSON.stringify(summary.expected)) {
      diffs.push({ id: `summarize:${summary.id}`, actual, expected: summary.expected });
    }
  }
  return diffs;
}

/**
 * Compares Harmony's `ScheduledTasks.ts` (`reportedScheduledRunStatus`) against all golden vectors.
 */
export function collectScheduledTaskDiffs(section, mod, tracker) {
  const diffs = [];
  for (const vector of section.reportedScheduledRunStatus) {
    const actual = mod.reportedScheduledRunStatus(vector.input);
    if (tracker) tracker.consumed += 1;
    if (actual !== vector.expected) {
      diffs.push({ id: vector.id, actual, expected: vector.expected });
    }
  }
  return diffs;
}

/**
 * Compares Harmony's `Awareness.ts` (`projectThreadAwareness`, `subagentUserWait`,
 * and `turnItemCanChangeUserWait`) against all golden vectors with zero silent skips.
 */
export function collectAgentAwarenessDiffs(section, mod, tracker) {
  const diffs = [];

  for (const vector of section.projectThreadAwarenessV2) {
    const rawThread = {
      projectId: 'proj-synth',
      latestRunId: 'run-synth-1',
      latestRunCompletedAt: '',
      archivedAt: '',
      deletedAt: '',
      snoozedAt: '',
      snoozedUntil: '',
      pendingGuestMessageCount: 0,
      creationSource: 'web',
      ...vector.input.thread,
    };
    const thread = mod.awarenessThreadFromRaw(rawThread);
    const sub = vector.input.pendingSubagentRequest
      ? {
          requestId: vector.input.pendingSubagentRequest.requestId,
          updatedAt: vector.input.pendingSubagentRequest.updatedAt,
          waitsForInput: vector.input.pendingSubagentRequest.waitsForInput === true,
          childThreadId: 'child-synth-1',
        }
      : null;

    const actual = mod.projectThreadAwareness({
      environmentId: vector.input.environmentId,
      projectTitle: vector.input.project.title,
      thread,
      pendingSubagentRequest: sub,
    });
    if (tracker) tracker.consumed += 1;

    if (vector.expected === null) {
      if (actual !== null) {
        diffs.push({ id: `project:${vector.id}`, actual: actual.phase, expected: null });
      }
      continue;
    }

    if (actual === null) {
      diffs.push({
        id: `project:${vector.id}`,
        actual: null,
        expected: vector.expected.phase,
      });
      continue;
    }

    const coreActual = {
      environmentId: actual.environmentId,
      threadId: actual.threadId,
      projectTitle: actual.projectTitle,
      threadTitle: actual.threadTitle,
      phase: actual.phase,
      headline: actual.headline,
      detail: actual.detail,
      modelTitle: actual.modelTitle,
    };
    const coreExpected = {
      environmentId: vector.expected.environmentId,
      threadId: vector.expected.threadId,
      projectTitle: vector.expected.projectTitle,
      threadTitle: vector.expected.threadTitle,
      phase: vector.expected.phase,
      headline: vector.expected.headline,
      detail: vector.expected.detail ?? '',
      modelTitle: vector.expected.modelTitle,
    };

    if (JSON.stringify(coreActual) !== JSON.stringify(coreExpected)) {
      diffs.push({ id: `project:${vector.id}`, actual: coreActual, expected: coreExpected });
      continue;
    }

    // Verify child-driven updatedAt propagation when child request drives the wait.
    const hasOwnWait =
      (vector.input.thread.pendingRuntimeRequest !== null &&
        vector.input.thread.pendingRuntimeRequest.kind !== 'auth_refresh') ||
      (vector.input.thread.pendingBackgroundTasks ?? []).some((t) => t.needsUserAction === true);
    if (!hasOwnWait && actual.updatedAt !== vector.expected.updatedAt) {
      diffs.push({
        id: `project:${vector.id}:updatedAt`,
        actual: actual.updatedAt,
        expected: vector.expected.updatedAt,
      });
    }

    if (vector.expectedBackgroundWaitId !== undefined) {
      if (actual.requestId !== vector.expectedBackgroundWaitId) {
        diffs.push({
          id: `project:${vector.id}:backgroundWaitId`,
          actual: actual.requestId,
          expected: vector.expectedBackgroundWaitId,
        });
      }
    }
  }

  // Subagent / side-chat user wait parity
  for (const vector of section.subagentUserWait) {
    const childRaw = {
      id: 'child-synth-1',
      projectId: 'proj-synth',
      title: 'Child Thread',
      status: vector.input.activityRunStatus ?? 'completed',
      latestRunId: 'run-child-1',
      latestRunCompletedAt: '',
      latestRunStopRequested: false,
      latestRunBackgroundWake: false,
      settledOverride: null,
      archivedAt: '',
      deletedAt: '',
      updatedAt: '2026-06-01T12:00:00.000Z',
      snoozedAt: '',
      snoozedUntil: '',
      pendingGuestMessageCount: 0,
      modelSelection: { instanceId: 'codex', model: 'gpt-5.4' },
      ...vector.input,
    };
    const childThread = mod.awarenessThreadFromRaw(childRaw);
    const actual = mod.subagentUserWait(childThread);
    if (tracker) tracker.consumed += 1;

    if (JSON.stringify(actual) !== JSON.stringify(vector.expected)) {
      diffs.push({ id: `subagentUserWait:${vector.id}`, actual, expected: vector.expected });
    }
  }

  for (const item of section.turnItemCanChangeUserWait) {
    const actual = mod.turnItemCanChangeUserWait({ type: item.type });
    if (tracker) tracker.consumed += 1;
    if (actual !== item.expected) {
      diffs.push({
        id: `turnItemCanChangeUserWait:${item.type}`,
        actual,
        expected: item.expected,
      });
    }
  }

  return diffs;
}

/**
 * Compares Harmony's `RpcPermissions.ts` (`clientRpcRequiredScopes`,
 * `requiredScopesForServerSettingsPatch`, `requiredScopesForProjectMutation`)
 * against all golden rpcPermissions vectors.
 */
export function collectRpcPermissionsDiffs(section, mod, tracker) {
  const diffs = [];

  for (const vector of section.clientRpcRequiredScopes) {
    const actual = [...mod.clientRpcRequiredScopes(vector.method, vector.input)];
    if (tracker) tracker.consumed += 1;
    if (JSON.stringify(actual) !== JSON.stringify(vector.expectedScopes)) {
      diffs.push({
        id: `clientRpc:${vector.id}`,
        actual,
        expected: vector.expectedScopes,
      });
    }
  }

  for (const vector of section.requiredScopesForServerSettingsPatch) {
    const actual = [...mod.requiredScopesForServerSettingsPatch(vector.patch)];
    if (tracker) tracker.consumed += 1;
    if (JSON.stringify(actual) !== JSON.stringify(vector.expectedScopes)) {
      diffs.push({
        id: `settingsPatch:${vector.id}`,
        actual,
        expected: vector.expectedScopes,
      });
    }
  }

  for (const vector of section.requiredScopesForProjectMutation) {
    const actual = [...mod.requiredScopesForProjectMutation(vector.mutation)];
    if (tracker) tracker.consumed += 1;
    if (JSON.stringify(actual) !== JSON.stringify(vector.expectedScopes)) {
      diffs.push({
        id: `projectMutation:${vector.id}`,
        actual,
        expected: vector.expectedScopes,
      });
    }
  }

  return diffs;
}

function finalizeParityCheck(t, label, diffs, totalVectors) {
  if (diffs.length === 0) return;
  const preview = diffs
    .slice(0, 5)
    .map(
      (d) =>
        `  - ${d.id}: actual=${JSON.stringify(d.actual)} expected=${JSON.stringify(d.expected)}`,
    )
    .join('\n');
  const summary =
    `${label}: ${diffs.length}/${totalVectors} golden mismatch(es)\n${preview}` +
    (diffs.length > 5 ? `\n  ... and ${diffs.length - 5} more` : '');

  if (STRICT_HARMONY_PARITY) {
    assert.fail(summary);
  }
  t.skip(
    `pre-integration (${diffs.length}/${totalVectors} pending Batch 8A/8B sync; ` +
      `set STRICT_HARMONY_PARITY = true or HARMONY_GOLDEN_STRICT=1 to enforce)`,
  );
}

function handleMissingExport(t, label, detail) {
  if (STRICT_HARMONY_PARITY) {
    assert.fail(`${label} missing required Harmony implementation: ${detail}`);
  }
  t.skip(
    `${detail} (awaiting Batch 8A/8B merge; set STRICT_HARMONY_PARITY = true or HARMONY_GOLDEN_STRICT=1 to enforce)`,
  );
}

// ---------------------------------------------------------------------------
// 4. Harmony Parity Tests (strict zero-skip coverage tracking)
// ---------------------------------------------------------------------------
const consumedBySection = {};

test('Harmony parity: canonicalDigest (CanonicalDigest.ts / Settings.ts / Wire.ts)', async (t) => {
  const found = await findHarmonyModuleWithExport(
    ['CanonicalDigest.ts', 'ServerConfig.ts', 'Capabilities.ts', 'Settings.ts', 'Wire.ts', 'Core.ts'],
    'canonicalJsonDigest',
  );
  if (!found) {
    handleMissingExport(t, 'canonicalDigest', 'canonicalJsonDigest export not yet present');
    return;
  }
  const vectors = phase1.sections.canonicalDigest;
  const tracker = { consumed: 0 };
  const diffs = collectCanonicalDigestDiffs(vectors, found.module, phase1.undefinedSentinel, tracker);
  consumedBySection.canonicalDigest = tracker.consumed;
  if (STRICT_HARMONY_PARITY) {
    assert.equal(tracker.consumed, phase1.countsBySection.canonicalDigest);
  }
  finalizeParityCheck(t, `canonicalDigest (${found.fileName})`, diffs, tracker.consumed);
});

test('Harmony parity: changedFileKind (R5.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('R5.ts');
  if (
    loaded.status !== 'loaded' ||
    typeof loaded.module.classifyChangedFile !== 'function' ||
    typeof loaded.module.isTestChangedFile !== 'function' ||
    typeof loaded.module.summarizeChangedFiles !== 'function'
  ) {
    handleMissingExport(
      t,
      'changedFileKind',
      'R5.ts classifyChangedFile / isTestChangedFile / summarizeChangedFiles exports missing',
    );
    return;
  }
  const section = phase1.sections.changedFileKind;
  // Direct R5.summarizeChangedFiles verification (empty + all golden summary vectors)
  assert.deepEqual(loaded.module.summarizeChangedFiles([]), {
    code: { additions: 0, deletions: 0 },
    tests: { additions: 0, deletions: 0 },
    mocks: { additions: 0, deletions: 0 },
    generated: { additions: 0, deletions: 0 },
    docs: { additions: 0, deletions: 0 },
  });
  const tracker = { consumed: 0 };
  const diffs = collectChangedFileKindDiffs(section, loaded.module, tracker);
  consumedBySection.changedFileKind = tracker.consumed;
  if (STRICT_HARMONY_PARITY) {
    assert.equal(tracker.consumed, section.classify.length + section.summarize.length);
    assert.equal(tracker.consumed, phase1.countsBySection.changedFileKind);
  }
  finalizeParityCheck(t, 'changedFileKind (R5.ts)', diffs, tracker.consumed);
});

test('Harmony parity: scheduledTask (ScheduledTasks.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('ScheduledTasks.ts');
  if (
    loaded.status !== 'loaded' ||
    typeof loaded.module.reportedScheduledRunStatus !== 'function'
  ) {
    handleMissingExport(
      t,
      'scheduledTask',
      'ScheduledTasks.ts reportedScheduledRunStatus export not yet present',
    );
    return;
  }
  const section = phase1.sections.scheduledTask;
  const tracker = { consumed: 0 };
  const diffs = collectScheduledTaskDiffs(section, loaded.module, tracker);
  consumedBySection.scheduledTask = tracker.consumed;
  if (STRICT_HARMONY_PARITY) {
    assert.equal(tracker.consumed, phase1.countsBySection.scheduledTask);
  }
  finalizeParityCheck(t, 'scheduledTask (ScheduledTasks.ts)', diffs, tracker.consumed);
});

test('Harmony parity: agentAwareness (Awareness.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('Awareness.ts');
  if (
    loaded.status !== 'loaded' ||
    typeof loaded.module.projectThreadAwareness !== 'function' ||
    typeof loaded.module.awarenessThreadFromRaw !== 'function' ||
    typeof loaded.module.subagentUserWait !== 'function' ||
    typeof loaded.module.turnItemCanChangeUserWait !== 'function'
  ) {
    handleMissingExport(
      t,
      'agentAwareness',
      'Awareness.ts projectThreadAwareness / awarenessThreadFromRaw / subagentUserWait / turnItemCanChangeUserWait exports missing',
    );
    return;
  }
  const section = phase1.sections.agentAwareness;
  const tracker = { consumed: 0 };
  const diffs = collectAgentAwarenessDiffs(section, loaded.module, tracker);
  consumedBySection.agentAwareness = tracker.consumed;
  if (STRICT_HARMONY_PARITY) {
    assert.equal(
      tracker.consumed,
      section.projectThreadAwarenessV2.length +
        section.subagentUserWait.length +
        section.turnItemCanChangeUserWait.length,
    );
    assert.equal(tracker.consumed, phase1.countsBySection.agentAwareness);
  }
  finalizeParityCheck(t, 'agentAwareness (Awareness.ts)', diffs, tracker.consumed);
});

test('Harmony parity: rpcPermissions (RpcPermissions.ts)', async (t) => {
  const found = await findHarmonyModuleWithExport(
    ['RpcPermissions.ts', 'ClientRpcPermissions.ts', 'Settings.ts', 'Wire.ts'],
    'clientRpcRequiredScopes',
  );
  if (
    !found ||
    typeof found.module.requiredScopesForServerSettingsPatch !== 'function' ||
    typeof found.module.requiredScopesForProjectMutation !== 'function'
  ) {
    handleMissingExport(
      t,
      'rpcPermissions',
      'RpcPermissions.ts required scope exports not yet present',
    );
    return;
  }
  const section = phase1.sections.rpcPermissions;
  const tracker = { consumed: 0 };
  const diffs = collectRpcPermissionsDiffs(section, found.module, tracker);
  consumedBySection.rpcPermissions = tracker.consumed;
  if (STRICT_HARMONY_PARITY) {
    assert.equal(tracker.consumed, phase1.countsBySection.rpcPermissions);
  }
  finalizeParityCheck(t, `rpcPermissions (${found.fileName})`, diffs, tracker.consumed);
});

test('Harmony parity: Phase 2 shellWire (ShellWire.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('ShellWire.ts');
  assert.equal(loaded.status, 'loaded', 'ShellWire.ts must load');
  const { expandCompactShellStreamItem } = loaded.module;
  const vectors = phase2.sections.shellWire;
  let consumed = 0;
  for (const vector of vectors) {
    consumed += 1;
    const actual = expandCompactShellStreamItem(structuredClone(vector.wire));
    assert.deepEqual(actual, vector.expected, `shellWire mismatch for ${vector.id}`);
  }
  consumedBySection['phase2.shellWire'] = consumed;
  assert.equal(consumed, phase2.countsBySection.shellWire);
});

test('Harmony parity: Phase 2 serverConfigWire (ServerConfigWire.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('ServerConfigWire.ts');
  assert.equal(loaded.status, 'loaded', 'ServerConfigWire.ts must load');
  const {
    serverConfigSnapshotDigest,
    expandCompactServerConfig,
    expandSnapshotUnchangedConfig,
    applyServerSettingsWirePatch,
  } = loaded.module;
  const section = phase2.sections.serverConfigWire;
  let consumed = 0;

  for (const v of section.snapshotDigest) {
    consumed += 1;
    assert.equal(
      serverConfigSnapshotDigest(structuredClone(v.input)),
      v.expected,
      `serverConfigSnapshotDigest mismatch for ${v.id}`,
    );
  }
  for (const v of section.compactServerConfig) {
    consumed += 1;
    assert.deepEqual(
      expandCompactServerConfig(structuredClone(v.wire)),
      v.expected,
      `expandCompactServerConfig mismatch for ${v.id}`,
    );
  }
  for (const v of section.snapshotUnchanged) {
    consumed += 1;
    assert.deepEqual(
      expandSnapshotUnchangedConfig(structuredClone(v.cached), structuredClone(v.event)),
      v.expected,
      `expandSnapshotUnchangedConfig mismatch for ${v.id}`,
    );
  }
  for (const v of section.settingsWirePatch) {
    consumed += 1;
    assert.deepEqual(
      applyServerSettingsWirePatch(
        structuredClone(v.base),
        structuredClone(v.patch),
        structuredClone(v.defaults),
      ),
      v.expected,
      `applyServerSettingsWirePatch mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase2.serverConfigWire'] = consumed;
  assert.equal(consumed, phase2.countsBySection.serverConfigWire);
});

test('Harmony parity: Phase 2 hostPressure (HostPressure.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('HostPressure.ts');
  assert.equal(loaded.status, 'loaded', 'HostPressure.ts must load');
  const {
    worstHostPressureLevel,
    severeHostPressureKinds,
    hostPressureRanking,
    hostPressureWarningKinds,
    hostPressureCulprit,
  } = loaded.module;
  const vectors = phase2.sections.hostPressure;
  let consumed = 0;
  for (const v of vectors) {
    consumed += 1;
    assert.equal(worstHostPressureLevel(v.pressure), v.expected.worstLevel, `${v.id}.worstLevel`);
    assert.deepEqual(severeHostPressureKinds(v.pressure), v.expected.severeKinds, `${v.id}.severeKinds`);
    assert.equal(hostPressureRanking(v.pressure), v.expected.ranking, `${v.id}.ranking`);
    assert.deepEqual(hostPressureWarningKinds(v.pressure), v.expected.warningKinds, `${v.id}.warningKinds`);
    assert.deepEqual(hostPressureCulprit(v.pressure, v.threadId), v.expected.culprit, `${v.id}.culprit`);
  }
  consumedBySection['phase2.hostPressure'] = consumed;
  assert.equal(consumed, phase2.countsBySection.hostPressure);
});

test('Harmony parity: Phase 2 socketAckWindow (Wire.ts)', async (t) => {
  const loaded = await tryLoadHarmonyModule('Wire.ts');
  assert.equal(loaded.status, 'loaded', 'Wire.ts must load');
  const { parseSocketAckWindow, isByteWindowedRpcMethod } = loaded.module;
  const section = phase2.sections.socketAckWindow;
  let consumed = 0;
  for (const v of section.parseSocketAckWindow) {
    consumed += 1;
    assert.equal(
      parseSocketAckWindow(materializeUndefined(v.input, phase2.undefinedSentinel)),
      v.expected,
      `parseSocketAckWindow mismatch for ${v.id}`,
    );
  }
  for (const v of section.byteWindowedMethods) {
    consumed += 1;
    assert.equal(
      isByteWindowedRpcMethod(v.method),
      v.expected,
      `isByteWindowedRpcMethod mismatch for ${v.method}`,
    );
  }
  consumedBySection['phase2.socketAckWindow'] = consumed;
  assert.equal(consumed, phase2.countsBySection.socketAckWindow);
});

test('Harmony parity: Phase 3 hostRequest (RelayHostRequests.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('RelayHostRequests.ts');
  assert.equal(loaded.status, 'loaded', 'RelayHostRequests.ts must load');
  const {
    hostKeyThumbprint,
    hostRequestCode,
    maskHostRequestAddress,
    hostRequestAddressDigest,
  } = loaded.module;
  const section = phase3.sections.hostRequest;
  let consumed = 0;

  for (const v of section.hostKeyThumbprint) {
    consumed += 1;
    assert.equal(hostKeyThumbprint(v.pem), v.expected, `hostKeyThumbprint mismatch for ${v.id}`);
  }
  for (const v of section.hostRequestCode) {
    consumed += 1;
    assert.equal(
      hostRequestCode(v.requestId, v.hostKeyThumbprint),
      v.expected,
      `hostRequestCode mismatch for ${v.id}`,
    );
  }
  for (const v of section.maskHostRequestAddress) {
    consumed += 1;
    assert.equal(
      maskHostRequestAddress(v.address),
      v.expected,
      `maskHostRequestAddress mismatch for ${v.id}`,
    );
  }
  for (const v of section.hostRequestAddressDigest) {
    consumed += 1;
    assert.equal(
      hostRequestAddressDigest(v.address),
      v.expected,
      `hostRequestAddressDigest mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase3.hostRequest'] = consumed;
  assert.equal(consumed, phase3.countsBySection.hostRequest);
});

test('Harmony parity: Phase 3 agentTools (AgentTools.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('AgentTools.ts');
  assert.equal(loaded.status, 'loaded', 'AgentTools.ts must load');
  const {
    suggestMcpServerName,
    isSuggestedMcpServerName,
    mcpServerTransportSummary,
    isSkillDisabled,
    isT3McpServer,
    isAgentMcpServerOff,
    threadToolOverridesEqual,
    applyThreadToolOverrides,
  } = loaded.module;
  const section = phase3.sections.agentTools;
  let consumed = 0;

  for (const v of section.suggestName) {
    consumed += 1;
    assert.equal(
      suggestMcpServerName(v.name, new Set(v.taken)),
      v.expected,
      `suggestMcpServerName mismatch for ${v.id}`,
    );
    assert.equal(
      isSuggestedMcpServerName(v.name, v.expected),
      v.expectedIsSuggested,
      `isSuggestedMcpServerName mismatch for ${v.id}`,
    );
    assert.equal(
      isSuggestedMcpServerName('t3-code', 't3-code'),
      v.expectedReservedRejected,
      `reserved rejected mismatch for ${v.id}`,
    );
  }
  for (const v of section.transportSummary) {
    consumed += 1;
    assert.equal(
      mcpServerTransportSummary(v.transport),
      v.expected,
      `mcpServerTransportSummary mismatch for ${v.id}`,
    );
  }
  for (const v of section.agentMcpCheck) {
    consumed += 1;
    assert.equal(
      isT3McpServer(v.settings.mcpServers, v.settings.projectSettingsOverrides, v.name),
      v.expectedIsT3McpServer,
      `isT3McpServer mismatch for ${v.id}`,
    );
    assert.equal(
      isAgentMcpServerOff(
        v.settings.disabledAgentMcpServers,
        v.settings.mcpServers,
        v.settings.projectSettingsOverrides,
        v.name,
      ),
      v.expectedIsAgentMcpServerOff,
      `isAgentMcpServerOff mismatch for ${v.id}`,
    );
  }
  for (const v of section.skillDisabled) {
    consumed += 1;
    assert.equal(
      isSkillDisabled(v.disabledSkills, v.name),
      v.expected,
      `isSkillDisabled mismatch for ${v.id}`,
    );
  }
  for (const v of section.overridesEqual) {
    consumed += 1;
    assert.equal(
      threadToolOverridesEqual(
        materializeUndefined(v.left, phase3.undefinedSentinel),
        materializeUndefined(v.right, phase3.undefinedSentinel),
      ),
      v.expected,
      `threadToolOverridesEqual mismatch for ${v.id}`,
    );
  }
  for (const v of section.applyOverrides) {
    consumed += 1;
    assert.deepEqual(
      applyThreadToolOverrides(
        structuredClone(v.effective.mcpServers),
        structuredClone(v.effective.disabledSkills),
        structuredClone(v.overrides),
      ),
      v.expected,
      `applyThreadToolOverrides mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase3.agentTools'] = consumed;
  assert.equal(consumed, phase3.countsBySection.agentTools);
});

test('Harmony parity: Phase 3 missingWorkspacePath (ThreadHandoff.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('ThreadHandoff.ts');
  assert.equal(loaded.status, 'loaded', 'ThreadHandoff.ts must load');
  const { missingWorkspacePath } = loaded.module;
  const vectors = phase3.sections.missingWorkspacePath;
  let consumed = 0;
  for (const v of vectors) {
    consumed += 1;
    assert.equal(
      missingWorkspacePath(v.message),
      materializeUndefined(v.expected, phase3.undefinedSentinel),
      `missingWorkspacePath mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase3.missingWorkspacePath'] = consumed;
  assert.equal(consumed, phase3.countsBySection.missingWorkspacePath);
});

test('Harmony parity: Phase 3 secretRequestPageUrl (PastedSecrets.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('PastedSecrets.ts');
  assert.equal(loaded.status, 'loaded', 'PastedSecrets.ts must load');
  const { secretRequestPageUrl } = loaded.module;
  const vectors = phase3.sections.secretRequestPageUrl;
  let consumed = 0;
  for (const v of vectors) {
    consumed += 1;
    const actual = secretRequestPageUrl(v.value);
    assert.equal(actual !== null, v.expectedValid, `secretRequestPageUrl validity mismatch for ${v.id}`);
    if (v.expectedValid && actual !== null) {
      const parsed = new URL(actual);
      assert.equal(parsed.protocol, v.expectedProtocol, `protocol mismatch for ${v.id}`);
      assert.equal(parsed.host, v.expectedHost, `host mismatch for ${v.id}`);
    }
  }
  consumedBySection['phase3.secretRequestPageUrl'] = consumed;
  assert.equal(consumed, phase3.countsBySection.secretRequestPageUrl);
});

test('Harmony parity: Phase 4 delimitedPreview (FilePreview.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('FilePreview.ts');
  assert.equal(loaded.status, 'loaded', 'FilePreview.ts must load');
  const { filePreviewDelimiter, parseDelimitedPreviewStrict } = loaded.module;
  const section = phase4.sections.delimitedPreview;
  let consumed = 0;
  for (const v of section.fileDelimiter) {
    consumed += 1;
    assert.equal(
      filePreviewDelimiter(v.file.name, v.file.mimeType),
      v.expected,
      `filePreviewDelimiter mismatch for ${v.id}`,
    );
  }
  for (const v of section.parseDelimited) {
    consumed += 1;
    const actual = parseDelimitedPreviewStrict(v.text, v.delimiter, v.options);
    assert.deepEqual(
      { rows: actual.rows, truncated: actual.truncated },
      v.expected,
      `parseDelimitedPreviewStrict mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase4.delimitedPreview'] = consumed;
  assert.equal(consumed, phase4.countsBySection.delimitedPreview);
});

test('Harmony parity: Phase 4 mediaPreview (FilePreview.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('FilePreview.ts');
  assert.equal(loaded.status, 'loaded', 'FilePreview.ts must load');
  const { audioMimeTypeFromExtension, mediaMimeType, mediaKindFromPath, viewedImagePreviewPath } = loaded.module;
  const section = phase4.sections.mediaPreview;
  let consumed = 0;
  for (const v of section.audioMime) {
    consumed += 1;
    assert.equal(
      audioMimeTypeFromExtension(v.ext),
      v.expected,
      `audioMimeTypeFromExtension mismatch for ${v.id}`,
    );
  }
  for (const v of section.mediaClassify) {
    consumed += 1;
    assert.equal(mediaMimeType(v.path), v.expectedMime, `mediaMimeType mismatch for ${v.id}`);
    assert.equal(mediaKindFromPath(v.path), v.expectedKind, `mediaKindFromPath mismatch for ${v.id}`);
  }
  for (const v of section.viewedImage) {
    consumed += 1;
    assert.equal(
      viewedImagePreviewPath(v.input),
      materializeUndefined(v.expected, phase4.undefinedSentinel),
      `viewedImagePreviewPath mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase4.mediaPreview'] = consumed;
  assert.equal(consumed, phase4.countsBySection.mediaPreview);
});

test('Harmony parity: Phase 4 epubPreview (FilePreview.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('FilePreview.ts');
  assert.equal(loaded.status, 'loaded', 'FilePreview.ts must load');
  const { epubPreviewUrl, epubPreviewRequest } = loaded.module;
  const section = phase4.sections.epubPreview;
  let consumed = 0;
  for (const v of section.epubUrl) {
    consumed += 1;
    assert.equal(epubPreviewUrl(v.uri, v.name), v.expected, `epubPreviewUrl mismatch for ${v.id}`);
  }
  for (const v of section.epubRequest) {
    consumed += 1;
    assert.deepEqual(epubPreviewRequest(v.url), v.expected, `epubPreviewRequest mismatch for ${v.id}`);
  }
  consumedBySection['phase4.epubPreview'] = consumed;
  assert.equal(consumed, phase4.countsBySection.epubPreview);
});

test('Harmony parity: Phase 4 readAloud (ReadAloud.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('ReadAloud.ts');
  assert.equal(loaded.status, 'loaded', 'ReadAloud.ts must load');
  const { speechSpeedAppliedByProvider, parseReadAloudSettings } = loaded.module;
  const section = phase4.sections.readAloud;
  let consumed = 0;
  for (const v of section.speedApplied) {
    consumed += 1;
    assert.equal(
      speechSpeedAppliedByProvider(v.catalog, v.model),
      v.expected,
      `speechSpeedAppliedByProvider mismatch for ${v.id}`,
    );
  }
  for (const v of section.readAloudSettings) {
    consumed += 1;
    assert.deepEqual(
      parseReadAloudSettings(v.input),
      v.expected,
      `parseReadAloudSettings mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase4.readAloud'] = consumed;
  assert.equal(consumed, phase4.countsBySection.readAloud);
});

test('Harmony parity: Phase 4 speechPcm16 (VoiceProtocol.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('VoiceProtocol.ts');
  assert.equal(loaded.status, 'loaded', 'VoiceProtocol.ts must load');
  const {
    isValidCloudSpeechApiKey,
    isValidCloudSpeechModelId,
    encodeS16ChunksToSpeechPcmRequest,
    decodeSpeechPcmRequestRaw,
  } = loaded.module;
  const section = phase4.sections.speechPcm16;
  let consumed = 0;
  for (const v of section.cloudApiKeyValidation) {
    consumed += 1;
    assert.equal(
      isValidCloudSpeechApiKey(v.value),
      v.expected,
      `isValidCloudSpeechApiKey mismatch for ${v.id}`,
    );
  }
  for (const v of section.cloudModelIdValidation) {
    consumed += 1;
    assert.equal(
      isValidCloudSpeechModelId(v.value),
      v.expected,
      `isValidCloudSpeechModelId mismatch for ${v.id}`,
    );
  }
  for (const v of section.pcmWire) {
    consumed += 1;
    const upstreamFrame = new Uint8Array(Buffer.from(v.expectedFrameBase64, 'base64'));
    const decoded = decodeSpeechPcmRequestRaw(upstreamFrame);
    assert.equal(decoded.encoding, v.expectedEncoding, `decode encoding mismatch for ${v.id}`);
    assert.equal(
      Buffer.from(decoded.audio).toString('base64'),
      v.expectedAudioBase64,
      `decode audio mismatch for ${v.id}`,
    );
    assert.deepEqual(JSON.parse(decoded.optionsJson), v.options, `decode options mismatch for ${v.id}`);
    if (v.encoding === 'pcm16') {
      const s16 = new Uint8Array(Buffer.from(v.audioBase64, 'base64'));
      const harmonyEncoded = new Uint8Array(encodeS16ChunksToSpeechPcmRequest([s16], v.options, true));
      const harmonyHeader = new DataView(harmonyEncoded.buffer, harmonyEncoded.byteOffset, 4).getUint32(0, true);
      assert.equal(harmonyHeader, v.headerUint32Le, `PCM16 header flag/length mismatch for ${v.id}`);
      const redecoded = decodeSpeechPcmRequestRaw(harmonyEncoded);
      assert.equal(redecoded.encoding, 'pcm16');
      assert.equal(Buffer.from(redecoded.audio).toString('base64'), v.expectedAudioBase64);
    }
  }
  consumedBySection['phase4.speechPcm16'] = consumed;
  assert.equal(consumed, phase4.countsBySection.speechPcm16);
});

test('Harmony parity: Phase 5 sidebarRowLayout (ThreadGroups.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('ThreadGroups.ts');
  assert.equal(loaded.status, 'loaded', 'ThreadGroups.ts must load');
  const { sidebarRowLayoutProblem } = loaded.module;
  const section = phase5.sections.sidebarRowLayout;
  let consumed = 0;
  for (const v of section.problems) {
    consumed += 1;
    assert.equal(
      sidebarRowLayoutProblem(v.layout),
      v.expected,
      `sidebarRowLayoutProblem mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase5.sidebarRowLayout'] = consumed;
  assert.equal(consumed, phase5.countsBySection.sidebarRowLayout);
});

test('Harmony parity: Phase 5 scheduledTaskModes (ScheduledTasks.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('ScheduledTasks.ts');
  assert.equal(loaded.status, 'loaded', 'ScheduledTasks.ts must load');
  const {
    scheduledTaskThreadMode,
    scheduledTaskEffectiveSendMode,
    isWebhookDedupeTemplate,
  } = loaded.module;
  const section = phase5.sections.scheduledTaskModes;
  let consumed = 0;
  for (const v of section.threadMode) {
    consumed += 1;
    assert.equal(
      scheduledTaskThreadMode(v.input),
      v.expected,
      `scheduledTaskThreadMode mismatch for ${v.id}`,
    );
  }
  for (const v of section.effectiveSendMode) {
    consumed += 1;
    assert.equal(
      scheduledTaskEffectiveSendMode(v.input),
      v.expected,
      `scheduledTaskEffectiveSendMode mismatch for ${v.id}`,
    );
  }
  for (const v of section.webhookDedupeTemplate) {
    consumed += 1;
    assert.equal(
      isWebhookDedupeTemplate(v.value),
      v.expected,
      `isWebhookDedupeTemplate mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase5.scheduledTaskModes'] = consumed;
  assert.equal(consumed, phase5.countsBySection.scheduledTaskModes);
});

test('Harmony parity: Phase 5 promptLinks (PromptSuggestion.ts)', async () => {
  const loaded = await tryLoadHarmonyModule('PromptSuggestion.ts');
  assert.equal(loaded.status, 'loaded', 'PromptSuggestion.ts must load');
  const { sanitizeLinkedPrompt } = loaded.module;
  const section = phase5.sections.promptLinks;
  let consumed = 0;
  for (const v of section.sanitize) {
    consumed += 1;
    assert.deepEqual(
      sanitizeLinkedPrompt(v.raw),
      v.expected,
      `sanitizeLinkedPrompt mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase5.promptLinks'] = consumed;
  assert.equal(consumed, phase5.countsBySection.promptLinks);
});

test('Harmony parity: Phase 5 subagentAndGroups (ThreadItems.ts + ThreadGroups.ts)', async () => {
  const itemsLoaded = await tryLoadHarmonyModule('ThreadItems.ts');
  assert.equal(itemsLoaded.status, 'loaded', 'ThreadItems.ts must load');
  const groupsLoaded = await tryLoadHarmonyModule('ThreadGroups.ts');
  assert.equal(groupsLoaded.status, 'loaded', 'ThreadGroups.ts must load');
  const { orchestrationV2SubagentDisplayStatus } = itemsLoaded.module;
  const { sameThreadGroup } = groupsLoaded.module;
  const section = phase5.sections.subagentAndGroups;
  let consumed = 0;
  for (const v of section.subagentDisplayStatus) {
    consumed += 1;
    assert.equal(
      orchestrationV2SubagentDisplayStatus(v.input),
      v.expected,
      `orchestrationV2SubagentDisplayStatus mismatch for ${v.id}`,
    );
  }
  for (const v of section.sameThreadGroup) {
    consumed += 1;
    const a = materializeUndefined(v.a, phase5.undefinedSentinel);
    const b = materializeUndefined(v.b, phase5.undefinedSentinel);
    assert.equal(
      sameThreadGroup(a, b),
      v.expected,
      `sameThreadGroup mismatch for ${v.id}`,
    );
  }
  consumedBySection['phase5.subagentAndGroups'] = consumed;
  assert.equal(consumed, phase5.countsBySection.subagentAndGroups);
});

test('Harmony parity: strict zero-skip vector coverage equals manifest.totalVectorCount', (t) => {
  if (!STRICT_HARMONY_PARITY) {
    t.skip('non-strict mode (HARMONY_GOLDEN_STRICT=0)');
    return;
  }
  for (const [sectionName, expectedCount] of Object.entries(phase1.countsBySection)) {
    assert.equal(
      consumedBySection[sectionName],
      expectedCount,
      `section ${sectionName} consumed ${consumedBySection[sectionName]} !== expected ${expectedCount}`,
    );
  }
  for (const [sectionName, expectedCount] of Object.entries(phase2.countsBySection)) {
    assert.equal(
      consumedBySection[`phase2.${sectionName}`],
      expectedCount,
      `section phase2.${sectionName} consumed ${consumedBySection[`phase2.${sectionName}`]} !== expected ${expectedCount}`,
    );
  }
  for (const [sectionName, expectedCount] of Object.entries(phase3.countsBySection)) {
    assert.equal(
      consumedBySection[`phase3.${sectionName}`],
      expectedCount,
      `section phase3.${sectionName} consumed ${consumedBySection[`phase3.${sectionName}`]} !== expected ${expectedCount}`,
    );
  }
  for (const [sectionName, expectedCount] of Object.entries(phase4.countsBySection)) {
    assert.equal(
      consumedBySection[`phase4.${sectionName}`],
      expectedCount,
      `section phase4.${sectionName} consumed ${consumedBySection[`phase4.${sectionName}`]} !== expected ${expectedCount}`,
    );
  }
  for (const [sectionName, expectedCount] of Object.entries(phase5.countsBySection)) {
    assert.equal(
      consumedBySection[`phase5.${sectionName}`],
      expectedCount,
      `section phase5.${sectionName} consumed ${consumedBySection[`phase5.${sectionName}`]} !== expected ${expectedCount}`,
    );
  }
  const totalConsumed = Object.values(consumedBySection).reduce((acc, count) => acc + count, 0);
  assert.equal(totalConsumed, manifest.totalVectorCount);
  assert.ok(totalConsumed > 390, `expected > 390 total vectors after Phase 5, got ${totalConsumed}`);
});
