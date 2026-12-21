import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  compile,
  data,
  filesUrl,
  projectsUrl,
  r4Url,
  r5Url,
  threadRepositoriesUrl
} from './load-core.mjs';

const Files = await import(filesUrl);
const Projects = await import(projectsUrl);
const TR = await import(threadRepositoriesUrl);
const R4 = await import(r4Url);
const R5 = await import(r5Url);

// ---------------------------------------------------------------------------
// 1. P0-12: Files.ts — 4096 deep paths, edge whitespace, traversal/ctrl guard, platform backslashes
// ---------------------------------------------------------------------------

test('P0-12 Files.ts: supports 4096-char deep paths, preserves edge spaces, rejects >4096 / traversal / control chars', () => {
  assert.equal(Files.FILE_PATH_MAX_LENGTH, 4096);

  // Build exact 4096-char relative & absolute paths (> old 1024/2048 caps)
  const deepRelDir = 'd/'.repeat(1500); // 3000 chars
  const deepRel4096 = deepRelDir + 'f'.repeat(4096 - deepRelDir.length);
  assert.equal(deepRel4096.length, 4096);
  const deepRel4097 = deepRel4096 + 'x';
  assert.equal(deepRel4097.length, 4097);

  const deepAbs4096 = '/' + 'a/'.repeat(1500) + 'b'.repeat(4096 - 1 - 3000);
  assert.equal(deepAbs4096.length, 4096);
  const deepAbs4097 = deepAbs4096 + 'x';

  // workspaceEntries: accepts 4096, rejects 4097, preserves edge whitespace, rejects traversal/abs/ctrl
  const entries = Files.workspaceEntries({
    entries: [
      { path: deepRel4096, kind: 'file' },
      { path: ' leading / trailing.ts ', kind: 'file' },
      { path: deepRel4097, kind: 'file' },
      { path: '../escape.ts', kind: 'file' },
      { path: 'a/./b.ts', kind: 'file' },
      { path: '/abs/file.ts', kind: 'file' },
      { path: 'bad\x7fdel.ts', kind: 'file' },
      { path: 'bad\x00nul.ts', kind: 'file' }
    ]
  });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].path, deepRel4096);
  assert.equal(entries[1].path, ' leading / trailing.ts ');
  assert.equal(entries[1].name, ' trailing.ts ');

  // workspaceFile: accepts 4096, preserves edge spaces, rejects >4096 and DEL (0x7f)
  const wf = Files.workspaceFile({ relativePath: deepRel4096, contents: 'ok', byteLength: 2 });
  assert.equal(wf.relativePath, deepRel4096);
  const wfSpace = Files.workspaceFile({ relativePath: ' dir / notes.md ', contents: 'hi', byteLength: 2 });
  assert.equal(wfSpace.relativePath, ' dir / notes.md ');
  assert.throws(() => Files.workspaceFile({ relativePath: deepRel4097, contents: '', byteLength: 0 }));
  assert.throws(() => Files.workspaceFile({ relativePath: 'a\x7fb.ts', contents: '', byteLength: 0 }));

  // fileMetadataInput: accepts 4096 and edge spaces, rejects 4097 / blank / ctrl
  assert.deepEqual(Files.fileMetadataInput(deepAbs4096), { paths: [deepAbs4096] });
  assert.deepEqual(Files.fileMetadataInput(' /work/space dir /file.md '), { paths: [' /work/space dir /file.md '] });
  assert.throws(() => Files.fileMetadataInput(deepAbs4097));
  assert.throws(() => Files.fileMetadataInput('   '));
  assert.throws(() => Files.fileMetadataInput('/work/bad\x7f'));

  // readFileInput: preserves cwd & relativePath spaces up to 4096, rejects >4096 / blank cwd / ctrl
  assert.deepEqual(Files.readFileInput('/work/repo ', deepRel4096), { cwd: '/work/repo ', relativePath: deepRel4096 });
  assert.deepEqual(Files.readFileInput(' /work/repo ', ' notes.md '), { cwd: ' /work/repo ', relativePath: ' notes.md ' });
  assert.throws(() => Files.readFileInput('/work/repo', deepRel4097));
  assert.throws(() => Files.readFileInput(deepAbs4097, 'a.ts'));
  assert.throws(() => Files.readFileInput('/work/repo', 'bad\x7f.ts'));
  assert.throws(() => Files.readFileInput('/work/bad\x00', 'a.ts'));

  // writeFileInput: preserves spaces up to 4096, rejects traversal/absolute/home/ctrl/>4096
  assert.deepEqual(Files.writeFileInput('/work/repo ', ' dir / note.md ', 'hello'), {
    cwd: '/work/repo ',
    relativePath: ' dir / note.md ',
    contents: 'hello'
  });
  assert.deepEqual(Files.writeFileInput('/work/repo', deepRel4096, ''), {
    cwd: '/work/repo',
    relativePath: deepRel4096,
    contents: ''
  });
  assert.throws(() => Files.writeFileInput('/work/repo', deepRel4097, 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', '../secret.txt', 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', 'a/./b.txt', 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', '/etc/passwd', 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', '~/secret.txt', 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', 'C:\\secret.txt', 'x'));
  assert.throws(() => Files.writeFileInput('/work/repo', 'bad\x7f.txt', 'x'));
  assert.throws(() => Files.writeFileInput('   ', 'ok.txt', 'x'));

  // listEntriesInput: preserves cwd and directoryPath spaces up to 4096
  assert.deepEqual(Files.listEntriesInput('/work/repo ', ' sub dir '), {
    cwd: '/work/repo ',
    directoryPath: ' sub dir '
  });
  assert.throws(() => Files.listEntriesInput(deepAbs4097, ''));
  assert.throws(() => Files.listEntriesInput('/work/repo', 'bad\x7f'));

  // Asset resource helpers: lift cap from 1024 -> 4096 while preserving spaces and rejecting >4096
  const longAssetRel = 'nested/'.repeat(250) + 'photo.png'; // 1759 chars (> 1024, < 4096)
  const asset = Files.workspaceAssetResource('t1', '/work/repo ', longAssetRel, false);
  assert.deepEqual(asset, { _tag: 'workspace-file', threadId: 't1', path: '/work/repo /' + longAssetRel });
  assert.throws(() => Files.workspaceAssetResource('t1', '/work/repo', deepRel4096, false)); // cwd + '/' + 4096 > 4096
  assert.deepEqual(
    Files.hostOrWorkspaceAssetResource('t1', '/work/repo', deepAbs4096, false),
    { _tag: 'media-file', threadId: 't1', path: deepAbs4096 }
  );
  assert.throws(() => Files.hostOrWorkspaceAssetResource('t1', '/work/repo', deepAbs4097, false));
  assert.deepEqual(
    Files.fullFileTextAssetResource('t1', '/work/repo', deepAbs4096),
    { _tag: 'media-file', threadId: 't1', path: deepAbs4096, disposition: 'attachment' }
  );
  assert.throws(() => Files.fullFileTextAssetResource('t1', '/work/repo', deepAbs4097));
});

test('P0-12 Files.ts: platform-conditional backslash handling preserves POSIX filenames and normalizes Windows paths', () => {
  // POSIX (darwin / linux / unspecified default): literal `\` inside filename stays intact
  for (const plat of ['', 'darwin', 'linux']) {
    const entries = Files.workspaceEntries({ entries: [{ path: 'src/a\\b.ts', kind: 'file' }] }, plat);
    assert.equal(entries.length, 1, 'platform=' + plat);
    assert.equal(entries[0].path, 'src/a\\b.ts', 'platform=' + plat);
    assert.equal(entries[0].name, 'a\\b.ts', 'platform=' + plat);
    assert.equal(entries[0].depth, 1, 'platform=' + plat);

    const file = Files.workspaceFile({ relativePath: 'src/a\\b.ts', contents: 'x', byteLength: 1 }, plat);
    assert.equal(file.relativePath, 'src/a\\b.ts', 'platform=' + plat);

    const write = Files.writeFileInput('/repo', 'src/a\\b.ts', 'x', plat);
    assert.equal(write.relativePath, 'src/a\\b.ts', 'platform=' + plat);

    const asset = Files.workspaceAssetResource('t1', '/repo', 'src/a\\b.png', false, plat);
    assert.equal(asset.path, '/repo/src/a\\b.png', 'platform=' + plat);
  }

  // Windows (win32 / Windows): backslashes normalize to `/` and `..\` traversal is rejected
  for (const plat of ['win32', 'Windows']) {
    const entries = Files.workspaceEntries({
      entries: [
        { path: 'src\\sub\\app.ts', kind: 'file' },
        { path: '.\\README.md', kind: 'file' },
        { path: '..\\escape.ts', kind: 'file' }
      ]
    }, plat);
    assert.deepEqual(entries.map((e) => ({ path: e.path, name: e.name, depth: e.depth })), [
      { path: 'src/sub/app.ts', name: 'app.ts', depth: 2 },
      { path: 'README.md', name: 'README.md', depth: 0 }
    ]);

    const file = Files.workspaceFile({ relativePath: 'src\\sub\\app.ts', contents: 'x', byteLength: 1 }, plat);
    assert.equal(file.relativePath, 'src/sub/app.ts');

    assert.throws(() => Files.writeFileInput('C:\\repo', '..\\escape.ts', 'x', plat));
    assert.throws(() => Files.workspaceAssetResource('t1', 'C:/repo', '..\\escape.png', false, plat));
  }

  // Obvious Windows drive/UNC paths are still caught even when platform is omitted
  assert.deepEqual(Files.workspaceEntries({ entries: [{ path: 'C:\\secret\\a.ts', kind: 'file' }] }), []);
  assert.deepEqual(Files.workspaceEntries({ entries: [{ path: '\\\\server\\share\\a.ts', kind: 'file' }] }), []);
});

// ---------------------------------------------------------------------------
// 2. P0-12: ThreadRepositories.ts — trailing whitespace & 4096 deep paths
// ---------------------------------------------------------------------------

test('P0-12 ThreadRepositories.ts: preserves trailing spaces and 4096-char paths across all folder/task/scope paths', () => {
  assert.equal(TR.FOLDER_PATH_MAX_LENGTH, 4096);

  const deepDir = '/' + 'seg/'.repeat(900) + 'tail '; // 3606 chars (> 2048, <= 4096) with trailing space
  assert.ok(deepDir.length > 2048 && deepDir.length <= 4096);
  const exact4096 = '/' + 'a'.repeat(4094) + ' ';
  assert.equal(exact4096.length, 4096);
  const over4096 = exact4096 + 'x';
  assert.equal(over4096.length, 4097);

  // parseWorkspaceFolders preserves trailing spaces and 4096 paths, drops >4096 / blank / ctrl
  const folders = TR.parseWorkspaceFolders({
    folders: [
      { name: 'api', path: '/work/hub/api ', state: 'git' },
      { name: 'deep', path: deepDir, state: 'git' },
      { name: 'exact', path: exact4096, state: 'plain' },
      { name: 'too-long', path: over4096, state: 'git' },
      { name: 'blank', path: '   ', state: 'git' },
      { name: 'ctrl', path: '/work/bad\x7f', state: 'git' }
    ]
  });
  assert.deepEqual(folders.map((f) => f.path), ['/work/hub/api ', deepDir, exact4096]);

  // parseWorkspaceScan preserves trailing spaces on workspaceRoot, folders, codeWorkspaceFile
  const scan = TR.parseWorkspaceScan({
    workspaceRoot: '/work/hub ',
    isGitRepository: false,
    codeWorkspaceFile: '/work/hub /my.code-workspace ',
    folders: [{ path: '/work/hub /api ', name: 'api', isGitRepository: true, source: 'child' }]
  });
  assert.equal(scan.workspaceRoot, '/work/hub ');
  assert.equal(scan.codeWorkspaceFile, '/work/hub /my.code-workspace ');
  assert.equal(scan.folders[0].path, '/work/hub /api ');

  // parseTaskFolder preserves trailing spaces and >2048 paths across root/projectRoot/anchor/projectPath/repositoryPath/worktreePath
  const tf = TR.parseTaskFolder({
    root: deepDir,
    projectId: 'proj-1',
    projectRoot: '/work/hub ',
    anchor: '/work ',
    projectPath: deepDir + '/hub ',
    projectIsWorktree: false,
    repositories: [
      { repositoryPath: '/work/hub /api ', worktreePath: deepDir + '/hub /api ', name: 'api' }
    ]
  });
  assert.equal(tf.root, deepDir);
  assert.equal(tf.projectRoot, '/work/hub ');
  assert.equal(tf.anchor, '/work ');
  assert.equal(tf.projectPath, deepDir + '/hub ');
  assert.equal(tf.repositories[0].repositoryPath, '/work/hub /api ');
  assert.equal(tf.repositories[0].worktreePath, deepDir + '/hub /api ');
  assert.throws(() => TR.parseTaskFolder({
    root: over4096,
    projectId: 'proj-1',
    projectRoot: '/work/hub',
    anchor: '/work',
    projectPath: '/work/hub',
    projectIsWorktree: false,
    repositories: []
  }));

  // threadRepositoryScopes must NOT trim repositoryPath / cwd
  const scopes = TR.threadRepositoryScopes([
    { id: 's-root', kind: 'root', parentScopeId: null, cwd: '/work/hub ' },
    { id: 's-api', kind: 'manual', parentScopeId: 's-root', cwd: '/work/hub /api ', repositoryPath: '/work/hub /api ' },
    { id: 's-backslash', kind: 'manual', parentScopeId: 's-root', cwd: '/work/hub /a\\b', repositoryPath: '/work/hub /a\\b' }
  ]);
  const apiScope = scopes.find((s) => s.scopeId === 's-api');
  assert.ok(apiScope);
  assert.equal(apiScope.repositoryPath, '/work/hub /api ');
  assert.equal(apiScope.cwd, '/work/hub /api ');
  assert.equal(apiScope.relativePath, 'api ');
  assert.equal(apiScope.name, 'api ');

  const bsScope = scopes.find((s) => s.scopeId === 's-backslash');
  assert.ok(bsScope);
  assert.equal(bsScope.repositoryPath, '/work/hub /a\\b');
  assert.equal(bsScope.relativePath, 'a\\b');
  assert.equal(bsScope.name, 'a\\b');

  // Windows relativeFolderPath still works
  assert.equal(TR.relativeFolderPath('C:\\work\\hub', 'C:\\work\\hub\\api'), 'api');
});

// ---------------------------------------------------------------------------
// 3. P0-05: R5.ts — expectedBranch, Unicode-whitespace GitRefName, publishHost helpers, classifyChangedFile
// ---------------------------------------------------------------------------

test('P0-05 R5.ts: gitActionInput, switchRefInput, createRefInput, listRefs preserve cwd spaces, Unicode whitespace refs, and 4096 limits', () => {
  const cwdWithSpace = '/work/my repo ';
  const deepCwd = '/' + 'p/'.repeat(1800) + 'repo '; // 3606 chars
  const overCwd = '/' + 'a'.repeat(4096);
  const nbspRef = 'feature/\u00a0review\u00a0';
  const ideographicRef = '\u3000release/v1\u3000';
  const ref4096 = 'r'.repeat(4096);
  const ref4097 = 'r'.repeat(4097);

  // gitActionInput: expectedBranch optional, preserves Unicode whitespace, rejects control chars & >4096
  const withoutBranch = R5.gitActionInput('action_1234', cwdWithSpace, 'push');
  assert.equal(withoutBranch.cwd, cwdWithSpace);
  assert.equal('expectedBranch' in withoutBranch, false);

  const blankAsciiBranch = R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', '   ');
  assert.equal('expectedBranch' in blankAsciiBranch, false);

  const withMain = R5.gitActionInput('action_1234', deepCwd, 'commit_push', 'feat: guard', false, [], 't1', 'p1', '  main  ');
  assert.equal(withMain.cwd, deepCwd);
  assert.equal(withMain.expectedBranch, 'main');

  const withNbsp = R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', nbspRef);
  assert.equal(withNbsp.expectedBranch, nbspRef);

  const withIdeographic = R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', ' ' + ideographicRef + ' ');
  assert.equal(withIdeographic.expectedBranch, ideographicRef);

  assert.equal(R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', ref4096).expectedBranch, ref4096);
  assert.throws(() => R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', ref4097));
  assert.throws(() => R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', 'main\nother'));
  assert.throws(() => R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', 'main\x00'));
  assert.throws(() => R5.gitActionInput('action_1234', cwdWithSpace, 'push', '', false, [], '', '', 'main\x7f'));
  assert.throws(() => R5.gitActionInput('action_1234', overCwd, 'push'));
  assert.throws(() => R5.gitActionInput('action_1234', '/repo\x7f', 'push'));

  // gitCommitDraftKey distinguishes `/repo` and `/repo `
  assert.notEqual(R5.gitCommitDraftKey('env-1', '/repo'), R5.gitCommitDraftKey('env-1', '/repo '));
  assert.equal(R5.gitCommitDraftKey('env-1', '/repo '), 'env-1\u0000/repo ');

  // switchRefInput & createRefInput preserve Unicode whitespace refs and cwd spaces up to 4096
  assert.deepEqual(R5.switchRefInput(cwdWithSpace, nbspRef), { cwd: cwdWithSpace, refName: nbspRef });
  assert.deepEqual(R5.switchRefInput(cwdWithSpace, ' ' + ideographicRef + ' '), { cwd: cwdWithSpace, refName: ideographicRef });
  assert.deepEqual(R5.switchRefInput(cwdWithSpace, '\u00a0'), { cwd: cwdWithSpace, refName: '\u00a0' });
  assert.equal(R5.switchRefInput(deepCwd, ref4096).refName, ref4096);
  assert.throws(() => R5.switchRefInput(cwdWithSpace, '   '));
  assert.throws(() => R5.switchRefInput(cwdWithSpace, 'bad\x7f'));
  assert.throws(() => R5.switchRefInput(cwdWithSpace, ref4097));

  assert.deepEqual(R5.createRefInput(cwdWithSpace, nbspRef, true), { cwd: cwdWithSpace, refName: nbspRef, switchRef: true });
  assert.deepEqual(R5.createRefInput(cwdWithSpace, ideographicRef, false), { cwd: cwdWithSpace, refName: ideographicRef });
  assert.throws(() => R5.createRefInput(cwdWithSpace, 'bad\nref'));
  assert.throws(() => R5.createRefInput(cwdWithSpace, ref4097));

  // listRefs preserves cwd spaces, Unicode whitespace query, up to 4096 chars
  assert.deepEqual(R5.listRefs(cwdWithSpace, nbspRef, 'local', 0, 100), {
    cwd: cwdWithSpace,
    refKind: 'local',
    limit: 100,
    query: nbspRef,
    cursor: 0
  });
  assert.equal(R5.listRefs(cwdWithSpace, ref4096).query.length, 4096);
  assert.throws(() => R5.listRefs(cwdWithSpace, 'bad\x00query'));
  assert.throws(() => R5.listRefs(overCwd, ''));
});

test('P0-05 R5.ts: publishHostInput, parsePublishHostResult, and publishRepositoryInput validate contracts cleanly', () => {
  // publishHostInput
  assert.deepEqual(R5.publishHostInput('/work/repo ', 'gitlab'), { cwd: '/work/repo ', provider: 'gitlab' });
  assert.deepEqual(R5.publishHostInput('/work/repo', ' github '), { cwd: '/work/repo', provider: 'github' });
  assert.throws(() => R5.publishHostInput('   ', 'gitlab'));
  assert.throws(() => R5.publishHostInput('/work/repo', ''));
  assert.throws(() => R5.publishHostInput('/work/repo', 'GitLab!'));

  // parsePublishHostResult — valid concrete/null host returns supported: true; malformed payloads throw to fail closed
  assert.deepEqual(R5.parsePublishHostResult({ host: 'gitlab.corp.com' }), { supported: true, host: 'gitlab.corp.com' });
  assert.deepEqual(R5.parsePublishHostResult({ host: '  gitlab.com  ' }), { supported: true, host: 'gitlab.com' });
  assert.deepEqual(R5.parsePublishHostResult({ host: null }), { supported: true, host: null });
  assert.throws(() => R5.parsePublishHostResult(undefined), /发布主机格式无效/);
  assert.throws(() => R5.parsePublishHostResult({}), /发布主机格式无效/);
  assert.throws(() => R5.parsePublishHostResult({ supported: false, host: null }), /发布主机格式无效/);
  assert.throws(() => R5.parsePublishHostResult({ host: '' }), /发布主机格式无效/);
  assert.throws(() => R5.parsePublishHostResult({ host: 'bad\nhost' }), /发布主机格式无效/);
  assert.throws(() => R5.parsePublishHostResult({ host: 'bad host' }), /发布主机格式无效/);

  // publishRepositoryInput — omits expectedHost when empty/undefined, carries trimmed host when set
  const withoutExpected = R5.publishRepositoryInput('/work/repo ', 'github', 'me/demo', 'private');
  assert.deepEqual(withoutExpected, {
    cwd: '/work/repo ',
    provider: 'github',
    repository: 'me/demo',
    visibility: 'private'
  });
  assert.equal('expectedHost' in withoutExpected, false);

  const blankExpected = R5.publishRepositoryInput('/work/repo', 'github', 'me/demo', 'public', '   ');
  assert.equal('expectedHost' in blankExpected, false);

  const withExpected = R5.publishRepositoryInput('/work/repo ', 'gitlab', 'team/demo', 'private', ' gitlab.corp.com ');
  assert.deepEqual(withExpected, {
    cwd: '/work/repo ',
    provider: 'gitlab',
    repository: 'team/demo',
    visibility: 'private',
    expectedHost: 'gitlab.corp.com'
  });

  assert.throws(() => R5.publishRepositoryInput('/work/repo', 'gitlab', 'demo', 'internal'));
  assert.throws(() => R5.publishRepositoryInput('/work/repo', 'gitlab', 'demo', 'private', 'bad host'));
  assert.throws(() => R5.publishRepositoryInput('/work/repo', 'gitlab', 'demo', 'private', 'bad\nhost'));
});

test('73cfeaa6d59 R5.ts: classifyChangedFile matches full upstream changedFileKind.test.ts vector set', () => {
  const vectors = [
    // Complete upstream packages/shared/src/changedFileKind.test.ts vectors
    ['App.xcworkspace/xcshareddata/swiftpm/Package.resolved', 'generated'],
    ['go.work.sum', 'generated'],
    ['MODULE.bazel.lock', 'generated'],
    ['pixi.lock', 'generated'],
    ['gen/user_pb.d.ts', 'generated'],
    ['proto/user_pb2_grpc.pyi', 'generated'],
    ['lib/models/user.freezed.dart', 'generated'],
    ['Sources/Proto/user.pb.swift', 'generated'],
    ['Sources/Proto/user.grpc.swift', 'generated'],
    ['lib/src/user.pbgrpc.dart', 'generated'],
    ['api/user.pb.gw.go', 'generated'],
    ['api/v1/zz_generated.deepcopy.go', 'generated'],
    ['Forms/MainForm.Designer.cs', 'generated'],
    ['Models/User.g.cs', 'generated'],
    ['obj/MainWindow.g.i.cs', 'generated'],
    ['Program.cs', 'code'],
    ['Sources/App/GrpcClient.swift', 'code'],
    ['src/types.pyi', 'code'],
    ['src/contest.py', 'code'],
    ['polls/Tests.py', 'tests'],
    ['polls/contests.py', 'code'],
    ['test/fixtures/pr.json', 'mocks'],
    ['src/MockTransport.ts', 'mocks'],
    ['pnpm-lock.yaml', 'generated'],
    ['convex/_generated/api.d.ts', 'generated'],
    ['src/agent.eval.ts', 'tests'],
    ['packages/parser/test.js', 'tests'],
    ['src/Spec.TSX', 'tests'],
    ['scripts/test.json', 'code'],
    ['src/latest.ts', 'code'],
    ['__mocks__/Button.stories.tsx', 'mocks'],
    ['README.md', 'docs'],
    ['README', 'docs'],
    ['packages/example/CHANGELOG', 'docs'],
    ['LICENCE', 'docs'],
    ['__fixtures__/README', 'mocks'],
    ['src/License.ts', 'code'],
    ['bin/readme-tool', 'code'],
    // Additional P0-05 / upstream 73cfeaa6d59 required edge vectors
    ['test.js', 'tests'],
    ['spec.ts', 'tests'],
    ['tests.py', 'tests'],
    ['foo.cy.ts', 'tests'],
    ['foo.test-d.ts', 'tests'],
    ['foo.spec-d.mts', 'tests'],
    ['src/Latest.java', 'code'],
    ['src/FooTest.java', 'tests'],
    ['src/Mockup.ts', 'code'],
    ['src/MockClock.ts', 'mocks'],
    ['dev-requirements.txt', 'code'],
    ['requirements/prod.txt', 'code'],
    ['infra/.terraform.lock.hcl', 'generated'],
    ['pdm.lock', 'generated'],
    ['src/foo\\bar.ts', 'code']
  ];
  for (const [filePath, expectedKind] of vectors) {
    assert.equal(R5.classifyChangedFile(filePath), expectedKind, 'classifyChangedFile(' + filePath + ')');
  }
});

// ---------------------------------------------------------------------------
// 4. P0-05: GitPanel.ets — FrozenGitActionContext across confirm dialogs & switch guards
// ---------------------------------------------------------------------------

async function createGitPanelHarness() {
  const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
  const gitSource = await readFile(new URL('../entry/src/main/ets/components/GitPanel.ets', import.meta.url), 'utf8');
  const retainedHelper = gitSource.slice(gitSource.indexOf('const MAX_RETAINED_COMMIT_MESSAGES'), gitSource.indexOf('@Component'));
  const gitMethods = gitSource
    .slice(gitSource.indexOf('  aboutToAppear(): void {'), gitSource.indexOf('  private async pickOtherRepository('))
    .replace(/\bprivate\s+/g, '');
  const dialogs = [];
  const { GitPanelHarness } = await import(data(compile(`
    import { record, text } from ${JSON.stringify(wireUrl)};
    import { emptyVcs, gitCommitDraftKey, mergeRefPages, pullRequestStateLabel, shouldClearCommitMessage } from ${JSON.stringify(r5Url)};
    import { otherTaskFolderRepositories, pinThreadRepository, threadChangedRepositories, threadGitRepositories, threadRepositorySections, unpinThreadRepository } from ${JSON.stringify(threadRepositoriesUrl)};
    const AlertDialog = { show(opts) { globalThis.__gitPanelDialogs.push(opts); } };
    ${retainedHelper}
    export class GitPanelHarness {
      connection = undefined;
      cwd = '/repo';
      threadId = 't1';
      projectId = 'p1';
      worktreePath = '';
      project = undefined;
      checkpointScopes = [];
      checkpoints = [];
      status = emptyVcs();
      refs = [];
      branchNextCursor = null;
      branchTotalCount = 0;
      branchesLoadingMore = false;
      view = 'overview';
      commitMessage = '';
      featureBranch = false;
      busy = false;
      error = '';
      notice = '';
      branchQuery = '';
      taskFolder = undefined;
      folders = [];
      pinnedRepos = [];
      showAllRepos = false;
      repoPickerOpen = false;
      addingRepoName = '';
      activeRepo = undefined;
      repoStatuses = {};
      repoStatusTick = 0;
      rootStream = undefined;
      repoStreams = new Map();
      loadGeneration = 0;
      branchReqSeq = 0;
      branchSearchTimer = 0;
      ${gitMethods}
    }
  `)));
  globalThis.__gitPanelDialogs = dialogs;
  return { GitPanelHarness, dialogs };
}

test('P0-05 GitPanel.ets: freezes action context before confirm dialog, passes expectedBranch, and rejects env/workspace switch', async () => {
  const { GitPanelHarness, dialogs } = await createGitPanelHarness();

  const gitActionCalls = [];
  const makeConnection = (envId) => ({
    ready: true,
    currentEnvironmentId: () => envId,
    canReadFiles: () => false,
    watchVcsStatus: () => () => {},
    stopRpcStream: () => {},
    refreshVcs: async () => ({ ...R5.emptyVcs(), isRepo: true, refName: 'main', hasPrimaryRemote: true, isDefaultRef: true }),
    gitAction: async (cwd, action, commitMessage, featureBranch, filePaths, onProgress, expectedBranch) => {
      gitActionCalls.push({ envId, cwd, action, commitMessage, featureBranch, expectedBranch });
      return { commit: { status: 'created' }, push: { status: 'pushed' } };
    },
    checkoutRef: async () => {}
  });

  // Case 1: Default-branch commit_push freezes commitMessage, featureBranch, and expectedBranch before dialog
  const panel = new GitPanelHarness();
  const conn1 = makeConnection('env-1');
  panel.connection = conn1;
  panel.cwd = '/work/my repo ';
  panel.status = {
    ...R5.emptyVcs(),
    isRepo: true,
    refName: 'main',
    hasPrimaryRemote: true,
    isDefaultRef: true,
    hasWorkingTreeChanges: true
  };
  panel.commitMessage = 'frozen commit msg';
  panel.featureBranch = false;

  await panel.run('commit_push');
  assert.equal(dialogs.length, 1);
  assert.equal(dialogs[0].title, '推送到默认分支？');
  assert.equal(gitActionCalls.length, 0);

  // Mutate commitMessage, featureBranch, and streamed status.refName while dialog is open
  panel.commitMessage = 'mutated while dialog open';
  panel.featureBranch = true;
  panel.status = { ...panel.status, refName: 'feature/drifted' };

  // Confirm dialog -> must use frozen values, NOT mutated live state!
  dialogs[0].secondaryButton.action();
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(gitActionCalls.length, 1);
  assert.deepEqual(gitActionCalls[0], {
    envId: 'env-1',
    cwd: '/work/my repo ',
    action: 'commit_push',
    commitMessage: 'frozen commit msg',
    featureBranch: false,
    expectedBranch: 'main'
  });

  // Case 2: Switching connection while default-branch dialog is open MUST refuse execution
  dialogs.length = 0;
  panel.status = { ...R5.emptyVcs(), isRepo: true, refName: 'main', hasPrimaryRemote: true, isDefaultRef: true };
  await panel.run('push');
  assert.equal(dialogs.length, 1);

  panel.connection = makeConnection('env-2');
  dialogs[0].secondaryButton.action();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(gitActionCalls.length, 1, 'must NOT call gitAction after connection switch');
  assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');

  // Case 3: Switching cwd while dialog is open MUST refuse execution
  dialogs.length = 0;
  panel.error = '';
  panel.connection = conn1;
  panel.cwd = '/work/repo-a';
  panel.status = { ...R5.emptyVcs(), isRepo: true, refName: 'main', hasPrimaryRemote: true, isDefaultRef: true };
  await panel.run('push');
  assert.equal(dialogs.length, 1);

  panel.cwd = '/work/repo-b';
  dialogs[0].secondaryButton.action();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(gitActionCalls.length, 1, 'must NOT call gitAction after cwd switch');
  assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');

  // Case 4: Multi-repo confirm dialog freezes sub-repo cwd & expectedBranch; switching activeRepo aborts
  dialogs.length = 0;
  panel.error = '';
  panel.cwd = '/work/hub';
  panel.project = { id: 'p1', label: 'hub', trackedFolders: [{ path: '/work/hub/api', name: 'api' }] };
  panel.activeRepo = { key: '/work/hub/api', name: 'api', cwd: '/work/hub/api', origin: 'tracked' };
  panel.repoStatuses = {
    '/work/hub/api': { ...R5.emptyVcs(), isRepo: true, refName: 'feat/api', hasPrimaryRemote: true, isDefaultRef: false },
    '/work/hub/web': { ...R5.emptyVcs(), isRepo: true, refName: 'feat/web', hasPrimaryRemote: true, isDefaultRef: false }
  };
  await panel.run('push');
  assert.equal(dialogs.length, 1);
  assert.equal(dialogs[0].title, '确认目标仓库');

  panel.activeRepo = { key: '/work/hub/web', name: 'web', cwd: '/work/hub/web', origin: 'tracked' };
  dialogs[0].secondaryButton.action();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(gitActionCalls.length, 1, 'must NOT call gitAction after activeRepo switch');
  assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');

  // Case 5: Detached HEAD sends expectedBranch === ''
  dialogs.length = 0;
  panel.error = '';
  panel.project = undefined;
  panel.activeRepo = undefined;
  panel.cwd = '/work/detached';
  panel.status = { ...R5.emptyVcs(), isRepo: true, refName: '', hasPrimaryRemote: true, isDefaultRef: false, hasWorkingTreeChanges: true };
  panel.commitMessage = 'detached commit';
  await panel.run('commit');
  assert.equal(gitActionCalls.length, 2);
  assert.equal(gitActionCalls[1].expectedBranch, '');
  assert.equal(gitActionCalls[1].cwd, '/work/detached');

  delete globalThis.__gitPanelDialogs;
});

test('R2-M7 GitPanel.ets: blocks gitAction with zero calls when connection generation reconnects or threadId/projectId drifts during confirm dialog', async () => {
  const { GitPanelHarness, dialogs } = await createGitPanelHarness();

  let gen = 5;
  let liveThreadId = 'thr-1';
  let liveProjectId = 'proj-1';
  const gitActionCalls = [];
  const checkoutCalls = [];
  const conn = {
    ready: true,
    generationValue: () => gen,
    currentEnvironmentId: () => 'env-1',
    get thread() { return liveThreadId ? { threadId: liveThreadId } : undefined; },
    threadProject: () => (liveProjectId ? { id: liveProjectId } : undefined),
    canReadFiles: () => false,
    watchVcsStatus: () => () => {},
    stopRpcStream: () => {},
    refreshVcs: async () => ({ ...R5.emptyVcs(), isRepo: true, refName: 'main', hasPrimaryRemote: true, isDefaultRef: true }),
    gitAction: async (cwd, action, commitMessage, featureBranch, filePaths, onProgress, expectedBranch) => {
      gitActionCalls.push({ cwd, action, commitMessage, featureBranch, expectedBranch });
      return { commit: { status: 'created' }, push: { status: 'pushed' } };
    },
    checkoutRef: async (cwd, refName) => {
      checkoutCalls.push({ cwd, refName });
    }
  };

  const makeDefaultBranchPanel = () => {
    const panel = new GitPanelHarness();
    panel.connection = conn;
    panel.cwd = '/work/repo';
    panel.threadId = 'thr-1';
    panel.projectId = 'proj-1';
    panel.status = {
      ...R5.emptyVcs(),
      isRepo: true,
      refName: 'main',
      hasPrimaryRemote: true,
      isDefaultRef: true,
      hasWorkingTreeChanges: true
    };
    panel.commitMessage = 'release commit';
    return panel;
  };

  // Case 1: Same T3Client instance reconnects (generation 5 -> 6) while default-branch dialog is open -> ZERO gitAction calls
  {
    dialogs.length = 0;
    gen = 5;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    await panel.run('push');
    assert.equal(dialogs.length, 1);

    gen = 6;
    dialogs[0].secondaryButton.action();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(gitActionCalls.length, 0, 'must NOT call gitAction after client reconnect (generation bump)');
    assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');
  }

  // Case 2: Client threadId drifts (thr-1 -> thr-2) while dialog is open -> ZERO gitAction calls
  {
    dialogs.length = 0;
    gen = 6;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    await panel.run('commit_push');
    assert.equal(dialogs.length, 1);

    liveThreadId = 'thr-2';
    dialogs[0].secondaryButton.action();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(gitActionCalls.length, 0, 'must NOT call gitAction after client threadId drift');
    assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');
  }

  // Case 3: Client projectId drifts (proj-1 -> proj-2) while dialog is open -> ZERO gitAction calls
  {
    dialogs.length = 0;
    gen = 6;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    await panel.run('push');
    assert.equal(dialogs.length, 1);

    liveProjectId = 'proj-2';
    dialogs[0].secondaryButton.action();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(gitActionCalls.length, 0, 'must NOT call gitAction after client projectId drift');
    assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');
  }

  // Case 4: Panel prop threadId / projectId drift also blocks execution
  {
    dialogs.length = 0;
    gen = 6;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    await panel.run('push');
    assert.equal(dialogs.length, 1);

    panel.threadId = 'thr-prop-2';
    dialogs[0].secondaryButton.action();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(gitActionCalls.length, 0, 'must NOT call gitAction after panel.threadId drift');
    assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');
  }

  // Case 5: confirmCheckout blocks on generation reconnect or threadId/projectId drift
  {
    gen = 7;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    const ref = { name: 'feat/next', isRemote: false, current: false, isDefault: false, worktreePath: '' };
    gen = 8;
    panel.confirmCheckout(ref, conn, '/work/repo', 7, 'env-1', 'thr-1', 'proj-1', 'thr-1', 'proj-1');
    assert.equal(checkoutCalls.length, 0, 'confirmCheckout must block after reconnect');
    assert.equal(panel.error, '连接已重连或目标会话/项目已变更，请重新确认');
  }

  // Case 6: No drift -> succeeds and executes gitAction once
  {
    dialogs.length = 0;
    gen = 9;
    liveThreadId = 'thr-1';
    liveProjectId = 'proj-1';
    const panel = makeDefaultBranchPanel();
    await panel.run('push');
    assert.equal(dialogs.length, 1);
    dialogs[0].secondaryButton.action();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(gitActionCalls.length, 1);
    assert.equal(gitActionCalls[0].expectedBranch, 'main');
  }

  delete globalThis.__gitPanelDialogs;
});

test('R2-M9 R4.ts: launchWorkspace, createWorktreeInput, and switchBranchInput preserve Unicode-whitespace Git refs without .trim()', () => {
  const baseDraft = {
    version: 1,
    draftId: 'd-r2m9',
    localId: 'loc-1',
    environmentId: 'env-1',
    projectId: 'proj-1',
    text: '',
    modelSelection: { instanceId: 'codex', model: 'gpt-5' },
    runtimeMode: 'approval-required',
    interactionMode: 'default',
    attachments: [],
    context: [],
    updatedAt: 1
  };
  const unicodeRef = '\u00a0release\u3000';
  const nbspOnlyRef = '\u00a0';
  const ref4096 = 'r'.repeat(4096);
  const ref4097 = 'r'.repeat(4097);

  // Worktree launch preserves Unicode whitespace verbatim (no String.prototype.trim() stripping)
  assert.deepEqual(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'worktree', branch: unicodeRef, worktreePath: '', startFromOrigin: true }
    }),
    { type: 'worktree', baseRef: unicodeRef, startFromOrigin: true }
  );
  assert.deepEqual(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'worktree', branch: nbspOnlyRef, worktreePath: '', startFromOrigin: false }
    }),
    { type: 'worktree', baseRef: nbspOnlyRef, startFromOrigin: false }
  );
  assert.equal(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'worktree', branch: ref4096, worktreePath: '', startFromOrigin: true }
    }).baseRef,
    ref4096
  );

  // ASCII-only whitespace stays treated as empty (throws for git repo, falls back to HEAD for non-git repo)
  assert.throws(() => R4.launchWorkspace({
    ...baseDraft,
    workspace: { mode: 'worktree', branch: '   ', worktreePath: '', startFromOrigin: true }
  }, true));
  assert.deepEqual(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'worktree', branch: '   ', worktreePath: '', startFromOrigin: true }
    }, false),
    { type: 'worktree', baseRef: 'HEAD', startFromOrigin: true }
  );

  // Control characters and >4096 refs are rejected
  assert.throws(() => R4.launchWorkspace({
    ...baseDraft,
    workspace: { mode: 'worktree', branch: 'release\nbad', worktreePath: '', startFromOrigin: true }
  }));
  assert.throws(() => R4.launchWorkspace({
    ...baseDraft,
    workspace: { mode: 'worktree', branch: 'release\x7f', worktreePath: '', startFromOrigin: true }
  }));
  assert.throws(() => R4.launchWorkspace({
    ...baseDraft,
    workspace: { mode: 'worktree', branch: ref4097, worktreePath: '', startFromOrigin: true }
  }));

  // root and existing_worktree modes also preserve Unicode whitespace refs (including \u00a0-only ref)
  assert.deepEqual(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'local', branch: unicodeRef, worktreePath: '', startFromOrigin: false }
    }),
    { type: 'root', branch: unicodeRef }
  );
  assert.deepEqual(
    R4.launchWorkspace({
      ...baseDraft,
      workspace: { mode: 'local', branch: nbspOnlyRef, worktreePath: '/tmp/wt ', startFromOrigin: false }
    }),
    { type: 'existing_worktree', worktreePath: '/tmp/wt ', branch: nbspOnlyRef }
  );

  // createWorktreeInput and switchBranchInput preserve Unicode whitespace refs and reject control chars / >4096
  assert.deepEqual(R4.createWorktreeInput('/work/repo ', unicodeRef), {
    cwd: '/work/repo ',
    refName: unicodeRef,
    baseRefName: unicodeRef,
    path: null
  });
  assert.deepEqual(R4.switchBranchInput('/work/repo ', unicodeRef), {
    cwd: '/work/repo ',
    refName: unicodeRef
  });
  assert.deepEqual(R4.switchBranchInput('/work/repo ', nbspOnlyRef), {
    cwd: '/work/repo ',
    refName: nbspOnlyRef
  });
  assert.throws(() => R4.createWorktreeInput('/work/repo', '   '));
  assert.throws(() => R4.createWorktreeInput('/work/repo', 'bad\x7f'));
  assert.throws(() => R4.createWorktreeInput('/work/repo', ref4097));
  assert.throws(() => R4.switchBranchInput('/work/repo', 'bad\x00'));
  assert.throws(() => R4.switchBranchInput('/work/repo', ref4097));
});

test('R2-M3 MarkdownView.ets: tryLocalFallback forwards source as 4th argument to downloadLocalMedia', async () => {
  const source = await readFile(
    new URL('../entry/src/main/ets/components/MarkdownView.ets', import.meta.url),
    'utf8'
  );
  assert.match(
    source,
    /downloadLocalMedia:\s*\(\(url:\s*string,\s*kind:\s*string,\s*displayPath:\s*string,\s*source\?:\s*string\)\s*=>\s*Promise<string>\)\s*\|\s*undefined/
  );
  const start = source.indexOf('private async tryLocalFallback(remoteUrl: string): Promise<void>');
  const end = source.indexOf('private handleMediaError(): void', start);
  assert.ok(start > 0 && end > start, 'expected tryLocalFallback in MarkdownView.ets');
  const methodSrc = source.slice(start, end);
  const body = methodSrc.slice(methodSrc.indexOf('{') + 1, methodSrc.lastIndexOf('}'));
  const compiled = compile('async function __fallback(remoteUrl: string) {' + body + '\n}');
  const jsBody = compiled.slice(compiled.indexOf('{') + 1, compiled.lastIndexOf('}'));
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const runFallback = new AsyncFunction('remoteUrl', jsBody);

  const calls = [];
  const ctx = {
    source: 't3-attachment://att-oversized-55mb',
    alt: 'big.mp4',
    displayPath: 'uploads/big.mp4',
    resolvedKind: 'video',
    resolvedUrl: '',
    loading: false,
    loadFailed: false,
    errorText: '',
    loadSeq: 0,
    mediaTypeLabel: () => '视频',
    downloadLocalMedia: async (url, kind, name, src) => {
      calls.push({ url, kind, name, src });
      return 'file:///cache/big.mp4';
    }
  };
  await runFallback.call(ctx, 'https://host.test/api/assets/tok/big.mp4');
  assert.deepEqual(calls, [{
    url: 'https://host.test/api/assets/tok/big.mp4',
    kind: 'video',
    name: 'uploads/big.mp4',
    src: 't3-attachment://att-oversized-55mb'
  }]);
  assert.equal(ctx.resolvedUrl, 'file:///cache/big.mp4');
});

// ---------------------------------------------------------------------------
// 5. P0-05: AddProjectPanel.ets — 3-state publish host lookup, mismatch abort & legacy guard
// ---------------------------------------------------------------------------

async function createAddProjectPanelClass() {
  const source = await readFile(new URL('../entry/src/main/ets/components/AddProjectPanel.ets', import.meta.url), 'utf8');
  const code = (source.split('  @Builder')[0] + '}')
    .replace(/^import .*? from '\.\.\/services\/Workspace';\n/m, '')
    .replace(/^import .*? from '\.\.\/protocol\/R5';\n/m, '')
    .replace(/^import\s+[^\n]*?from\s+['"](?:\.\/ui\/|\.\.\/common\/Theme)[^'"]*['"];\n/gm, '')
    .replace("'../protocol/Projects'", JSON.stringify(projectsUrl))
    .replace(/@(?:Prop|State)\s+|@Watch\([^)]*\)\s*/g, '')
    .replace('@Component\nexport struct', 'export class');
  const mod = await import(data(compile(code)));
  return mod.AddProjectPanel;
}

function makeEnv(envId, newProjectsRoot = '/work/new') {
  return {
    localId: 'local-' + envId,
    environmentId: envId,
    label: envId,
    platform: 'darwin',
    baseDirectory: '/work',
    newProjectsRoot,
    scratchWorkspaceRoot: '',
    ghqCloneLayout: false,
    ready: true,
    client: {
      offeredSourceControlProviders: {},
      canReadFiles: () => true,
      shell: {
        projects: [
          {
            id: 'proj-new',
            label: 'demo',
            workspaceRoot: newProjectsRoot + '/demo',
            archivedAt: '',
            pinnedAt: '',
            scripts: []
          }
        ]
      },
      stopRpcStream: () => {}
    }
  };
}

test('P0-05 AddProjectPanel.ets: concrete publishHost freezes expectedHost, verifies workspaceRoot, and aborts on mismatch', async () => {
  const AddProjectPanel = await createAddProjectPanelClass();
  const env = makeEnv('env-1', '/work/new ');
  const hostCalls = [];
  const publishCalls = [];
  let openedProject = null;
  let actualWorkspaceHost = { supported: true, host: 'gitlab.corp.com' };

  const panel = new AddProjectPanel();
  panel.environments = [env];
  panel.actions = {
    environment: (id) => (id === env.environmentId ? env : undefined),
    publishHost: async (_env, cwd, provider) => {
      hostCalls.push({ cwd, provider });
      if (cwd === '/work/new ') return { supported: true, host: 'gitlab.corp.com' };
      return actualWorkspaceHost;
    },
    createNewProject: async (_env, name) => ({
      projectId: 'proj-new',
      workspaceRoot: '/work/new /' + name
    }),
    publish: async (_env, cwd, provider, repository, expectedHost) => {
      publishCalls.push({ cwd, provider, repository, expectedHost });
    },
    waitForProject: async () => true
  };
  panel.onOpenProject = (p) => { openedProject = p; };
  panel.aboutToAppear();
  panel.providers = [{
    kind: 'gitlab',
    label: 'GitLab',
    status: 'available',
    hint: '',
    authStatus: 'authenticated',
    authHost: 'gitlab.corp.com',
    accountHosts: ['gitlab.corp.com'],
    accountCount: 1,
    ready: true
  }];
  panel.startSource('new');
  panel.name = 'demo';

  // State 1: enabling publishing queries publishHost and freezes concrete host
  panel.setPublishing(true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostState, 'resolved');
  assert.equal(panel.publishHostValue, 'gitlab.corp.com');
  assert.equal(panel.publishHostBlocked, false);
  assert.match(panel.publishHostDetail, /gitlab\.corp\.com/);

  // Matching workspaceRoot host -> calls actions.publish with expectedHost === 'gitlab.corp.com'
  await panel.createNew();
  assert.deepEqual(hostCalls, [
    { cwd: '/work/new ', provider: 'gitlab' },
    { cwd: '/work/new /demo', provider: 'gitlab' }
  ]);
  assert.deepEqual(publishCalls, [{
    cwd: '/work/new /demo',
    provider: 'gitlab',
    repository: 'demo',
    expectedHost: 'gitlab.corp.com'
  }]);
  assert.ok(openedProject);

  // Mismatching actual workspaceRoot host -> ABORTS publish and keeps error visible!
  publishCalls.length = 0;
  openedProject = null;
  actualWorkspaceHost = { supported: true, host: 'gitlab.com' };
  await panel.createNew();
  assert.equal(publishCalls.length, 0, 'must NOT call publish when actual host differs from confirmed host');
  assert.equal(openedProject, null, 'must NOT auto-close panel and hide mismatch error');
  assert.match(panel.error, /gitlab\.com/);
  assert.match(panel.error, /gitlab\.corp\.com/);
  assert.match(panel.error, /中止/);
});

test('P0-05 AddProjectPanel.ets: handles supported host:null (State 2) and legacy unsupported multi-host/ambiguous blocking (State 3)', async () => {
  const AddProjectPanel = await createAddProjectPanelClass();
  const env = makeEnv('env-1', '/work/new');
  const publishCalls = [];
  let hostReply = { supported: true, host: null };
  let postCreateReply = { supported: true, host: null };

  const panel = new AddProjectPanel();
  panel.environments = [env];
  panel.actions = {
    environment: (id) => (id === env.environmentId ? env : undefined),
    publishHost: async (_env, cwd) => (cwd === '/work/new' ? hostReply : postCreateReply),
    createNewProject: async (_env, name) => ({ projectId: 'proj-new', workspaceRoot: '/work/new/' + name }),
    publish: async (_env, cwd, provider, repository, expectedHost) => {
      publishCalls.push({ cwd, provider, repository, expectedHost });
    },
    waitForProject: async () => true
  };
  panel.aboutToAppear();
  panel.providers = [
    {
      kind: 'github',
      label: 'GitHub',
      status: 'available',
      hint: '',
      authStatus: 'authenticated',
      authHost: 'github.com',
      accountHosts: ['github.com'],
      accountCount: 1,
      ready: true
    },
    {
      kind: 'gitlab',
      label: 'GitLab',
      status: 'available',
      hint: '',
      authStatus: 'authenticated',
      authHost: '',
      accountHosts: ['gitlab.com', 'gitlab.corp.com'],
      accountCount: 2,
      ready: true
    }
  ];
  panel.startSource('new');
  panel.name = 'demo';

  // State 2: supported:true, host:null -> shows default host and publishes with expectedHost:undefined
  panel.setPublishing(true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostState, 'default');
  assert.equal(panel.publishHostValue, '');
  assert.equal(panel.publishHostBlocked, false);
  assert.match(panel.publishHostDetail, /默认主机/);

  await panel.createNew();
  assert.equal(publishCalls.length, 1);
  assert.equal(publishCalls[0].expectedHost, undefined);

  // State 2 mismatch: pre-create host:null, post-create unexpectedly resolves concrete host -> abort!
  publishCalls.length = 0;
  postCreateReply = { supported: true, host: 'ghe.unexpected.local' };
  await panel.createNew();
  assert.equal(publishCalls.length, 0);
  assert.match(panel.error, /ghe\.unexpected\.local/);

  // State 3a: legacy server (supported:false) + multi-account/multi-host GitLab -> BLOCKED
  hostReply = { supported: false, host: null };
  panel.selectPublishKind('gitlab');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostState, 'unsupported');
  assert.equal(panel.publishHostBlocked, true);
  assert.match(panel.publishHostDetail, /多个账号或主机/);

  let createCalled = false;
  panel.actions.createNewProject = async () => { createCalled = true; return { projectId: 'x', workspaceRoot: '/x' }; };
  await panel.createNew();
  assert.equal(createCalled, false, 'blocked legacy multi-host publish must stop before creating/publishing');
  assert.match(panel.error, /阻止自动发布/);

  // State 3b: legacy server (supported:false) + GitHub with 2 accounts -> BLOCKED
  panel.providers[0] = {
    ...panel.providers[0],
    accountHosts: ['github.com', 'ghe.corp.com'],
    accountCount: 2
  };
  panel.selectPublishKind('github');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostState, 'unsupported');
  assert.equal(panel.publishHostBlocked, true);

  // State 3c: legacy server (supported:false) + GitHub with unknown host -> BLOCKED
  panel.providers[0] = {
    ...panel.providers[0],
    authHost: '',
    accountHosts: [],
    accountCount: 0
  };
  await panel.refreshPublishHost();
  assert.equal(panel.publishHostState, 'unsupported');
  assert.equal(panel.publishHostBlocked, true);
  assert.match(panel.publishHostDetail, /无法确认目标发布主机/);

  // Stale publishHost response from previous provider is ignored when switching provider
  let resolveSlow;
  panel.providers[0] = { ...panel.providers[0], authHost: 'github.com', accountHosts: ['github.com'], accountCount: 1 };
  panel.actions.publishHost = async (_env, _cwd, provider) => {
    if (provider === 'gitlab') {
      return new Promise((resolve) => { resolveSlow = resolve; });
    }
    return { supported: true, host: 'github.com' };
  };
  panel.selectPublishKind('gitlab');
  const slowDone = new Promise((resolve) => setTimeout(resolve, 10));
  await slowDone;
  panel.selectPublishKind('github');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostValue, 'github.com');
  resolveSlow({ supported: true, host: 'gitlab.stale.example' });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(panel.publishHostValue, 'github.com', 'stale gitlab host response must not overwrite github host');
});

// ---------------------------------------------------------------------------
// 6. H5: Platform-aware POSIX path identity in Projects.ts & AddProjectPanel.ets
// ---------------------------------------------------------------------------

test('H5 Projects.ts: POSIX path identity preserves spaces & literal backslashes, separates groups, and folds only on Windows', () => {
  // 1) pathIdentity / samePath: trailing spaces and literal backslashes stay distinct on POSIX
  assert.equal(Projects.samePath('/demo', '/demo '), false);
  assert.equal(Projects.samePath('/demo', ' /demo'), false);
  assert.equal(Projects.samePath('/demo/', '/demo'), true);
  assert.equal(Projects.samePath('/demo /', '/demo '), true);
  assert.equal(Projects.samePath('/', ''), false);
  assert.equal(Projects.samePath('/', '///'), true);

  // Backslash vs slash: distinct on POSIX (default, darwin, linux), equal on win32
  assert.equal(Projects.samePath('/demo/a\\b', '/demo/a/b'), false);
  assert.equal(Projects.samePath('/demo/a\\b', '/demo/a/b', 'darwin'), false);
  assert.equal(Projects.samePath('/demo/a\\b', '/demo/a/b', 'linux'), false);
  assert.equal(Projects.samePath('/demo/a\\b', '/demo/a/b', 'win32'), true);
  assert.equal(Projects.samePath('/Demo/A\\B', '/demo/a/b', 'win32'), true);

  // Explicit Windows drive & UNC paths normalize backslashes and case even without platform arg
  assert.equal(Projects.samePath('C:\\Work\\Repo\\', 'c:/work/repo'), true);
  assert.equal(Projects.samePath('C:\\', 'c:/'), true);
  assert.equal(Projects.samePath('\\\\Server\\Share\\Dir\\', '\\\\server\\share\\dir'), true);

  // 2) Real project grouping: `/demo` and `/demo ` in separate mode produce 2 distinct groups
  const makeScoped = (id, title, root, extra = {}) => Projects.scopedProjectView(
    Projects.projectView({
      id,
      title,
      workspaceRoot: root,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      ...extra
    }),
    'a',
    'env-a',
    'Mac',
    false
  );

  const spaceGroups = Projects.buildProjectGroups(
    [makeScoped('p1', 'demo', '/demo'), makeScoped('p2', 'demo space', '/demo ')],
    'separate'
  );
  assert.equal(spaceGroups.length, 2);
  assert.deepEqual(
    spaceGroups.map((g) => g.representative.workspaceRoot).sort(),
    ['/demo', '/demo ']
  );

  // `/demo/a\b` and `/demo/a/b` produce 2 groups on POSIX and 1 group on win32
  const backslashProjects = [
    makeScoped('p-bs', 'a\\b', '/demo/a\\b'),
    makeScoped('p-sl', 'b', '/demo/a/b')
  ];
  assert.equal(Projects.buildProjectGroups(backslashProjects, 'separate').length, 2);
  assert.equal(Projects.buildProjectGroups(backslashProjects, 'separate', { a: 'darwin' }).length, 2);
  assert.equal(Projects.buildProjectGroups(backslashProjects, 'separate', { a: 'win32' }).length, 1);

  // repository_path mode distinguishes POSIX `/work/repo/a\b` vs `/work/repo/a/b`
  const repoId = { canonicalKey: 'github:org/repo', displayName: 'repo', name: 'repo', rootPath: '/work/repo' };
  const monoGroups = Projects.buildProjectGroups(
    [
      makeScoped('m1', 'bs', '/work/repo/a\\b', { repositoryIdentity: repoId }),
      makeScoped('m2', 'sl', '/work/repo/a/b', { repositoryIdentity: repoId })
    ],
    'repository_path'
  );
  assert.equal(monoGroups.length, 2);

  // 3) resolveProjectPath, inferProjectTitle, parseProjectTrackedFolders, preview/clone helpers
  assert.equal(Projects.resolveProjectPath('/demo ', 'darwin'), '/demo ');
  assert.equal(Projects.resolveProjectPath('/demo /', 'darwin'), '/demo ');
  assert.equal(Projects.resolveProjectPath('/demo/a\\b', 'darwin'), '/demo/a\\b');
  assert.equal(Projects.resolveProjectPath('/demo/a\\b\\', 'darwin'), '/demo/a\\b\\');
  assert.equal(Projects.resolveProjectPath('/', 'darwin'), '/');
  assert.equal(Projects.resolveProjectPath('C:\\Work\\Repo\\', 'win32'), 'C:\\Work\\Repo');
  assert.equal(Projects.resolveProjectPath('C:\\', 'win32'), 'C:\\');

  // UI title cleanup is separated from raw path identity
  assert.equal(Projects.inferProjectTitle('/demo ', 'darwin'), 'demo');
  assert.equal(Projects.inferProjectTitle('/demo/a\\b', 'darwin'), 'a\\b');
  assert.equal(Projects.inferProjectTitle('/demo/a\\b', 'win32'), 'b');
  assert.equal(Projects.newProjectPathPreview('/work/a\\', 'My App', 'darwin'), '/work/a\\/my-app');
  assert.equal(Projects.cloneDestination('/work/dir ', 'repo', 'darwin'), '/work/dir /repo');

  const tracked = Projects.parseProjectTrackedFolders([
    { path: '/demo', name: 'demo' },
    { path: '/demo/', name: 'demo dup' },
    { path: '/demo ', name: 'demo space' },
    { path: '/demo/a\\b', name: 'bs' },
    { path: '/demo/a/b', name: 'sl' }
  ], 'darwin');
  assert.deepEqual(tracked.map((f) => f.path), ['/demo', '/demo ', '/demo/a\\b', '/demo/a/b']);
});

test('H5 AddProjectPanel.ets: existing-project lookup, local creation, and browse respect platform-aware POSIX/Windows path identity', async () => {
  const AddProjectPanel = await createAddProjectPanelClass();

  // POSIX environment: `/demo` already exists; adding `/demo ` or `/demo/a\b` (when `/demo/a/b` exists) must create new targets!
  const createdPaths = [];
  const opened = [];
  const darwinEnv = makeEnv('env-posix', '/work/new');
  darwinEnv.platform = 'darwin';
  darwinEnv.client.shell.projects = [
    { id: 'p-demo', label: 'demo', workspaceRoot: '/demo', archivedAt: '', pinnedAt: '' },
    { id: 'p-slash', label: 'b', workspaceRoot: '/demo/a/b', archivedAt: '', pinnedAt: '' }
  ];
  darwinEnv.client.browseFilesystem = async () => ({ entries: [], parentPath: '/' });

  const panel = new AddProjectPanel();
  panel.environments = [darwinEnv];
  panel.actions = {
    environment: (id) => (id === darwinEnv.environmentId ? darwinEnv : undefined),
    createProject: async (_env, p) => {
      createdPaths.push(p);
      const id = 'created-' + createdPaths.length;
      darwinEnv.client.shell.projects.push({ id, label: 'new', workspaceRoot: p, archivedAt: '', pinnedAt: '' });
      return id;
    },
    waitForProject: async () => true
  };
  panel.onOpenProject = (p) => { opened.push(p); };
  panel.aboutToAppear();

  // Adding `/demo ` must NOT match `/demo`
  panel.pathInput = '/demo ';
  await panel.createLocal();
  assert.deepEqual(createdPaths, ['/demo ']);
  assert.equal(opened.at(-1).workspaceRoot, '/demo ');

  // Adding `/demo/a\b` on darwin must NOT match `/demo/a/b`
  panel.pathInput = '/demo/a\\b';
  await panel.createLocal();
  assert.deepEqual(createdPaths, ['/demo ', '/demo/a\\b']);
  assert.equal(opened.at(-1).workspaceRoot, '/demo/a\\b');

  // Browsing a POSIX folder ending with literal `\` appends `/`
  panel.openPath('/work/a\\');
  assert.equal(panel.pathInput, '/work/a\\/');

  // Windows environment: `/demo/a\b` DOES match existing `/demo/a/b` and opens it instead of creating a duplicate
  const winCreated = [];
  const winOpened = [];
  const winEnv = makeEnv('env-win', 'C:\\work\\new');
  winEnv.platform = 'win32';
  winEnv.client.shell.projects = [
    { id: 'p-win', label: 'b', workspaceRoot: '/demo/a/b', archivedAt: '', pinnedAt: '' }
  ];
  const winPanel = new AddProjectPanel();
  winPanel.environments = [winEnv];
  winPanel.actions = {
    environment: (id) => (id === winEnv.environmentId ? winEnv : undefined),
    createProject: async (_env, p) => { winCreated.push(p); return 'dup'; },
    waitForProject: async () => true
  };
  winPanel.onOpenProject = (p) => { winOpened.push(p); };
  winPanel.aboutToAppear();
  winPanel.pathInput = '/demo/a\\b';
  await winPanel.createLocal();
  assert.equal(winCreated.length, 0);
  assert.equal(winOpened.length, 1);
  assert.equal(winOpened[0].id, 'p-win');
});
