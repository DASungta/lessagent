import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = data(
  compile(await readFile(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url), 'utf8'))
);
const threadHandoffSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/ThreadHandoff.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const threadHandoffUrl = data(compile(threadHandoffSource));

const TH = await import(threadHandoffUrl);

async function loadHandoffCardHarness() {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/HandoffRequestCard.ets', import.meta.url),
    'utf8'
  );
  const parts = source.split('\n@Component\nexport struct ');
  assert.equal(parts.length, 3, 'HandoffRequestCard.ets must export both HandoffRequestCard and WorkspaceRecoveryBanner');

  const stripBuild = (structBody) => {
    const buildIdx = structBody.indexOf('\n  build() {');
    assert.ok(buildIdx > 0, 'struct must define build()');
    return structBody.slice(0, buildIdx) + '\n}\n';
  };

  const cardLogic = 'export class ' + stripBuild(parts[1]);
  const bannerLogic = 'export class ' + stripBuild(parts[2]);

  const combined =
    `import { isSelectableHandoffOption, selectHandoffTargetOption } from ${JSON.stringify(threadHandoffUrl)};\n` +
    cardLogic
      .replace(/^\s*@(?:Prop|State)(?:\s+@Watch\([^)]*\))?\s+/gm, '  ')
      .replace(/\bprivate\s+/g, '') +
    '\n' +
    bannerLogic
      .replace(/^\s*@(?:Prop|State)(?:\s+@Watch\([^)]*\))?\s+/gm, '  ')
      .replace(/\bprivate\s+/g, '');

  const mod = await import(data(compile(combined) + '\n//' + Math.random()));
  return { mod, source };
}

// ---------------------------------------------------------------------------
// 1. Missing workspace recovery (packages/contracts/src/orchestrationV2.ts:565-579)
// ---------------------------------------------------------------------------

test('missingWorkspaceMessage & missingWorkspacePath match upstream parity and edge cases', () => {
  assert.equal(TH.WORKSPACE_MISSING_ERROR_CODE, 't3_workspace_missing');
  assert.equal(
    TH.MISSING_WORKSPACE_MESSAGE_PREFIX,
    "This thread's workspace folder no longer exists or is not a directory: "
  );
  assert.equal(
    TH.LEGACY_MISSING_WORKSPACE_MESSAGE_SUFFIX,
    '. Restore the folder at this path before retrying.'
  );

  // Round-trip current message format
  const currentMsg = TH.missingWorkspaceMessage('/Users/dev/projects/t3code');
  assert.equal(
    currentMsg,
    "This thread's workspace folder no longer exists or is not a directory: /Users/dev/projects/t3code"
  );
  assert.equal(TH.missingWorkspacePath(currentMsg), '/Users/dev/projects/t3code');

  // Legacy suffix stripped cleanly
  const legacyMsg =
    "This thread's workspace folder no longer exists or is not a directory: /Users/dev/My Repo. Restore the folder at this path before retrying.";
  assert.equal(TH.missingWorkspacePath(legacyMsg), '/Users/dev/My Repo');

  // Windows path + legacy suffix
  const winLegacyMsg =
    "This thread's workspace folder no longer exists or is not a directory: C:\\work\\app. Restore the folder at this path before retrying.";
  assert.equal(TH.missingWorkspacePath(winLegacyMsg), 'C:\\work\\app');

  // Non-matching, null, undefined return undefined; exact prefix with empty path returns '' (matching upstream orchestrationV2.ts:574)
  assert.equal(TH.missingWorkspacePath(undefined), undefined);
  assert.equal(TH.missingWorkspacePath(null), undefined);
  assert.equal(TH.missingWorkspacePath(''), undefined);
  assert.equal(TH.missingWorkspacePath('Directory not found: /tmp/a'), undefined);
  assert.equal(TH.missingWorkspacePath(TH.MISSING_WORKSPACE_MESSAGE_PREFIX), '');
  assert.equal(
    TH.missingWorkspacePath(TH.MISSING_WORKSPACE_MESSAGE_PREFIX + TH.LEGACY_MISSING_WORKSPACE_MESSAGE_SUFFIX),
    ''
  );
});

// ---------------------------------------------------------------------------
// 2. Move Workspace (`threads.moveWorkspace`)
// ---------------------------------------------------------------------------

test('buildMoveWorkspacePayload builds all 4 destination types and strictly validates inputs', () => {
  assert.deepEqual(
    TH.buildMoveWorkspacePayload('thread-1', { type: 'project', projectId: 'proj-42', path: '/ignored' }),
    {
      threadId: 'thread-1',
      target: { type: 'project', projectId: 'proj-42' }
    }
  );

  const scratch = TH.buildMoveWorkspacePayload('  thread-2  ', {
    type: 'scratch',
    projectId: 'ignored',
    path: '/ignored'
  });
  assert.deepEqual(scratch, {
    threadId: 'thread-2',
    target: { type: 'scratch' }
  });
  assert.equal('projectId' in scratch.target, false);
  assert.equal('path' in scratch.target, false);

  assert.deepEqual(
    TH.buildMoveWorkspacePayload('thread-3', { type: 'directory', path: '  /Users/dev/new-dir  ' }),
    {
      threadId: 'thread-3',
      target: { type: 'directory', path: '/Users/dev/new-dir' }
    }
  );

  assert.deepEqual(
    TH.buildMoveWorkspacePayload('thread-4', { type: 'project-directory', path: '/Users/dev/repo' }),
    {
      threadId: 'thread-4',
      target: { type: 'project-directory', path: '/Users/dev/repo' }
    }
  );

  // Validation rejections
  assert.throws(() => TH.buildMoveWorkspacePayload('', { type: 'scratch' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('   ', { type: 'scratch' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread\n1', { type: 'scratch' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', null));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'project' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'project', projectId: '   ' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'project', projectId: 'p\x001' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'directory' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'directory', path: '  ' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'project-directory', path: '' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'project-directory', path: '/a\nb' }));
  assert.throws(() => TH.buildMoveWorkspacePayload('thread-1', { type: 'unknown' }));
});

test('parseMoveWorkspaceResult parses valid payloads and rejects malformed responses', () => {
  assert.deepEqual(TH.parseMoveWorkspaceResult({ projectId: 'proj-9', cwd: '/work/repo' }), {
    projectId: 'proj-9',
    cwd: '/work/repo'
  });

  assert.throws(() => TH.parseMoveWorkspaceResult(null));
  assert.throws(() => TH.parseMoveWorkspaceResult({}));
  assert.throws(() => TH.parseMoveWorkspaceResult({ projectId: '', cwd: '/work/repo' }));
  assert.throws(() => TH.parseMoveWorkspaceResult({ projectId: 'proj-9', cwd: '   ' }));
  assert.throws(() => TH.parseMoveWorkspaceResult({ projectId: 123, cwd: '/work/repo' }));
});

// ---------------------------------------------------------------------------
// 3. Thread Handoff (`threadHandoff.options|start|cancel|adopt`)
// ---------------------------------------------------------------------------

test('parseThreadHandoffOptions parses options, projectSelectionRequired, projectChoices, and scratch', () => {
  const parsed = TH.parseThreadHandoffOptions({
    scratch: true,
    options: [
      {
        environmentId: 'env-studio',
        label: 'Mac Studio',
        projectId: null,
        reason: null,
        projectSelectionRequired: true,
        projectChoices: [
          { projectId: 'proj-a', label: 'Backend', cwd: '/Users/dev/backend' },
          { projectId: 'proj-b', label: 'Frontend', cwd: '/Users/dev/frontend' },
          // Duplicate projectId deduplicated
          { projectId: 'proj-a', label: 'Duplicate', cwd: '/dup' },
          // Malformed choice skipped
          { projectId: '', label: 'Missing ID', cwd: '/bad' }
        ]
      },
      {
        environmentId: 'env-mini',
        label: 'Mac mini',
        projectId: 'proj-matched',
        reason: 'Offline right now'
      },
      // Malformed option without environmentId skipped safely
      { environmentId: '', label: 'Broken' },
      null
    ]
  });

  assert.equal(parsed.scratch, true);
  assert.equal(parsed.options.length, 2);
  assert.deepEqual(parsed.options[0], {
    environmentId: 'env-studio',
    label: 'Mac Studio',
    projectId: '',
    reason: '',
    projectSelectionRequired: true,
    projectChoices: [
      { projectId: 'proj-a', label: 'Backend', cwd: '/Users/dev/backend' },
      { projectId: 'proj-b', label: 'Frontend', cwd: '/Users/dev/frontend' }
    ]
  });
  assert.deepEqual(parsed.options[1], {
    environmentId: 'env-mini',
    label: 'Mac mini',
    projectId: 'proj-matched',
    reason: 'Offline right now',
    projectSelectionRequired: false,
    projectChoices: []
  });

  // scratch omitted or non-boolean defaults to false
  const nonScratch = TH.parseThreadHandoffOptions({ options: [], scratch: 'true' });
  assert.deepEqual(nonScratch, { options: [], scratch: false });

  // Non-object or missing options array throws
  assert.throws(() => TH.parseThreadHandoffOptions(null));
  assert.throws(() => TH.parseThreadHandoffOptions({}));
});

test('buildThreadHandoffStartPayload, CancelPayload (preserving handoffId), and AdoptPayload', () => {
  // Start payload: omits empty optional keys
  const startMinimal = TH.buildThreadHandoffStartPayload('t-1', 'env-2');
  assert.deepEqual(startMinimal, { threadId: 't-1', environmentId: 'env-2' });
  assert.equal('projectId' in startMinimal, false);
  assert.equal('turnItemId' in startMinimal, false);

  const startEmptyOpt = TH.buildThreadHandoffStartPayload('t-1', 'env-2', '   ', '');
  assert.deepEqual(startEmptyOpt, { threadId: 't-1', environmentId: 'env-2' });
  assert.equal('projectId' in startEmptyOpt, false);
  assert.equal('turnItemId' in startEmptyOpt, false);

  const startFull = TH.buildThreadHandoffStartPayload('t-1', 'env-2', 'proj-9', 'item-7');
  assert.deepEqual(startFull, {
    threadId: 't-1',
    environmentId: 'env-2',
    projectId: 'proj-9',
    turnItemId: 'item-7'
  });

  assert.throws(() => TH.buildThreadHandoffStartPayload('', 'env-2'));
  assert.throws(() => TH.buildThreadHandoffStartPayload('t-1', '   '));
  assert.throws(() => TH.buildThreadHandoffStartPayload('t-1', 'env-2', 'bad\nproj'));

  // Cancel payload: omits empty optional keys AND preserves handoffId to guard against stale dismiss
  const cancelOnlyThread = TH.buildThreadHandoffCancelPayload('t-1');
  assert.deepEqual(cancelOnlyThread, { threadId: 't-1' });
  assert.equal('turnItemId' in cancelOnlyThread, false);
  assert.equal('handoffId' in cancelOnlyThread, false);

  const cancelDeclineRequest = TH.buildThreadHandoffCancelPayload('t-1', 'item-5', '   ');
  assert.deepEqual(cancelDeclineRequest, { threadId: 't-1', turnItemId: 'item-5' });
  assert.equal('handoffId' in cancelDeclineRequest, false);

  const cancelWithHandoffId = TH.buildThreadHandoffCancelPayload('t-1', undefined, 'ho-gen-1');
  assert.deepEqual(cancelWithHandoffId, { threadId: 't-1', handoffId: 'ho-gen-1' });
  assert.equal('turnItemId' in cancelWithHandoffId, false);

  const cancelWithBoth = TH.buildThreadHandoffCancelPayload('t-1', 'item-5', 'ho-gen-2');
  assert.deepEqual(cancelWithBoth, {
    threadId: 't-1',
    turnItemId: 'item-5',
    handoffId: 'ho-gen-2'
  });

  // Stale dismiss payload preserves distinct handoffId so server rejects cancelling a newer move
  const staleCancel = TH.buildThreadHandoffCancelPayload('t-1', undefined, 'ho-old-1');
  const newerCancel = TH.buildThreadHandoffCancelPayload('t-1', undefined, 'ho-new-2');
  assert.notEqual(staleCancel.handoffId, newerCancel.handoffId);

  assert.throws(() => TH.buildThreadHandoffCancelPayload(''));
  assert.throws(() => TH.buildThreadHandoffCancelPayload('t-1', undefined, 'ho\x00bad'));

  // Adopt payload
  assert.deepEqual(TH.buildThreadHandoffAdoptPayload('  t-adopt  '), { threadId: 't-adopt' });
  assert.throws(() => TH.buildThreadHandoffAdoptPayload(''));
  assert.throws(() => TH.buildThreadHandoffAdoptPayload('t\nbad'));
});

// ---------------------------------------------------------------------------
// 4. Safe Direct Pairing from T3 Connect
// ---------------------------------------------------------------------------

test('supportsDirectPairing requires BOTH sessionKeyPairing and accessTokenRenewal across all wrapper shapes', () => {
  // Missing / invalid inputs
  assert.equal(TH.supportsDirectPairing(undefined), false);
  assert.equal(TH.supportsDirectPairing(null), false);
  assert.equal(TH.supportsDirectPairing({}), false);
  assert.equal(TH.supportsDirectPairing('raw'), false);

  // Only one capability advertised -> MUST be false
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: true }), false);
  assert.equal(TH.supportsDirectPairing({ accessTokenRenewal: true }), false);
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: true, accessTokenRenewal: false }), false);
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: false, accessTokenRenewal: true }), false);
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: 'true', accessTokenRenewal: true }), false);
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: true, accessTokenRenewal: 1 }), false);

  // Both true -> true across raw capabilities, { capabilities }, { environment: { capabilities } }, { descriptor: { capabilities } }
  assert.equal(TH.supportsDirectPairing({ sessionKeyPairing: true, accessTokenRenewal: true }), true);
  assert.equal(
    TH.supportsDirectPairing({ capabilities: { sessionKeyPairing: true, accessTokenRenewal: true } }),
    true
  );
  assert.equal(
    TH.supportsDirectPairing({ capabilities: { sessionKeyPairing: true, accessTokenRenewal: false } }),
    false
  );
  assert.equal(
    TH.supportsDirectPairing({
      environment: {
        environmentId: 'env-1',
        capabilities: { sessionKeyPairing: true, accessTokenRenewal: true }
      }
    }),
    true
  );
  assert.equal(
    TH.supportsDirectPairing({
      environment: {
        environmentId: 'env-1',
        capabilities: { sessionKeyPairing: true }
      }
    }),
    false
  );
  assert.equal(
    TH.supportsDirectPairing({
      descriptor: {
        environmentId: 'env-1',
        capabilities: { sessionKeyPairing: true, accessTokenRenewal: true }
      }
    }),
    true
  );
  assert.equal(
    TH.supportsDirectPairing({
      descriptor: {
        environmentId: 'env-1',
        capabilities: { accessTokenRenewal: true }
      }
    }),
    false
  );
});

test('parseDirectEndpoints parses string & object forms, strips slashes, deduplicates, and rejects invalid URLs', () => {
  assert.deepEqual(TH.parseDirectEndpoints(undefined), []);
  assert.deepEqual(TH.parseDirectEndpoints(null), []);
  assert.deepEqual(TH.parseDirectEndpoints({}), []);

  const candidates = TH.parseDirectEndpoints({
    directEndpoints: [
      { httpBaseUrl: 'https://studio.ts.net///', network: 'tailnet', label: 'Mac Studio' },
      // Duplicate differing only by case / trailing slash -> deduplicated
      { httpBaseUrl: 'HTTPS://Studio.TS.Net/', network: 'lan', label: 'Duplicate' },
      'https://studio.ts.net',
      // url alias + kind fallback
      { url: 'http://192.168.1.42:3773/', kind: 'lan', label: 'Home Wi-Fi' },
      // String form including IPv6
      'http://[::1]:3773/',
      'http://100.64.0.9:3773',
      // Invalid schemes / malformed hosts / userinfo / paths / ports -> all rejected
      'ftp://192.168.1.42:21',
      'ws://192.168.1.42:3773',
      'wss://studio.ts.net',
      'javascript:alert(1)',
      'http://',
      'https:///',
      'http://.',
      'http://..',
      'http://-bad.local:3773',
      'http://999.1.1.1:3773',
      'http://user:pass@192.168.1.42:3773',
      'http://192.168.1.42:0',
      'http://192.168.1.42:70000',
      'https://studio.ts.net/api/v1',
      'https://studio.ts.net?foo=1',
      'https://studio.ts.net#frag',
      'http://[:::]',
      'http://[::1::2]',
      '',
      null,
      42,
      {}
    ]
  });

  assert.deepEqual(candidates, [
    { httpBaseUrl: 'https://studio.ts.net', network: 'tailnet', label: 'Mac Studio' },
    { httpBaseUrl: 'http://192.168.1.42:3773', network: 'lan', label: 'Home Wi-Fi' },
    { httpBaseUrl: 'http://[::1]:3773', network: '', label: '' },
    { httpBaseUrl: 'http://100.64.0.9:3773', network: '', label: '' }
  ]);
});

test('buildSessionKeyPairingPayload & isSafeSessionKeyPairingPayload enforce session-key binding and reject peer-link', () => {
  const bare = TH.buildSessionKeyPairingPayload();
  assert.deepEqual(bare, { bindToSessionKey: true });
  assert.equal('purpose' in bare, false);
  assert.equal('label' in bare, false);
  assert.equal(TH.isSafeSessionKeyPairingPayload(bare), true);

  const blankLabel = TH.buildSessionKeyPairingPayload('   ');
  assert.deepEqual(blankLabel, { bindToSessionKey: true });
  assert.equal('label' in blankLabel, false);
  assert.equal(TH.isSafeSessionKeyPairingPayload(blankLabel), true);

  const labeled = TH.buildSessionKeyPairingPayload('  HarmonyOS Phone  ');
  assert.deepEqual(labeled, { bindToSessionKey: true, label: 'HarmonyOS Phone' });
  assert.equal('purpose' in labeled, false);
  assert.equal(TH.isSafeSessionKeyPairingPayload(labeled), true);

  // Rejects peer-link purpose, any defined purpose, missing/false bindToSessionKey, and non-objects
  assert.equal(TH.isSafeSessionKeyPairingPayload(undefined), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload(null), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload({}), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload({ label: 'Phone' }), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: false }), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: 'true' }), false);
  assert.equal(
    TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: true, purpose: 'peer-link' }),
    false
  );
  assert.equal(
    TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: true, purpose: 'peer-link', access: 'auto' }),
    false
  );
  assert.equal(TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: true, purpose: '' }), false);
  assert.equal(TH.isSafeSessionKeyPairingPayload({ bindToSessionKey: true, purpose: null }), false);
  assert.equal(
    TH.isSafeSessionKeyPairingPayload({ label: 'Link', access: 'auto', purpose: 'peer-link' }),
    false
  );
});

// ---------------------------------------------------------------------------
// 5. Handoff draft/attachment survival helpers
// ---------------------------------------------------------------------------

test('planHandoffDraftTransfer preserves draft text and attachments across handoff lifecycle', () => {
  assert.deepEqual(TH.planHandoffDraftTransfer('pending', 'unsent follow-up', 2), {
    preserveDraftText: true,
    keepText: 'unsent follow-up',
    attachmentCount: 2,
    needsTargetReupload: false
  });

  assert.deepEqual(TH.planHandoffDraftTransfer('departing', '  keep whitespace  ', 3), {
    preserveDraftText: true,
    keepText: '  keep whitespace  ',
    attachmentCount: 3,
    needsTargetReupload: false
  });

  assert.deepEqual(TH.planHandoffDraftTransfer('departed', 'continue here', 2), {
    preserveDraftText: true,
    keepText: 'continue here',
    attachmentCount: 2,
    needsTargetReupload: true
  });

  assert.deepEqual(TH.planHandoffDraftTransfer('departed', 'text only', 0), {
    preserveDraftText: true,
    keepText: 'text only',
    attachmentCount: 0,
    needsTargetReupload: false
  });

  assert.deepEqual(TH.planHandoffDraftTransfer('departed', '', 1), {
    preserveDraftText: false,
    keepText: '',
    attachmentCount: 1,
    needsTargetReupload: true
  });

  assert.deepEqual(TH.planHandoffDraftTransfer('failed', 'retry me', -5), {
    preserveDraftText: true,
    keepText: 'retry me',
    attachmentCount: 0,
    needsTargetReupload: false
  });
});

// ---------------------------------------------------------------------------
// 6. HandoffRequestCard & WorkspaceRecoveryBanner component guards & hygiene
// ---------------------------------------------------------------------------

test('HandoffRequestCard enforces projectSelectionRequired, double-submit prevention, and alive guard', async () => {
  const { mod, source } = await loadHandoffCardHarness();

  // ArkTS / Theme token hygiene checks
  assert.equal(/\bany\b/.test(source), false, 'HandoffRequestCard.ets must not use any');
  assert.equal(
    /\.fontColor\((?:[^()\n]|\([^()\n]*\))*app\.color\.primary\b/.test(source),
    false,
    'must use app.color.primary_text instead of app.color.primary for fontColor'
  );
  assert.equal(
    /\.backgroundColor\((?:[^()\n]|\([^()\n]*\))*app\.color\.danger\b/.test(source),
    false,
    'must use app.color.danger_bg instead of app.color.danger for backgroundColor'
  );

  const card = new mod.HandoffRequestCard();
  card.item = {
    id: 'hr-1',
    runId: 'run-1',
    status: 'pending',
    handoffStatus: 'pending',
    failed: false,
    failure: '',
    environmentId: 'env-studio',
    label: 'Mac Studio',
    projectId: '',
    continuationPrompt: 'Continue benchmark on Studio',
    acceptedEnvironmentId: '',
    acceptedLabel: '',
    acceptedHandoffId: '',
    targetEnvironmentId: 'env-studio',
    targetLabel: 'Mac Studio',
    summaryText: '请求迁移至 Mac Studio'
  };
  card.options = [
    {
      environmentId: 'env-studio',
      label: 'Mac Studio',
      projectId: '',
      reason: '',
      projectSelectionRequired: true,
      projectChoices: [
        { projectId: 'proj-a', label: 'App A', cwd: '/work/a' },
        { projectId: 'proj-b', label: 'App B', cwd: '/work/b' }
      ]
    }
  ];
  card.aboutToAppear();
  assert.equal(card.alive, true);

  const approveCalls = [];
  let releaseApprove;
  card.onApprove = (turnItemId, envId, projId) => {
    approveCalls.push({ turnItemId, envId, projId });
    return new Promise((resolve) => {
      releaseApprove = resolve;
    });
  };

  // Refuses approve when projectSelectionRequired && !effectiveProjectId
  assert.equal(card.canApproveNow(), false);
  await card.handleApprove();
  assert.equal(approveCalls.length, 0);
  assert.match(card.localError, /项目/);

  // Selecting project unlocks approve and blocks concurrent double submit
  card.selectedProjectId = 'proj-b';
  assert.equal(card.canApproveNow(), true);
  const firstSubmit = card.handleApprove();
  assert.equal(card.busy, true);
  await card.handleApprove(); // duplicate ignored while busy
  await card.handleDecline(); // decline also blocked while busy
  assert.equal(approveCalls.length, 1);
  assert.deepEqual(approveCalls[0], {
    turnItemId: 'hr-1',
    envId: 'env-studio',
    projId: 'proj-b'
  });

  // Unmount before resolution: alive guard prevents post-unmount state mutation
  card.aboutToDisappear();
  assert.equal(card.alive, false);
  releaseApprove();
  await firstSubmit;
  assert.equal(card.busy, true, 'must not mutate @State after aboutToDisappear');

  // onLoadOptions populates loadedOptions for pending requests when options prop is empty
  const lazyCard = new mod.HandoffRequestCard();
  lazyCard.item = Object.assign({}, card.item);
  lazyCard.options = [];
  lazyCard.onLoadOptions = async () => [
    {
      environmentId: 'env-studio',
      label: 'Mac Studio',
      projectId: 'proj-default',
      reason: '',
      projectSelectionRequired: false,
      projectChoices: [{ projectId: 'proj-default', label: 'Default', cwd: '/work/default' }]
    }
  ];
  lazyCard.aboutToAppear();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(lazyCard.loadedOptions.length, 1);
  assert.equal(lazyCard.effectiveProjectId(), 'proj-default');
  assert.equal(lazyCard.canApproveNow(), true);
});

test('WorkspaceRecoveryBanner guards recovery and adopt flows against double submission', async () => {
  const { mod } = await loadHandoffCardHarness();

  const banner = new mod.WorkspaceRecoveryBanner();
  banner.missingPath = '/Users/dev/deleted-folder';
  banner.canAdopt = true;
  banner.originLabel = 'Work Laptop';
  banner.aboutToAppear();

  const calls = [];
  let releaseAdopt;
  banner.onMoveToProject = async (id) => { calls.push(['project', id]); };
  banner.onMoveToScratch = async () => { calls.push(['scratch']); };
  banner.onMoveToDirectory = async (p) => { calls.push(['directory', p]); };
  banner.onAdopt = () => {
    calls.push(['adopt']);
    return new Promise((resolve) => {
      releaseAdopt = resolve;
    });
  };

  // Empty directory input is rejected locally
  await banner.handleMoveToDirectory();
  assert.equal(calls.length, 0);
  assert.match(banner.localError, /目录/);

  banner.directoryInput = '  /Users/dev/restored  ';
  await banner.handleMoveToDirectory();
  assert.deepEqual(calls[0], ['directory', '/Users/dev/restored']);
  assert.equal(banner.directoryInput, '');
  assert.equal(banner.showDirectoryInput, false);

  await banner.handleMoveToProject('proj-1');
  await banner.handleMoveToScratch();

  // Concurrent double-submit blocked while adopt is in flight
  const adopting = banner.handleAdopt();
  assert.equal(banner.busy, true);
  await banner.handleAdopt();
  await banner.handleMoveToScratch();
  releaseAdopt();
  await adopting;
  assert.equal(banner.busy, false);

  assert.deepEqual(calls, [
    ['directory', '/Users/dev/restored'],
    ['project', 'proj-1'],
    ['scratch'],
    ['adopt']
  ]);
});
