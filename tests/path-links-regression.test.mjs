import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { filesUrl, markdownLinksUrl, markdownUrl, mentionsUrl } from './load-core.mjs';

const Files = await import(filesUrl);
const Markdown = await import(markdownUrl);
const MarkdownLinks = await import(markdownLinksUrl);
const Mentions = await import(mentionsUrl);

test('#43378 preserves literal leading and trailing whitespace in file paths across Files, Mentions, and MarkdownLinks', () => {
  // Files.readFileInput preserves leading/trailing whitespace while still rejecting empty or control chars.
  assert.deepEqual(Files.readFileInput('/repo', ' notes.md'), { cwd: '/repo', relativePath: ' notes.md' });
  assert.deepEqual(Files.readFileInput('/repo', 'notes.md '), { cwd: '/repo', relativePath: 'notes.md ' });
  assert.deepEqual(Files.readFileInput('/repo', ' dir / notes.md '), { cwd: '/repo', relativePath: ' dir / notes.md ' });
  assert.deepEqual(Files.readFileInput('/repo', ' '), { cwd: '/repo', relativePath: ' ' });
  assert.throws(() => Files.readFileInput('/repo', ''));
  assert.throws(() => Files.readFileInput('   ', 'notes.md'));
  assert.throws(() => Files.readFileInput('/repo', 'bad\0file.md'));

  // Files.fileMetadataInput preserves literal whitespace.
  assert.deepEqual(Files.fileMetadataInput(' notes.md'), { paths: [' notes.md'] });
  assert.deepEqual(Files.fileMetadataInput('notes.md '), { paths: ['notes.md '] });
  assert.deepEqual(Files.fileMetadataInput('/repo/ notes.md '), { paths: ['/repo/ notes.md '] });
  assert.throws(() => Files.fileMetadataInput(''));
  assert.throws(() => Files.fileMetadataInput('bad\npath'));

  // Files.workspaceAssetResource, hostOrWorkspaceAssetResource, fullFileTextAssetResource preserve spaces.
  assert.deepEqual(
    Files.workspaceAssetResource('t1', '/repo', ' notes.md', false),
    { _tag: 'workspace-file', threadId: 't1', path: '/repo/ notes.md' }
  );
  assert.deepEqual(
    Files.workspaceAssetResource('t1', '/repo', 'notes.md ', false),
    { _tag: 'workspace-file', threadId: 't1', path: '/repo/notes.md ' }
  );
  assert.deepEqual(
    Files.workspaceAssetResource('', '/repo', ' dir / notes.md ', false),
    { _tag: 'draft-workspace-file', cwd: '/repo', path: ' dir / notes.md ' }
  );
  assert.throws(() => Files.workspaceAssetResource('t1', '/repo', ''));
  assert.throws(() => Files.workspaceAssetResource('t1', '/repo', 'bad\0name'));

  assert.deepEqual(
    Files.hostOrWorkspaceAssetResource('t1', '/repo', ' notes.md', false),
    { _tag: 'workspace-file', threadId: 't1', path: '/repo/ notes.md' }
  );
  assert.deepEqual(
    Files.hostOrWorkspaceAssetResource('t1', '/repo', '/Users/me/ notes.md ', false),
    { _tag: 'media-file', threadId: 't1', path: '/Users/me/ notes.md ' }
  );
  assert.deepEqual(
    Files.fullFileTextAssetResource('t1', '/repo', ' notes.md '),
    { _tag: 'media-file', threadId: 't1', path: '/repo/ notes.md ', disposition: 'attachment' }
  );
  assert.deepEqual(
    Files.fullFileTextAssetResource('t1', '/repo', '/Users/me/ notes.md '),
    { _tag: 'media-file', threadId: 't1', path: '/Users/me/ notes.md ', disposition: 'attachment' }
  );
  assert.throws(() => Files.hostOrWorkspaceAssetResource('t1', '/repo', ''));
  assert.throws(() => Files.fullFileTextAssetResource('t1', '/repo', ''));

  // Mentions.mentionFileItems keeps leading/trailing spaces and does not merge ' notes.md' with 'notes.md'.
  const items = Mentions.mentionFileItems([
    { path: ' notes.md', kind: 'file' },
    { path: 'notes.md', kind: 'file' },
    { path: 'docs/notes.md ', kind: 'file' },
    { path: '', kind: 'file' },
    { path: 'bad\0path', kind: 'file' }
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0].path, ' notes.md');
  assert.equal(items[0].label, ' notes.md');
  assert.equal(items[0].id, 'file: notes.md');
  assert.equal(items[1].path, 'notes.md');
  assert.equal(items[1].id, 'file:notes.md');
  assert.equal(items[2].path, 'docs/notes.md ');
  assert.equal(items[2].label, 'notes.md ');
  assert.equal(items[2].description, 'docs');

  // MarkdownLinks preserves spaces in angle-bracketed and percent-encoded destinations.
  assert.equal(MarkdownLinks.parseMarkdownFileLink('< notes.md>')?.path, ' notes.md');
  assert.equal(MarkdownLinks.parseMarkdownFileLink('docs/%20notes.md')?.path, 'docs/ notes.md');
  assert.equal(MarkdownLinks.parseMarkdownFileLink('docs/notes.md%20')?.path, 'docs/notes.md ');
});

test('#42369 encodes literal %, #, ? for media previews and avoids double-decoding relative paths', () => {
  assert.equal(
    Markdown.viewedImageMarkdownSource('/Users/me/100% #1?v=2.png'),
    '/Users/me/100%25 %231%3Fv=2.png'
  );
  assert.equal(
    Markdown.viewedImageMarkdownSource('file:///Users/me/100%25%231.png'),
    'file:///Users/me/100%25%231.png'
  );

  // Absolute literal image with %, #, ? survives intact.
  const absImg = Markdown.resolveLiteralMediaSource('/Users/me/100% #1?v=2.png', '/repo');
  assert.equal(absImg.access, 'environment');
  assert.equal(absImg.kind, 'image');
  assert.equal(absImg.path, '/Users/me/100% #1?v=2.png');
  assert.equal(absImg.displayPath, '/Users/me/100% #1?v=2.png');

  // Literal video with # and ? keeps its .mp4 extension instead of truncating at # or ?.
  const absVideo = Markdown.resolveLiteralMediaSource('/Users/me/clip #1?v=2.mp4', '/repo');
  assert.equal(absVideo.access, 'environment');
  assert.equal(absVideo.kind, 'video');
  assert.equal(absVideo.path, '/Users/me/clip #1?v=2.mp4');

  // Literal audio with # is still properly detected as audio and blocked in Markdown media.
  const absAudio = Markdown.resolveLiteralMediaSource('/Users/me/track #1.mp3', '/repo');
  assert.equal(absAudio.access, 'blocked');

  // Literal relative path containing literal '%20', '#', '?' is NOT decoded into a space or truncated.
  const relLiteral = Markdown.resolveLiteralMediaSource('docs/100%20#1?draft=1.png', '/repo');
  assert.equal(relLiteral.access, 'environment');
  assert.equal(relLiteral.kind, 'image');
  assert.equal(relLiteral.path, '/repo/docs/100%20#1?draft=1.png');
  assert.equal(relLiteral.displayPath, 'docs/100%20#1?draft=1.png');

  // resolveRelativeMarkdownPath -> classifyMarkdownMediaSource pipeline:
  // 1) Percent-encoded %, space, #, ? survive without double-decoding or truncation.
  const rel1 = Markdown.resolveRelativeMarkdownPath('docs/guide.md', 'assets/100%25%20%231%3Fv=2.png');
  const classified1 = Markdown.classifyMarkdownMediaSource(rel1, '/repo');
  assert.equal(classified1.access, 'environment');
  assert.equal(classified1.path, '/repo/docs/assets/100% #1?v=2.png');
  assert.equal(classified1.displayPath, 'docs/assets/100% #1?v=2.png');

  // 2) Literal '%20' encoded as '%2520' in Markdown is decoded only ONCE to '%20', not ' '.
  const rel2 = Markdown.resolveRelativeMarkdownPath('docs/guide.md', 'assets/100%2520.png');
  const classified2 = Markdown.classifyMarkdownMediaSource(rel2, '/repo');
  assert.equal(classified2.access, 'environment');
  assert.equal(classified2.path, '/repo/docs/assets/100%20.png');

  // 3) Markdown file sitting inside a directory whose own name contains %, #, ? resolves safely.
  const rel3 = Markdown.resolveRelativeMarkdownPath('docs/50% #1?x/guide.md', 'assets/shot%201.png');
  const classified3 = Markdown.classifyMarkdownMediaSource(rel3, '/repo');
  assert.equal(classified3.access, 'environment');
  assert.equal(classified3.path, '/repo/docs/50% #1?x/assets/shot 1.png');
});

test('#44523 recognizes backticked routing paths (Next.js, SvelteKit, Remix, scoped, extensionless, ~/) and wires MarkdownView', async () => {
  const validCodePaths = [
    'app/(auth)/login/page.tsx',
    'app/(marketing)/blog/[...slug]/page.tsx',
    'app/[[...slug]]/page.tsx',
    'app/(auth)/login/page.tsx:42:5',
    'src/routes/[id]/+page.svelte',
    'src/routes/(app)/+layout.server.ts:12-20',
    'app/routes/posts.$id.tsx',
    'node_modules/@scope/pkg/index.js',
    'packages/@org/core/src/main.ts:10:2',
    './README.md',
    '../src/app.ts',
    '~/notes.md',
    '~/.agents/AGENTS.md:314',
    '~\\notes.md',
    '/Users/alice/repo/src/app.ts',
    '/tmp/report.md',
    'C:\\repo\\app.tsx',
    'app.tsx:12:3',
    'src/http.ts:42-64',
    'posts.$id.tsx:18',
    '+page.svelte:5',
    'src/Makefile',
    'docker/Dockerfile',
    'docs/README',
    'pkg/LICENSE'
  ];
  for (const candidate of validCodePaths) {
    assert.equal(MarkdownLinks.isInlineFileLinkCode(candidate), true, 'expected inline file link: ' + candidate);
    const parsed = MarkdownLinks.parseMarkdownFileLink(candidate);
    assert.ok(parsed !== undefined, 'expected parseMarkdownFileLink to parse: ' + candidate);
  }

  const invalidCodeTexts = [
    '',
    '   ',
    'npm run dev',
    'git status --short',
    'x + y',
    'port:3000',
    'port:3000-3010',
    'TODO:12',
    'example.com',
    'https://example.com/app.tsx',
    'http://localhost:3000/src/app.tsx',
    't3-thread://v2/env/thread',
    'user@example.com:80',
    'README.md',
    'Dockerfile',
    'Makefile',
    'docker/Dockerfiles',
    '/app/settings',
    'src/.../app.ts',
    'application/json',
    'foo',
    '~/',
    '~/a`b.md'
  ];
  for (const candidate of invalidCodeTexts) {
    assert.equal(MarkdownLinks.isInlineFileLinkCode(candidate), false, 'expected non-link code: ' + candidate);
  }

  // Verify MarkdownView.ets imports isInlineFileLinkCode and makes matching code spans clickable.
  const mdViewSource = await readFile(new URL('../entry/src/main/ets/components/MarkdownView.ets', import.meta.url), 'utf8');
  assert.match(mdViewSource, /import\s+\{[^}]*\bisInlineFileLinkCode\b[^}]*\}\s+from\s+'\.\.\/protocol\/MarkdownLinks'/);
  assert.match(mdViewSource, /span\.kind === 'code'[\s\S]*?if \(isInlineFileLinkCode\(span\.text\)\)[\s\S]*?onClick\(\(\) => \{ this\.onOpenLink\(span\.text\); \}\)/);
});

test('#44080 leaves ~/ untouched in resolveRelativeMarkdownPath and expands ~/ against inferred home in resolveFileLinkForWorkspace', () => {
  // resolveRelativeMarkdownPath must NOT prepend doc directory onto ~/ or ~\.
  assert.equal(Markdown.resolveRelativeMarkdownPath('docs/guide.md', '~/notes.md'), '~/notes.md');
  assert.equal(Markdown.resolveRelativeMarkdownPath('docs/guide.md', '~\\notes.md'), '~\\notes.md');
  assert.equal(Markdown.resolveRelativeMarkdownPath('docs/sub/guide.md', '<~/.agents/AGENTS.md>'), '<~/.agents/AGENTS.md>');

  // inferHomeFromCwd derives POSIX macOS, POSIX Linux, and Windows homes; rejects non-home cwds.
  assert.equal(MarkdownLinks.inferHomeFromCwd('/Users/alice/projects/repo'), '/Users/alice');
  assert.equal(MarkdownLinks.inferHomeFromCwd('/Users/alice'), '/Users/alice');
  assert.equal(MarkdownLinks.inferHomeFromCwd('/home/bob/work/app'), '/home/bob');
  assert.equal(MarkdownLinks.inferHomeFromCwd('C:\\Users\\carol\\repo'), 'C:\\Users\\carol');
  assert.equal(MarkdownLinks.inferHomeFromCwd('C:/Users/carol/repo'), 'C:/Users/carol');
  assert.equal(MarkdownLinks.inferHomeFromCwd('/tmp/repo'), undefined);
  assert.equal(MarkdownLinks.inferHomeFromCwd('/repo'), undefined);
  assert.equal(MarkdownLinks.inferHomeFromCwd('/workspace/app'), undefined);
  assert.equal(MarkdownLinks.inferHomeFromCwd(''), undefined);

  // Outside workspace under inferred POSIX home
  const outsidePosix = MarkdownLinks.resolveFileLinkForWorkspace(
    '/home/maria/repo',
    MarkdownLinks.parseMarkdownFileLink('~/.agents/AGENTS.md:314')
  );
  assert.deepEqual(outsidePosix, {
    path: '/home/maria/.agents/AGENTS.md',
    absolutePath: '/home/maria/.agents/AGENTS.md',
    line: 314,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: false
  });

  // Inside workspace under inferred POSIX home
  const insidePosix = MarkdownLinks.resolveFileLinkForWorkspace(
    '/home/maria/repo',
    MarkdownLinks.parseMarkdownFileLink('~/repo/src/main.ts:12')
  );
  assert.deepEqual(insidePosix, {
    path: 'src/main.ts',
    absolutePath: '/home/maria/repo/src/main.ts',
    line: 12,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: false
  });

  // macOS home inside and outside
  const outsideMac = MarkdownLinks.resolveFileLinkForWorkspace(
    '/Users/maria/project',
    MarkdownLinks.parseMarkdownFileLink('~/notes.md')
  );
  assert.deepEqual(outsideMac, {
    path: '/Users/maria/notes.md',
    absolutePath: '/Users/maria/notes.md',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: false
  });

  // Windows home outside and inside (both ~/ and ~\ supported)
  const outsideWin = MarkdownLinks.resolveFileLinkForWorkspace(
    'C:\\Users\\maria\\repo',
    MarkdownLinks.parseMarkdownFileLink('~/.agents/AGENTS.md')
  );
  assert.deepEqual(outsideWin, {
    path: 'C:\\Users\\maria\\.agents\\AGENTS.md',
    absolutePath: 'C:\\Users\\maria\\.agents\\AGENTS.md',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: false
  });

  const insideWin = MarkdownLinks.resolveFileLinkForWorkspace(
    'C:\\Users\\maria\\repo',
    MarkdownLinks.parseMarkdownFileLink('~\\repo\\src\\app.ts:8')
  );
  assert.deepEqual(insideWin, {
    path: 'src/app.ts',
    absolutePath: 'C:\\Users\\maria\\repo\\src\\app.ts',
    line: 8,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: false
  });

  // Non-home cwd (/tmp/repo or /repo) cannot infer home -> returns undefined.
  assert.equal(
    MarkdownLinks.resolveFileLinkForWorkspace('/tmp/repo', MarkdownLinks.parseMarkdownFileLink('~/notes.md')),
    undefined
  );
  assert.equal(
    MarkdownLinks.resolveFileLinkForWorkspace('/repo', MarkdownLinks.parseMarkdownFileLink('~/notes.md')),
    undefined
  );

  // Escaping home via ~/../ is rejected -> returns undefined.
  assert.equal(
    MarkdownLinks.resolveFileLinkForWorkspace('/Users/maria/repo', MarkdownLinks.parseMarkdownFileLink('~/../other/secret.md')),
    undefined
  );
});

test('Finding #14: resolveRelativeMarkdownLink preserves #L42, :line:col, :line-end, ?query, and trailing / directory hints', () => {
  // #L42 fragment
  const hashLine = Markdown.resolveRelativeMarkdownLink('docs/readme.md', './src.ts#L42');
  assert.equal(hashLine, 'docs/src.ts#L42');
  assert.deepEqual(MarkdownLinks.parseMarkdownFileLink(hashLine), {
    path: 'docs/src.ts',
    line: 42,
    column: 0,
    isAbsolute: false,
    isHomeRelative: false,
    isDirectoryHint: false
  });

  // :line:col suffix
  const lineCol = Markdown.resolveRelativeMarkdownLink('docs/readme.md', './src.ts:42:10');
  assert.equal(lineCol, 'docs/src.ts:42:10');
  assert.deepEqual(MarkdownLinks.parseMarkdownFileLink(lineCol), {
    path: 'docs/src.ts',
    line: 42,
    column: 10,
    isAbsolute: false,
    isHomeRelative: false,
    isDirectoryHint: false
  });

  // :line and :line-endLine suffixes (including bare relative file without ./)
  const lineOnly = Markdown.resolveRelativeMarkdownLink('docs/readme.md', './src.ts:42');
  assert.equal(lineOnly, 'docs/src.ts:42');
  assert.equal(MarkdownLinks.parseMarkdownFileLink(lineOnly)?.line, 42);

  const lineRange = Markdown.resolveRelativeMarkdownLink('docs/readme.md', './src.ts:42-50');
  assert.equal(lineRange, 'docs/src.ts:42-50');
  assert.equal(MarkdownLinks.parseMarkdownFileLink(lineRange)?.path, 'docs/src.ts');
  assert.equal(MarkdownLinks.parseMarkdownFileLink(lineRange)?.line, 42);

  const bareLine = Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'src.ts:42');
  assert.equal(bareLine, 'docs/src.ts:42');
  assert.equal(MarkdownLinks.parseMarkdownFileLink(bareLine)?.path, 'docs/src.ts');
  assert.equal(MarkdownLinks.parseMarkdownFileLink(bareLine)?.line, 42);

  // Trailing / directory hint
  const dirHint = Markdown.resolveRelativeMarkdownLink('docs/readme.md', './reports/');
  assert.equal(dirHint, 'docs/reports/');
  assert.deepEqual(MarkdownLinks.parseMarkdownFileLink(dirHint), {
    path: 'docs/reports',
    line: 0,
    column: 0,
    isAbsolute: false,
    isHomeRelative: false,
    isDirectoryHint: true
  });

  // Parent traversal with #L10-L20 fragment
  const parentRange = Markdown.resolveRelativeMarkdownLink('docs/sub/readme.md', '../guide.md#L10-L20');
  assert.equal(parentRange, 'docs/guide.md#L10-L20');
  assert.deepEqual(MarkdownLinks.parseMarkdownFileLink(parentRange), {
    path: 'docs/guide.md',
    line: 10,
    column: 0,
    isAbsolute: false,
    isHomeRelative: false,
    isDirectoryHint: false
  });

  // Query + fragment preserved verbatim
  assert.equal(
    Markdown.resolveRelativeMarkdownLink('docs/readme.md', './page.html?tab=2#section'),
    'docs/page.html?tab=2#section'
  );

  // Parent traversal climbing above workspace root normalizes safely without crashing
  assert.equal(
    Markdown.resolveRelativeMarkdownLink('docs/readme.md', '../../outside.md#L3'),
    '../outside.md#L3'
  );
  assert.equal(
    Markdown.resolveRelativeMarkdownLink('docs/sub/readme.md', '../docs/'),
    'docs/docs/'
  );

  // Special characters in markdown directory name do not corrupt #L42 splitting
  const specialDir = Markdown.resolveRelativeMarkdownLink('docs/50% #1?x/guide.md', './src.ts#L42');
  assert.deepEqual(MarkdownLinks.parseMarkdownFileLink(specialDir), {
    path: 'docs/50% #1?x/src.ts',
    line: 42,
    column: 0,
    isAbsolute: false,
    isHomeRelative: false,
    isDirectoryHint: false
  });

  // Untouched targets: home-relative, absolute POSIX/UNC/Windows, URL schemes, pure fragments, empty
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '~/notes/todo.md:8'), '~/notes/todo.md:8');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '~\\notes\\todo.md:8'), '~\\notes\\todo.md:8');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '/abs/path.ts#L5'), '/abs/path.ts#L5');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '\\\\server\\share\\file.ts'), '\\\\server\\share\\file.ts');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'C:\\repo\\app.ts:12'), 'C:\\repo\\app.ts:12');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'https://example.com/a#b'), 'https://example.com/a#b');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'http://localhost:3000/x?a=1#b'), 'http://localhost:3000/x?a=1#b');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'mailto:dev@example.com'), 'mailto:dev@example.com');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'tel:12345'), 'tel:12345');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 't3-thread://v2/env/thread'), 't3-thread://v2/env/thread');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', 'file:///abs/path.ts#L5'), 'file:///abs/path.ts#L5');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '#heading'), '#heading');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', '   '), '');

  // Round 2 #14: `../` from `docs/readme.md` resolves to workspace root directory (`./`)
  const toRoot = Markdown.resolveRelativeMarkdownLink('docs/readme.md', '../');
  assert.equal(toRoot, './');
  const parsedRoot = MarkdownLinks.parseMarkdownFileLink(toRoot);
  assert.ok(parsedRoot);
  assert.equal(parsedRoot.isDirectoryHint, true);
  assert.deepEqual(MarkdownLinks.resolveFileLinkForWorkspace('/Users/dev/repo', parsedRoot), {
    path: '',
    absolutePath: '/Users/dev/repo',
    line: 0,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: true
  });

  // Round 4 #14: preserve trailing spaces in external directory (/tmp/docs ) and support POSIX root (/)
  const spaceDirTarget = MarkdownLinks.parseMarkdownFileLink('/tmp/docs%20/');
  assert.ok(spaceDirTarget);
  assert.equal(spaceDirTarget.path, '/tmp/docs ');
  assert.equal(spaceDirTarget.isDirectoryHint, true);
  const spaceDirResolved = MarkdownLinks.resolveFileLinkForWorkspace('/repo', spaceDirTarget);
  assert.deepEqual(spaceDirResolved, {
    path: '/tmp/docs ',
    absolutePath: '/tmp/docs ',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: true
  });
  const noteInSpaceDir = MarkdownLinks.resolveFileLinkForWorkspace('/tmp/docs ', MarkdownLinks.parseMarkdownFileLink('notes.md'));
  assert.deepEqual(noteInSpaceDir, {
    path: 'notes.md',
    absolutePath: '/tmp/docs /notes.md',
    line: 0,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: false
  });
  const noteInPosixRoot = MarkdownLinks.resolveFileLinkForWorkspace('/', MarkdownLinks.parseMarkdownFileLink('notes.md'));
  assert.deepEqual(noteInPosixRoot, {
    path: 'notes.md',
    absolutePath: '/notes.md',
    line: 0,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: false
  });
  const rootDot = MarkdownLinks.resolveFileLinkForWorkspace('/', MarkdownLinks.parseMarkdownFileLink('./'));
  assert.deepEqual(rootDot, {
    path: '',
    absolutePath: '/',
    line: 0,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: true
  });
  // Round 5 #14: end-to-end Markdown text -> inlineSpans/parseMarkdown -> openLink -> fileMetadataKind()
  // 1) [drive](file:///C:/) from D:/repo must keep C:/ absolute and query fileMetadataKind('C:/'), never D:/repo\C:
  // 2) [docs](</tmp/docs >) (inline and reference) must preserve literal trailing space and query fileMetadataKind('/tmp/docs ')
  const driveSpans = Markdown.inlineSpans('[drive](file:///C:/)');
  const driveLink = driveSpans.find((s) => s.kind === 'link');
  assert.ok(driveLink);
  assert.equal(driveLink.href, 'file:///C:/');
  const driveClassified = MarkdownLinks.classifyMarkdownLink(driveLink.href);
  assert.equal(driveClassified.kind, 'file');
  assert.equal(driveClassified.file.path, 'C:/');
  assert.equal(driveClassified.file.isAbsolute, true);
  assert.equal(driveClassified.file.isDirectoryHint, true);
  const driveResolved = MarkdownLinks.resolveFileLinkForWorkspace('D:/repo', driveClassified.file);
  assert.deepEqual(driveResolved, {
    path: 'C:/',
    absolutePath: 'C:/',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: true
  });
  const noteInDrive = MarkdownLinks.resolveFileLinkForWorkspace(
    driveResolved.absolutePath,
    MarkdownLinks.parseMarkdownFileLink('notes.md')
  );
  assert.deepEqual(noteInDrive, {
    path: 'notes.md',
    absolutePath: 'C:/notes.md',
    line: 0,
    column: 0,
    isOutsideWorkspace: false,
    isDirectoryHint: false
  });

  // Angle-bracketed literal trailing space: inline link
  const spaceSpans = Markdown.inlineSpans('[docs](</tmp/docs >)');
  const spaceLink = spaceSpans.find((s) => s.kind === 'link');
  assert.ok(spaceLink);
  assert.equal(spaceLink.href, '/tmp/docs ');
  assert.equal(Markdown.resolveRelativeMarkdownLink('docs/readme.md', spaceLink.href), '/tmp/docs ');
  const spaceClassified = MarkdownLinks.classifyMarkdownLink(spaceLink.href);
  assert.equal(spaceClassified.kind, 'file');
  assert.equal(spaceClassified.file.path, '/tmp/docs ');
  assert.equal(spaceClassified.file.isAbsolute, true);
  const spaceResolved = MarkdownLinks.resolveFileLinkForWorkspace('/repo', spaceClassified.file);
  assert.deepEqual(spaceResolved, {
    path: '/tmp/docs ',
    absolutePath: '/tmp/docs ',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: false
  });

  // Angle-bracketed literal trailing space: reference link definition via markdownDocument
  const refBlocks = Markdown.markdownDocument('[docs][d]\n\n[d]: </tmp/docs >');
  const refLink = refBlocks.flatMap((b) => b.spans || []).find((s) => s.kind === 'link');
  assert.ok(refLink);
  assert.equal(refLink.href, '/tmp/docs ');
  const refClassified = MarkdownLinks.classifyMarkdownLink(refLink.href);
  assert.equal(refClassified.kind, 'file');
  assert.equal(refClassified.file.path, '/tmp/docs ');

  // file:/// POSIX root and C:\ drive root
  const posixRootLink = Markdown.inlineSpans('[root](file:///)').find((s) => s.kind === 'link');
  assert.ok(posixRootLink);
  const posixRootResolved = MarkdownLinks.resolveFileLinkForWorkspace(
    '/repo',
    MarkdownLinks.classifyMarkdownLink(posixRootLink.href).file
  );
  assert.deepEqual(posixRootResolved, {
    path: '/',
    absolutePath: '/',
    line: 0,
    column: 0,
    isOutsideWorkspace: true,
    isDirectoryHint: true
  });
});

test('Round 5 #14: Index.openLink passes exact parsed target paths to fileMetadataKind() for file:///C:/ and </tmp/docs >', async () => {
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  const start = indexSrc.indexOf('private async openLink(url: string, baseCwd?: string): Promise<void>');
  const end = indexSrc.indexOf('private async openMentionFilePath(', start);
  assert.ok(start > 0 && end > start, 'expected openLink method in Index.ets');
  const openLinkSource = indexSrc.slice(start, end);
  // Extract method body and execute it directly against production MarkdownLinks + stub client.
  const bodyStart = openLinkSource.indexOf('{');
  const bodyEnd = openLinkSource.lastIndexOf('}');
  const body = openLinkSource.slice(bodyStart + 1, bodyEnd)
    .replace(/\bas Error\b/g, '')
    .replace(/\bclient\.ready\b/g, 'this.client.ready')
    .replace(/\bclient\.fileMetadataKind\b/g, 'this.client.fileMetadataKind');
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const openLinkFn = new AsyncFunction(
    'url', 'baseCwd', 'parseComposerContextHref', 'classifyMarkdownLink', 'resolveFileLinkForWorkspace',
    body
  );

  const runOpenLink = async (markdownText, workspace, metaKinds) => {
    const spans = Markdown.inlineSpans(markdownText);
    const link = spans.find((s) => s.kind === 'link');
    assert.ok(link && link.href, 'expected link span for ' + markdownText);
    const metadataRequests = [];
    const ctx = {
      page: 'chat',
      draftMode: false,
      threadId: 't1',
      panelOpen: true,
      status: '',
      filesInitialPath: '',
      filesInitialDir: '',
      filesInitialLine: 0,
      filesDirectFileOnly: false,
      filesOverrideCwd: '',
      filesOpenNonce: 0,
      pendingScrollRestore: undefined,
      client: {
        ready: true,
        fileMetadataKind: async (p) => {
          metadataRequests.push(p);
          return metaKinds[p] || '';
        }
      },
      currentWorkspace: () => workspace,
      captureCurrentChatPosition: () => undefined,
      openExternalUrl: async () => {},
      openThreadLink: async () => {}
    };
    await openLinkFn.call(
      ctx,
      link.href,
      undefined,
      () => undefined,
      MarkdownLinks.classifyMarkdownLink,
      MarkdownLinks.resolveFileLinkForWorkspace
    );
    return { ctx, metadataRequests };
  };

  // Case 1: [drive](file:///C:/) from D:/repo -> fileMetadataKind('C:/'), opens C:/ as external directory
  const driveRun = await runOpenLink('[drive](file:///C:/)', 'D:/repo', { 'C:/': 'directory' });
  assert.deepEqual(driveRun.metadataRequests, ['C:/']);
  assert.equal(driveRun.ctx.page, 'files');
  assert.equal(driveRun.ctx.filesOverrideCwd, 'C:/');
  assert.equal(driveRun.ctx.filesInitialDir, '');
  assert.equal(driveRun.ctx.filesInitialPath, '');

  // Case 2: [docs](</tmp/docs >) from /repo -> fileMetadataKind('/tmp/docs '), opens /tmp/docs  as external directory
  const spaceRun = await runOpenLink('[docs](</tmp/docs >)', '/repo', { '/tmp/docs ': 'directory' });
  assert.deepEqual(spaceRun.metadataRequests, ['/tmp/docs ']);
  assert.equal(spaceRun.ctx.page, 'files');
  assert.equal(spaceRun.ctx.filesOverrideCwd, '/tmp/docs ');
  assert.equal(spaceRun.ctx.filesInitialDir, '');
  assert.equal(spaceRun.ctx.filesInitialPath, '');

  // Case 3: Subsequent relative link [note](notes.md) from inside /tmp/docs  queries /tmp/docs /notes.md
  const nestedNoteUrl = Markdown.resolveRelativeMarkdownLink('', Markdown.inlineSpans('[note](notes.md)').find((s) => s.kind === 'link').href);
  const nestedRequests = [];
  const nestedCtx = {
    page: 'files',
    draftMode: false,
    threadId: 't1',
    panelOpen: false,
    status: '',
    filesInitialPath: '',
    filesInitialDir: '',
    filesInitialLine: 0,
    filesDirectFileOnly: false,
    filesOverrideCwd: spaceRun.ctx.filesOverrideCwd,
    filesOpenNonce: spaceRun.ctx.filesOpenNonce,
    client: {
      ready: true,
      fileMetadataKind: async (p) => {
        nestedRequests.push(p);
        return 'file';
      }
    },
    currentWorkspace: () => '/repo',
    captureCurrentChatPosition: () => undefined
  };
  await openLinkFn.call(
    nestedCtx,
    nestedNoteUrl,
    nestedCtx.filesOverrideCwd,
    () => undefined,
    MarkdownLinks.classifyMarkdownLink,
    MarkdownLinks.resolveFileLinkForWorkspace
  );
  assert.deepEqual(nestedRequests, ['/tmp/docs /notes.md']);
  assert.equal(nestedCtx.filesOverrideCwd, '/tmp/docs ');
  assert.equal(nestedCtx.filesInitialPath, 'notes.md');
});

test('Round 2 #14: mounted FilesPanel watches openRequestNonce and Index increments it on Markdown link navigation', async () => {
  const { readFile } = await import('node:fs/promises');
  const filesPanelSrc = await readFile(new URL('../entry/src/main/ets/components/FilesPanel.ets', import.meta.url), 'utf8');
  const indexSrc = await readFile(new URL('../entry/src/main/ets/pages/Index.ets', import.meta.url), 'utf8');
  assert.equal(filesPanelSrc.includes("@Prop @Watch('onInitialTargetChanged') openRequestNonce: number = 0;"), true);
  assert.equal(filesPanelSrc.includes('private onInitialTargetChanged(): void'), true);
  assert.equal(indexSrc.includes('openRequestNonce: this.filesOpenNonce'), true);
  assert.ok((indexSrc.match(/this\.filesOpenNonce\+\+;/g) || []).length >= 4);
  // Round 3 #14: FilesPanel onOpenLink forwards effective CWD (filesOverrideCwd || currentWorkspace) so external dirs resolve relative to themselves
  assert.equal(indexSrc.includes('private async openLink(url: string, baseCwd?: string): Promise<void>'), true);
  assert.equal(indexSrc.includes('this.openLink(url, this.filesOverrideCwd || this.currentWorkspace())'), true);
});
