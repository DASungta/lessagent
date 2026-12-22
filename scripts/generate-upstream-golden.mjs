#!/usr/bin/env node
/**
 * Cross-Repo Golden Fixture Generator (G06 / L-02).
 *
 * Strictly executes upstream t3code TypeScript implementations loaded in-memory
 * from `git -C <upstream> show <UPSTREAM_TARGET_SHA>:<path>` via Node 22
 * `module.registerHooks` + `module.stripTypeScriptTypes`.
 *
 * Never reads upstream working-tree source files (which may be checked out at a
 * different commit) and never falls back to disk if SHA verification fails.
 *
 * Usage:
 *   node scripts/generate-upstream-golden.mjs [--upstream <path>] [--check]
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const UPSTREAM_TARGET_SHA = '73cfeaa6d59afc7fd9d2eb82b65f8df523428893';
export const DEFAULT_UPSTREAM_REPO = '/Users/zhangyc/WorkStation/Projects/IdeaProjects/t3code';
export const GENERATOR_ID = 'scripts/generate-upstream-golden.mjs';
export const UNDEFINED_SENTINEL = '__GOLDEN_UNDEFINED__';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const OUTPUT_DIR = path.join(REPO_ROOT, 'tests', 'upstream-golden');
const UPSTREAM_SCHEME_PREFIX = `upstream-git://${UPSTREAM_TARGET_SHA}/`;

function sha256Hex(content) {
  return createHash('sha256').update(content).digest('hex');
}

function formatJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function materializeUndefined(value) {
  if (value === UNDEFINED_SENTINEL) return undefined;
  if (Array.isArray(value)) return value.map(materializeUndefined);
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = materializeUndefined(v);
    }
    return out;
  }
  return value;
}

function parseCliArgs(argv) {
  let upstreamRepo = process.env.T3_UPSTREAM_REPO || DEFAULT_UPSTREAM_REPO;
  let check = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--upstream') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('Missing value for --upstream <path>');
      }
      upstreamRepo = next;
      i += 1;
    } else if (arg.startsWith('--upstream=')) {
      upstreamRepo = arg.slice('--upstream='.length);
      if (!upstreamRepo) {
        throw new Error('Empty value for --upstream=<path>');
      }
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node scripts/generate-upstream-golden.mjs [options]',
          '',
          'Options:',
          '  --upstream <path>  Path to upstream t3code git repository',
          `                     (env: T3_UPSTREAM_REPO, default: ${DEFAULT_UPSTREAM_REPO})`,
          '  --check            Regenerate in memory and exit non-zero if on-disk fixtures differ',
          '  -h, --help         Show this help message',
        ].join('\n'),
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return { upstreamRepo, check };
}

/**
 * L-02 mandatory startup gate: verify exact target commit exists in upstream repo.
 * Never falls back to working-tree files.
 */
function verifyUpstreamCommit(upstreamRepo) {
  let resolvedSha = '';
  try {
    resolvedSha = execFileSync(
      'git',
      ['-C', upstreamRepo, 'rev-parse', '--verify', `${UPSTREAM_TARGET_SHA}^{commit}`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();
  } catch (error) {
    const stderr = error?.stderr ? String(error.stderr).trim() : '';
    throw new Error(
      `[L-02] Upstream commit verification failed for ${UPSTREAM_TARGET_SHA} in "${upstreamRepo}"` +
        (stderr ? `: ${stderr}` : `: ${error.message}`),
    );
  }

  if (resolvedSha !== UPSTREAM_TARGET_SHA) {
    throw new Error(
      `[L-02] Upstream commit SHA mismatch: expected "${UPSTREAM_TARGET_SHA}", got "${resolvedSha}"`,
    );
  }
}

/**
 * Registers Node 22 module hooks that serve every upstream workspace file strictly
 * from `git -C <upstreamRepo> show <UPSTREAM_TARGET_SHA>:<path>` and block any
 * disk read from the upstream working tree outside third-party `node_modules/`.
 */
function installUpstreamGitLoader(upstreamRepo) {
  const gitBlobCache = new Map();
  const gitBlobHashes = new Map();

  function gitShow(relPath) {
    const normalized = path.posix.normalize(relPath).replace(/^\/+/, '');
    if (normalized.startsWith('..')) {
      throw new Error(`[L-02] Refusing path traversal in upstream git show: ${relPath}`);
    }
    if (!gitBlobCache.has(normalized)) {
      const source = execFileSync(
        'git',
        ['-C', upstreamRepo, 'show', `${UPSTREAM_TARGET_SHA}:${normalized}`],
        { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      gitBlobCache.set(normalized, source);
      gitBlobHashes.set(normalized, sha256Hex(source));
    }
    return gitBlobCache.get(normalized);
  }

  const contractsPkg = JSON.parse(gitShow('packages/contracts/package.json'));
  const sharedPkg = JSON.parse(gitShow('packages/shared/package.json'));

  function resolveWorkspaceExport(pkgDir, pkgJson, subpath) {
    const entry = pkgJson.exports?.[subpath];
    const target =
      typeof entry === 'string'
        ? entry
        : entry?.import ?? entry?.default ?? entry?.types;
    if (!target) {
      throw new Error(`Unmapped workspace export "${subpath}" in ${pkgDir}/package.json`);
    }
    return path.posix.normalize(path.posix.join(pkgDir, target));
  }

  const resolvedUpstreamRoot = path.resolve(upstreamRepo);
  const realUpstreamRoot = existsSync(resolvedUpstreamRoot)
    ? realpathSync(resolvedUpstreamRoot)
    : resolvedUpstreamRoot;

  const upstreamRoots = Array.from(new Set([resolvedUpstreamRoot, realUpstreamRoot])).map(
    (root) => (root.endsWith(path.sep) ? root : root + path.sep),
  );

  const allowedNodeModuleRoots = Array.from(
    new Set(
      upstreamRoots.flatMap((root) => [
        path.join(root, 'node_modules') + path.sep,
        path.join(root, 'packages', 'contracts', 'node_modules') + path.sep,
        path.join(root, 'packages', 'shared', 'node_modules') + path.sep,
      ]),
    ),
  );

  function assertAllowedDiskUrl(url) {
    if (!url || !url.startsWith('file://')) return;
    const diskPath = fileURLToPath(url);
    const candidates = [path.resolve(diskPath)];
    if (existsSync(diskPath)) {
      try {
        candidates.push(realpathSync(diskPath));
      } catch {
        // Keep resolved path check if realpath fails.
      }
    }
    for (const candidate of candidates) {
      const insideUpstream = upstreamRoots.some((root) => candidate.startsWith(root));
      if (!insideUpstream) continue;
      const insideNodeModules = allowedNodeModuleRoots.some((nm) => candidate.startsWith(nm));
      if (!insideNodeModules) {
        throw new Error(
          `[L-02] Blocked direct disk access to upstream working tree: ${candidate} (from ${url})`,
        );
      }
    }
  }

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(UPSTREAM_SCHEME_PREFIX)) {
        return { url: specifier, shortCircuit: true };
      }

      if (specifier === '@t3tools/contracts' || specifier.startsWith('@t3tools/contracts/')) {
        const sub =
          specifier === '@t3tools/contracts'
            ? '.'
            : './' + specifier.slice('@t3tools/contracts/'.length);
        const rel = resolveWorkspaceExport('packages/contracts', contractsPkg, sub);
        return { url: UPSTREAM_SCHEME_PREFIX + rel, shortCircuit: true };
      }

      if (specifier === '@t3tools/shared' || specifier.startsWith('@t3tools/shared/')) {
        const sub =
          specifier === '@t3tools/shared'
            ? '.'
            : './' + specifier.slice('@t3tools/shared/'.length);
        const rel = resolveWorkspaceExport('packages/shared', sharedPkg, sub);
        return { url: UPSTREAM_SCHEME_PREFIX + rel, shortCircuit: true };
      }

      if (context.parentURL?.startsWith(UPSTREAM_SCHEME_PREFIX)) {
        const parentRel = context.parentURL.slice(UPSTREAM_SCHEME_PREFIX.length);
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
          const rel = path.posix.normalize(path.posix.join(path.posix.dirname(parentRel), specifier));
          return { url: UPSTREAM_SCHEME_PREFIX + rel, shortCircuit: true };
        }

        // Bare third-party specifier (e.g. `effect/Schema`, `effect/DateTime`):
        // resolve from the corresponding upstream package's third-party `node_modules/`.
        const pkgAnchorDir = parentRel.startsWith('packages/shared/')
          ? path.resolve(upstreamRepo, 'packages', 'shared', 'node_modules', '__anchor__.mjs')
          : path.resolve(upstreamRepo, 'packages', 'contracts', 'node_modules', '__anchor__.mjs');
        const resolved = nextResolve(specifier, {
          ...context,
          parentURL: pathToFileURL(pkgAnchorDir).href,
        });
        assertAllowedDiskUrl(resolved.url);
        return resolved;
      }

      const resolved = nextResolve(specifier, context);
      assertAllowedDiskUrl(resolved.url);
      return resolved;
    },

    load(url, context, nextLoad) {
      if (url.startsWith(UPSTREAM_SCHEME_PREFIX)) {
        const relPath = url.slice(UPSTREAM_SCHEME_PREFIX.length);
        const raw = gitShow(relPath);
        if (relPath.endsWith('.json')) {
          return { format: 'json', source: raw, shortCircuit: true };
        }
        const source =
          relPath.endsWith('.ts') || relPath.endsWith('.mts')
            ? stripTypeScriptTypes(raw, { mode: 'transform', sourceUrl: url })
            : raw;
        return { format: 'module', source, shortCircuit: true };
      }

      assertAllowedDiskUrl(url);
      return nextLoad(url, context);
    },
  });

  async function importUpstream(relPath) {
    const normalized = path.posix.normalize(relPath).replace(/^\/+/, '');
    return import(UPSTREAM_SCHEME_PREFIX + normalized);
  }

  return {
    gitShow,
    gitBlobHashes,
    importUpstream,
  };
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

/**
 * Generates Phase 1 Golden Vectors from real upstream 73cfeaa6d59 modules.
 */
async function generatePhase1Vectors(ctx) {
  const [
    canonicalDigestMod,
    changedFileKindMod,
    scheduledTaskMod,
    agentAwarenessMod,
    clientRpcPermissionsMod,
    settingsMod,
    rpcMod,
    orchestrationV2Mod,
    dateTimeHelperMod,
  ] = await Promise.all([
    ctx.importUpstream('packages/contracts/src/canonicalDigest.ts'),
    ctx.importUpstream('packages/shared/src/changedFileKind.ts'),
    ctx.importUpstream('packages/contracts/src/scheduledTask.ts'),
    ctx.importUpstream('packages/shared/src/agentAwareness.ts'),
    ctx.importUpstream('packages/contracts/src/clientRpcPermissions.ts'),
    ctx.importUpstream('packages/contracts/src/settings.ts'),
    ctx.importUpstream('packages/contracts/src/rpc.ts'),
    ctx.importUpstream('packages/contracts/src/orchestrationV2.ts'),
    // Import Effect DateTime through upstream contracts' own dependency tree.
    import(
      pathToFileURL(
        path.resolve(
          ctx.upstreamRepo,
          'packages',
          'contracts',
          'node_modules',
          'effect',
          'dist',
          'DateTime.js',
        ),
      ).href
    ),
  ]);

  const { canonicalJsonDigest } = canonicalDigestMod;
  const { classifyChangedFile, isTestChangedFile, summarizeChangedFiles } = changedFileKindMod;
  const { reportedScheduledRunStatus } = scheduledTaskMod;
  const { projectThreadAwarenessV2, subagentUserWait, turnItemCanChangeUserWait } =
    agentAwarenessMod;
  const { clientRpcRequiredScopes } = clientRpcPermissionsMod;
  const { requiredScopesForServerSettingsPatch, requiredScopesForProjectMutation } = settingsMod;
  const { WS_METHODS } = rpcMod;
  const { ORCHESTRATION_V2_WS_METHODS } = orchestrationV2Mod;
  const DateTime = dateTimeHelperMod;

  // -------------------------------------------------------------------------
  // 1. canonicalDigest (packages/contracts/src/canonicalDigest.ts)
  // -------------------------------------------------------------------------
  const canonicalDigestCases = [
    {
      id: 'upstream_pinned_unicode',
      description: 'Upstream server.test.ts pinned Unicode vector (must equal 2c7090e5b78e7f0d)',
      input: { a: 1, b: { y: 'é漢', x: 'hi' } },
    },
    {
      id: 'upstream_pinned_unicode_reordered_keys',
      description: 'Key-order invariance on pinned Unicode vector',
      input: { b: { x: 'hi', y: 'é漢' }, a: 1 },
    },
    {
      id: 'nested_key_order_a',
      description: 'Nested object key order baseline',
      input: { a: 1, b: { y: true, x: 'hi' } },
    },
    {
      id: 'nested_key_order_b',
      description: 'Nested object with reversed keys (must match nested_key_order_a)',
      input: { b: { x: 'hi', y: true }, a: 1 },
    },
    {
      id: 'deeply_nested_reordered_a',
      description: 'Deeply nested objects inside arrays baseline',
      input: {
        z: [
          { b: 2, a: 1 },
          { d: null, c: false },
        ],
        a: { k2: 'v2', k1: 'v1' },
      },
    },
    {
      id: 'deeply_nested_reordered_b',
      description: 'Deeply nested reordered keys (must match deeply_nested_reordered_a)',
      input: {
        a: { k1: 'v1', k2: 'v2' },
        z: [
          { a: 1, b: 2 },
          { c: false, d: null },
        ],
      },
    },
    {
      id: 'array_order_forward',
      description: 'Array order sensitivity forward',
      input: [1, 2, 3],
    },
    {
      id: 'array_order_reversed',
      description: 'Array order sensitivity reversed (must differ from array_order_forward)',
      input: [3, 2, 1],
    },
    {
      id: 'primitive_null',
      description: 'Primitive null',
      input: null,
    },
    {
      id: 'primitive_undefined',
      description: 'Top-level undefined serializes as null',
      usesUndefinedSentinel: true,
      input: UNDEFINED_SENTINEL,
    },
    {
      id: 'object_undefined_property_omitted',
      description: 'Undefined object properties are omitted before canonicalization',
      usesUndefinedSentinel: true,
      input: { a: 1, b: UNDEFINED_SENTINEL, c: null },
    },
    {
      id: 'object_without_undefined_property',
      description: 'Object without omitted property (must match object_undefined_property_omitted)',
      input: { a: 1, c: null },
    },
    {
      id: 'array_undefined_element_as_null',
      description: 'Undefined array elements canonicalize as null',
      usesUndefinedSentinel: true,
      input: [1, UNDEFINED_SENTINEL, 2],
    },
    {
      id: 'array_null_element',
      description: 'Array with explicit null element (must match array_undefined_element_as_null)',
      input: [1, null, 2],
    },
    {
      id: 'primitive_numbers_and_booleans',
      description: 'Zero, negative integer, float, and booleans',
      input: {
        intZero: 0,
        negInt: -42,
        floatVal: 3.14159,
        boolTrue: true,
        boolFalse: false,
      },
    },
    {
      id: 'empty_structures',
      description: 'Empty array, empty object, empty string',
      input: { arr: [], obj: {}, str: '' },
    },
    {
      id: 'special_chars_and_escapes',
      description: 'Quotes, backslashes, control chars, surrogate-pair emoji, CJK',
      input: {
        quote: 'a"b',
        slash: 'a\\b',
        newline: 'line1\nline2\t\r',
        ctrl: '\u0000\u001f',
        emoji: '🚀✨',
        cjk: '中文测试',
      },
    },
    {
      id: 'unicode_code_unit_key_sorting',
      description: 'UTF-16 code unit lexicographical key ordering (A < B < a < b < é < 汉)',
      input: { b: 1, a: 2, B: 3, A: 4, é: 5, 汉: 6 },
    },
  ];

  const canonicalDigest = canonicalDigestCases.map((entry) => {
    const runtimeInput = entry.usesUndefinedSentinel
      ? materializeUndefined(entry.input)
      : entry.input;
    const expected = canonicalJsonDigest(runtimeInput);
    return {
      id: entry.id,
      description: entry.description,
      ...(entry.usesUndefinedSentinel ? { usesUndefinedSentinel: true } : {}),
      input: entry.input,
      expected,
    };
  });

  const pinnedVector = canonicalDigest.find((v) => v.id === 'upstream_pinned_unicode');
  if (pinnedVector?.expected !== '2c7090e5b78e7f0d') {
    throw new Error(
      `Upstream pinned Unicode canonicalDigest mismatch: expected "2c7090e5b78e7f0d", got "${pinnedVector?.expected}"`,
    );
  }

  // -------------------------------------------------------------------------
  // 2. changedFileKind (packages/shared/src/changedFileKind.ts)
  // -------------------------------------------------------------------------
  const changedFilePaths = [
    // Required prompt paths
    'test.js',
    'spec.ts',
    'tests.py',
    'src/a.cy.ts',
    'src/a.test-d.ts',
    'src/Latest.java',
    'src/FooTest.java',
    'pnpm-lock.yaml',
    'src/__mocks__/user.ts',
    'README.md',
    'CMakeLists.txt',
    'src/index.ts',
    'src/foo_spec.rb',
    'conftest.py',
    'vitest.setup.ts',
    // Standalone JS/TS test edge cases
    'packages/parser/test.js',
    'src/Spec.TSX',
    'scripts/test.json',
    // Type-test, eval, setup, language class test patterns
    'src/a.spec-d.mts',
    'src/FooTests.kt',
    'src/BarSpec.scala',
    'src/latest.ts',
    'polls/Tests.py',
    'src/contest.py',
    'src/test_auth.py',
    'src/foo_tests.go',
    'src/agent.eval.ts',
    'jest.setup.mjs',
    // Mocks, fixtures, snapshots & precedence over tests/docs
    'src/MockTransport.ts',
    'src/Mockup.ts',
    'src/user.fixture.json',
    'test/fixtures/pr.json',
    '__mocks__/Button.stories.tsx',
    '__fixtures__/README',
    'src/Button.snap',
    // Generated lockfiles, protobuf, codegen, sourcemaps
    'App.xcworkspace/xcshareddata/swiftpm/Package.resolved',
    'go.work.sum',
    'MODULE.bazel.lock',
    'api/v1/zz_generated.deepcopy.go',
    'proto/user_pb2_grpc.pyi',
    'gen/user_pb.d.ts',
    'convex/_generated/api.d.ts',
    'dist/app.min.js',
    'dist/app.d.ts.map',
    // Docs & NOT_DOCS / REQUIREMENTS_PATH exclusions
    'README',
    'packages/example/CHANGELOG',
    'LICENCE',
    'requirements.txt',
    'requirements/dev.txt',
    'llms.txt',
    'docs/guide.rst',
    'src/License.ts',
  ];

  const changedFileClassify = changedFilePaths.map((filePath) => ({
    path: filePath,
    expectedKind: classifyChangedFile(filePath),
    expectedIsTest: isTestChangedFile(filePath),
  }));

  const summarySampleFiles = [
    { path: 'src/index.ts', additions: 40, deletions: 10 },
    { path: 'test.js', additions: 25, deletions: 5 },
    { path: 'src/__mocks__/user.ts', additions: 12, deletions: 2 },
    { path: 'pnpm-lock.yaml', additions: 300, deletions: 150 },
    { path: 'README.md', additions: 8, deletions: 1 },
    { path: 'CMakeLists.txt', additions: 4, deletions: 0 },
  ];

  const changedFileKind = {
    classify: changedFileClassify,
    summarize: [
      {
        id: 'mixed_pr_breakdown',
        files: summarySampleFiles,
        expected: summarizeChangedFiles(summarySampleFiles),
      },
    ],
  };

  // -------------------------------------------------------------------------
  // 3. scheduledTask (packages/contracts/src/scheduledTask.ts)
  // -------------------------------------------------------------------------
  const scheduledRunStatusCases = [
    { id: 'succeeded_plain', input: { lastRunStatus: 'succeeded' } },
    {
      id: 'succeeded_both_false',
      input: { lastRunStatus: 'succeeded', lastRunQueued: false, lastRunInProgress: false },
    },
    {
      id: 'succeeded_queued_true',
      input: { lastRunStatus: 'succeeded', lastRunQueued: true },
    },
    {
      id: 'succeeded_in_progress_true',
      input: { lastRunStatus: 'succeeded', lastRunInProgress: true },
    },
    {
      id: 'succeeded_queued_precedes_in_progress',
      input: { lastRunStatus: 'succeeded', lastRunQueued: true, lastRunInProgress: true },
    },
    {
      id: 'succeeded_queued_false_in_progress_true',
      input: { lastRunStatus: 'succeeded', lastRunQueued: false, lastRunInProgress: true },
    },
    { id: 'failed_plain', input: { lastRunStatus: 'failed' } },
    {
      id: 'failed_ignores_queued_and_in_progress',
      input: { lastRunStatus: 'failed', lastRunQueued: true, lastRunInProgress: true },
    },
    { id: 'running_plain', input: { lastRunStatus: 'running' } },
    {
      id: 'running_ignores_queued',
      input: { lastRunStatus: 'running', lastRunQueued: true, lastRunInProgress: false },
    },
    { id: 'never_plain', input: { lastRunStatus: 'never' } },
    {
      id: 'never_ignores_flags',
      input: { lastRunStatus: 'never', lastRunQueued: true, lastRunInProgress: true },
    },
  ];

  const scheduledTask = {
    reportedScheduledRunStatus: scheduledRunStatusCases.map((entry) => ({
      id: entry.id,
      input: entry.input,
      expected: reportedScheduledRunStatus(entry.input),
    })),
  };

  // -------------------------------------------------------------------------
  // 4. agentAwareness (packages/shared/src/agentAwareness.ts)
  // -------------------------------------------------------------------------
  const BASE_TIME = '2026-06-01T12:00:00.000Z';
  const DELEGATED_FROM_SAMPLE = {
    environmentId: 'env-peer-1',
    threadId: 'thread-peer-parent',
    title: 'Peer Coordinator',
  };

  function makeWireThread(overrides = {}) {
    return {
      id: 'thread-synth-1',
      title: 'Synthetic Awareness Thread',
      status: 'completed',
      activityRunStatus: null,
      lineage: {
        rootThreadId: 'thread-synth-1',
        parentThreadId: null,
        relationshipToParent: null,
      },
      delegatedFrom: undefined,
      latestRunBackgroundWake: false,
      latestRunQuiet: false,
      latestRunStopRequested: false,
      modelSelection: { instanceId: 'codex', model: 'gpt-5.4' },
      pendingBackgroundTasks: [],
      pendingRuntimeRequest: null,
      settledOverride: null,
      updatedAt: BASE_TIME,
      ...overrides,
    };
  }

  function toRuntimeProjectInput(wireInput) {
    const thread = wireInput.thread;
    const runtimeThread = {
      ...thread,
      updatedAt: DateTime.makeUnsafe(thread.updatedAt),
      pendingRuntimeRequest:
        thread.pendingRuntimeRequest === null
          ? null
          : {
              ...thread.pendingRuntimeRequest,
              createdAt: DateTime.makeUnsafe(thread.pendingRuntimeRequest.createdAt),
            },
    };
    if (runtimeThread.delegatedFrom === undefined) {
      delete runtimeThread.delegatedFrom;
    }
    const sub = wireInput.pendingSubagentRequest ?? null;
    const runtimeSub =
      sub === null
        ? null
        : {
            requestId: sub.requestId,
            updatedAt: DateTime.makeUnsafe(sub.updatedAt),
            ...(sub.waitsForInput === undefined ? {} : { waitsForInput: sub.waitsForInput }),
          };
    return {
      environmentId: wireInput.environmentId,
      project: wireInput.project,
      thread: runtimeThread,
      pendingSubagentRequest: runtimeSub,
    };
  }

  function stripUndefinedFields(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(stripUndefinedFields);
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = stripUndefinedFields(v);
    }
    return out;
  }

  // Helper to derive expected background wait key directly from upstream subagentUserWait
  // using its side-chat background-only selection path (zero hand-coded expectation logic).
  function upstreamBackgroundWaitId(pendingBackgroundTasks) {
    const result = subagentUserWait({
      activityRunStatus: null,
      creationSource: 'web',
      lineage: {
        rootThreadId: 'parent-synth',
        parentThreadId: 'parent-synth',
        relationshipToParent: 'fork',
        sideChat: true,
      },
      pendingBackgroundTasks,
      pendingRuntimeRequest: null,
    });
    return result ? result.id : null;
  }

  const projectAwarenessCases = [
    // Rule 1: latestRunQuiet === true suppresses completed without swallowing user requests
    {
      id: 'r1_quiet_suppresses_completed',
      rule: 'R1_quiet',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'completed', latestRunQuiet: true }),
      },
    },
    {
      id: 'r1_quiet_false_reports_completed',
      rule: 'R1_quiet',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'completed', latestRunQuiet: false }),
      },
    },
    {
      id: 'r1_quiet_preserves_user_input_request',
      rule: 'R1_quiet',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          latestRunQuiet: true,
          pendingRuntimeRequest: {
            id: 'req-quiet-input',
            kind: 'user_input',
            createdAt: '2026-06-01T12:01:00.000Z',
          },
        }),
      },
    },
    {
      id: 'r1_quiet_preserves_approval_request',
      rule: 'R1_quiet',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          latestRunQuiet: true,
          pendingRuntimeRequest: {
            id: 'req-quiet-cmd',
            kind: 'command',
            createdAt: '2026-06-01T12:01:00.000Z',
          },
        }),
      },
    },
    {
      id: 'r1_quiet_preserves_background_user_action',
      rule: 'R1_quiet',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          latestRunQuiet: true,
          pendingBackgroundTasks: [
            {
              taskId: 'oauth-signin',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:02:00.000Z',
            },
          ],
        }),
      },
    },
    {
      id: 'r1_quiet_does_not_suppress_failed',
      rule: 'R1_quiet',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'failed', latestRunQuiet: true }),
      },
    },

    // Rule 2: delegatedFrom != null suppresses completed & failed without swallowing user requests
    {
      id: 'r2_delegated_suppresses_completed',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
        }),
      },
    },
    {
      id: 'r2_delegated_suppresses_failed',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'failed',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
        }),
      },
    },
    {
      id: 'r2_delegated_null_still_reports_completed',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          delegatedFrom: null,
        }),
      },
    },
    {
      id: 'r2_delegated_preserves_user_input',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
          pendingRuntimeRequest: {
            id: 'req-del-input',
            kind: 'user_input',
            createdAt: '2026-06-01T12:02:00.000Z',
          },
        }),
      },
    },
    {
      id: 'r2_delegated_preserves_approval',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
          pendingRuntimeRequest: {
            id: 'req-del-cmd',
            kind: 'command',
            createdAt: '2026-06-01T12:02:00.000Z',
          },
        }),
      },
    },
    {
      id: 'r2_delegated_preserves_subagent_wait',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
        }),
        pendingSubagentRequest: {
          requestId: 'req-del-child',
          updatedAt: '2026-06-01T12:06:00.000Z',
          waitsForInput: true,
        },
      },
    },
    {
      id: 'r2_delegated_running_stays_visible',
      rule: 'R2_delegatedFrom',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          delegatedFrom: DELEGATED_FROM_SAMPLE,
        }),
      },
    },

    // Rule 5: State priority (own explicit request > own background wait > child wait > run status)
    {
      id: 'r5_own_user_input_beats_background_subagent_running',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          pendingRuntimeRequest: {
            id: 'req-own-input',
            kind: 'user_input',
            createdAt: '2026-06-01T12:03:00.000Z',
          },
          pendingBackgroundTasks: [
            { taskId: 'bg-login', kind: 'command', awaited: true, needsUserAction: true },
          ],
        }),
        pendingSubagentRequest: {
          requestId: 'req-sub-approval',
          updatedAt: '2026-06-01T12:05:00.000Z',
          waitsForInput: false,
        },
      },
    },
    {
      id: 'r5_own_approval_beats_background_and_subagent',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          pendingRuntimeRequest: {
            id: 'req-own-cmd',
            kind: 'command',
            createdAt: '2026-06-01T12:03:00.000Z',
          },
          pendingBackgroundTasks: [
            { taskId: 'bg-login', kind: 'command', awaited: true, needsUserAction: true },
          ],
        }),
        pendingSubagentRequest: {
          requestId: 'req-sub-input',
          updatedAt: '2026-06-01T12:05:00.000Z',
          waitsForInput: true,
        },
      },
    },
    {
      id: 'r5_own_background_wait_beats_subagent_approval',
      rule: 'R5_priority',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          pendingBackgroundTasks: [
            {
              taskId: 'bg-sso',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:04:00.000Z',
            },
          ],
        }),
        pendingSubagentRequest: {
          requestId: 'req-sub-approval',
          updatedAt: '2026-06-01T12:05:00.000Z',
          waitsForInput: false,
        },
      },
    },
    {
      id: 'r5_auth_refresh_falls_through_to_own_background_wait',
      rule: 'R5_priority',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          pendingRuntimeRequest: {
            id: 'req-auth-refresh',
            kind: 'auth_refresh',
            createdAt: '2026-06-01T12:03:00.000Z',
          },
          pendingBackgroundTasks: [
            { taskId: 'bg-signin', kind: 'command', awaited: true, needsUserAction: true },
          ],
        }),
      },
    },
    {
      id: 'r5_auth_refresh_falls_through_to_running',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          pendingRuntimeRequest: {
            id: 'req-auth-refresh',
            kind: 'auth_refresh',
            createdAt: '2026-06-01T12:03:00.000Z',
          },
        }),
      },
    },
    {
      id: 'r5_subagent_approval_beats_parent_running',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'running' }),
        pendingSubagentRequest: {
          requestId: 'req-sub-cmd',
          updatedAt: '2026-06-01T12:08:00.000Z',
          waitsForInput: false,
        },
      },
    },
    {
      id: 'r5_subagent_input_beats_parent_completed',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'completed' }),
        pendingSubagentRequest: {
          requestId: 'background:oauth@2026-06-01T12:09:00.000Z',
          updatedAt: '2026-06-01T12:09:00.000Z',
          waitsForInput: true,
        },
      },
    },
    {
      id: 'r5_completed_held_by_awaited_command',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [{ taskId: 'test-suite', kind: 'command', awaited: true }],
        }),
      },
    },
    {
      id: 'r5_completed_not_held_by_unawaited_dev_server',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [{ taskId: 'dev-server', kind: 'command' }],
        }),
      },
    },
    {
      id: 'r5_completed_held_by_monitor_on_background_wake',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          latestRunBackgroundWake: true,
          pendingBackgroundTasks: [{ taskId: 'watch-logs', kind: 'monitor' }],
        }),
      },
    },
    {
      id: 'r5_settled_completed_suppressed',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({ status: 'completed', settledOverride: 'settled' }),
      },
    },
    {
      id: 'r5_settled_background_user_action_stays_visible',
      rule: 'R5_priority',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          settledOverride: 'settled',
          pendingBackgroundTasks: [
            {
              taskId: 'sign-in',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:03:00.000Z',
            },
          ],
        }),
      },
    },
    {
      id: 'r5_unlisted_subagent_returns_null',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          lineage: {
            rootThreadId: 'parent-1',
            parentThreadId: 'parent-1',
            relationshipToParent: 'subagent',
          },
        }),
      },
    },
    {
      id: 'r5_unlisted_side_chat_returns_null',
      rule: 'R5_priority',
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'running',
          lineage: {
            rootThreadId: 'parent-1',
            parentThreadId: 'parent-1',
            relationshipToParent: 'fork',
            sideChat: true,
          },
        }),
      },
    },

    // Rule 6: Top-level background wait dedupe key selection (latest timestamp + taskId tie-break + undated)
    {
      id: 'r6_top_level_background_undated',
      rule: 'R6_backgroundWaitKey',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [
            { taskId: 'device-login', kind: 'command', awaited: true, needsUserAction: true },
          ],
        }),
      },
    },
    {
      id: 'r6_top_level_background_latest_timestamp_wins',
      rule: 'R6_backgroundWaitKey',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [
            {
              taskId: 'z-older',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:10:00.000Z',
            },
            {
              taskId: 'a-newer',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:20:00.000Z',
            },
          ],
        }),
      },
    },
    {
      id: 'r6_top_level_background_tiebreak_lexicographic_ab',
      rule: 'R6_backgroundWaitKey',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [
            {
              taskId: 'task-a',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:30:00.000Z',
            },
            {
              taskId: 'task-b',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:30:00.000Z',
            },
          ],
        }),
      },
    },
    {
      id: 'r6_top_level_background_tiebreak_lexicographic_ba',
      rule: 'R6_backgroundWaitKey',
      includeBackgroundWaitKey: true,
      input: {
        environmentId: 'env-synth-1',
        project: { title: 'SynthRepo' },
        thread: makeWireThread({
          status: 'completed',
          pendingBackgroundTasks: [
            {
              taskId: 'task-b',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:30:00.000Z',
            },
            {
              taskId: 'task-a',
              kind: 'command',
              awaited: true,
              needsUserAction: true,
              needsUserActionAt: '2026-06-01T12:30:00.000Z',
            },
          ],
        }),
      },
    },
  ];

  const projectThreadAwarenessV2Vectors = projectAwarenessCases.map((entry) => {
    const expected = projectThreadAwarenessV2(toRuntimeProjectInput(entry.input));
    const expectedBackgroundWaitId = entry.includeBackgroundWaitKey
      ? upstreamBackgroundWaitId(entry.input.thread.pendingBackgroundTasks)
      : undefined;
    return stripUndefinedFields({
      id: entry.id,
      rule: entry.rule,
      input: stripUndefinedFields(entry.input),
      expected,
      expectedBackgroundWaitId,
    });
  });

  function makeChildWaitInput(overrides = {}) {
    return {
      activityRunStatus: null,
      creationSource: 'mcp',
      lineage: {
        rootThreadId: 'parent-synth-1',
        parentThreadId: 'parent-synth-1',
        relationshipToParent: 'subagent',
      },
      pendingBackgroundTasks: [],
      pendingRuntimeRequest: null,
      ...overrides,
    };
  }

  function toRuntimeChildWaitInput(wireChild) {
    return {
      ...wireChild,
      pendingRuntimeRequest:
        wireChild.pendingRuntimeRequest === null
          ? null
          : {
              ...wireChild.pendingRuntimeRequest,
              createdAt: DateTime.makeUnsafe(wireChild.pendingRuntimeRequest.createdAt),
            },
    };
  }

  const subagentUserWaitCases = [
    // Rule 3: subagentAwaitsUser (user_input + userOnly survives across runs; excludes provider-native)
    {
      id: 'r3_subagent_user_only_input_survives_after_run_ends',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: null,
        creationSource: 'mcp',
        pendingRuntimeRequest: {
          id: 'req-link-card',
          kind: 'user_input',
          createdAt: BASE_TIME,
          userOnly: true,
        },
      }),
    },
    {
      id: 'r3_subagent_non_user_only_input_ignored_even_while_running',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'mcp',
        pendingRuntimeRequest: {
          id: 'req-ordinary-question',
          kind: 'user_input',
          createdAt: BASE_TIME,
          userOnly: false,
        },
      }),
    },
    {
      id: 'r3_subagent_command_approval_while_running',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'mcp',
        pendingRuntimeRequest: {
          id: 'req-sub-cmd',
          kind: 'command',
          createdAt: BASE_TIME,
        },
      }),
    },
    {
      id: 'r3_subagent_command_approval_ignored_after_run_ends',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: null,
        creationSource: 'mcp',
        pendingRuntimeRequest: {
          id: 'req-sub-cmd-stale',
          kind: 'command',
          createdAt: BASE_TIME,
        },
      }),
    },
    {
      id: 'r3_subagent_auth_refresh_ignored',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'mcp',
        pendingRuntimeRequest: {
          id: 'req-sub-auth',
          kind: 'auth_refresh',
          createdAt: BASE_TIME,
        },
      }),
    },
    {
      id: 'r3_provider_native_subagent_excluded_even_with_user_only_and_bg',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'provider',
        pendingRuntimeRequest: {
          id: 'req-provider-native',
          kind: 'user_input',
          createdAt: BASE_TIME,
          userOnly: true,
        },
        pendingBackgroundTasks: [
          {
            taskId: 'native-login',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:10:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r3_root_thread_returns_null',
      rule: 'R3_subagentUserWait',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'web',
        lineage: {
          rootThreadId: 'root-1',
          parentThreadId: null,
          relationshipToParent: null,
        },
        pendingRuntimeRequest: {
          id: 'req-root-cmd',
          kind: 'command',
          createdAt: BASE_TIME,
        },
      }),
    },

    // Rule 4: sideChatAwaitsUser bubbles ONLY needsUserAction background tasks, NEVER pendingRuntimeRequest
    {
      id: 'r4_side_chat_bubbles_background_needs_user_action',
      rule: 'R4_sideChatNeedsUserAction',
      input: makeChildWaitInput({
        activityRunStatus: null,
        creationSource: 'web',
        lineage: {
          rootThreadId: 'parent-synth-1',
          parentThreadId: 'parent-synth-1',
          relationshipToParent: 'fork',
          sideChat: true,
        },
        pendingBackgroundTasks: [
          { taskId: 'login', kind: 'command', awaited: true, needsUserAction: true },
        ],
      }),
    },
    {
      id: 'r4_side_chat_ignores_command_approval_request',
      rule: 'R4_sideChatNeedsUserAction',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'web',
        lineage: {
          rootThreadId: 'parent-synth-1',
          parentThreadId: 'parent-synth-1',
          relationshipToParent: 'fork',
          sideChat: true,
        },
        pendingRuntimeRequest: {
          id: 'req-side-approval',
          kind: 'command',
          createdAt: BASE_TIME,
          blocking: true,
        },
      }),
    },
    {
      id: 'r4_side_chat_ignores_user_only_input_request',
      rule: 'R4_sideChatNeedsUserAction',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'web',
        lineage: {
          rootThreadId: 'parent-synth-1',
          parentThreadId: 'parent-synth-1',
          relationshipToParent: 'fork',
          sideChat: true,
        },
        pendingRuntimeRequest: {
          id: 'req-side-input',
          kind: 'user_input',
          createdAt: BASE_TIME,
          userOnly: true,
        },
      }),
    },
    {
      id: 'r4_side_chat_ignores_awaited_without_needs_user_action',
      rule: 'R4_sideChatNeedsUserAction',
      input: makeChildWaitInput({
        activityRunStatus: null,
        creationSource: 'web',
        lineage: {
          rootThreadId: 'parent-synth-1',
          parentThreadId: 'parent-synth-1',
          relationshipToParent: 'fork',
          sideChat: true,
        },
        pendingBackgroundTasks: [{ taskId: 'build-job', kind: 'command', awaited: true }],
      }),
    },
    {
      id: 'r4_side_chat_bubbles_dated_background_while_ignoring_runtime_request',
      rule: 'R4_sideChatNeedsUserAction',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        creationSource: 'web',
        lineage: {
          rootThreadId: 'parent-synth-1',
          parentThreadId: 'parent-synth-1',
          relationshipToParent: 'fork',
          sideChat: true,
        },
        pendingRuntimeRequest: {
          id: 'req-side-ignored',
          kind: 'command',
          createdAt: BASE_TIME,
        },
        pendingBackgroundTasks: [
          {
            taskId: 'sso-flow',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:12:00.000Z',
          },
        ],
      }),
    },

    // Rule 6: Subagent background wait key format & tie-breaking
    {
      id: 'r6_subagent_background_undated_key',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          { taskId: 'login', kind: 'command', awaited: true, needsUserAction: true },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_dated_key',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          {
            taskId: 'login',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:15:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_latest_timestamp_wins',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          {
            taskId: 'z-earlier',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:10:00.000Z',
          },
          {
            taskId: 'a-latest',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:20:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_dated_beats_undated',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          { taskId: 'z-undated', kind: 'command', awaited: true, needsUserAction: true },
          {
            taskId: 'a-dated',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:01:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_same_timestamp_tiebreak_ab',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          {
            taskId: 'task-a',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:30:00.000Z',
          },
          {
            taskId: 'task-b',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:30:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_same_timestamp_tiebreak_ba',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          {
            taskId: 'task-b',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:30:00.000Z',
          },
          {
            taskId: 'task-a',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:30:00.000Z',
          },
        ],
      }),
    },
    {
      id: 'r6_subagent_background_undated_tiebreak_lexicographic',
      rule: 'R6_backgroundWaitKey',
      input: makeChildWaitInput({
        activityRunStatus: null,
        pendingBackgroundTasks: [
          { taskId: 'alpha', kind: 'command', awaited: true, needsUserAction: true },
          { taskId: 'beta', kind: 'command', awaited: true, needsUserAction: true },
        ],
      }),
    },
    {
      id: 'r5_subagent_explicit_request_outranks_background_wait',
      rule: 'R5_priority',
      input: makeChildWaitInput({
        activityRunStatus: 'running',
        pendingRuntimeRequest: {
          id: 'req-explicit-cmd',
          kind: 'command',
          createdAt: BASE_TIME,
        },
        pendingBackgroundTasks: [
          {
            taskId: 'bg-login',
            kind: 'command',
            awaited: true,
            needsUserAction: true,
            needsUserActionAt: '2026-06-01T12:40:00.000Z',
          },
        ],
      }),
    },
  ];

  const subagentUserWaitVectors = subagentUserWaitCases.map((entry) => ({
    id: entry.id,
    rule: entry.rule,
    input: entry.input,
    expected: subagentUserWait(toRuntimeChildWaitInput(entry.input)),
  }));

  const turnItemTypes = [
    'secret_request',
    'link_request',
    'user_message',
    'command_execution',
    'assistant_message',
  ];

  const agentAwareness = {
    projectThreadAwarenessV2: projectThreadAwarenessV2Vectors,
    subagentUserWait: subagentUserWaitVectors,
    turnItemCanChangeUserWait: turnItemTypes.map((type) => ({
      type,
      expected: turnItemCanChangeUserWait({ type }),
    })),
  };

  // -------------------------------------------------------------------------
  // 5. rpcPermissions (clientRpcPermissions.ts & settings.ts)
  // -------------------------------------------------------------------------
  const clientRpcCases = [
    { id: 'guest_share_create', method: WS_METHODS.guestShareCreate },
    { id: 'server_check_secret_source', method: WS_METHODS.serverCheckSecretSource },
    { id: 'secrets_store_pasted', method: WS_METHODS.secretsStorePasted },
    { id: 'mcp_gateway_sign_in_start', method: WS_METHODS.mcpGatewaySignInStart },
    { id: 'mcp_gateway_sign_in_complete', method: WS_METHODS.mcpGatewaySignInComplete },
    { id: 'mcp_gateway_sign_out', method: WS_METHODS.mcpGatewaySignOut },
    { id: 'thread_handoff_start', method: WS_METHODS.threadHandoffStart },
    { id: 'thread_handoff_cancel', method: WS_METHODS.threadHandoffCancel },
    { id: 'thread_handoff_adopt', method: WS_METHODS.threadHandoffAdopt },
    {
      id: 'git_prepare_pr_thread_no_input',
      method: WS_METHODS.gitPreparePullRequestThread,
    },
    {
      id: 'git_prepare_pr_thread_local_with_thread',
      method: WS_METHODS.gitPreparePullRequestThread,
      input: {
        cwd: '/workspace/demo',
        reference: '#42',
        mode: 'local',
        threadId: 'thread-synth-1',
      },
    },
    {
      id: 'git_prepare_pr_thread_worktree_without_thread',
      method: WS_METHODS.gitPreparePullRequestThread,
      input: {
        cwd: '/workspace/demo',
        reference: '#42',
        mode: 'worktree',
      },
    },
    {
      id: 'git_prepare_pr_thread_worktree_with_thread',
      method: WS_METHODS.gitPreparePullRequestThread,
      input: {
        cwd: '/workspace/demo',
        reference: '#42',
        mode: 'worktree',
        threadId: 'thread-synth-1',
      },
    },
    {
      id: 'git_run_stacked_action_no_input',
      method: WS_METHODS.gitRunStackedAction,
    },
    {
      id: 'git_run_stacked_action_commit_with_thread',
      method: WS_METHODS.gitRunStackedAction,
      input: {
        actionId: 'act-1',
        cwd: '/workspace/demo',
        action: 'commit',
        threadId: 'thread-synth-1',
      },
    },
    {
      id: 'git_run_stacked_action_create_pr_without_thread',
      method: WS_METHODS.gitRunStackedAction,
      input: {
        actionId: 'act-2',
        cwd: '/workspace/demo',
        action: 'create_pr',
      },
    },
    {
      id: 'git_run_stacked_action_create_pr_with_thread',
      method: WS_METHODS.gitRunStackedAction,
      input: {
        actionId: 'act-3',
        cwd: '/workspace/demo',
        action: 'create_pr',
        threadId: 'thread-synth-1',
      },
    },
    {
      id: 'git_run_stacked_action_commit_push_pr_with_thread',
      method: WS_METHODS.gitRunStackedAction,
      input: {
        actionId: 'act-4',
        cwd: '/workspace/demo',
        action: 'commit_push_pr',
        threadId: 'thread-synth-1',
      },
    },
    {
      id: 'peer_links_pair_link_no_input',
      method: WS_METHODS.peerLinksPairLink,
    },
    {
      id: 'peer_links_pair_link_read_only',
      method: WS_METHODS.peerLinksPairLink,
      input: { environmentId: 'env-peer-1', access: 'read-only' },
    },
    {
      id: 'peer_links_pair_link_approval_required',
      method: WS_METHODS.peerLinksPairLink,
      input: { environmentId: 'env-peer-1', access: 'approval-required' },
    },
    {
      id: 'peer_links_pair_link_auto',
      method: WS_METHODS.peerLinksPairLink,
      input: { environmentId: 'env-peer-1', access: 'auto' },
    },
    {
      id: 'peer_links_pair_link_full_access',
      method: WS_METHODS.peerLinksPairLink,
      input: { environmentId: 'env-peer-1', access: 'full-access' },
    },
    { id: 'server_reclaim_database_space', method: WS_METHODS.serverReclaimDatabaseSpace },
    { id: 'workflows_save_definition', method: WS_METHODS.workflowsSaveDefinition },
    { id: 'preview_close', method: WS_METHODS.previewClose },
    { id: 'server_refresh_providers', method: WS_METHODS.serverRefreshProviders },
    {
      id: 'orchestration_force_stop_thread',
      method: ORCHESTRATION_V2_WS_METHODS.forceStopThread,
    },
    { id: 'unguarded_method_returns_empty', method: 'synthetic.unguardedRead' },
  ];

  const clientRpcVectors = clientRpcCases.map((entry) => ({
    id: entry.id,
    method: entry.method,
    ...(entry.input === undefined ? {} : { input: entry.input }),
    expectedScopes: [...clientRpcRequiredScopes(entry.method, entry.input)],
  }));

  const settingsPatchCases = [
    {
      id: 'empty_patch_defaults_to_settings_write',
      patch: {},
    },
    {
      id: 'normal_setting_only',
      patch: { keepAwakeWhileAgentsWork: true },
    },
    {
      id: 'provider_instances_only',
      patch: {
        providerInstances: {
          codex_synth: { driver: 'codex', enabled: true },
        },
      },
    },
    {
      id: 'require_connect_device_approval_only',
      patch: { requireConnectDeviceApproval: true },
    },
    {
      id: 'enable_preview_tunnel_only',
      patch: { enablePreviewTunnel: true },
    },
    {
      id: 'access_plus_normal_setting',
      patch: { enablePreviewTunnel: false, keepAwakeWhileAgentsWork: false },
    },
    {
      id: 'mcp_servers_only',
      patch: {
        mcpServers: {
          docs_srv: {
            enabled: true,
            transport: { type: 'stdio', command: 'npx', args: ['-y', 'mcp-docs'] },
          },
        },
      },
    },
    {
      id: 'remove_project_mcp_server',
      patch: {
        removeProjectMcpServer: { projectId: 'proj-synth-1', name: 'docs_srv' },
      },
    },
    {
      id: 'project_settings_overrides_mcp_toggle_without_transport',
      patch: {
        projectSettingsOverrides: {
          'proj-synth-1': {
            mcpServers: {
              docs_srv: { enabled: false },
            },
          },
        },
      },
    },
    {
      id: 'project_settings_overrides_mcp_server_with_transport',
      patch: {
        projectSettingsOverrides: {
          'proj-synth-1': {
            mcpServers: {
              local_tool: {
                enabled: true,
                transport: { type: 'stdio', command: 'node', args: ['tool.mjs'] },
              },
            },
          },
        },
      },
    },
    {
      id: 'normal_setting_carrying_secret_reference',
      patch: {
        cloudSpeechCredentials: {
          openai: { provider: 'vault_synth', reference: 'vault://speech/openai-key' },
        },
      },
    },
    {
      id: 'default_project_scripts',
      patch: {
        defaultProjectScripts: [
          {
            id: 'script-setup',
            name: 'Setup',
            command: 'pnpm install',
            icon: 'play',
            runOnWorktreeCreate: true,
          },
        ],
      },
    },
    {
      id: 'project_script_overrides_clear_null',
      patch: {
        projectScriptOverrides: {
          'proj-synth-1': null,
        },
      },
    },
    {
      id: 'project_script_overrides_set_scripts',
      patch: {
        projectScriptOverrides: {
          'proj-synth-1': [],
        },
      },
    },
    {
      id: 'project_settings_overrides_with_default_project_scripts',
      patch: {
        projectSettingsOverrides: {
          'proj-synth-1': {
            defaultProjectScripts: [],
          },
        },
      },
    },
    {
      id: 'secret_providers_upsert_without_delete',
      patch: {
        secretProviders: {
          vault_synth: { driver: '1password', label: 'Synthetic Vault' },
        },
      },
    },
    {
      id: 'secret_providers_delete_null_requires_settings_and_providers',
      patch: {
        secretProviders: {
          x: null,
        },
      },
    },
    {
      id: 'combined_all_four_scopes',
      patch: {
        enablePreviewTunnel: true,
        mcpServers: { docs_srv: null },
        defaultProjectScripts: [],
      },
    },
  ];

  const settingsPatchVectors = settingsPatchCases.map((entry) => ({
    id: entry.id,
    patch: entry.patch,
    expectedScopes: [...requiredScopesForServerSettingsPatch(entry.patch)],
  }));

  const projectMutationCases = [
    {
      id: 'project_delete',
      mutation: {
        type: 'project.delete',
        commandId: 'cmd-synth-1',
        projectId: 'proj-synth-1',
      },
    },
    {
      id: 'project_update_without_scripts',
      mutation: {
        type: 'project.update',
        commandId: 'cmd-synth-2',
        projectId: 'proj-synth-1',
        title: 'Renamed Synthetic Project',
      },
    },
    {
      id: 'project_update_with_empty_scripts',
      mutation: {
        type: 'project.update',
        commandId: 'cmd-synth-3',
        projectId: 'proj-synth-1',
        scripts: [],
      },
    },
    {
      id: 'project_update_with_scripts',
      mutation: {
        type: 'project.update',
        commandId: 'cmd-synth-4',
        projectId: 'proj-synth-1',
        scripts: [
          {
            id: 'script-test',
            name: 'Test',
            command: 'pnpm test',
            icon: 'play',
            runOnWorktreeCreate: false,
          },
        ],
      },
    },
    {
      id: 'project_create_without_scripts',
      mutation: {
        type: 'project.create',
        commandId: 'cmd-synth-5',
        projectId: 'proj-synth-2',
        title: 'New Synthetic Project',
        workspaceRoot: '/workspace/synth-project',
      },
    },
    {
      id: 'project_create_with_scripts',
      mutation: {
        type: 'project.create',
        commandId: 'cmd-synth-6',
        projectId: 'proj-synth-3',
        title: 'Scripted Synthetic Project',
        workspaceRoot: '/workspace/synth-scripted',
        scripts: [
          {
            id: 'script-bootstrap',
            name: 'Bootstrap',
            command: 'pnpm install',
            icon: 'play',
            runOnWorktreeCreate: true,
          },
        ],
      },
    },
  ];

  const projectMutationVectors = projectMutationCases.map((entry) => ({
    id: entry.id,
    mutation: entry.mutation,
    expectedScopes: [...requiredScopesForProjectMutation(entry.mutation)],
  }));

  const rpcPermissions = {
    clientRpcRequiredScopes: clientRpcVectors,
    requiredScopesForServerSettingsPatch: settingsPatchVectors,
    requiredScopesForProjectMutation: projectMutationVectors,
  };

  return {
    canonicalDigest,
    changedFileKind,
    scheduledTask,
    agentAwareness,
    rpcPermissions,
  };
}

/**
 * Generates Phase 2 Golden Vectors from real upstream 73cfeaa6d59 modules:
 * - orchestrationV2ShellWire (compactShell + idTable snapshot/thread/project codecs)
 * - server + settings (serverConfigSnapshotDigest, expandCompactServerConfig,
 *   expandSnapshotUnchangedConfig, applyServerSettingsWirePatch)
 * - resourceTelemetry (HostPressure level/warning/ranking/culprit)
 * - socketFrameParts (parseSocketAckWindow + SOCKET_BYTE_WINDOWED_STREAMS)
 */
async function generatePhase2Vectors(ctx) {
  const [
    orchestrationV2Mod,
    serverMod,
    settingsMod,
    resourceTelemetryMod,
    socketFramePartsMod,
    schemaMod,
    dateTimeMod,
  ] = await Promise.all([
    ctx.importUpstream('packages/contracts/src/orchestrationV2.ts'),
    ctx.importUpstream('packages/contracts/src/server.ts'),
    ctx.importUpstream('packages/contracts/src/settings.ts'),
    ctx.importUpstream('packages/contracts/src/resourceTelemetry.ts'),
    ctx.importUpstream('packages/shared/src/socketFrameParts.ts'),
    import(
      pathToFileURL(
        path.resolve(
          ctx.upstreamRepo,
          'packages',
          'contracts',
          'node_modules',
          'effect',
          'dist',
          'Schema.js',
        ),
      ).href
    ),
    import(
      pathToFileURL(
        path.resolve(
          ctx.upstreamRepo,
          'packages',
          'contracts',
          'node_modules',
          'effect',
          'dist',
          'DateTime.js',
        ),
      ).href
    ),
  ]);

  const Schema = schemaMod;
  const DateTime = dateTimeMod;

  // -------------------------------------------------------------------------
  // 1. shellWire (OrchestrationV2ShellStreamItem + withCompactShellWire)
  // -------------------------------------------------------------------------
  const shellStreamCodec = Schema.toCodecJson(orchestrationV2Mod.OrchestrationV2ShellStreamItem);
  const encodeShellItem = Schema.encodeSync(shellStreamCodec);
  const decodeShellItem = Schema.decodeUnknownSync(shellStreamCodec);
  const t0 = DateTime.makeUnsafe('2026-10-01T00:00:00.000Z');
  const t1 = DateTime.makeUnsafe('2026-10-02T12:30:00.000Z');

  const makeUpstreamProject = (id, title, workspaceRoot, extra = {}) => ({
    id,
    title,
    workspaceRoot,
    repositoryIdentity: null,
    defaultModelSelection: null,
    scripts: [],
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...extra,
  });

  const makeUpstreamThread = (id, projectId, providerInstanceId, model, extra = {}) => ({
    createdBy: 'user',
    creationSource: 'web',
    id,
    projectId,
    title: `Thread ${id}`,
    providerInstanceId,
    modelSelection: { instanceId: providerInstanceId, model },
    runtimeMode: 'full-access',
    interactionMode: 'default',
    branch: null,
    worktreePath: null,
    pullRequests: [],
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: id,
    },
    forkedFrom: null,
    activeProviderThreadId: null,
    latestRunId: null,
    latestRunRequestedAt: null,
    latestRunStartedAt: null,
    latestRunCompletedAt: null,
    latestRunStopRequested: false,
    latestRunBackgroundWake: false,
    latestRunQuiet: false,
    activeRunId: null,
    activityRunStartedAt: null,
    activityRunStatus: null,
    blockedOnThreadWait: false,
    status: 'idle',
    lastError: null,
    lastErrorClass: null,
    lastErrorCode: null,
    usageLimitResetAt: null,
    pendingRuntimeRequest: null,
    pendingGuestMessageCount: 0,
    latestVisibleMessage: null,
    latestUserMessageAt: null,
    latestUserAuthoredMessageAt: null,
    hasActionableProposedPlan: false,
    pendingBackgroundTasks: [],
    providerInstanceHistory: [],
    goal: null,
    itemCount: 0,
    visibleItemCount: 0,
    createdAt: t0,
    updatedAt: t0,
    archivedAt: null,
    settledOverride: null,
    settledAt: null,
    unsettledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
    limitRecovery: null,
    pinnedAt: null,
    autoSettleDisabledAt: null,
    pinOrderKey: null,
    lastVisitedAt: null,
    opens: null,
    titleRegeneration: null,
    lastTitleRegeneration: null,
    deletedAt: null,
    ...extra,
  });

  const snapshotDomainItem = {
    kind: 'snapshot',
    compactShell: true,
    idTable: true,
    snapshot: {
      schemaVersion: 1,
      snapshotSequence: 42,
      projects: [
        makeUpstreamProject('project:alpha', 'Alpha', '/srv/workspaces/alpha'),
        makeUpstreamProject('project:beta', 'Beta', '/srv/workspaces/beta', {
          scripts: [{ id: 's1', name: 'Test', command: 'npm test', icon: 'play', runOnWorktreeCreate: false }],
        }),
      ],
      threads: [
        makeUpstreamThread('thread:1', 'project:alpha', 'codex-main', 'gpt-5.4-codex', {
          branch: 'feat/sync',
          worktreePath: '/srv/workspaces/alpha',
          status: 'running',
          activeRunId: 'run:active-1',
          latestRunId: 'run:active-1',
          itemCount: 4,
          visibleItemCount: 4,
        }),
        makeUpstreamThread('thread:2', 'project:alpha', 'codex-main', 'gpt-5.4-codex', {
          branch: 'feat/sync',
          lineage: {
            parentThreadId: 'thread:1',
            relationshipToParent: 'subagent',
            rootThreadId: 'thread:1',
          },
          itemCount: 2,
          visibleItemCount: 1,
          updatedAt: t1,
        }),
        makeUpstreamThread('thread:3', 'project:beta', 'claude-main', 'claude-sonnet-4-6', {
          creationSource: 'mobile',
          settledOverride: 'settled',
          pinnedAt: t1,
          pinOrderKey: '0001',
        }),
      ],
      archivedThreads: [
        makeUpstreamThread('thread:arch-1', 'project:alpha', 'codex-main', 'gpt-5.4-codex', {
          archivedAt: t1,
          updatedAt: t1,
        }),
      ],
      olderSettled: {
        before: '2026-10-01T00:01:00.000Z',
        asOfSequence: 42,
        counts: [
          { projectId: 'project:alpha', count: 5 },
          { projectId: 'project:beta', count: 2 },
        ],
      },
    },
  };
  const threadUpdatedDomainItem = {
    kind: 'thread.updated',
    sequence: 43,
    location: 'active',
    compactShell: true,
    thread: makeUpstreamThread('thread:4', 'project:alpha', 'codex-main', 'gpt-5.4-codex', {
      branch: 'main',
      itemCount: 3,
      visibleItemCount: 3,
    }),
  };
  const projectUpdatedDomainItem = {
    kind: 'project.updated',
    sequence: 44,
    compactShell: true,
    project: makeUpstreamProject('project:gamma', 'Gamma', '/srv/workspaces/gamma'),
  };

  const makeShellWireVector = (id, domainItem) => {
    const wire = JSON.parse(JSON.stringify(encodeShellItem(domainItem)));
    // Canonical expanded JSON: re-encode decoded domain item with compactShell/idTable omitted
    const decoded = decodeShellItem(JSON.parse(JSON.stringify(wire)));
    const plain = { ...decoded };
    delete plain.compactShell;
    delete plain.idTable;
    const canonicalWire = JSON.parse(JSON.stringify(encodeShellItem(plain)));
    delete canonicalWire.compactShell;
    delete canonicalWire.idTable;
    delete canonicalWire.ids;
    return { id, wire, expected: canonicalWire };
  };

  const shellWire = [
    makeShellWireVector('compact_snapshot_with_ids', snapshotDomainItem),
    makeShellWireVector('compact_thread_updated', threadUpdatedDomainItem),
    makeShellWireVector('compact_project_updated', projectUpdatedDomainItem),
  ];

  // -------------------------------------------------------------------------
  // 2. serverConfigWire (server.ts + settings.ts)
  // -------------------------------------------------------------------------
  const {
    serverConfigSnapshotDigest,
    compactProviderModelCapabilities,
    expandCompactServerConfig,
    serverConfigSnapshotUnchangedEvent,
    expandSnapshotUnchangedConfig,
    ServerProvider,
  } = serverMod;
  const {
    DEFAULT_SERVER_SETTINGS,
    ServerSettings,
    diffServerSettingsWire,
    applyServerSettingsWirePatch,
  } = settingsMod;

  const decodeProvider = Schema.decodeUnknownSync(ServerProvider);
  const encodeSettingsJson = Schema.encodeSync(Schema.toCodecJson(ServerSettings));

  const sharedOptionCapabilities = {
    reasoningEffortLevels: [
      { value: 'low', label: 'Low' },
      { value: 'high', label: 'High', isDefault: true },
    ],
    supportsFastMode: true,
    supportsThinkingToggle: false,
    contextWindowOptions: [],
    promptInjectedEffortLevels: [],
  };

  const providerA = decodeProvider({
    instanceId: 'codex-main',
    driver: 'codex',
    enabled: true,
    installed: true,
    version: '1.2.3',
    status: 'ready',
    auth: { status: 'authenticated' },
    checkedAt: '2026-10-01T00:00:00.000Z',
    models: [
      { slug: 'gpt-5.4', name: 'GPT-5.4', isCustom: false, capabilities: sharedOptionCapabilities },
      { slug: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', isCustom: false, capabilities: sharedOptionCapabilities },
    ],
    workspaceSnapshots: [
      {
        cwd: '/srv/workspaces/alpha',
        checkedAt: '2026-10-01T00:00:00.000Z',
        slashCommands: [],
        skills: [],
        models: [
          { slug: 'gpt-5.4', name: 'GPT-5.4', isCustom: false, capabilities: sharedOptionCapabilities },
        ],
      },
    ],
  });

  const baseServerConfig = {
    environment: {
      environmentId: 'env-golden-1',
      label: 'Golden Host',
      platform: { os: 'darwin', arch: 'arm64' },
      serverVersion: '0.2.0',
      capabilities: { orchestrationProtocolVersion: 2 },
    },
    auth: { policy: 'loopback-browser' },
    cwd: '/srv/workspaces',
    keybindingsConfigPath: '/srv/config/keybindings.json',
    keybindings: [],
    issues: [],
    providers: [providerA],
    availableEditors: ['vscode'],
    settings: DEFAULT_SERVER_SETTINGS,
  };
  const baseServerConfigJson = JSON.parse(
    JSON.stringify({
      ...baseServerConfig,
      settings: encodeSettingsJson(baseServerConfig.settings),
    }),
  );

  const configWithVolatiles = {
    ...baseServerConfig,
    serverTime: '2026-10-01T01:02:03.000Z',
    lastEventLoopStall: { durationMs: 320, occurredAt: '2026-10-01T01:00:00.000Z' },
    hostPressure: {
      memory: 'severe',
      cpu: 'none',
      io: 'none',
      disk: 'none',
      diskFreeBytes: 1024,
      heaviestAgents: [],
    },
    environmentThemes: [{ id: 'theme-1', name: 'Dark', appearance: 'dark', colors: {} }],
    usageLimitSources: [],
  };
  const configWithVolatilesJson = JSON.parse(
    JSON.stringify({
      ...configWithVolatiles,
      settings: encodeSettingsJson(configWithVolatiles.settings),
    }),
  );

  const configWithUpdatedCheckedAt = {
    ...baseServerConfig,
    providers: [
      decodeProvider({
        ...providerA,
        checkedAt: '2026-10-02T09:00:00.000Z',
      }),
    ],
  };
  const configWithUpdatedCheckedAtJson = JSON.parse(
    JSON.stringify({
      ...configWithUpdatedCheckedAt,
      settings: encodeSettingsJson(configWithUpdatedCheckedAt.settings),
    }),
  );

  const configWithDifferentSettings = {
    ...baseServerConfig,
    settings: {
      ...DEFAULT_SERVER_SETTINGS,
      addProjectBaseDirectory: '/srv/other-dir',
      ghqCloneLayout: true,
    },
  };
  const configWithDifferentSettingsJson = JSON.parse(
    JSON.stringify({
      ...configWithDifferentSettings,
      settings: encodeSettingsJson(configWithDifferentSettings.settings),
    }),
  );

  const snapshotDigestVectors = [
    {
      id: 'base_config',
      input: baseServerConfigJson,
      expected: serverConfigSnapshotDigest(baseServerConfig),
    },
    {
      id: 'volatiles_ignored_same_digest',
      input: configWithVolatilesJson,
      expected: serverConfigSnapshotDigest(configWithVolatiles),
    },
    {
      id: 'provider_checked_at_ignored_same_digest',
      input: configWithUpdatedCheckedAtJson,
      expected: serverConfigSnapshotDigest(configWithUpdatedCheckedAt),
    },
    {
      id: 'settings_change_alters_digest',
      input: configWithDifferentSettingsJson,
      expected: serverConfigSnapshotDigest(configWithDifferentSettings),
    },
  ];

  // compactModelCapabilities -> expandCompactServerConfig
  const compacted = compactProviderModelCapabilities([providerA]);
  const compactConfigWire = JSON.parse(
    JSON.stringify({
      ...baseServerConfigJson,
      providers: compacted.providers,
      modelCapabilityProfiles: compacted.modelCapabilityProfiles,
    }),
  );
  const expandedCompact = JSON.parse(
    JSON.stringify(
      expandCompactServerConfig({
        ...baseServerConfig,
        providers: compacted.providers,
        modelCapabilityProfiles: compacted.modelCapabilityProfiles,
      }),
    ),
  );
  expandedCompact.settings = encodeSettingsJson(baseServerConfig.settings);

  // snapshotUnchanged -> expandSnapshotUnchangedConfig
  const freshConfigForUnchanged = {
    ...configWithUpdatedCheckedAt,
    serverTime: '2026-10-02T09:00:01.000Z',
    lastEventLoopStall: { durationMs: 180, occurredAt: '2026-10-02T08:59:00.000Z' },
  };
  const unchangedEvent = JSON.parse(
    JSON.stringify(serverConfigSnapshotUnchangedEvent(freshConfigForUnchanged)),
  );
  const rebuiltFromUnchanged = JSON.parse(
    JSON.stringify(expandSnapshotUnchangedConfig(configWithVolatiles, unchangedEvent)),
  );
  rebuiltFromUnchanged.settings = encodeSettingsJson(baseServerConfig.settings);

  // settingsWirePatch -> diffServerSettingsWire + applyServerSettingsWirePatch
  const settingsBaseJson = JSON.parse(JSON.stringify(encodeSettingsJson(DEFAULT_SERVER_SETTINGS)));
  const settingsNext = {
    ...DEFAULT_SERVER_SETTINGS,
    addProjectBaseDirectory: '/srv/new-projects',
    ghqCloneLayout: true,
    observability: {
      ...DEFAULT_SERVER_SETTINGS.observability,
      otlpTracesUrl: 'https://otlp.example.test/v1/traces',
    },
  };
  const settingsNextJson = JSON.parse(JSON.stringify(encodeSettingsJson(settingsNext)));
  const patch1 = JSON.parse(JSON.stringify(diffServerSettingsWire(DEFAULT_SERVER_SETTINGS, settingsNext)));
  const applied1 = JSON.parse(
    JSON.stringify(
      encodeSettingsJson(applyServerSettingsWirePatch(DEFAULT_SERVER_SETTINGS, patch1)),
    ),
  );
  const settingsRevert = {
    ...settingsNext,
    addProjectBaseDirectory: DEFAULT_SERVER_SETTINGS.addProjectBaseDirectory,
    observability: {
      ...settingsNext.observability,
      otlpTracesUrl: DEFAULT_SERVER_SETTINGS.observability.otlpTracesUrl,
    },
  };
  const patch2 = JSON.parse(JSON.stringify(diffServerSettingsWire(settingsNext, settingsRevert)));
  const applied2 = JSON.parse(
    JSON.stringify(encodeSettingsJson(applyServerSettingsWirePatch(settingsNext, patch2))),
  );

  const serverConfigWire = {
    snapshotDigest: snapshotDigestVectors,
    compactServerConfig: [
      {
        id: 'shared_model_capability_profiles_and_workspace_snapshots',
        wire: compactConfigWire,
        expected: expandedCompact,
      },
    ],
    snapshotUnchanged: [
      {
        id: 'strips_volatiles_and_applies_check_stamps_and_server_time',
        cached: configWithVolatilesJson,
        event: unchangedEvent,
        expected: rebuiltFromUnchanged,
      },
    ],
    settingsWirePatch: [
      {
        id: 'set_scalars_and_nested_observability',
        base: settingsBaseJson,
        defaults: settingsBaseJson,
        patch: patch1,
        expected: applied1,
      },
      {
        id: 'unset_scalar_and_nested_key_via_null_or_unset',
        base: settingsNextJson,
        defaults: settingsBaseJson,
        patch: patch2,
        expected: applied2,
      },
    ],
  };

  // -------------------------------------------------------------------------
  // 3. hostPressure (packages/contracts/src/resourceTelemetry.ts)
  // -------------------------------------------------------------------------
  const {
    worstHostPressureLevel,
    severeHostPressureKinds,
    hostPressureRanking,
    hostPressureWarningKinds,
    hostPressureCulprit,
  } = resourceTelemetryMod;

  const pressureCases = [
    {
      id: 'all_none',
      pressure: { memory: 'none', cpu: 'none', io: 'none', disk: 'none', diskFreeBytes: 999999999, heaviestAgents: [] },
      threadId: 'th-1',
    },
    {
      id: 'elevated_cpu_only',
      pressure: { memory: 'none', cpu: 'elevated', io: 'none', disk: 'none', diskFreeBytes: null, heaviestAgents: [] },
      threadId: 'th-1',
    },
    {
      id: 'severe_memory_and_disk_actionable_order',
      pressure: {
        memory: 'severe',
        cpu: 'severe',
        io: 'elevated',
        disk: 'severe',
        diskFreeBytes: 50000000,
        heaviestAgents: [
          { threadId: 'th-heavy', agent: 'codex', memoryBytes: 4294967296, cpuCores: 3.5 },
        ],
      },
      threadId: 'th-heavy',
    },
    {
      id: 'severe_cpu_outranks_elevated_memory',
      pressure: {
        memory: 'elevated',
        cpu: 'severe',
        io: 'none',
        disk: 'none',
        diskFreeBytes: null,
        heaviestAgents: [
          { threadId: 'th-cpu', agent: 'claudeAgent', memoryBytes: 512000000, cpuCores: 7.2 },
        ],
      },
      threadId: 'th-cpu',
    },
    {
      id: 'macos_elevated_memory_warns_early',
      pressure: {
        memory: 'elevated',
        cpu: 'severe',
        io: 'none',
        disk: 'none',
        diskFreeBytes: null,
        macOSMemory: { since: 1700000000000, agentBytes: 3200000000 },
        heaviestAgents: [
          { threadId: 'th-mac', agent: 'codex', memoryBytes: 3200000000, cpuCores: null },
        ],
      },
      threadId: 'th-mac',
    },
    {
      id: 'macos_memory_null_suppresses_memory_warning',
      pressure: {
        memory: 'severe',
        cpu: 'none',
        io: 'none',
        disk: 'severe',
        diskFreeBytes: 12000000,
        macOSMemory: null,
        heaviestAgents: [
          { threadId: 'th-mac-null', agent: 'codex', memoryBytes: 1024, cpuCores: null },
        ],
      },
      threadId: 'th-mac-null',
    },
    {
      id: 'culprit_not_found_for_other_thread',
      pressure: {
        memory: 'severe',
        cpu: 'none',
        io: 'none',
        disk: 'none',
        diskFreeBytes: null,
        heaviestAgents: [
          { threadId: 'th-other', agent: 'codex', memoryBytes: 2048, cpuCores: 1.0 },
        ],
      },
      threadId: 'th-1',
    },
  ];

  const hostPressure = pressureCases.map((entry) => ({
    id: entry.id,
    pressure: entry.pressure,
    threadId: entry.threadId,
    expected: {
      worstLevel: worstHostPressureLevel(entry.pressure),
      severeKinds: [...severeHostPressureKinds(entry.pressure)],
      ranking: hostPressureRanking(entry.pressure),
      warningKinds: [...hostPressureWarningKinds(entry.pressure)],
      culprit: hostPressureCulprit(entry.pressure, entry.threadId),
    },
  }));

  // -------------------------------------------------------------------------
  // 4. socketAckWindow (packages/shared/src/socketFrameParts.ts)
  // -------------------------------------------------------------------------
  const { parseSocketAckWindow, SOCKET_BYTE_WINDOWED_STREAMS } = socketFramePartsMod;
  const ackWindowInputs = [
    { id: 'null_input', input: null },
    { id: 'undefined_input', input: UNDEFINED_SENTINEL },
    { id: 'empty_string', input: '' },
    { id: 'zero_clamped_to_one', input: '0' },
    { id: 'one', input: '1' },
    { id: 'two', input: '2' },
    { id: 'four_max', input: '4' },
    { id: 'oversized_clamped_to_four', input: '12' },
    { id: 'negative_rejected', input: '-2' },
    { id: 'float_rejected', input: '2.5' },
    { id: 'trailing_garbage_rejected', input: '4x' },
  ];

  const socketAckWindow = {
    parseSocketAckWindow: ackWindowInputs.map((entry) => ({
      id: entry.id,
      input: entry.input,
      expected: parseSocketAckWindow(materializeUndefined(entry.input)),
    })),
    byteWindowedMethods: [
      { method: 'terminal.attach', expected: SOCKET_BYTE_WINDOWED_STREAMS.has('terminal.attach') },
      { method: 'terminal.observe', expected: SOCKET_BYTE_WINDOWED_STREAMS.has('terminal.observe') },
      { method: 'orchestration.subscribeThread', expected: SOCKET_BYTE_WINDOWED_STREAMS.has('orchestration.subscribeThread') },
      { method: 'orchestration.subscribeShell', expected: SOCKET_BYTE_WINDOWED_STREAMS.has('orchestration.subscribeShell') },
    ],
  };

  return {
    shellWire,
    serverConfigWire,
    hostPressure,
    socketAckWindow,
  };
}

/**
 * Generates Phase 3 (Batch 10A-1 + 10A-2) Cross-Repo Golden vectors:
 * - hostRequest: hostKeyThumbprint, hostRequestCode, maskHostRequestAddress, hostRequestAddressDigest
 * - agentTools: suggestMcpServerName, isSuggestedMcpServerName, mcpServerTransportSummary,
 *   isSkillDisabled, isT3McpServer, isAgentMcpServerOff, threadToolOverridesEqual, applyThreadToolOverrides
 * - missingWorkspacePath: exact + legacy suffix + non-matching
 * - secretRequestPageUrl: valid http(s) vs unsafe schemes
 */
async function generatePhase3Vectors(ctx) {
  const hostRequestMod = await ctx.importUpstream('packages/shared/src/hostRequest.ts');
  const agentToolsContract = await ctx.importUpstream('packages/contracts/src/agentTools.ts');
  const agentToolsShared = await ctx.importUpstream('packages/shared/src/agentTools.ts');
  const orchV2 = await ctx.importUpstream('packages/contracts/src/orchestrationV2.ts');
  const secretReq = await ctx.importUpstream('packages/contracts/src/secretRequest.ts');

  const ed25519Pem =
    '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\n-----END PUBLIC KEY-----';
  const escapedNewlinePem =
    '-----BEGIN PUBLIC KEY-----\\nMCowBQYDK2VwAyEAGb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=\\n-----END PUBLIC KEY-----';
  const paddedPem =
    '  -----BEGIN PUBLIC KEY-----\n  MCowBQYDK2VwAyEA\n  Gb9ECWmEzf6FQbrBZ9w7lshQhqowtrbLDFw4rXAxZuE=  \n-----END PUBLIC KEY-----  ';

  const thumbprintCases = [
    { id: 'ed25519-spki', pem: ed25519Pem },
    { id: 'escaped-newlines', pem: escapedNewlinePem },
    { id: 'whitespace-padded', pem: paddedPem },
    { id: 'empty-pem', pem: '' },
    { id: 'headers-only', pem: '-----BEGIN PUBLIC KEY-----\n-----END PUBLIC KEY-----' },
    { id: 'invalid-base64', pem: '-----BEGIN PUBLIC KEY-----\nnot*valid*base64!\n-----END PUBLIC KEY-----' },
  ];
  const hostKeyThumbprint = thumbprintCases.map((c) => ({
    id: c.id,
    pem: c.pem,
    expected: hostRequestMod.hostKeyThumbprint(c.pem),
  }));

  const validTp = hostRequestMod.hostKeyThumbprint(ed25519Pem);
  const codeCases = [
    { id: 'req-1', requestId: 'hr_0123456789abcdef01', hostKeyThumbprint: validTp },
    { id: 'req-2', requestId: 'hr_AbCdEfGhIjKlMnOpQr', hostKeyThumbprint: validTp },
    { id: 'req-3', requestId: 'hr_zzzzzzzzzzzzzzzzzz', hostKeyThumbprint: 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_ab' },
  ];
  const hostRequestCode = codeCases.map((c) => ({
    id: c.id,
    requestId: c.requestId,
    hostKeyThumbprint: c.hostKeyThumbprint,
    expected: hostRequestMod.hostRequestCode({
      requestId: c.requestId,
      hostKeyThumbprint: c.hostKeyThumbprint,
    }),
  }));

  const maskCases = [
    { id: 'standard', address: 'alice@example.com' },
    { id: 'single-char', address: 'x@example.org' },
    { id: 'sub-at', address: 'a@b@example.com' },
    { id: 'leading-at', address: '@example.com' },
    { id: 'no-at', address: 'not-an-email' },
  ];
  const maskHostRequestAddress = maskCases.map((c) => ({
    id: c.id,
    address: c.address,
    expected: hostRequestMod.maskHostRequestAddress(c.address),
  }));

  const digestCases = [
    { id: 'trimmed-lower', address: '  Alice@Example.COM  ' },
    { id: 'already-norm', address: 'alice@example.com' },
    { id: 'unicode', address: 'dev+test@example.org' },
  ];
  const hostRequestAddressDigest = digestCases.map((c) => ({
    id: c.id,
    address: c.address,
    expected: hostRequestMod.hostRequestAddressDigest(c.address),
  }));

  const suggestCases = [
    { id: 'clean', name: 'GitHub', taken: [] },
    { id: 'punct-leading-digit', name: '123 My.Server!!', taken: [] },
    { id: 'collision', name: 'Linear', taken: ['linear', 'linear-2'] },
    { id: 'reserved-t3-code', name: 't3-code', taken: [] },
    { id: 'reserved-direct', name: 't3-code-direct', taken: ['t3-code-direct-2'] },
    { id: 'long-truncated', name: 'a'.repeat(55), taken: ['a'.repeat(48)] },
    { id: 'only-symbols', name: '---!!!---', taken: ['server'] },
  ];
  const suggestName = suggestCases.map((c) => {
    const suggested = agentToolsContract.suggestMcpServerName(c.name, new Set(c.taken));
    return {
      id: c.id,
      name: c.name,
      taken: c.taken,
      expected: suggested,
      expectedIsSuggested: agentToolsContract.isSuggestedMcpServerName(c.name, suggested),
      expectedReservedRejected: agentToolsContract.isSuggestedMcpServerName('t3-code', 't3-code'),
    };
  });

  const transportCases = [
    { id: 'stdio-args', transport: { type: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-fs'], env: [] } },
    { id: 'stdio-no-args', transport: { type: 'stdio', command: 'mcp-bin', args: [], env: [] } },
    { id: 'http', transport: { type: 'http', url: 'https://mcp.example.com/v1', headers: [] } },
  ];
  const transportSummary = transportCases.map((c) => ({
    id: c.id,
    transport: c.transport,
    expected: agentToolsContract.mcpServerTransportSummary(c.transport),
  }));

  const toolSettings = {
    disabledAgentMcpServers: ['figma', 'github', 'proj-only', 'env-toggled'],
    mcpServers: {
      github: { enabled: true, transport: { type: 'http', url: 'https://github.example.com', headers: [] } },
    },
    projectSettingsOverrides: {
      'proj-1': {
        mcpServers: {
          'proj-only': { enabled: true, transport: { type: 'stdio', command: 'proj-mcp', args: [], env: [] } },
          'env-toggled': { enabled: false },
        },
      },
    },
  };
  const agentMcpCheck = ['figma', 'github', 'proj-only', 'env-toggled', 'other'].map((name) => ({
    id: `mcp-${name}`,
    name,
    settings: toolSettings,
    expectedIsT3McpServer: agentToolsShared.isT3McpServer(toolSettings, name),
    expectedIsAgentMcpServerOff: agentToolsShared.isAgentMcpServerOff(toolSettings, name),
  }));

  const skillCases = [
    { id: 'case-insensitive', disabledSkills: ['Code-Review', 'deploy'], name: 'code-review' },
    { id: 'missing', disabledSkills: ['Code-Review'], name: 'lint' },
  ];
  const skillDisabled = skillCases.map((c) => ({
    id: c.id,
    disabledSkills: c.disabledSkills,
    name: c.name,
    expected: agentToolsShared.isSkillDisabled(c.disabledSkills, c.name),
  }));

  const overrideEqualCases = [
    { id: 'undef-empty', left: UNDEFINED_SENTINEL, right: { mcpServers: {}, skills: {} } },
    { id: 'reordered', left: { mcpServers: { a: true, b: false }, skills: { x: true } }, right: { mcpServers: { b: false, a: true }, skills: { x: true } } },
    { id: 'diff-val', left: { mcpServers: { a: true } }, right: { mcpServers: { a: false } } },
  ];
  const overridesEqual = overrideEqualCases.map((c) => ({
    id: c.id,
    left: c.left,
    right: c.right,
    expected: agentToolsShared.threadToolOverridesEqual(
      materializeUndefined(c.left),
      materializeUndefined(c.right),
    ),
  }));

  const effectiveBase = {
    mcpServers: {
      github: { enabled: true, transport: { type: 'http', url: 'https://github.example.com', headers: [] } },
      linear: { enabled: false, transport: { type: 'http', url: 'https://linear.example.com', headers: [] } },
    },
    disabledSkills: ['Deploy', 'Audit'],
  };
  const applyCases = [
    {
      id: 'toggle-both',
      effective: effectiveBase,
      overrides: { mcpServers: { github: false, linear: true, unknown: true }, skills: { deploy: true, lint: false } },
    },
    {
      id: 'empty-overrides',
      effective: effectiveBase,
      overrides: {},
    },
  ];
  const applyOverrides = applyCases.map((c) => ({
    id: c.id,
    effective: c.effective,
    overrides: c.overrides,
    expected: agentToolsShared.applyThreadToolOverrides(c.effective, c.overrides),
  }));

  const missingWorkspaceCases = [
    { id: 'current', message: orchV2.missingWorkspaceMessage('/workspace/repo') },
    { id: 'legacy', message: `${orchV2.missingWorkspaceMessage('/workspace/my repo')}. Restore the folder at this path before retrying.` },
    { id: 'windows-legacy', message: `${orchV2.missingWorkspaceMessage('C:\\work\\app')}. Restore the folder at this path before retrying.` },
    { id: 'prefix-only', message: orchV2.missingWorkspaceMessage('') },
    { id: 'unrelated', message: 'ENOENT: no such file' },
    { id: 'null', message: null },
  ];
  const missingWorkspacePath = missingWorkspaceCases.map((c) => {
    const out = orchV2.missingWorkspacePath(c.message);
    return {
      id: c.id,
      message: c.message,
      expected: out === undefined ? UNDEFINED_SENTINEL : out,
    };
  });

  const pageUrlCases = [
    { id: 'https-clean', value: 'https://console.example.com/keys?tab=api' },
    { id: 'http-localhost', value: 'http://localhost:3000/callback' },
    { id: 'http-ipv6', value: 'http://[::1]:8080/settings' },
    { id: 'javascript', value: 'javascript:alert(1)' },
    { id: 'file', value: 'file:///etc/passwd' },
    { id: 'data', value: 'data:text/html,<script>1</script>' },
    { id: 'ftp', value: 'ftp://files.example.com/a' },
    { id: 'relative', value: '/settings/keys' },
    { id: 'empty', value: '' },
  ];
  const secretRequestPageUrl = pageUrlCases.map((c) => {
    const parsed = secretReq.secretRequestPageUrl(c.value);
    return {
      id: c.id,
      value: c.value,
      expectedValid: parsed !== null,
      expectedProtocol: parsed ? parsed.protocol : null,
      expectedHost: parsed ? parsed.host : null,
    };
  });

  return {
    hostRequest: {
      hostKeyThumbprint,
      hostRequestCode,
      maskHostRequestAddress,
      hostRequestAddressDigest,
    },
    agentTools: {
      suggestName,
      transportSummary,
      agentMcpCheck,
      skillDisabled,
      overridesEqual,
      applyOverrides,
    },
    missingWorkspacePath,
    secretRequestPageUrl,
  };
}

async function generatePhase4Vectors(ctx) {
  const Schema = await import(
    pathToFileURL(
      path.resolve(
        ctx.upstreamRepo,
        'packages',
        'contracts',
        'node_modules',
        'effect',
        'dist',
        'Schema.js',
      ),
    ).href
  );
  const delimitedPreview = await ctx.importUpstream('packages/shared/src/delimitedPreview.ts');
  const mediaPreview = await ctx.importUpstream('packages/shared/src/mediaPreview.ts');
  const filePreview = await ctx.importUpstream('packages/shared/src/filePreview.ts');
  const readAloudContracts = await ctx.importUpstream('packages/contracts/src/readAloud.ts');
  const speechContracts = await ctx.importUpstream('packages/contracts/src/speech.ts');
  const speechShared = await ctx.importUpstream('packages/shared/src/speech.ts');

  const delimiterCases = [
    { id: 'csv-ext', file: { name: 'report.csv' } },
    { id: 'tsv-ext', file: { name: 'report.tsv' } },
    { id: 'csv-mime', file: { name: 'data.bin', mimeType: 'text/csv; charset=utf-8' } },
    { id: 'excel-csv', file: { name: 'sheet.csv', mimeType: 'application/vnd.ms-excel' } },
    { id: 'excel-xls-rejected', file: { name: 'sheet.xls', mimeType: 'application/vnd.ms-excel' } },
    { id: 'tsv-mime', file: { name: 'rows.txt', mimeType: 'text/tab-separated-values' } },
    { id: 'pdf-null', file: { name: 'doc.pdf', mimeType: 'application/pdf' } },
  ];
  const fileDelimiter = delimiterCases.map((c) => ({
    id: c.id,
    file: c.file,
    expected: delimitedPreview.filePreviewDelimiter(c.file),
  }));

  const parseDelimitedCases = [
    { id: 'basic-csv', text: 'a,b,c\n1,2,3', delimiter: ',', options: {} },
    { id: 'sep-semicolon', text: 'sep=;\nname;price\napple;1,50', delimiter: ',', options: {} },
    { id: 'quoted-sep-semicolon', text: '"sep=;"\r\ncol1;col2\r\n"x;y";z', delimiter: ',', options: {} },
    { id: 'bom-and-leading-blank', text: '\uFEFF\n\nk1;k2\nv1;v2', delimiter: ',', options: {} },
    { id: 'ragged-semicolon', text: 'a;b\n1;2;3', delimiter: ',', options: {} },
    { id: 'escaped-quotes', text: 'a,b\n"he ""said""",ok', delimiter: ',', options: {} },
    { id: 'surrogate-max-cell', text: 'col\nA\uD83D\uDE00B', delimiter: ',', options: { maxCellLength: 2 } },
    { id: 'unclosed-quote', text: 'a,b\n"unterminated,2', delimiter: ',', options: {} },
    { id: 'tsv-explicit', text: 'x\ty\n1\t2', delimiter: '\t', options: {} },
  ];
  const parseDelimited = parseDelimitedCases.map((c) => ({
    id: c.id,
    text: c.text,
    delimiter: c.delimiter,
    options: c.options,
    expected: delimitedPreview.parseDelimitedPreview(c.text, c.delimiter, c.options),
  }));

  const audioExtCases = ['.mp3', '.opus', '.flac', '.m4a', '.weba', '.OGG', '.txt', 'mp3'];
  const audioMime = audioExtCases.map((ext, i) => ({
    id: `audio-ext-${i}`,
    ext,
    expected: mediaPreview.audioMimeTypeFromExtension(ext),
  }));

  const mediaPathCases = [
    { id: 'data-png', path: 'data:image/png;base64,AAAA' },
    { id: 'data-audio', path: 'data:audio/ogg;base64,BBBB' },
    { id: 'angle-jfif', path: '<https://cdn.example.com/img/a%20b.jfif?w=200#top>' },
    { id: 'heic', path: 'photos/IMG_001.HEIC' },
    { id: 'svg', path: 'assets/logo.svg' },
    { id: 'opus', path: 'voice/note.opus' },
    { id: 'mp4', path: 'clips/demo.mp4' },
    { id: 'plain-txt', path: 'README.txt' },
  ];
  const mediaClassify = mediaPathCases.map((c) => ({
    id: c.id,
    path: c.path,
    expectedMime: mediaPreview.mediaMimeType(c.path),
    expectedKind: mediaPreview.mediaKindFromPath(c.path),
  }));

  const viewedImageCases = [
    { id: 'rel-png', input: '  screenshots/out.png  ' },
    { id: 'rel-jfif', input: 'img/photo.JFIF' },
    { id: 'file-url', input: 'file:///workspace/pic.heic' },
    { id: 'https-rejected', input: 'https://example.com/pic.png' },
    { id: 'newline-rejected', input: 'a.png\nb.png' },
    { id: 'non-image-rejected', input: 'notes.md' },
    { id: 'non-string', input: 123 },
  ];
  const viewedImage = viewedImageCases.map((c) => {
    const out = mediaPreview.viewedImagePreviewPath(c.input);
    return {
      id: c.id,
      input: c.input,
      expected: out === undefined ? UNDEFINED_SENTINEL : out,
    };
  });

  const epubUrlCases = [
    { id: 'valid-https', uri: 'https://env.example.com/api/assets/book.epub?tok=1', name: 'Guide.epub' },
    { id: 'valid-http', uri: 'http://127.0.0.1:3773/api/assets/dir/manual.epub', name: 'Manual' },
    { id: 'wrong-prefix', uri: 'https://env.example.com/static/book.epub', name: 'Bad' },
    { id: 'userinfo-rejected', uri: 'https://user:pass@env.example.com/api/assets/book.epub', name: 'Cred' },
    { id: 'js-rejected', uri: 'javascript:alert(1)', name: 'XSS' },
  ];
  const epubUrl = epubUrlCases.map((c) => ({
    id: c.id,
    uri: c.uri,
    name: c.name,
    expected: filePreview.epubPreviewUrl(c.uri, c.name),
  }));

  const longPrefix = 'A'.repeat(299) + '\uD83D\uDE00tail';
  const epubReqCases = [
    { id: 'valid-req', url: 'https://env.example.com/epub-preview.html#file=%2Fapi%2Fassets%2Fbook.epub%3Ftok%3D1&name=My%20Book' },
    { id: 'traversal-rejected', url: 'https://env.example.com/epub-preview.html#file=%2Fapi%2Fassets%2F..%2F..%2Fetc%2Fpasswd&name=Bad' },
    { id: 'scheme-rel-rejected', url: 'https://env.example.com/epub-preview.html#file=%2F%2Fevil.example.com%2Fapi%2Fassets%2Fx.epub&name=Evil' },
    { id: 'surrogate-300-clamp', url: `https://env.example.com/epub-preview.html#file=%2Fapi%2Fassets%2Flong.epub&name=${encodeURIComponent(longPrefix)}` },
    { id: 'empty-name-default', url: 'https://env.example.com/epub-preview.html#file=%2Fapi%2Fassets%2Fnoname.epub&name=' },
  ];
  const epubRequest = epubReqCases.map((c) => ({
    id: c.id,
    url: c.url,
    expected: filePreview.epubPreviewRequest(new URL(c.url)),
  }));

  const catalog = {
    defaultModel: 'm-default',
    apiKeyProvider: 'elevenlabs',
    supportsModelSelection: true,
    supportsVoiceSelection: true,
    speedAppliedByProvider: true,
    models: [
      { id: 'm-default', name: 'Default', voices: ['v1'] },
      { id: 'm-client-speed', name: 'ClientSpeed', voices: ['v1'], speedAppliedByProvider: false },
    ],
  };
  const speedAppliedCases = [
    { id: 'inherit-true', catalog, model: 'm-default' },
    { id: 'override-false', catalog, model: 'm-client-speed' },
    { id: 'unknown-fallback', catalog, model: 'm-other' },
    {
      id: 'catalog-false-override-true',
      catalog: {
        ...catalog,
        speedAppliedByProvider: false,
        models: [{ id: 'm-srv', name: 'Srv', voices: ['v1'], speedAppliedByProvider: true }],
      },
      model: 'm-srv',
    },
  ];
  const speedApplied = speedAppliedCases.map((c) => ({
    id: c.id,
    catalog: c.catalog,
    model: c.model,
    expected: readAloudContracts.speechSpeedAppliedByProvider(c.catalog, c.model),
  }));

  const decodeReadAloudSettings = Schema.decodeUnknownSync(readAloudContracts.ReadAloudSettings);
  const readAloudSettingsCases = [
    {
      id: 'legacy-openai-to-off',
      input: {
        provider: 'openai',
        environmentId: null,
        model: '',
        voice: '',
        speed: 1,
        language: 'auto',
        skipCodeBlocks: true,
      },
    },
    {
      id: 'legacy-chatgpt-to-off',
      input: {
        provider: 'chatgpt',
        environmentId: null,
        model: '',
        voice: '',
        speed: 1.25,
        language: 'zh',
        skipCodeBlocks: false,
        backgroundPlayback: false,
      },
    },
    {
      id: 'elevenlabs-valid',
      input: {
        provider: 'elevenlabs',
        environmentId: 'env-read-1',
        model: 'eleven_flash_v2_5',
        voice: 'rachel',
        speed: 1.5,
        language: 'en',
        skipCodeBlocks: true,
        backgroundPlayback: true,
      },
    },
  ];
  const readAloudSettings = readAloudSettingsCases.map((c) => ({
    id: c.id,
    input: c.input,
    expected: decodeReadAloudSettings(c.input),
  }));

  const isApiKey = Schema.is(speechContracts.CloudSpeechApiKey);
  const isModelId = Schema.is(speechContracts.CloudSpeechModelId);
  const apiKeyCases = [
    { id: 'valid-synthetic', value: 'demo-key-value-001' },
    { id: 'url-rejected', value: 'https://api.example.com/key' },
    { id: 'space-rejected', value: 'has space inside' },
    { id: 'empty-rejected', value: '   ' },
  ];
  const cloudApiKeyValidation = apiKeyCases.map((c) => ({
    id: c.id,
    value: c.value,
    expected: isApiKey(c.value),
  }));

  const modelIdCases = [
    { id: 'valid-whisper', value: 'openai/whisper-large-v3-turbo' },
    { id: 'openrouter-router-rejected', value: 'openrouter/auto' },
    { id: 'nitro-suffix-rejected', value: 'openai/whisper:nitro' },
    { id: 'no-slash-rejected', value: 'whisper' },
  ];
  const cloudModelIdValidation = modelIdCases.map((c) => ({
    id: c.id,
    value: c.value,
    expected: isModelId(c.value),
  }));

  const sampleOptions = {
    speechLanguage: 'zh',
    speechTranslateToEnglish: false,
    speechCustomWords: [{ term: 'HarmonyOS', aliases: ['鸿蒙'] }],
    speechRemoveFillerWords: true,
    speechSilenceFiltering: true,
  };
  const s16Sample = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80, 0x34, 0x12]);
  const f32Sample = new Uint8Array(new Float32Array([0, 0.5, -0.5, 0.25]).buffer);
  const encodedPcm16 = speechShared.encodeSpeechPcmRequest({ s16le: s16Sample }, sampleOptions);
  const decodedPcm16 = speechShared.decodeSpeechPcmRequestRaw(encodedPcm16);
  const encodedF32 = speechShared.encodeSpeechPcmRequest(f32Sample, sampleOptions);
  const decodedF32 = speechShared.decodeSpeechPcmRequestRaw(encodedF32);
  const pcmWire = [
    {
      id: 'pcm16-framed',
      encoding: 'pcm16',
      options: sampleOptions,
      audioBase64: Buffer.from(s16Sample).toString('base64'),
      headerUint32Le: new DataView(encodedPcm16.buffer, encodedPcm16.byteOffset, 4).getUint32(0, true),
      expectedAudioBase64: Buffer.from(decodedPcm16.audio).toString('base64'),
      expectedEncoding: decodedPcm16.encoding,
      expectedFrameBase64: Buffer.from(encodedPcm16).toString('base64'),
    },
    {
      id: 'float32-framed',
      encoding: 'float32',
      options: sampleOptions,
      audioBase64: Buffer.from(f32Sample).toString('base64'),
      headerUint32Le: new DataView(encodedF32.buffer, encodedF32.byteOffset, 4).getUint32(0, true),
      expectedAudioBase64: Buffer.from(decodedF32.audio).toString('base64'),
      expectedEncoding: decodedF32.encoding,
      expectedFrameBase64: Buffer.from(encodedF32).toString('base64'),
    },
  ];

  return {
    delimitedPreview: {
      fileDelimiter,
      parseDelimited,
    },
    mediaPreview: {
      audioMime,
      mediaClassify,
      viewedImage,
    },
    epubPreview: {
      epubUrl,
      epubRequest,
    },
    readAloud: {
      speedApplied,
      readAloudSettings,
    },
    speechPcm16: {
      cloudApiKeyValidation,
      cloudModelIdValidation,
      pcmWire,
    },
  };
}

/**
 * Generates Phase 5 (Batch 11A-1 + 11A-2) golden vectors directly from upstream
 * `73cfeaa6d59` sources via `git show`:
 *   - packages/shared/src/sidebarRowLayout.ts (`sidebarRowLayoutProblem`)
 *   - packages/contracts/src/scheduledTask.ts (`scheduledTaskThreadMode`,
 *     `scheduledTaskEffectiveSendMode`, `isWebhookDedupeTemplate`)
 *   - packages/shared/src/promptLinks.ts (`sanitizeLinkedPrompt`)
 *   - packages/contracts/src/orchestrationV2.ts (`orchestrationV2SubagentDisplayStatus`,
 *     `sameThreadGroup`)
 */
async function generatePhase5Vectors(ctx) {
  const sidebarLayout = await ctx.importUpstream('packages/shared/src/sidebarRowLayout.ts');
  const scheduledTaskMod = await ctx.importUpstream('packages/contracts/src/scheduledTask.ts');
  const promptLinksMod = await ctx.importUpstream('packages/shared/src/promptLinks.ts');
  const orchestrationMod = await ctx.importUpstream('packages/contracts/src/orchestrationV2.ts');

  // 1. sidebarRowLayoutProblem
  const baseLayout = sidebarLayout.DEFAULT_STORED_SIDEBAR_ROW_LAYOUT;
  const cloneLayout = (patch = {}) => ({
    top: [...baseLayout.top],
    middle: [...baseLayout.middle],
    bottom: [...baseLayout.bottom],
    hidden: [...baseLayout.hidden],
    ...patch,
  });

  const sidebarLayoutCases = [
    { id: 'empty-reset-valid', layout: {} },
    { id: 'default-valid', layout: cloneLayout() },
    {
      id: 'wrap-title-compact-env-branch',
      layout: cloneLayout({
        middle: ['title:wrap'],
        bottom: baseLayout.bottom.map((item) => (item === 'environment:wide' ? 'environment:compact' : item)),
        hidden: ['branch:compact'],
        keep: ['middle', 'bottom'],
      }),
    },
    { id: 'keep-empty-valid', layout: cloneLayout({ keep: [] }) },
    { id: 'keep-middle-only-rejected', layout: cloneLayout({ keep: ['middle'] }) },
    { id: 'keep-bottom-only-rejected', layout: cloneLayout({ keep: ['bottom'] }) },
    { id: 'keep-invalid-line-rejected', layout: cloneLayout({ keep: ['top'] }) },
    {
      id: 'spacers-at-limit-6',
      layout: cloneLayout({
        top: [...baseLayout.top, 'spacer', 'spacer'],
        middle: [...baseLayout.middle, 'spacer'],
        bottom: [...baseLayout.bottom, 'spacer'],
      }),
    },
    {
      id: 'spacers-over-limit-7',
      layout: cloneLayout({
        top: [...baseLayout.top, 'spacer', 'spacer', 'spacer'],
        middle: [...baseLayout.middle, 'spacer'],
        bottom: [...baseLayout.bottom, 'spacer'],
      }),
    },
    {
      id: 'spacer-in-hidden-rejected',
      layout: cloneLayout({
        hidden: [...baseLayout.hidden, 'spacer'],
      }),
    },
    {
      id: 'duplicate-item-across-lines',
      layout: cloneLayout({
        bottom: [...baseLayout.bottom, 'time'],
      }),
    },
    {
      id: 'missing-item',
      layout: cloneLayout({
        bottom: baseLayout.bottom.filter((item) => item !== 'pullRequest'),
      }),
    },
    {
      id: 'unknown-item',
      layout: cloneLayout({
        bottom: [...baseLayout.bottom, 'mystery'],
      }),
    },
    {
      id: 'invalid-form-on-non-form-item',
      layout: cloneLayout({
        top: baseLayout.top.map((item) => (item === 'time' ? 'time:compact' : item)),
      }),
    },
    {
      id: 'invalid-form-on-title',
      layout: cloneLayout({
        middle: ['title:compact'],
      }),
    },
    {
      id: 'unknown-line-rejected',
      layout: cloneLayout({
        footer: [],
      }),
    },
  ];
  const sidebarRowLayout = {
    problems: sidebarLayoutCases.map((c) => ({
      id: c.id,
      layout: c.layout,
      expected: sidebarLayout.sidebarRowLayoutProblem(c.layout),
    })),
  };

  // 2. scheduledTask threadMode / effectiveSendMode / isWebhookDedupeTemplate
  const threadModeCases = [
    { id: 'explicit-new-thread', input: { threadId: 'thr_1', threadMode: 'new_thread' } },
    { id: 'explicit-continue', input: { threadId: null, threadMode: 'continue' } },
    { id: 'explicit-fresh-session', input: { threadId: 'thr_1', threadMode: 'fresh_session' } },
    { id: 'legacy-null-thread-id', input: { threadId: null } },
    { id: 'legacy-bound-thread-id', input: { threadId: 'thr_42' } },
  ];
  const sendModeCases = [
    { id: 'continue-auto', input: { threadId: 'thr_1', threadMode: 'continue', sendMode: 'auto' } },
    { id: 'continue-queue', input: { threadId: 'thr_1', threadMode: 'continue', sendMode: 'queue' } },
    { id: 'new-thread-auto-coerced', input: { threadId: null, threadMode: 'new_thread', sendMode: 'auto' } },
    { id: 'fresh-session-auto-coerced', input: { threadId: 'thr_1', threadMode: 'fresh_session', sendMode: 'auto' } },
    { id: 'legacy-null-auto-coerced', input: { threadId: null, sendMode: 'auto' } },
    { id: 'legacy-bound-auto-preserved', input: { threadId: 'thr_9', sendMode: 'auto' } },
    { id: 'legacy-bound-queue-preserved', input: { threadId: 'thr_9', sendMode: 'queue' } },
  ];
  const dedupeTemplateCases = [
    { id: 'body-id', value: '{{body.id}}' },
    { id: 'header-delivery', value: '{{headers.x-github-delivery}}' },
    { id: 'query-event', value: '{{query.event}}' },
    { id: 'request-token', value: '{{request}}' },
    { id: 'composite-template', value: 'pr-{{body.pull_request.number}}-{{headers.x-event}}' },
    { id: 'plain-literal', value: 'static-key-123' },
    { id: 'unknown-root-rejected', value: '{{env.API_KEY}}' },
    { id: 'empty-braces-rejected', value: '{{}}' },
    { id: 'unclosed-open-braces-rejected', value: '{{body.id' },
    { id: 'dangling-close-braces-rejected', value: 'body.id}}' },
    { id: 'nested-braces-rejected', value: '{{{body.id}}}' },
    { id: 'empty-path-segment-rejected', value: '{{body..id}}' },
    { id: 'whitespace-only-rejected', value: '   ' },
    { id: 'empty-rejected', value: '' },
  ];
  const scheduledTaskModes = {
    threadMode: threadModeCases.map((c) => ({
      id: c.id,
      input: c.input,
      expected: scheduledTaskMod.scheduledTaskThreadMode(c.input),
    })),
    effectiveSendMode: sendModeCases.map((c) => ({
      id: c.id,
      input: c.input,
      expected: scheduledTaskMod.scheduledTaskEffectiveSendMode(c.input),
    })),
    webhookDedupeTemplate: dedupeTemplateCases.map((c) => ({
      id: c.id,
      value: c.value,
      expected: scheduledTaskMod.isWebhookDedupeTemplate(c.value),
    })),
  };

  // 3. promptLinks.sanitizeLinkedPrompt
  const promptLinkCases = [
    { id: 'simple-ascii', raw: 'Fix the failing test in CI' },
    { id: 'trim-and-crlf', raw: '  Line 1\r\nLine 2\rLine 3  ' },
    { id: 'slash-command-multiline', raw: '  /plan\nstep 1\nstep 2  ' },
    { id: 'strip-null-and-controls', raw: 'Hello\u0000World\u0007\u001b[31mRed\tTabbed\nNewline' },
    { id: 'strip-bidi-and-bom', raw: '\uFEFFReview\u202Ecode\u2066safely\u200B!' },
    { id: 'cjk-and-emoji', raw: '请帮我排查线上 502 错误 🚀，并补充回归测试。' },
    { id: 'whitespace-only', raw: '   \r\n\t  ' },
    { id: 'empty', raw: '' },
    { id: 'exact-8000-chars', raw: 'a'.repeat(8000) },
    { id: 'over-8000-chars', raw: 'a'.repeat(8010) },
    { id: 'surrogate-at-8000-boundary', raw: 'a'.repeat(7999) + '🚀' + 'tail' },
  ];
  const promptLinks = {
    sanitize: promptLinkCases.map((c) => ({
      id: c.id,
      raw: c.raw,
      expected: promptLinksMod.sanitizeLinkedPrompt(c.raw),
    })),
  };

  // 4. orchestrationV2SubagentDisplayStatus & sameThreadGroup
  const subagentStatusCases = [
    { id: 'idle-parked', input: { status: 'idle', parked: true } },
    { id: 'idle-unparked', input: { status: 'idle' } },
    { id: 'working-parked', input: { status: 'working', parked: true } },
    { id: 'waiting-plain', input: { status: 'waiting' } },
    { id: 'stopped-plain', input: { status: 'stopped' } },
    { id: 'error-plain', input: { status: 'error' } },
  ];
  const groupPairs = [
    { id: 'both-null', a: null, b: null },
    { id: 'null-vs-undefined', a: null, b: undefined },
    { id: 'null-vs-group', a: null, b: { id: 'g1', name: 'Ops' } },
    { id: 'equal-no-icon', a: { id: 'g1', name: 'Ops' }, b: { id: 'g1', name: 'Ops' } },
    {
      id: 'equal-emoji-icon',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } },
      b: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } },
    },
    { id: 'diff-id', a: { id: 'g1', name: 'Ops' }, b: { id: 'g2', name: 'Ops' } },
    { id: 'diff-name', a: { id: 'g1', name: 'Ops' }, b: { id: 'g1', name: 'Release' } },
    {
      id: 'diff-icon-presence',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } },
      b: { id: 'g1', name: 'Ops' },
    },
    {
      id: 'diff-icon-kind',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } },
      b: { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'rocket', color: 'blue' } },
    },
    {
      id: 'diff-icon-emoji',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🚀' } },
      b: { id: 'g1', name: 'Ops', icon: { kind: 'emoji', emoji: '🔥' } },
    },
    {
      id: 'equal-monogram-icon',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'monogram', text: 'OP', color: 'blue' } },
      b: { id: 'g1', name: 'Ops', icon: { kind: 'monogram', text: 'OP', color: 'blue' } },
    },
    {
      id: 'diff-lucide-color',
      a: { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'bug', color: 'red' } },
      b: { id: 'g1', name: 'Ops', icon: { kind: 'lucide', name: 'bug', color: 'blue' } },
    },
  ];
  const subagentAndGroups = {
    subagentDisplayStatus: subagentStatusCases.map((c) => ({
      id: c.id,
      input: c.input,
      expected: orchestrationMod.orchestrationV2SubagentDisplayStatus(c.input),
    })),
    sameThreadGroup: groupPairs.map((c) => ({
      id: c.id,
      a: c.a === undefined ? UNDEFINED_SENTINEL : c.a,
      b: c.b === undefined ? UNDEFINED_SENTINEL : c.b,
      expected: orchestrationMod.sameThreadGroup(c.a, c.b),
    })),
  };

  return {
    sidebarRowLayout,
    scheduledTaskModes,
    promptLinks,
    subagentAndGroups,
  };
}

/**
 * Extensible suite registry.
 */
const SUITE_REGISTRY = [
  {
    id: 'phase1',
    file: 'phase1-vectors.json',
    description:
      'Phase 1 golden vectors for canonicalDigest, changedFileKind, scheduledTask, agentAwareness, and rpcPermissions',
    upstreamSources: [
      'packages/contracts/src/auth.ts',
      'packages/contracts/src/canonicalDigest.ts',
      'packages/contracts/src/clientRpcPermissions.ts',
      'packages/contracts/src/git.ts',
      'packages/contracts/src/orchestrationV2.ts',
      'packages/contracts/src/peerLink.ts',
      'packages/contracts/src/rpc.ts',
      'packages/contracts/src/scheduledTask.ts',
      'packages/contracts/src/settings.ts',
      'packages/contracts/src/settingsSecretValue.ts',
      'packages/shared/src/agentAwareness.ts',
      'packages/shared/src/changedFileKind.ts',
      'packages/shared/src/orchestrationV2PendingBackgroundWork.ts',
    ],
    generate: generatePhase1Vectors,
  },
  {
    id: 'phase2',
    file: 'phase2-vectors.json',
    description:
      'Phase 2 golden vectors for compact shell wire codecs, ServerConfig digest/compact/unchanged/settings-patch, HostPressure telemetry, and WS ackWindow rules',
    upstreamSources: [
      'packages/contracts/src/canonicalDigest.ts',
      'packages/contracts/src/orchestrationV2.ts',
      'packages/contracts/src/orchestrationV2ShellWire.ts',
      'packages/contracts/src/resourceTelemetry.ts',
      'packages/contracts/src/rpc.ts',
      'packages/contracts/src/server.ts',
      'packages/contracts/src/settings.ts',
      'packages/shared/src/socketFrameParts.ts',
    ],
    generate: generatePhase2Vectors,
  },
  {
    id: 'phase3',
    file: 'phase3-vectors.json',
    description:
      'Phase 3 golden vectors for RelayHostRequests crypto/code/mask, AgentTools naming/overrides, missingWorkspacePath, and secretRequestPageUrl',
    upstreamSources: [
      'packages/contracts/src/agentTools.ts',
      'packages/contracts/src/orchestrationV2.ts',
      'packages/contracts/src/secretRequest.ts',
      'packages/shared/src/agentTools.ts',
      'packages/shared/src/hostRequest.ts',
      'packages/shared/src/projectSettings.ts',
    ],
    generate: generatePhase3Vectors,
  },
  {
    id: 'phase4',
    file: 'phase4-vectors.json',
    description:
      'Phase 4 golden vectors for delimitedPreview (sep=;/BOM/quotes/surrogates), mediaPreview, epubPreviewUrl/Request, readAloud settings/speed, and speech PCM16 wire framing',
    upstreamSources: [
      'packages/contracts/src/readAloud.ts',
      'packages/contracts/src/speech.ts',
      'packages/shared/src/delimitedPreview.ts',
      'packages/shared/src/filePreview.ts',
      'packages/shared/src/mediaPreview.ts',
      'packages/shared/src/speech.ts',
    ],
    generate: generatePhase4Vectors,
  },
  {
    id: 'phase5',
    file: 'phase5-vectors.json',
    description:
      'Phase 5 golden vectors for sidebarRowLayoutProblem, scheduledTask threadMode/sendMode/dedupe templates, sanitizeLinkedPrompt, orchestrationV2SubagentDisplayStatus, and sameThreadGroup',
    upstreamSources: [
      'packages/contracts/src/orchestrationV2.ts',
      'packages/contracts/src/scheduledTask.ts',
      'packages/shared/src/promptLinks.ts',
      'packages/shared/src/sidebarRowLayout.ts',
    ],
    generate: generatePhase5Vectors,
  },
];

async function main() {
  const { upstreamRepo, check } = parseCliArgs(process.argv.slice(2));
  verifyUpstreamCommit(upstreamRepo);

  const loader = installUpstreamGitLoader(upstreamRepo);
  const ctx = {
    upstreamRepo,
    upstreamSha: UPSTREAM_TARGET_SHA,
    importUpstream: loader.importUpstream,
    gitShow: loader.gitShow,
  };

  const generatedFiles = new Map();
  const manifestSuites = [];
  const allUpstreamSources = new Set();
  let totalVectorCount = 0;

  for (const suite of SUITE_REGISTRY) {
    const sections = await suite.generate(ctx);
    const countsBySection = {};
    let vectorCount = 0;
    for (const [sectionName, sectionValue] of Object.entries(sections)) {
      const count = countSectionVectors(sectionValue);
      countsBySection[sectionName] = count;
      vectorCount += count;
    }

    const sortedSources = [...suite.upstreamSources].sort();
    for (const src of sortedSources) {
      allUpstreamSources.add(src);
      // Ensure every declared source has its exact git blob hash recorded.
      loader.gitShow(src);
    }

    const suitePayload = {
      schemaVersion: 1,
      suiteId: suite.id,
      upstreamSha: UPSTREAM_TARGET_SHA,
      generatedBy: GENERATOR_ID,
      undefinedSentinel: UNDEFINED_SENTINEL,
      upstreamSources: sortedSources,
      countsBySection,
      vectorCount,
      sections,
    };

    const serialized = formatJson(suitePayload);
    const digest = sha256Hex(serialized);
    generatedFiles.set(suite.file, serialized);

    manifestSuites.push({
      id: suite.id,
      file: suite.file,
      description: suite.description,
      sha256: digest,
      vectorCount,
      countsBySection,
      upstreamSources: sortedSources,
    });
    totalVectorCount += vectorCount;
  }

  const sortedAllSources = [...allUpstreamSources].sort();
  const upstreamSourceDigests = {};
  for (const src of sortedAllSources) {
    upstreamSourceDigests[src] = loader.gitBlobHashes.get(src);
  }

  const manifest = {
    schemaVersion: 1,
    upstreamSha: UPSTREAM_TARGET_SHA,
    generatedBy: GENERATOR_ID,
    upstreamSources: sortedAllSources,
    upstreamSourceDigests,
    suites: manifestSuites,
    totalVectorCount,
  };

  generatedFiles.set('manifest.json', formatJson(manifest));

  if (check) {
    const drifts = [];
    for (const [fileName, expectedContent] of generatedFiles.entries()) {
      const fullPath = path.join(OUTPUT_DIR, fileName);
      if (!existsSync(fullPath)) {
        drifts.push(`Missing golden file: tests/upstream-golden/${fileName}`);
        continue;
      }
      const actualContent = readFileSync(fullPath, 'utf8');
      if (actualContent !== expectedContent) {
        drifts.push(
          `Drift detected in tests/upstream-golden/${fileName} ` +
            `(on-disk sha256=${sha256Hex(actualContent).slice(0, 12)}, ` +
            `expected sha256=${sha256Hex(expectedContent).slice(0, 12)})`,
        );
      }
    }

    if (drifts.length > 0) {
      for (const message of drifts) {
        console.error(`[check] ${message}`);
      }
      process.exit(1);
    }

    console.log(
      `[check] OK: ${generatedFiles.size} files match upstream ${UPSTREAM_TARGET_SHA.slice(0, 12)} ` +
        `(${totalVectorCount} vectors across ${manifestSuites.length} suite(s))`,
    );
    return;
  }

  mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const [fileName, content] of generatedFiles.entries()) {
    const fullPath = path.join(OUTPUT_DIR, fileName);
    writeFileSync(fullPath, content, 'utf8');
  }

  console.log(
    `Generated ${generatedFiles.size} golden fixture files from upstream ${UPSTREAM_TARGET_SHA} ` +
      `(${loader.gitBlobHashes.size} upstream blobs loaded via git show):`,
  );
  for (const suite of manifestSuites) {
    console.log(
      `  - tests/upstream-golden/${suite.file}: ${suite.vectorCount} vectors ` +
        `(sha256=${suite.sha256.slice(0, 16)}...)`,
    );
    for (const [section, count] of Object.entries(suite.countsBySection)) {
      console.log(`      * ${section}: ${count}`);
    }
  }
}

await main();
