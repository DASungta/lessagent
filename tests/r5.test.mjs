import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, markdownUrl, filesUrl, filePreviewUrl, r5Url, threadRepositoriesUrl } from './load-core.mjs';
const md = await import(markdownUrl);
const files = await import(filesUrl);
const r5 = await import(r5Url);

test('opening a search result positions the source list only at a verified, selectable line', async () => {
  const source = await readFile(new URL('../entry/src/main/ets/components/FilesPanel.ets', import.meta.url), 'utf8');
  const methods = source.slice(source.indexOf('  private applyTextContents('), source.indexOf('  private addSelectionContext('));
  const { FilePreview } = await import(data(compile(`
    import { fileLines, isImage, isVideo, isAudio, isPdf, isHtml, isMarkdown, isDelimited, isRtf, isZip, matchesContentSearchLine } from ${JSON.stringify(filesUrl)};
    import { MOBILE_FULL_FILE_MAX_BYTES, hasOversizedMarkdownChunk, parseDelimitedPreview, parseRtfToText, parseZipEntries, splitMarkdown } from ${JSON.stringify(filePreviewUrl)};
    export class FilePreview { ${methods} }
  `)));
  const firstPage = Array.from({ length: 5001 }, (_, index) => 'line ' + (index + 1));
  let contents = firstPage.join('\n');
  let truncated = false;
  let epoch = 0;
  const panel = Object.assign(new FilePreview(), {
    connection: { readWorkspaceFile: async () => ({ contents, truncated, byteLength: contents.length }) },
    beginRead: () => { const request = ++epoch; return () => request === epoch; },
    invalidateReads: () => { epoch++; },
    reportStatus: value => { panel.reported = value; },
  });
  const hit = (lineNumber, lineContent) => ({ path: 'test.md', lineNumber, lineContent, ranges: [] });
  await panel.openFile('test.md', hit(70, 'line 70'));
  assert.equal(panel.previewStartIndex, 69);
  assert.equal(panel.selectionStart, 69);
  assert.equal(panel.selectionEnd, 69);
  assert.match(source, /isMarkdown\(this\.selectedPath\)[\s\S]*?!this\.selectedMatch/);
  assert.match(source, /List\(\{ space: 0, initialIndex: this\.previewStartIndex \}\)/);
  truncated = true;
  await panel.openFile('test.md', hit(5001, 'line 5001'));
  assert.equal(panel.selectionStart, -1);
  assert.equal(panel.previewStartIndex, 0);
  assert.match(panel.matchNotice, /不在当前预览/);
  truncated = false;
  contents = 'before\r\nreplaced';
  await panel.openFile('test.md', hit(2, 'previous'));
  assert.equal(panel.selectionStart, -1);
  assert.match(panel.matchNotice, /不一致/);
  await panel.openFile('test.md');
  assert.equal(panel.previewStartIndex, 0);
  assert.equal(panel.selectionStart, -1);
  assert.equal(panel.selectedMatch, undefined);
  const prefix = '\t' + 'x'.repeat(511);
  const longLine = prefix + 'A[B]' + 'y'.repeat(4500) + '\tend';
  panel.matchQuery = 'a[b]';
  panel.query = 'different unsubmitted search';
  contents = 'before\r\n' + longLine + '\r\nafter';
  await panel.openFile('test.md', hit(2, prefix));
  assert.equal(panel.previewStartIndex, 1);
  assert.equal(panel.selectedText(), longLine);
  assert.notEqual(panel.lines[1].text, longLine);
  assert.match(panel.matchNotice, /整行原文/);
  contents = 'before\r\n' + prefix + 'ab';
  await panel.openFile('test.md', hit(2, prefix));
  assert.equal(panel.selectionStart, -1);
  assert.match(panel.matchNotice, /不一致/);
  contents = 'before\r\n' + longLine;
  truncated = true;
  await panel.openFile('test.md', hit(2, prefix));
  assert.equal(panel.selectionStart, -1);
  assert.match(panel.matchNotice, /不在当前预览/);
  panel.selectLine(1);
  assert.equal(panel.selectionStart, -1);
  assert.match(panel.reported, /不完整/);
  contents += '\npartial tail';
  await panel.openFile('test.md', hit(2, prefix));
  assert.equal(panel.selectedText(), longLine);
});

test('diff gutters receive the largest actual line numbers per hunk, including an absent side', () => {
  const [file] = r5.parseDiff('--- a/a.ts\n+++ b/a.ts\n@@ -0,0 +1,2 @@\n+one\n+two\n' +
    '@@ -9999,2 +99,2 @@\n context\n-old\n+new\n@@ -30 +0,0 @@\n-removed');
  assert.deepEqual(file.hunks.map(hunk => [hunk.lastOldLine, hunk.lastNewLine]), [[0, 2], [10000, 100], [30, 0]]);
});

test('line number columns use the same native font metrics for hidden measurement and visible numbers', async () => {
  const component = filename => readFile(new URL('../entry/src/main/ets/components/' + filename + '.ets', import.meta.url), 'utf8');
  const [gutter, source, review, pullRequest] = await Promise.all(
    ['DiffLineNumber', 'FilesPanel', 'ReviewPanel', 'PullRequestsPanel'].map(component));
  assert.match(gutter, /Stack\(\{ alignContent: Alignment\.TopEnd \}\)/);
  const font = /\.fontSize\(Math\.max\(8, this\.codeFontSize - 3\)\)\.fontFamily\('monospace'\)/g;
  assert.equal([...gutter.matchAll(font)].length, 2);
  assert.match(gutter, /Text\(String\(this\.lastLine\)\)[\s\S]*?\.maxLines\(1\)\.opacity\(0\)\.accessibilityLevel\('no'\)/);
  assert.doesNotMatch(gutter, /\.width\(/);
  assert.match(source, /DiffLineNumber\(\{ line: line\.number, lastLine: this\.lines\.length/);
  for (const panel of [review, pullRequest]) {
    assert.match(panel, /if \(hunk\.lastOldLine\) \{\s*DiffLineNumber\(\{ line: row\.oldLine, lastLine: hunk\.lastOldLine \}\)/);
    assert.match(panel, /if \(hunk\.lastNewLine\) \{\s*DiffLineNumber\(\{ line: row\.newLine, lastLine: hunk\.lastNewLine \}\)/);
  }
});

test('source and both diffs opt into code appearance without changing chat Markdown or splitting content', async () => {
  const component = filename => readFile(new URL('../entry/src/main/ets/components/' + filename + '.ets', import.meta.url), 'utf8');
  const [line, source, review, pullRequest, markdown] = await Promise.all(
    ['CodeLine', 'FilesPanel', 'ReviewPanel', 'PullRequestsPanel', 'MarkdownView'].map(component));
  assert.match(line, /@StorageProp\('t3CodeFontSize'\)/);
  assert.match(line, /@StorageProp\('t3CodeWordBreak'\)/);
  assert.match(line, /Text\(this\.text \|\| ' '\)[\s\S]*?WordBreak\.BREAK_ALL/);
  assert.match(line, /this\.codeWordBreak[\s\S]*?else \{[\s\S]*?ScrollDirection\.Horizontal\)\.align\(Alignment\.TopStart\)/);
  assert.match(source, /CodeLine\(\{ text: line\.text/);
  for (const panel of [review, pullRequest]) {
    assert.match(panel, /CodeLine\(\{\s*text: row\.text,/);
    assert.match(panel, /this\.codeFontSize \+ 9\) \+ 'fp'/);
  }
  assert.doesNotMatch(markdown, /t3CodeFontSize|t3CodeWordBreak/);

  const contents = '    ' + 'a'.repeat(500);
  assert.deepEqual(files.fileLines(contents), [{ number: 1, text: contents }]);
  const [file] = r5.parseDiff('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+' + contents);
  assert.ok(r5.selectedDiff(file, file.hunks[0], 1, 1).diff.includes('+' + contents));
});

test('Markdown parses GFM blocks without leaking raw tags', () => {
  const blocks = md.markdownDocument([
    '# Title', '', 'Setext', '======', '', '| A | B |', '| :-- | --: |', '| 1 | 2 |', '',
    '- [x] done', '- [ ] todo', '  - nested', '', '> quoted **bold**', '',
    '<details open><summary>More</summary>', 'inside', '</details>', '',
    '```ts', 'const a = 1;', '```', '', '$$', 'x^2 + y_1', '$$', ''
  ].join('\n'));
  assert.equal(blocks[0].kind, 'heading');
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[1].kind, 'heading');
  assert.equal(blocks[1].level, 1);
  assert.equal(blocks[2].kind, 'table');
  assert.deepEqual(blocks[2].align, ['left', 'right']);
  assert.deepEqual(blocks[2].rows, [['1', '2']]);
  assert.equal(blocks[3].kind, 'list');
  assert.equal(blocks[3].items[0].checked, true);
  assert.equal(blocks[3].items[1].checked, false);
  assert.equal(blocks[3].items[2].depth, 1);
  assert.equal(blocks[4].kind, 'quote');
  assert.equal(blocks[5].kind, 'details');
  assert.equal(blocks[5].open, true);
  assert.equal(blocks[5].summary, 'More');
  assert.equal(blocks[6].kind, 'code');
  assert.equal(blocks[6].language, 'ts');
  assert.equal(blocks[7].kind, 'math');
  assert.equal(md.mathText(blocks[7].text), 'x² + y₁');
});

test('Markdown parses GFM single-hyphen table delimiters (:-:, :-, -:, -), single-column tables, and <br> line breaks', () => {
  const source = [
    '### 三、不支持原生 VoWiFi',
    '',
    '| 国家/地区 | 产品/运营商 | 原生 VoWiFi | 说明 |',
    '| --- | --- | :-: | --- |',
    '| 🇺🇸 美国 | **Saily (+1 号码)** | ❌ 非原生<br>（App 走网） | **不是系统原生 VoWiFi**，但它的短信/电话本身就是通过 **Saily App 走 Wi-Fi/流量通道**，只要联网就能在全球收发。 |',
    '| 🇪🇪 爱沙尼亚 | **eSIM.GG** | ❌ 不支持 | 多国漫游 eSIM 架构，无原生 VoWiFi。 |',
    '| 🇯🇵 日本 | **CALENDAR / Rakuten-au** | ❌ 不支持<br/>说明 | 这款直购版是**纯数据 + 仅收短信**预付费卡。 |',
    '',
    '### 一句话结论'
  ].join('\n');
  const blocks = md.markdownDocument(source);
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].kind, 'heading');
  assert.equal(blocks[1].kind, 'table');
  assert.deepEqual(blocks[1].header, ['国家/地区', '产品/运营商', '原生 VoWiFi', '说明']);
  assert.deepEqual(blocks[1].align, ['', '', 'center', '']);
  assert.equal(blocks[1].rows.length, 3);
  assert.equal(blocks[2].kind, 'heading');

  // <br> / <br/> become real newlines in inlineSpans, while inline code `<br>` stays literal.
  const brSpans = md.inlineSpans('❌ 非原生<br>（App 走网）');
  assert.deepEqual(brSpans, [{ kind: 'text', text: '❌ 非原生\n（App 走网）' }]);
  const selfClosingBr = md.inlineSpans('第一行<br />**第二行**');
  assert.deepEqual(selfClosingBr, [
    { kind: 'text', text: '第一行\n' },
    { kind: 'strong', text: '第二行' }
  ]);
  const codeBr = md.inlineSpans('使用 `<br>` 换行');
  assert.deepEqual(codeBr, [
    { kind: 'text', text: '使用 ' },
    { kind: 'code', text: '<br>' },
    { kind: 'text', text: ' 换行' }
  ]);

  // Single-hyphen left/right/plain delimiters & single-column piped table.
  const compact = md.markdownDocument('| A | B | C | D |\n| :- | -: | :-: | - |\n| 1 | 2 | 3 | 4 |');
  assert.equal(compact.length, 1);
  assert.equal(compact[0].kind, 'table');
  assert.deepEqual(compact[0].align, ['left', 'right', 'center', '']);

  const oneCol = md.markdownDocument('| Solo |\n| :-: |\n| ok |');
  assert.equal(oneCol.length, 1);
  assert.equal(oneCol[0].kind, 'table');
  assert.deepEqual(oneCol[0].align, ['center']);
  assert.deepEqual(oneCol[0].rows, [['ok']]);

  // Column count mismatch and non-table rules must not falsely match as tables.
  const mismatch = md.markdownDocument('| A | B |\n| --- |\n| 1 | 2 |');
  assert.notEqual(mismatch[0].kind, 'table');
  const setext = md.markdownDocument('Heading\n---');
  assert.equal(setext[0].kind, 'heading');

  // Dynamic column widths size prose columns wider than short tag columns.
  const widths = md.computeTableColumnWidths(blocks[1].header, blocks[1].rows);
  assert.equal(widths.length, 4);
  assert.ok(widths[3] > widths[0], `expected description column (${widths[3]}) > country column (${widths[0]})`);
  assert.ok(widths[0] >= 96 && widths[3] <= 300);
});

test('Markdown keeps streaming code and folds unclosed details', () => {
  const blocks = md.markdownDocument('```\npartial');
  assert.equal(blocks[0].kind, 'code');
  assert.equal(blocks[0].text, 'partial');
  assert.equal(blocks[0].language, '');
  const fold = md.markdownDocument('<details><summary>S</summary>\nstill streaming');
  assert.equal(fold[0].kind, 'details');
  assert.match(fold[0].body, /still streaming/);
});

test('code fences tokenize keywords, strings, comments and numbers', () => {
  const lines = md.codeTokens('const value = 42; // note\nreturn "ok";', 'ts');
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].map(token => token.kind),
    ['keyword', 'plain', 'number', 'plain', 'comment']);
  assert.equal(lines[0][0].text, 'const');
  assert.equal(lines[1][2].kind, 'string');
  assert.equal(md.codeTokens('plain', 'unknown')[0][0].kind, 'plain');
});

test('Markdown inline spans separate code, links, images and math', () => {
  const spans = md.inlineSpans('a `b` **c** [d](https://x.y "t") ![alt](z.png) $x^2$');
  assert.deepEqual(spans.map((span) => span.kind),
    ['text', 'code', 'text', 'strong', 'text', 'link', 'text', 'image', 'text', 'math']);
  assert.equal(spans.find((span) => span.kind === 'link').href, 'https://x.y');
  assert.equal(spans.find((span) => span.kind === 'image').href, 'z.png');
  assert.equal(md.imageSource('javascript:alert(1)'), '');
  assert.equal(md.imageSource('https://example.com/a.png'), 'https://example.com/a.png');
});

test('workspace paths reject traversal and absolute roots', () => {
  assert.equal(files.joinPath('/repo', '/src/a.ts'), '/repo/src/a.ts');
  assert.throws(() => md.workspacePath('../etc/passwd'));
  assert.throws(() => md.workspacePath('/etc/passwd'));
  assert.equal(files.mimeType('a/b/photo.PNG'), 'image/png');
  assert.equal(files.isImage('a.png'), true);
  assert.equal(files.isMarkdown('README.md'), true);
  assert.deepEqual(files.fileLines('a\r\nb\tc'), [{ number: 1, text: 'a' }, { number: 2, text: 'b    c' }]);
  assert.equal(files.fileLines('1\n2\n3', 2).length, 2);
});

test('unified Diff keeps file, rename and line numbers', () => {
  const patch = [
    'diff --git a/src/a.ts b/src/b.ts', 'similarity index 90%', 'rename from src/a.ts', 'rename to src/b.ts',
    '--- a/src/a.ts', '+++ b/src/b.ts', '@@ -3,3 +3,4 @@', ' keep', '-old', '+new', '+added', ' end', ''
  ].join('\n');
  const parsed = r5.parseDiff(patch);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].changeType, 'rename-pure');
  assert.equal(parsed[0].path, 'src/b.ts');
  assert.equal(parsed[0].additions, 2);
  assert.equal(parsed[0].deletions, 1);
  assert.equal(parsed[0].hunks[0].rows[0].newLine, 3);
  assert.equal(parsed[0].hunks[0].rows[1].oldLine, 4);
  assert.equal(parsed[0].hunks[0].rows[2].newLine, 4);
  assert.equal(r5.diffStats(parsed).additions, 2);
});

test('review selection produces upstream review_comment context', () => {
  const file = r5.parseDiff('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n keep')[0];
  const selection = r5.selectedDiff(file, file.hunks[0], 0, 1);
  assert.equal(selection.rangeLabel, '行 1–1');
  const context = r5.reviewCommentContext(selection, 'please check', 'ctx_1');
  assert.equal(context.kind, 'review-comment');
  assert.match(context.payload.text, /<review_comment/);
  assert.match(context.payload.text, /\+new/);
  assert.match(context.payload.text, /```diff/);
  const fileComment = r5.fileCommentContext('src/a.ts', 'whole file note', 'ctx_2');
  assert.equal(fileComment.payload.rangeLabel, '文件评论');
  assert.equal(fileComment.payload.diff, '');
  assert.match(fileComment.payload.text, /whole file note/);
  assert.throws(() => r5.fileCommentContext('src/a.ts', '   ', 'ctx_3'));
});

test('VCS status snapshots merge local and remote facts', () => {
  const local = { isRepo: true, hasPrimaryRemote: true, isDefaultRef: false, refName: 'main',
    hasWorkingTreeChanges: true, workingTree: { rootPath: '/repo', insertions: 3, deletions: 1,
      files: [{ path: 'a.ts', insertions: 3, deletions: 1 }] } };
  const snapshot = r5.applyVcsStatus(r5.emptyVcs(), { _tag: 'snapshot', local, remote: {
    hasUpstream: true, aheadCount: 2, behindCount: 0, pr: null } });
  assert.equal(snapshot.isRepo, true);
  assert.equal(snapshot.hasPrimaryRemote, true);
  assert.equal(snapshot.files[0].path, 'a.ts');
  assert.equal(snapshot.ahead, 2);
  const after = r5.applyVcsStatus(snapshot, { _tag: 'remoteUpdated',
    remote: { hasUpstream: true, aheadCount: 0, behindCount: 1, pr: { number: 7, state: 'open', title: 'T', url: 'u' } } });
  assert.equal(after.behind, 1);
  assert.equal(after.prNumber, 7);
  assert.equal(after.refName, 'main');
  const direct = r5.applyVcsStatus(r5.emptyVcs(), { isRepo: true, refName: 'dev', hasWorkingTreeChanges: false,
    workingTree: { files: [], insertions: 0, deletions: 0 }, hasUpstream: false, aheadCount: 0, behindCount: 0, pr: null });
  assert.equal(direct.isRepo, true);
  assert.equal(direct.refName, 'dev');
});

test('Git and PR commands validate before sending', () => {
  assert.throws(() => r5.gitActionInput('action_1', '/repo', 'commit', ''));
  assert.equal(r5.gitActionInput('action_1', '/repo', 'commit', 'msg').action, 'commit');
  assert.throws(() => r5.pullRequestListInput('bogus', ''));
  assert.deepEqual(r5.pullRequestListInput('open', 'fix', 'c1'), {
    state: 'open', involvement: 'all', limit: 30, query: 'fix', cursors: { default: 'c1' } });
  assert.deepEqual(r5.pullRequestListInput('all', '', '', 'p1', { 'gitlab:org/repo': 'tok-1' }), {
    state: 'all', involvement: 'all', limit: 30, cursors: { 'gitlab:org/repo': 'tok-1' }, projectId: 'p1' });
  assert.deepEqual(r5.parsePullRequestCursors({ 'gitlab:org/repo': ' tok-1 ', empty: '' }), { 'gitlab:org/repo': 'tok-1' });
  assert.equal(r5.firstPullRequestCursor({ 'gitlab:org/repo': 'tok-1' }), 'tok-1');
  assert.throws(() => r5.pullRequestRef('', 'repo', 1));
  assert.throws(() => r5.reviewSubmitInput({ projectId: 'p', repository: 'r', number: 1 }, 'nope', ''));
});

test('PR list and detail parse provider status and permissions', () => {
  const list = r5.pullRequestRows({
    providers: [{ kind: 'github', host: 'github.com', configured: false, detail: 'Sign in required', projectCount: 1 }],
    entries: [{ provider: 'github', projectId: 'p', projectTitle: 'P', repository: 'o/r', number: 3,
      title: 'Fix', url: 'https://example/3', author: { login: 'me' }, headBranch: 'a', baseBranch: 'main',
      state: 'open', isDraft: false, additions: 2, deletions: 1, viewerReviewRequested: false, labels: [{ name: 'bug' }],
      stack: { position: 2, size: 3 } }],
    errors: [{ projectId: 'q', projectTitle: 'Q', message: 'offline' }], truncated: false, cursors: {} });
  assert.equal(list.rows[0].author, 'me');
  assert.equal(list.rows[0].stackPosition, 2);
  assert.deepEqual(list.rows[0].labels, ['bug']);
  assert.equal(list.providers[0].configured, false);
  const detail = r5.pullRequestDetail({ number: 3, title: 'Fix', body: 'b', url: 'u', state: 'open', isDraft: false,
    repository: 'o/r', projectId: 'p', headBranch: 'a', baseBranch: 'main', additions: 2, deletions: 1,
    changedFiles: 1, mergeability: 'mergeable', checks: [{ name: 'ci', state: 'success' }],
    capabilities: { diff: true, comment: true, actions: ['merge'], mergeMethods: ['squash'],
      review: { inlineComment: true, reply: true, resolve: true, verdicts: ['comment', 'approve'] } },
    viewerPermissions: { actions: ['merge'], comment: true, resolve: true } });
  assert.deepEqual(detail.mergeMethods, ['squash']);
  assert.equal(r5.prActionDisabled('merge', detail), '');
  assert.match(r5.prActionDisabled('close', detail), /不允许/);
});

test('PR project filter choices exclude non-repo/scratch, disambiguate across environments, and sort pinned first', () => {
  const choices = r5.pullRequestProjectChoices([
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'scratch', label: 'No project',
      workspaceRoot: '/tmp', archivedAt: '', pinnedAt: '', isScratch: true, repository: undefined },
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'docs', label: '造价',
      workspaceRoot: '/docs', archivedAt: '', pinnedAt: '', isScratch: false, repository: undefined },
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'p-yx-1', label: 'yxbuddy',
      workspaceRoot: '/yx', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'gitlab.example/base/yxbuddy', displayName: 'base/yxbuddy' } },
    { localId: 'ca02', environmentId: 'env-ca02', environmentLabel: 'ca02', id: 'p-yx-2', label: 'yxbuddy',
      workspaceRoot: '/home/yx', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'gitlab.example/base/yxbuddy', displayName: 'base/yxbuddy' } },
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'p-harm', label: 't3code-harmony',
      workspaceRoot: '/harm', archivedAt: '', pinnedAt: '2026-11-21T00:00:00Z', isScratch: false,
      repository: { canonicalKey: 'github.com/dasungta/t3code-harmony', displayName: 'DASungta/t3code-harmony' } }
  ]);
  assert.deepEqual(choices.map(c => c.key), ['mac:p-harm', 'ca02:p-yx-2', 'mac:p-yx-1']);
  assert.equal(choices[0].title, 't3code-harmony');
  assert.equal(choices[1].title, 'yxbuddy · ca02');
  assert.equal(choices[2].title, 'yxbuddy · iMac');
  const onlyMac = r5.pullRequestProjectChoices([
    { localId: 'mac', environmentId: 'env-mac', environmentLabel: 'iMac', id: 'p-yx-1', label: 'yxbuddy',
      workspaceRoot: '/yx', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'gitlab.example/base/yxbuddy', displayName: 'base/yxbuddy' } },
    { localId: 'ca02', environmentId: 'env-ca02', environmentLabel: 'ca02', id: 'p-yx-2', label: 'yxbuddy',
      workspaceRoot: '/home/yx', archivedAt: '', pinnedAt: '', isScratch: false,
      repository: { canonicalKey: 'gitlab.example/base/yxbuddy', displayName: 'base/yxbuddy' } }
  ], 'mac');
  assert.deepEqual(onlyMac.map(c => [c.key, c.title]), [['mac:p-yx-1', 'yxbuddy']]);
});

test('PR row merge deduplicates same repo across environments preferring active environment and sorts newest first', () => {
  const make = (localId, number, updatedAt, repo = 'base/yxbuddy') => ({
    provider: 'gitlab', host: 'gitlab.example', projectId: 'p-' + localId, projectTitle: 'yxbuddy',
    repository: repo, number, title: 'PR #' + number, url: 'u', author: 'a', headBranch: 'h', baseBranch: 'main',
    state: 'open', draft: false, additions: 0, deletions: 0, updatedAt, reviewDecision: '', checksState: '',
    labels: [], stackPosition: 0, stackSize: 0, localId, environmentLabel: localId
  });
  const merged = r5.mergePullRequestRows(
    [],
    [make('ca02', 39, '2026-11-22T02:00:00Z'), make('mac', 39, '2026-11-22T02:00:00Z'), make('mac', 40, '2026-11-22T03:00:00Z', 'org/harmony')],
    true,
    'mac'
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].number, 40);
  assert.equal(merged[1].number, 39);
  assert.equal(merged[1].localId, 'mac');
});

test('PR review guide parses stops, attention, stale and running state', () => {
  const guide = r5.pullRequestGuide({
    guide: {
      headSha: 'aaa111', generatedAt: '2026-11-18T00:00:00Z',
      modelSelection: { provider: 'openai', model: 'm' },
      stops: [{
        title: 'Read the state machine', summary: 'Start at the reducer',
        attention: { kind: 'risk', note: 'Check retry ordering' },
        excerpts: [{ path: 'src/a.ts', side: 'new', start: 10, end: 14, caption: 'reducer' }],
        files: [{ path: 'src/a.ts', note: 'main change' }],
        notes: [{ path: 'src/a.ts', line: 12, title: 'Ordering', body: 'retry before settle' }],
        questions: ['Can retry duplicate work?']
      }]
    },
    run: { _tag: 'Running', headSha: 'bbb222', startedAt: '2026-11-18T00:01:00Z' },
    currentHeadSha: 'bbb222'
  });
  assert.equal(guide.running, true);
  assert.equal(guide.stale, true);
  assert.equal(guide.stops[0].attentionKind, 'risk');
  assert.equal(guide.stops[0].excerpts[0].start, 10);
  assert.deepEqual(guide.stops[0].questions, ['Can retry duplicate work?']);
  const failed = r5.pullRequestGuide({ guide: null, run: { _tag: 'Failed', detail: 'no model' }, currentHeadSha: null });
  assert.equal(failed.running, false);
  assert.equal(failed.runDetail, 'no model');
  assert.equal(failed.stops.length, 0);
});

test('PR detail carries activity for the discussion fallback', () => {
  const detail = r5.pullRequestDetail({
    number: 1, title: 'T', body: '', url: 'u', state: 'open', repository: 'o/r', projectId: 'p',
    headBranch: 'a', baseBranch: 'main', additions: 1, deletions: 0, changedFiles: 1,
    mergeability: 'mergeable', capabilities: { review: {} }, viewerPermissions: {},
    comments: [{ id: 'c1', author: { login: 'me' }, body: 'hi', createdAt: 'now' }],
    reviewThreads: [{ id: 't1', path: 'a.ts', resolved: false,
      comments: [{ id: 'tc1', author: { login: 'rev' }, body: 'nit' }] }],
    commits: [{ sha: 'abc', subject: 'fix' }]
  });
  assert.equal(detail.activity.comments[0].author, 'me');
  assert.equal(detail.activity.threads[0].path, 'a.ts');
  assert.equal(detail.activity.commits[0].subject, 'fix');
});

test('PR activity tolerates null bodies and authors', () => {
  const activity = r5.pullRequestActivity({
    comments: [{ id: 'c1', author: null, body: null, createdAt: null }],
    reviewThreads: [{ id: 't1', path: null, resolved: false, comments: [{ id: 'x', author: null, body: null }] }],
    commits: [{ sha: 'abc', message: null }]
  });
  assert.equal(activity.comments[0].body, '');
  assert.equal(activity.comments[0].author, '');
  assert.equal(activity.threads[0].path, '');
  assert.equal(activity.commits[0].subject, '');
});

test('PR checks parse status, url and overall state', () => {
  const checks = r5.pullRequestChecks({
    state: 'passing', checks: [
      { name: 'ci', status: 'passing', description: 'ok', url: 'https://example/ci' },
      { name: 'lint', status: 'failing', description: null, url: null }
    ]
  });
  assert.equal(checks.state, 'passing');
  assert.equal(checks.checks[0].status, 'passing');
  assert.equal(checks.checks[1].url, '');
  assert.equal(r5.pullRequestChecks(null), undefined);
});

test('Markdown math keeps fractions, indexed roots and common functions', () => {
  assert.equal(md.mathText('\\dfrac{a}{b}'), '(a)/(b)');
  assert.equal(md.mathText('\\sqrt[3]{x}'), '³√(x)');
  assert.equal(md.mathText('\\log_2 n'), 'log₂ n');
  assert.equal(md.mathText('45^\\circ'), '45°');
  assert.equal(md.mathText('x \\in \\mathbb{R}'), 'x ∈ ℝ');
});

test('Markdown keeps single-line display math and following content', () => {
  const blocks = md.markdownDocument('$$x^2 + 1$$\n\nafter');
  assert.equal(blocks[0].kind, 'math');
  assert.equal(blocks[0].text, 'x^2 + 1');
  assert.equal(blocks[1].kind, 'paragraph');
  assert.equal(blocks[1].text, 'after');
});

test('U3: classifyChangedFile and isTestChangedFile match upstream rules across source, tests, mocks, generated and docs', () => {
  const cases = [
    ['src/contest.py', 'code', false],
    ['test/fixtures/pr.json', 'mocks', true],
    ['pnpm-lock.yaml', 'generated', false],
    ['convex/_generated/api.d.ts', 'generated', false],
    ['src/agent.eval.ts', 'tests', true],
    ['evals/title-generation.ts', 'tests', true],
    ['src/Button.stories.tsx', 'tests', true],
    ['src\\Button.STORIES.TSX', 'tests', true],
    ['src/Button.stories.generated.ts', 'generated', false],
    ['__mocks__/Button.stories.tsx', 'mocks', true],
    ['src/stories.ts', 'code', false],
    ['src/stories/Button.tsx', 'code', false],
    ['.storybook/main.ts', 'code', false],
    ['README.md', 'docs', false],
    ['tests/README.md', 'tests', true],
    ['src/FooTest.java', 'tests', true],
    ['src/Latest.java', 'code', false],
    ['requirements.txt', 'code', false]
  ];
  for (const [path, kind, isTest] of cases) {
    assert.equal(r5.classifyChangedFile(path), kind, path);
    assert.equal(r5.isTestChangedFile(path), isTest, path);
  }
});

test('U3: orderDiffFilesForReview orders dependencies before dependents, pairs tests, groups directories, and keeps symlinks', () => {
  const make = (name, additionLines = [], deletionLines = []) => ({ name, additionLines, deletionLines });
  const order = (list) => r5.orderDiffFilesForReview(list, (entry) => entry.name).map((entry) => entry.name);

  // Dependencies before dependents across relative climbs, index, .mts/.cts, queries, require, and cycles
  assert.deepEqual(
    order([make('src/ui/a.ts', ['import { b } from "../lib/b";']), make('src/lib/b.ts')]),
    ['src/lib/b.ts', 'src/ui/a.ts']
  );
  assert.deepEqual(
    order([make('src/a.ts', ['import { b } from "./lib";']), make('src/lib/index.ts')]),
    ['src/lib/index.ts', 'src/a.ts']
  );
  assert.deepEqual(
    order([make('a.mts', ['import { z } from "./z.mjs";']), make('z.mts')]),
    ['z.mts', 'a.mts']
  );
  assert.deepEqual(
    order([make('src/a.js', ['import Worker from "./z.js?worker";']), make('src/z.js')]),
    ['src/z.js', 'src/a.js']
  );
  assert.deepEqual(
    order([make('src/a.ts', ['const b = require("./b");', 'import "./c";']), make('src/b.ts'), make('src/c.ts')]),
    ['src/b.ts', 'src/c.ts', 'src/a.ts']
  );
  assert.deepEqual(
    order([make('src/b.ts', ['import { a } from "./a";']), make('src/a.ts', ['import { b } from "./b";'])]),
    ['src/a.ts', 'src/b.ts']
  );

  // Ambiguous last segment ignored rather than guessed
  assert.deepEqual(
    order([make('src/a.ts', ['import { b } from "~/somewhere/b";']), make('one/b.ts'), make('two/b.ts')]),
    ['one/b.ts', 'src/a.ts', 'two/b.ts']
  );

  // Tiers + paired tests + directory contiguity
  assert.deepEqual(
    order([
      make('pnpm-lock.yaml'),
      make('src/a.test.ts'),
      make('src/__tests__/b.ts'),
      make('src/a.ts', ['import { b } from "./b";']),
      make('src/b.ts'),
      make('dist/a.js')
    ]),
    ['src/b.ts', 'src/a.ts', 'src/__tests__/b.ts', 'src/a.test.ts', 'dist/a.js', 'pnpm-lock.yaml']
  );
  assert.deepEqual(
    order([
      make('server/device/Host.ts'),
      make('web/settings.ts'),
      make('server/ws.ts'),
      make('server/device/Host.test.ts'),
      make('web/settings.test.ts')
    ]),
    ['server/device/Host.ts', 'server/device/Host.test.ts', 'server/ws.ts', 'web/settings.ts', 'web/settings.test.ts']
  );
  assert.deepEqual(
    order([
      make('src/c.browser.test.tsx'),
      make('src/b.test.ts'),
      make('src/a.logic.test.ts'),
      make('src/c.tsx'),
      make('src/b.ts'),
      make('src/a.logic.ts')
    ]),
    ['src/a.logic.ts', 'src/b.ts', 'src/c.tsx', 'src/a.logic.test.ts', 'src/b.test.ts', 'src/c.browser.test.tsx']
  );

  // Duplicate path (file replaced by symlink) keeps both entries
  const deleted = make('AGENTS.md', [], ['# Agents']);
  const added = make('AGENTS.md', ['CLAUDE.md']);
  assert.deepEqual(
    r5.orderDiffFilesForReview([make('CLAUDE.md'), deleted, added], (entry) => entry.name),
    [deleted, added, make('CLAUDE.md')]
  );
});

test('U3: orderParsedDiffFilesForReview, filterDiffTestFiles, and Review/PR panels share t3HideTestFiles', async () => {
  const patch = [
    'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
    '--- a/pnpm-lock.yaml', '+++ b/pnpm-lock.yaml', '@@ -1 +1 @@', '-a', '+b',
    'diff --git a/src/app.test.ts b/src/app.test.ts',
    '--- a/src/app.test.ts', '+++ b/src/app.test.ts', '@@ -1 +1 @@', '-old', '+new',
    'diff --git a/src/app.ts b/src/app.ts',
    '--- a/src/app.ts', '+++ b/src/app.ts', '@@ -1 +1 @@', '+import { core } from "./core";',
    'diff --git a/src/core.ts b/src/core.ts',
    '--- a/src/core.ts', '+++ b/src/core.ts', '@@ -1 +1 @@', '+export const core = 1;'
  ].join('\n');
  const ordered = r5.orderParsedDiffFilesForReview(r5.parseDiff(patch));
  assert.deepEqual(ordered.map((f) => f.path), ['src/core.ts', 'src/app.ts', 'src/app.test.ts', 'pnpm-lock.yaml']);

  const shownAll = r5.filterDiffTestFiles(ordered, false);
  assert.equal(shownAll.hiddenCount, 0);
  assert.equal(shownAll.files.length, 4);

  const hiddenTests = r5.filterDiffTestFiles(ordered, true);
  assert.equal(hiddenTests.hiddenCount, 1);
  assert.deepEqual(hiddenTests.files.map((f) => f.path), ['src/core.ts', 'src/app.ts', 'pnpm-lock.yaml']);

  const onlyTests = r5.filterDiffTestFiles([ordered[2]], true);
  assert.equal(onlyTests.files.length, 0);
  assert.equal(onlyTests.hiddenCount, 1);

  for (const name of ['ReviewPanel', 'PullRequestsPanel']) {
    const src = await readFile(new URL(`../entry/src/main/ets/components/${name}.ets`, import.meta.url), 'utf8');
    assert.match(src, /@StorageProp\('t3HideTestFiles'\)/, name);
    assert.match(src, /orderParsedDiffFilesForReview/, name);
    assert.match(src, /filterDiffTestFiles/, name);
    assert.match(src, /隐藏测试文件/, name);
    assert.match(src, /仅变更了测试文件/, name);
    assert.match(src, /显示测试文件/, name);
  }
});

test('6A-6 #41761: reviewSubmitInput validates optional expectedHeadSha and mutation pin helpers detect mismatch/stale head', () => {
  const ref = { projectId: 'p1', repository: 'org/repo', number: 42 };
  const withoutSha = r5.reviewSubmitInput(ref, 'approve', 'LGTM', []);
  assert.equal(withoutSha.verdict, 'approve');
  assert.equal('expectedHeadSha' in withoutSha, false);

  const emptySha = r5.reviewSubmitInput(ref, 'comment', 'note', [], '   ');
  assert.equal('expectedHeadSha' in emptySha, false);

  const withSha = r5.reviewSubmitInput(ref, 'approve', 'LGTM', [{ path: 'a.ts', body: 'ok' }], '  abc123def456  ');
  assert.equal(withSha.expectedHeadSha, 'abc123def456');
  assert.equal(withSha.comments.length, 1);

  assert.throws(() => r5.reviewSubmitInput(ref, 'approve', 'LGTM', [], 'abc 123'), /哈希/);
  assert.throws(() => r5.reviewSubmitInput(ref, 'approve', 'LGTM', [], 'abc\n123'), /哈希/);
  assert.throws(() => r5.reviewSubmitInput(ref, 'approve', 'LGTM', [], 'abc\x00123'), /哈希/);
  assert.throws(() => r5.reviewSubmitInput(ref, 'approve', 'LGTM', [], 'a'.repeat(257)), /哈希/);

  const heads = [{ number: 41, headSha: 'sha-41' }, { number: 42, headSha: 'sha-42' }];
  const pin = r5.pinPullRequestMutation(' env-1 ', ' pr:org/repo:42 ', ' sha-42 ', 42, heads);
  assert.deepEqual(pin, {
    environmentId: 'env-1',
    prKey: 'pr:org/repo:42',
    expectedHeadSha: 'sha-42',
    stackNumber: 42,
    expectedStackHeads: [{ number: 41, headSha: 'sha-41' }, { number: 42, headSha: 'sha-42' }]
  });
  // Mutating original heads array does not mutate pinned snapshot
  heads[1].headSha = 'mutated-sha';
  assert.equal(pin.expectedStackHeads[1].headSha, 'sha-42');

  assert.equal(r5.pullRequestPinMatches(pin, 'env-1', 'pr:org/repo:42'), true);
  assert.equal(r5.pullRequestPinMatches(pin, 'env-2', 'pr:org/repo:42'), false);
  assert.equal(r5.pullRequestPinMatches(pin, 'env-1', 'pr:org/repo:43'), false);
  assert.equal(r5.pullRequestPinMatches(r5.pinPullRequestMutation('env-1', '', 'sha-42'), 'env-1', ''), false);

  for (const staleMsg of [
    'The head is now deadbeef. Review the new commits first.',
    'Review the new commits first.',
    'expectedHeadSha mismatch: expected abc123, got def456',
    'expectedStackHeads mismatch for layer #41',
    'PR head has changed since review',
    'head commit is stale',
    'Pull request head is out of date',
    'New commit pushed to branch',
    'Commit updated on remote',
    'SHA mismatch on target PR',
    '远端最新提交已变更，请刷新',
    '目标提交已过期'
  ]) {
    assert.equal(r5.isStalePullRequestHeadError(staleMsg), true, staleMsg);
  }
  for (const otherMsg of ['', 'Network timeout', 'Permission denied', 'Merge conflict in src/app.ts']) {
    assert.equal(r5.isStalePullRequestHeadError(otherMsg), false, otherMsg);
  }
});

test('F2: pullRequestDetail parses stack capabilities, parsePullRequestStack extracts stackNumber, buildStackMergeHeads requires complete open SHAs, and pullRequestErrorDetail reads RpcFailure.errorMessage', async () => {
  const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
  const wire = await import(wireUrl);

  const detail = r5.pullRequestDetail({
    number: 42, title: 'Stacked PR', body: '', url: 'u', state: 'open', isDraft: false,
    repository: 'o/r', projectId: 'p', headBranch: 'feat/2', baseBranch: 'feat/1',
    additions: 5, deletions: 1, changedFiles: 1, mergeability: 'mergeable', headSha: 'sha42',
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true, mergeMethods: ['squash'], review: {} },
    viewerPermissions: { actions: ['merge'] }
  });
  assert.equal(detail.stacks, true);
  assert.equal(detail.stackActions, true);
  assert.equal(detail.stackAutoMerge, true);
  assert.deepEqual(detail.capabilities, { stacks: true, stackActions: true, stackAutoMerge: true });

  const defaultDetail = r5.pullRequestDetail({
    number: 43, title: 'Plain PR', body: '', url: 'u', state: 'open',
    repository: 'o/r', projectId: 'p', headBranch: 'feat', baseBranch: 'main',
    additions: 1, deletions: 0, changedFiles: 1, mergeability: 'mergeable',
    capabilities: { review: {} }, viewerPermissions: {}
  });
  assert.equal(defaultDetail.stacks, false);
  assert.equal(defaultDetail.stackActions, false);
  assert.equal(defaultDetail.stackAutoMerge, false);
  assert.deepEqual(defaultDetail.capabilities, { stacks: false, stackActions: false, stackAutoMerge: false });

  // parsePullRequestStack extracts positive safe integer stack number + layers
  const stackInfo = r5.parsePullRequestStack({
    stack: {
      number: 7,
      layers: [
        { number: 40, title: 'Merged base', state: 'merged', headSha: '', position: 1 },
        { number: 41, title: 'Open base', state: 'open', headSha: ' sha41 ', position: 2 },
        { number: 42, title: 'Open target', state: 'open', headSha: 'sha42', position: 3 },
        { number: 43, title: 'Above target', state: 'open', headSha: 'sha43', position: 4 }
      ]
    }
  });
  assert.equal(stackInfo.number, 7);
  assert.equal(stackInfo.layers.length, 4);
  assert.equal(r5.parsePullRequestStack({ stack: { number: 0, layers: [] } }).number, undefined);
  assert.equal(r5.parsePullRequestStack({ stack: { number: -3, layers: [] } }).number, undefined);
  assert.equal(r5.parsePullRequestStack({ stack: { number: 1.5, layers: [] } }).number, undefined);
  assert.deepEqual(r5.parsePullRequestStack({ stack: null }), { number: undefined, layers: [] });
  assert.equal(r5.parsePullRequestStack({ number: 19, layers: [] }).number, 19);

  // buildStackMergeHeads returns complete trimmed heads up through targetNumber
  assert.deepEqual(r5.buildStackMergeHeads(stackInfo.layers, 42), [
    { number: 41, headSha: 'sha41' },
    { number: 42, headSha: 'sha42' }
  ]);
  // Missing SHA on ANY open layer up through target returns undefined (never silently drops)
  assert.equal(r5.buildStackMergeHeads([
    { number: 41, title: 'Base', state: 'open', headSha: '   ', mergeable: 'mergeable', position: 1 },
    { number: 42, title: 'Target', state: 'open', headSha: 'sha42', mergeable: 'mergeable', position: 2 }
  ], 42), undefined);
  assert.equal(r5.buildStackMergeHeads([
    { number: 41, title: 'Base', state: 'open', headSha: 'sha41', mergeable: 'mergeable', position: 1 },
    { number: 42, title: 'Target', state: 'open', headSha: '', mergeable: 'mergeable', position: 2 }
  ], 42), undefined);
  // Closed unmerged predecessor in open -> closed -> open stack must return undefined (never skip closed layer)
  assert.equal(r5.buildStackMergeHeads([
    { number: 1, title: 'Open base', state: 'open', headSha: 'sha1', mergeable: 'mergeable', position: 1 },
    { number: 2, title: 'Closed middle', state: 'closed', headSha: 'sha2', mergeable: 'unknown', position: 2 },
    { number: 3, title: 'Open target', state: 'open', headSha: 'sha3', mergeable: 'mergeable', position: 3 }
  ], 3), undefined);
  // Non-member or fewer than 2 open layers returns undefined
  assert.equal(r5.buildStackMergeHeads(stackInfo.layers, 999), undefined);
  assert.equal(r5.buildStackMergeHeads(stackInfo.layers, 41), undefined);
  assert.equal(r5.buildStackMergeHeads(stackInfo.layers, 40), undefined);

  // pullRequestErrorDetail prefers RpcFailure.errorMessage over generic wrapper message
  const rpcErr = new wire.RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'PullRequestError',
    'stale_head',
    '  The head is now deadbeef. Review the new commits first.  '
  );
  assert.equal(r5.pullRequestErrorDetail(rpcErr), 'The head is now deadbeef. Review the new commits first.');
  assert.equal(r5.isStalePullRequestHeadError(r5.pullRequestErrorDetail(rpcErr)), true);

  assert.equal(
    r5.pullRequestErrorDetail({
      message: '服务端拒绝请求或任务失败，请在远端服务端核对详情',
      errorMessage: 'The head is now 9999aaaa. Review the new commits first.'
    }),
    'The head is now 9999aaaa. Review the new commits first.'
  );
  assert.equal(
    r5.pullRequestErrorDetail({ message: '  fallback message  ', errorMessage: '   ' }),
    'fallback message'
  );
  assert.equal(r5.pullRequestErrorDetail(new Error('plain error')), 'plain error');
  assert.equal(r5.pullRequestErrorDetail(undefined), '');
  assert.equal(r5.pullRequestErrorDetail({}), '');
});

test('Slice 3 #41809: pullRequestDetail parses autoMergeEnabled/autoMergeMethod, parsePullRequestStack parses base/isDraft/headBranch, and scope/gating helpers enforce precedence', () => {
  const withAuto = r5.pullRequestDetail({
    number: 7, title: 'Stacked', body: '', url: 'u', state: 'open', isDraft: false,
    repository: 'o/r', projectId: 'p', headBranch: 'feat/2', baseBranch: 'feat/1',
    additions: 1, deletions: 0, changedFiles: 1, mergeability: 'mergeable', headSha: 'sha7',
    autoMergeEnabled: true, autoMergeMethod: 'squash',
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true, mergeMethods: ['squash'], review: {} },
    viewerPermissions: { actions: ['enable-auto-merge', 'disable-auto-merge'] }
  });
  assert.equal(withAuto.autoMergeEnabled, true);
  assert.equal(withAuto.autoMergeMethod, 'squash');
  assert.equal(withAuto.stackAutoMerge, true);
  assert.equal(withAuto.capabilities.stackAutoMerge, true);

  const legacyAuto = r5.pullRequestDetail({
    number: 8, title: 'Legacy', body: '', url: 'u', state: 'open',
    repository: 'o/r', projectId: 'p', headBranch: 'a', baseBranch: 'main',
    additions: 1, deletions: 0, changedFiles: 1, mergeability: 'mergeable',
    autoMerge: { enabledAt: '2026-11-20T00:00:00Z' },
    capabilities: { review: {} }, viewerPermissions: {}
  });
  assert.equal(legacyAuto.autoMergeEnabled, true);
  assert.equal(legacyAuto.autoMergeMethod, '');

  const stack = r5.parsePullRequestStack({
    stack: {
      number: 3,
      base: 'main',
      layers: [
        { number: 5, title: 'L1', state: 'merged', headSha: '', isDraft: false, headBranch: 'b1', position: 1 },
        { number: 6, title: 'L2', state: 'open', headSha: ' sha6 ', isDraft: false, headBranch: 'b2', position: 2 },
        { number: 7, title: 'L3', state: 'open', headSha: 'sha7', isDraft: false, headBranch: 'b3', position: 3 }
      ]
    }
  });
  assert.equal(stack.number, 3);
  assert.equal(stack.base, 'main');
  assert.equal(stack.layers[1].isDraft, false);
  assert.equal(stack.layers[1].headBranch, 'b2');
  assert.deepEqual(r5.parsePullRequestStack({ stack: null }), { number: undefined, layers: [] });
  assert.equal('base' in r5.parsePullRequestStack({ stack: { number: 3, layers: [] } }), false);

  // evaluatePullRequestStackScope precedence
  const ok = r5.evaluatePullRequestStackScope(stack.layers, 7);
  assert.equal(ok.position, 2);
  assert.equal(ok.reason, '');
  assert.deepEqual(ok.heads, [{ number: 6, headSha: 'sha6' }, { number: 7, headSha: 'sha7' }]);

  assert.equal(r5.evaluatePullRequestStackScope(stack.layers, 999).reason, '此 PR 已不在该 Stack 中，请刷新后再操作。');
  assert.equal(r5.evaluatePullRequestStackScope(stack.layers, 5).reason, '当前没有可合并的开放 Stack 层级。');
  assert.equal(r5.evaluatePullRequestStackScope([
    { number: 6, title: 'Closed', state: 'closed', headSha: '', mergeable: 'unknown', position: 1, isDraft: true },
    { number: 7, title: 'Target', state: 'open', headSha: 'sha7', mergeable: 'mergeable', position: 2, isDraft: false }
  ], 7).reason, '请先重新打开下层已关闭的 PR 再操作。');
  assert.equal(r5.evaluatePullRequestStackScope([
    { number: 6, title: 'Draft', state: 'open', headSha: '', mergeable: 'mergeable', position: 1, isDraft: true },
    { number: 7, title: 'Target', state: 'open', headSha: 'sha7', mergeable: 'mergeable', position: 2, isDraft: false }
  ], 7).reason, '请先将待合并的所有草稿 PR 标记为就绪。');
  assert.equal(r5.evaluatePullRequestStackScope([
    { number: 6, title: 'Missing SHA', state: 'open', headSha: '   ', mergeable: 'mergeable', position: 1, isDraft: false },
    { number: 7, title: 'Target', state: 'open', headSha: 'sha7', mergeable: 'mergeable', position: 2, isDraft: false }
  ], 7).reason, '请刷新 Stack 以获取所有层级的最新提交 SHA。');

  // singlePullRequestMergeAllowed truth table
  assert.equal(r5.singlePullRequestMergeAllowed(false, false, false), true);
  assert.equal(r5.singlePullRequestMergeAllowed(false, true, false), true);
  assert.equal(r5.singlePullRequestMergeAllowed(true, false, true), true);
  assert.equal(r5.singlePullRequestMergeAllowed(true, false, false), false);
  assert.equal(r5.singlePullRequestMergeAllowed(true, true, true), false);

  // canEnableStackAutoMerge
  const eligible = { ...withAuto, autoMergeEnabled: false };
  assert.equal(r5.canEnableStackAutoMerge(eligible, 3, stack.layers, true), true);
  assert.equal(r5.canEnableStackAutoMerge(withAuto, 3, stack.layers, true), false);
  assert.equal(r5.canEnableStackAutoMerge(eligible, 3, stack.layers, false), false);
  assert.equal(r5.canEnableStackAutoMerge({ ...eligible, stackAutoMerge: false, capabilities: { stacks: true, stackActions: true, stackAutoMerge: false } }, 3, stack.layers, true), false);
  assert.equal(r5.canEnableStackAutoMerge(eligible, undefined, stack.layers, true), false);
});

test('Slice 6 #43942 & #43719: commit draft retention helpers, ref pagination helpers, and GitPanel commit preservation + >100 branch pagination', async () => {
  assert.equal(r5.gitCommitSucceeded({ commit: { status: 'created' } }), true);
  assert.equal(r5.gitCommitSucceeded({ commit: { status: 'skipped_no_changes' } }), false);
  assert.equal(r5.gitCommitSucceeded(undefined), false);
  assert.equal(r5.shouldClearCommitMessage('commit', { commit: { status: 'created' } }), true);
  assert.equal(r5.shouldClearCommitMessage('commit_push', { commit: { status: 'created' } }), true);
  assert.equal(r5.shouldClearCommitMessage('create_pr', { commit: { status: 'created' } }), false);
  assert.equal(r5.shouldClearCommitMessage('commit', { commit: { status: 'skipped_no_changes' } }), false);
  assert.equal(r5.shouldClearCommitMessage('push', { commit: { status: 'skipped_not_requested' } }), false);
  assert.equal(r5.gitCommitDraftKey('env-1', '/repo'), 'env-1\u0000/repo');
  assert.equal(r5.gitCommitDraftKey('env-1', '   '), '');

  // listRefs backward compat + pagination options
  assert.deepEqual(r5.listRefs('/repo'), { cwd: '/repo', refKind: 'all', limit: 100 });
  assert.deepEqual(r5.listRefs('/repo', 'feat', 'local', 100, 100), { cwd: '/repo', refKind: 'local', limit: 100, query: 'feat', cursor: 100 });

  const page1 = r5.refsPage({
    isRepo: true,
    nextCursor: 100,
    totalCount: 105,
    refs: [
      ...Array.from({ length: 100 }, (_, i) => ({ name: 'local-' + (i + 1), isRemote: false, current: i === 0, isDefault: i === 0, worktreePath: null })),
      { name: 'origin/main', isRemote: true, current: false, isDefault: false, worktreePath: null }
    ]
  }, true);
  assert.equal(page1.refs.length, 100);
  assert.equal(page1.nextCursor, 100);
  assert.equal(page1.totalCount, 105);
  assert.equal(page1.isRepo, true);

  const page2 = r5.refsPage({
    isRepo: true,
    nextCursor: null,
    totalCount: 105,
    refs: [
      { name: 'local-100', isRemote: false, current: false, isDefault: false, worktreePath: '/wt/100' },
      ...Array.from({ length: 5 }, (_, i) => ({ name: 'local-' + (101 + i), isRemote: false, current: false, isDefault: false, worktreePath: null }))
    ]
  }, true);
  const merged = r5.mergeRefPages(page1.refs, page2.refs);
  assert.equal(merged.length, 105);
  assert.equal(merged[99].worktreePath, '/wt/100');
  assert.equal(merged[104].name, 'local-105');

  // Harness test against GitPanel.ets methods
  const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
  const gitSource = await readFile(new URL('../entry/src/main/ets/components/GitPanel.ets', import.meta.url), 'utf8');
  const retainedHelper = gitSource.slice(gitSource.indexOf('const MAX_RETAINED_COMMIT_MESSAGES'), gitSource.indexOf('@Component'));
  const gitMethods = gitSource
    .slice(gitSource.indexOf('  aboutToAppear(): void {'), gitSource.indexOf('  private async pickOtherRepository('))
    .replace(/\bprivate\s+/g, '');
  const { GitPanelHarness } = await import(data(compile(`
    import { record, text } from ${JSON.stringify(wireUrl)};
    import { emptyVcs, gitCommitDraftKey, mergeRefPages, pullRequestStateLabel, shouldClearCommitMessage } from ${JSON.stringify(r5Url)};
    import { otherTaskFolderRepositories, pinThreadRepository, threadChangedRepositories, threadGitRepositories, threadRepositorySections, unpinThreadRepository } from ${JSON.stringify(threadRepositoriesUrl)};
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

  const refCalls = [];
  let gitActionResult = () => { throw new Error('pre-commit hook failed'); };
  const connection = {
    ready: true,
    currentEnvironmentId: () => 'env-a',
    canReadFiles: () => false,
    watchVcsStatus: () => () => {},
    stopRpcStream: () => {},
    refreshVcs: async () => ({ ...r5.emptyVcs(), isRepo: true, refName: 'main', hasWorkingTreeChanges: true }),
    gitAction: async () => gitActionResult(),
    workspaceRefsPage: async (cwd, query, cursor, refKind) => {
      refCalls.push({ cwd, query, cursor, refKind });
      if (cursor === undefined) {
        return {
          refs: Array.from({ length: 100 }, (_, i) => ({ name: 'b-' + (i + 1), isRemote: false, current: i === 0, isDefault: i === 0, worktreePath: '' })),
          nextCursor: 100,
          totalCount: 105,
          isRepo: true
        };
      }
      return {
        refs: Array.from({ length: 5 }, (_, i) => ({ name: 'b-' + (101 + i), isRemote: false, current: false, isDefault: false, worktreePath: '' })),
        nextCursor: null,
        totalCount: 105,
        isRepo: true
      };
    }
  };

  const panel = new GitPanelHarness();
  panel.connection = connection;
  panel.aboutToAppear();
  await new Promise(setImmediate);

  // Branch picker fetches local refs page 1 and loads more past 100
  assert.equal(panel.refs.length, 100);
  assert.equal(panel.branchNextCursor, 100);
  assert.equal(panel.branchTotalCount, 105);
  assert.deepEqual(refCalls[0], { cwd: '/repo', query: '', cursor: undefined, refKind: 'local' });

  await panel.loadMoreRefs();
  assert.equal(panel.refs.length, 105);
  assert.equal(panel.refs[104].name, 'b-105');
  assert.equal(panel.branchNextCursor, null);
  assert.deepEqual(refCalls[1], { cwd: '/repo', query: '', cursor: 100, refKind: 'local' });

  // Commit failure preserves typed commit message across remount
  panel.updateCommitMessage('fix: keep me after failure');
  await panel.execute('commit');
  assert.equal(panel.commitMessage, 'fix: keep me after failure');
  assert.match(panel.error, /pre-commit hook failed/);

  const remounted = new GitPanelHarness();
  remounted.connection = connection;
  remounted.aboutToAppear();
  assert.equal(remounted.commitMessage, 'fix: keep me after failure');

  // Non-created commit status also preserves commitMessage
  gitActionResult = () => ({ commit: { status: 'skipped_no_changes' } });
  await remounted.execute('commit');
  assert.equal(remounted.commitMessage, 'fix: keep me after failure');

  // Successful created commit clears commitMessage and retained entry
  gitActionResult = () => ({ commit: { status: 'created' } });
  await remounted.execute('commit');
  assert.equal(remounted.commitMessage, '');

  const afterClear = new GitPanelHarness();
  afterClear.connection = connection;
  afterClear.aboutToAppear();
  assert.equal(afterClear.commitMessage, '');

  // Stale branchReqSeq response is ignored when a newer branch search resolves first
  let resolveSlow;
  let seqCall = 0;
  connection.workspaceRefsPage = async (cwd, query, cursor, refKind) => {
    seqCall += 1;
    if (seqCall === 1) {
      return new Promise((resolve) => { resolveSlow = resolve; });
    }
    return {
      refs: [{ name: 'feat-fast', isRemote: false, current: false, isDefault: false, worktreePath: '' }],
      nextCursor: null,
      totalCount: 1,
      isRepo: true
    };
  };
  panel.branchQuery = 'slow';
  const slowLoad = panel.loadRefs();
  panel.branchQuery = 'fast';
  await panel.loadRefs();
  assert.deepEqual(panel.refs.map(r => r.name), ['feat-fast']);
  resolveSlow({
    refs: [{ name: 'feat-stale', isRemote: false, current: false, isDefault: false, worktreePath: '' }],
    nextCursor: 100,
    totalCount: 200,
    isRepo: true
  });
  await slowLoad;
  assert.deepEqual(panel.refs.map(r => r.name), ['feat-fast']);
  assert.equal(panel.branchNextCursor, null);

  // Bounded retained commit message map caps at 50 entries
  for (let i = 0; i < 60; i += 1) {
    panel.cwd = '/repo-' + i;
    panel.updateCommitMessage('msg-' + i);
  }
  panel.cwd = '/repo-0';
  panel.hydrateCommitMessage('/repo-0');
  assert.equal(panel.commitMessage, '');
  panel.cwd = '/repo-59';
  panel.hydrateCommitMessage('/repo-59');
  assert.equal(panel.commitMessage, 'msg-59');

  panel.aboutToDisappear();
  remounted.aboutToDisappear();
  afterClear.aboutToDisappear();

  assert.match(gitSource, /加载更多/);
  assert.match(gitSource, /workspaceRefsPage/);
  assert.match(gitSource, /mergeRefPages/);
  assert.match(gitSource, /shouldClearCommitMessage/);
});

test('Slice 6 #43867 & #43378: parseDiff preserves --/++ hunk lines without corrupting file.path and preserves leading/trailing whitespace in diff headers and review contexts', () => {
  // 1. Deleted -- and added ++ lines inside hunk body are kept as diff rows, NOT treated as file headers
  const sqlPatch = [
    'diff --git a/query.sql b/query.sql',
    '--- a/query.sql',
    '+++ b/query.sql',
    '@@ -1,4 +1,4 @@',
    ' select 1;',
    '--- note',
    '--- /dev/null avoids disk writes',
    '----',
    '+-- new note',
    '+++ counter',
    '++++'
  ].join('\n');
  const [sqlFile] = r5.parseDiff(sqlPatch);
  assert.equal(sqlFile.path, 'query.sql');
  assert.equal(sqlFile.previousPath, 'query.sql');
  assert.deepEqual(
    sqlFile.hunks[0].rows.map(r => [r.kind, r.text]),
    [
      ['context', 'select 1;'],
      ['del', '-- note'],
      ['del', '-- /dev/null avoids disk writes'],
      ['del', '---'],
      ['add', '-- new note'],
      ['add', '++ counter'],
      ['add', '+++']
    ]
  );
  const sel = r5.selectedDiff(sqlFile, sqlFile.hunks[0], 1, 5);
  assert.equal(sel.filePath, 'query.sql');
  assert.ok(sel.diff.includes('--- note'));
  assert.ok(sel.diff.includes('+++ counter'));
  const ctx = r5.reviewCommentContext(sel, 'keep comments', 'ctx_sql');
  assert.equal(ctx.payload.filePath, 'query.sql');
  assert.ok(ctx.payload.diff.includes('--- note'));
  assert.ok(ctx.payload.diff.includes('+++ counter'));

  // 2. Multi-file plain unified diff (no diff --git) still splits files on --- / +++ outside hunk body
  const multiUnified = [
    '--- a/first.ts',
    '+++ b/first.ts',
    '@@ -1,1 +1,1 @@',
    '--- old comment',
    '+++ new counter',
    '--- a/second.ts',
    '+++ b/second.ts',
    '@@ -1,1 +1,1 @@',
    '-x',
    '+y'
  ].join('\n');
  const multiFiles = r5.parseDiff(multiUnified);
  assert.equal(multiFiles.length, 2);
  assert.equal(multiFiles[0].path, 'first.ts');
  assert.deepEqual(multiFiles[0].hunks[0].rows.map(r => [r.kind, r.text]), [['del', '-- old comment'], ['add', '++ new counter']]);
  assert.equal(multiFiles[1].path, 'second.ts');
  assert.deepEqual(multiFiles[1].hunks[0].rows.map(r => [r.kind, r.text]), [['del', 'x'], ['add', 'y']]);

  // 3. headerPath and parseDiff preserve leading/trailing whitespace and unquote git paths
  assert.equal(r5.headerPath('a/foo.txt '), 'foo.txt ');
  assert.equal(r5.headerPath('b/ leading.txt'), ' leading.txt');
  assert.equal(r5.headerPath('a/foo.txt \t2026-01-01 00:00:00 +0000'), 'foo.txt ');
  assert.equal(r5.headerPath('"a/foo.txt "'), 'foo.txt ');
  assert.equal(r5.headerPath('"b/caf\\303\\251.ts"'), 'café.ts');

  const wsPatch = [
    'diff --git a/foo.txt  b/foo.txt ',
    '--- a/foo.txt ',
    '+++ b/foo.txt ',
    '@@ -1,1 +1,1 @@',
    '-old',
    '+new'
  ].join('\n');
  const [wsFile] = r5.parseDiff(wsPatch);
  assert.equal(wsFile.path, 'foo.txt ');
  assert.equal(wsFile.previousPath, 'foo.txt ');

  const wsSel = r5.selectedDiff(wsFile, wsFile.hunks[0], 0, 1);
  assert.equal(wsSel.filePath, 'foo.txt ');
  const wsReview = r5.reviewCommentContext(wsSel, 'note', 'ctx_ws1');
  assert.equal(wsReview.payload.filePath, 'foo.txt ');
  assert.equal(r5.fileSelectionContext(' leading.txt', 0, 0, 'x', 'ctx_ws2').payload.filePath, ' leading.txt');
  assert.equal(r5.fileCommentContext('trailing.txt ', 'note', 'ctx_ws3').payload.filePath, 'trailing.txt ');
  assert.equal(r5.fileCommentContext(' ', 'note', 'ctx_ws4').payload.filePath, ' ');
  assert.throws(() => r5.fileCommentContext('', 'note', 'ctx_empty'));
  assert.throws(() => r5.fileSelectionContext('', 0, 0, 'x', 'ctx_empty2'));
});

test('Finding #2: confirmed stack cache, membership helpers, optional stack metadata parsing, and resolveDisableAutoMergeTarget prevent narrowed cancellation', () => {
  // 1. pullRequestRows / tagPullRequestRows parse optional stack.number & stack.base without breaking rows lacking them
  const rowsRes = r5.pullRequestRows({
    entries: [
      {
        provider: 'github', projectId: 'p', projectTitle: 'P', repository: 'o/r', number: 10,
        title: 'Stacked', url: 'u', author: { login: 'me' }, headBranch: 'b2', baseBranch: 'b1',
        state: 'open', isDraft: false, labels: [],
        stack: { number: 42, position: 2, size: 3, base: ' main ' }
      },
      {
        provider: 'github', projectId: 'p', projectTitle: 'P', repository: 'o/r', number: 11,
        title: 'Legacy stacked', url: 'u', author: { login: 'me' }, headBranch: 'b3', baseBranch: 'b2',
        state: 'open', isDraft: false, labels: [],
        stack: { position: 3, size: 3 }
      }
    ],
    errors: [],
    providers: [],
    truncated: false
  });
  assert.equal(rowsRes.rows[0].stackNumber, 42);
  assert.equal(rowsRes.rows[0].stackBase, 'main');
  assert.equal('stackNumber' in rowsRes.rows[1], false);
  const tagged = r5.tagPullRequestRows(rowsRes.rows, 'mac', 'iMac');
  assert.equal(tagged[0].stackNumber, 42);
  assert.equal(tagged[0].stackBase, 'main');
  assert.equal('stackNumber' in tagged[1], false);

  // 2. pullRequestDetail parses optional stack & autoMergePlan metadata
  const withPlan = r5.pullRequestDetail({
    number: 10, title: 'Stacked', body: '', url: 'u', state: 'open',
    repository: 'o/r', projectId: 'p', headBranch: 'b2', baseBranch: 'b1',
    additions: 1, deletions: 0, changedFiles: 1, mergeability: 'mergeable',
    stack: { number: 42, position: 2, size: 3, base: 'main' },
    autoMergeEnabled: true,
    autoMergePlan: { scope: 'stack', stackNumber: 42 },
    capabilities: { stacks: true, stackActions: true, stackAutoMerge: true, review: {} },
    viewerPermissions: { actions: ['disable-auto-merge'] }
  });
  assert.equal(withPlan.stackNumber, 42);
  assert.equal(withPlan.stackSize, 3);
  assert.equal(withPlan.stackPosition, 2);
  assert.equal(withPlan.stackBase, 'main');
  assert.deepEqual(withPlan.autoMergePlan, { scope: 'stack', stackNumber: 42 });

  // 3. Confirmed Stack cache keys by (envId, prKey), isolates across envs/PRs, clones layers, clears on non-stack, and bounds size
  const cache = new Map();
  const stack42 = {
    number: 42,
    base: 'main',
    layers: [
      { number: 9, title: 'Base', state: 'open', headSha: 'sha-9', mergeable: 'mergeable', position: 1 },
      { number: 10, title: 'Top', state: 'open', headSha: 'sha-10', mergeable: 'mergeable', position: 2 }
    ]
  };
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:10', stack42, 2);
  const read1 = r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10');
  assert.equal(read1.number, 42);
  assert.equal(read1.base, 'main');
  read1.layers[0].headSha = 'mutated';
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10').layers[0].headSha, 'sha-9');
  // Cross-PR and cross-env isolation
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:11'), undefined);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-2', 'p:o/r:10'), undefined);
  // Eviction when maxEntries exceeded
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:11', { number: 43, layers: [] }, 2);
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:12', { number: 44, layers: [] }, 2);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10'), undefined);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:11').number, 43);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:12').number, 44);
  // Confirmed non-stack deletes stale entry
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:11', { number: undefined, layers: [] }, 2);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:11'), undefined);

  // 4. pullRequestKnownStackNumber & pullRequestKnownInStack
  assert.equal(r5.pullRequestKnownStackNumber({ row: tagged[1], detail: withPlan }), 42);
  assert.equal(r5.pullRequestKnownInStack({ row: tagged[1] }), true);
  assert.equal(r5.pullRequestKnownInStack({ detail: { stacks: true, stackActions: true, stackAutoMerge: true } }), false);
  assert.equal(r5.pullRequestKnownInStack({ detail: { autoMergePlan: { scope: 'stack' } } }), true);

  // 5. resolveDisableAutoMergeTarget truth table
  // Case A: retained confirmed stackNumber after failed refresh -> allowed for whole Stack #42
  assert.deepEqual(r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: 42,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  }), { allowed: true, stackNumber: 42, isStackCancel: true, reason: '' });

  // Case B: membership known but stackNumber unavailable after failed lookup -> BLOCKED
  const blockedFailed = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  });
  assert.equal(blockedFailed.allowed, false);
  assert.equal(blockedFailed.stackNumber, undefined);
  assert.equal(blockedFailed.isStackCancel, false);
  assert.match(blockedFailed.reason, /Stack 信息查询失败.*Stack 编号/);

  // Case B (pending): membership known but lookup not settled yet -> BLOCKED
  const blockedPending = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: false
  });
  assert.equal(blockedPending.allowed, false);
  assert.match(blockedPending.reason, /正在查询所属 Stack 信息/);

  // Case C: freshly confirmed non-stack overrides stale membership hint -> allowed single-PR
  assert.deepEqual(r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    knownInStack: true,
    stackFresh: true,
    stackCheckFailed: false
  }), { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' });

  // Case D: not known in stack -> allowed single-PR
  assert.deepEqual(r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    knownInStack: false,
    stackFresh: false,
    stackCheckFailed: true
  }), { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' });

  // Host without stackAutoMerge always resolves to single-PR cancel
  assert.deepEqual(r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: false,
    stackNumber: 42,
    knownInStack: true,
    stackFresh: true,
    stackCheckFailed: false
  }), { allowed: true, stackNumber: undefined, isStackCancel: false, reason: '' });
});

test('Finding #2 Round 2: conflicting stack numbers block cancel, incomplete stack replies never clear cache or allow single-PR cancel', () => {
  // 1. Conflicting stack numbers when !stackFresh ALWAYS reject with conflict reason
  const conflictCachedVsPlan = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    cachedStackNumber: 42,
    planStackNumber: 88,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  });
  assert.equal(conflictCachedVsPlan.allowed, false);
  assert.equal(conflictCachedVsPlan.stackNumber, undefined);
  assert.equal(conflictCachedVsPlan.isStackCancel, false);
  assert.equal(conflictCachedVsPlan.reason, 'Stack 编号与最新 PR 详情不一致，请先刷新确认 Stack 后再取消自动合并。');

  const conflictDetailVsPlan = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    detailStackNumber: 42,
    planStackNumber: 88,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  });
  assert.equal(conflictDetailVsPlan.allowed, false);
  assert.equal(conflictDetailVsPlan.stackNumber, undefined);
  assert.match(conflictDetailVsPlan.reason, /不一致/);

  const conflictCachedVsRow = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    cachedStackNumber: 42,
    rowStackNumber: 88,
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  });
  assert.equal(conflictCachedVsRow.allowed, false);
  assert.equal(conflictCachedVsRow.stackNumber, undefined);
  assert.match(conflictCachedVsRow.reason, /不一致/);

  const conflictDetailNestedStack = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    confirmedStack: { number: 42, layers: [] },
    detail: { stack: { stackNumber: 88 } },
    knownInStack: true,
    stackFresh: false,
    stackCheckFailed: true
  });
  assert.equal(conflictDetailNestedStack.allowed, false);
  assert.equal(conflictDetailNestedStack.stackNumber, undefined);
  assert.match(conflictDetailNestedStack.reason, /不一致/);

  // collectPullRequestStackNumbers / pullRequestHasConflictingStackNumbers / pullRequestKnownStackNumber
  const conflictMembership = {
    confirmedStack: { number: 42, layers: [] },
    detail: { autoMergePlan: { scope: 'stack', stackNumber: 88 } }
  };
  assert.deepEqual(r5.collectPullRequestStackNumbers(conflictMembership), [42, 88]);
  assert.equal(r5.pullRequestHasConflictingStackNumbers(conflictMembership), true);
  assert.equal(r5.pullRequestKnownStackNumber(conflictMembership), undefined);
  assert.equal(r5.pullRequestKnownInStack(conflictMembership), true);

  // Fresh pullRequestStack result overrides older conflicting hints
  assert.deepEqual(r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    freshStackNumber: 88,
    cachedStackNumber: 42,
    rowStackNumber: 42,
    knownInStack: true,
    stackFresh: true,
    stackCheckFailed: false
  }), { allowed: true, stackNumber: 88, isStackCancel: true, reason: '' });

  // 2. Incomplete Stack replies (layers without stackNumber, stackSize > 1 without number, non-null stack object without valid number)
  const layersNoNum = r5.parsePullRequestStack({
    layers: [
      { number: 9, title: 'Base', state: 'open', headSha: 'sha-9', position: 1 },
      { number: 10, title: 'Top', state: 'open', headSha: 'sha-10', position: 2 }
    ],
    stackNumber: undefined
  });
  assert.equal(layersNoNum.number, undefined);
  assert.equal(layersNoNum.layers.length, 2);
  assert.equal(r5.isIncompletePullRequestStack(layersNoNum), true);

  const nestedLayersNoNum = r5.parsePullRequestStack({
    stack: {
      layers: [{ number: 9, title: 'Base', state: 'open', headSha: 'sha-9', position: 1 }]
    }
  });
  assert.equal(r5.isIncompletePullRequestStack(nestedLayersNoNum), true);

  const sizeOnlyNoNum = r5.parsePullRequestStack({ stack: { size: 2, layers: [] } });
  assert.equal(r5.isIncompletePullRequestStack(sizeOnlyNoNum), true);

  const explicitNonStack = r5.parsePullRequestStack({ stack: null });
  assert.deepEqual(explicitNonStack, { number: undefined, layers: [] });
  assert.equal(r5.isIncompletePullRequestStack(explicitNonStack), false);

  // Cache MUST NOT clear confirmed Stack #42 on incomplete reply, ONLY on explicit non-Stack
  const cache = new Map();
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:10', { number: 42, layers: [] });
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:10', layersNoNum);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10').number, 42);
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:10', sizeOnlyNoNum);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10').number, 42);
  r5.updateConfirmedPullRequestStackCache(cache, 'env-1', 'p:o/r:10', explicitNonStack);
  assert.equal(r5.readConfirmedPullRequestStack(cache, 'env-1', 'p:o/r:10'), undefined);

  // resolveDisableAutoMergeTarget blocks single-PR cancel for incomplete stack reply even if stackFresh were true
  const blockedIncomplete = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    stackLayers: layersNoNum.layers,
    knownInStack: true,
    stackFresh: true,
    stackCheckFailed: false
  });
  assert.equal(blockedIncomplete.allowed, false);
  assert.equal(blockedIncomplete.stackNumber, undefined);
  assert.match(blockedIncomplete.reason, /缺少编号/);

  const blockedIncompleteFlag = r5.resolveDisableAutoMergeTarget({
    supportsStackActions: true,
    supportsStackAutoMerge: true,
    stackNumber: undefined,
    knownInStack: false,
    stackFresh: false,
    stackCheckFailed: true,
    incompleteStackReply: true
  });
  assert.equal(blockedIncompleteFlag.allowed, false);
  assert.match(blockedIncompleteFlag.reason, /缺少编号/);
});
