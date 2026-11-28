import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data, filePreviewUrl, r5Url, threadRepositoriesUrl } from './load-core.mjs';

const source = await readFile(new URL('../entry/src/main/ets/components/ReviewPanel.ets', import.meta.url), 'utf8');

async function loadReviewPanel() {
  const fieldsAndCore = source
    .slice(source.indexOf('  connection:'), source.indexOf('  private rowBackground('))
    .replace(/@(?:State|Prop|StorageProp)\s*(?:\([^)]*\))?\s*/g, '')
    .replace(/@Watch\([^)]*\)\s*/g, '');
  const navHelpers = source.slice(source.indexOf('  private currentHunk('), source.indexOf('  build() {'));
  const code = `
    import {
      isRelativePathInsideFolder,
      relativeFolderPath,
      repositoryFilePath,
      threadChangedRepositories,
      threadGitRepositories
    } from ${JSON.stringify(threadRepositoriesUrl)};
    import {
      computeHunkWordDiffs,
      filterDiffTestFiles,
      orderParsedDiffFilesForReview,
      parseDiff,
      reviewCommentContext,
      selectedDiff
    } from ${JSON.stringify(r5Url)};
    import { detectCodeLanguage } from ${JSON.stringify(filePreviewUrl)};
    const setPullRequestHideTestFiles = async () => {};
    export class ReviewPanelHarness {
      codeFontSize = 13;
      hideTestFiles = false;
      ${fieldsAndCore}
      ${navHelpers}
    }
  `;
  return (await import(data(compile(code)))).ReviewPanelHarness;
}

const sampleDiff = (path, oldLine = 'const a = 1;', newLine = 'const a = 2;') =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,1 @@\n-${oldLine}\n+${newLine}\n`;

async function mountedPanel(options = {}) {
  const ReviewPanelHarness = await loadReviewPanel();
  const panel = new ReviewPanelHarness();
  const statuses = [];
  let backCalls = 0;
  const composeCalls = [];
  panel.cwd = options.cwd || '/repo';
  panel.threadId = options.threadId || 'thr-1';
  panel.projectId = options.projectId || 'proj-1';
  panel.onStatus = (msg) => { statuses.push(msg); };
  panel.onBack = () => { backCalls += 1; };
  panel.onCompose = options.onCompose || ((ctx, label) => {
    composeCalls.push({ ctx, label });
    return true;
  });
  panel.connection = {
    ready: true,
    canReadFiles: () => false,
    reviewDiffPreview: async () => ({
      incomplete: false,
      sources: options.sources || [
        { id: 'working', title: 'Working Tree', diff: sampleDiff('src/a.ts') + sampleDiff('src/b.ts') },
        { id: 'staged', title: 'Staged', diff: sampleDiff('src/c.ts', 'old', 'new') }
      ]
    })
  };
  await panel.load();
  panel.selectedPath = options.selectedPath || 'src/a.ts';
  const hunk = panel.hunks()[0];
  panel.selectedHunk = hunk.header;
  panel.start = 0;
  panel.end = 1;
  return { panel, hunk, statuses, getBackCalls: () => backCalls, composeCalls };
}

test('6A-7 #43781: failed or rejected onCompose preserves inline comment draft, editor open state, and stable pendingCommentId across retry', async () => {
  const receivedIds = [];
  let mode = 'return-false';
  const { panel, hunk, statuses, getBackCalls } = await mountedPanel({
    onCompose: async (context) => {
      receivedIds.push(context.contextId);
      if (mode === 'return-false') return false;
      if (mode === 'throw') throw new Error('上下文队列已满');
      return true;
    }
  });

  panel.openCommentEditor();
  assert.equal(panel.commenting, true);
  assert.ok(panel.pendingCommentId);
  const initialId = panel.pendingCommentId;
  panel.comment = '请确认这里的空值处理';

  // 1. onCompose returns false -> draft & editor preserved, onBack NOT called
  await panel.submitComment(hunk);
  assert.equal(panel.commenting, true);
  assert.equal(panel.comment, '请确认这里的空值处理');
  assert.equal(panel.pendingCommentId, initialId);
  assert.equal(panel.savingComment, false);
  assert.match(panel.commentError, /保存失败.*已保留/);
  assert.equal(getBackCalls(), 0);

  // 2. onCompose throws -> draft & editor still preserved with same pendingCommentId
  mode = 'throw';
  await panel.submitComment(hunk);
  assert.equal(panel.commenting, true);
  assert.equal(panel.comment, '请确认这里的空值处理');
  assert.equal(panel.pendingCommentId, initialId);
  assert.equal(panel.savingComment, false);
  assert.equal(panel.commentError, '上下文队列已满');
  assert.equal(getBackCalls(), 0);

  // 3. Retry succeeds -> reuses exact same contextId, clears draft, closes editor, navigates back
  mode = 'succeed';
  await panel.submitComment(hunk);
  assert.deepEqual(receivedIds, [initialId, initialId, initialId]);
  assert.equal(panel.commenting, false);
  assert.equal(panel.comment, '');
  assert.equal(panel.commentError, '');
  assert.equal(panel.pendingCommentId, '');
  assert.equal(panel.start, -1);
  assert.equal(panel.end, -1);
  assert.equal(panel.savingComment, false);
  assert.equal(getBackCalls(), 1);
  assert.equal(statuses[statuses.length - 1], '评论已加入输入上下文');
});

test('6A-7 #43781: synchronous throw in onCompose also preserves comment draft and guards double-submit', async () => {
  let resolveSlow;
  let calls = 0;
  const { panel, hunk, getBackCalls } = await mountedPanel({
    onCompose: () => {
      calls += 1;
      if (calls === 1) throw new Error('同步写入异常');
      return new Promise((resolve) => { resolveSlow = resolve; });
    }
  });

  panel.openCommentEditor();
  panel.comment = '需要补测试';
  await panel.submitComment(hunk);
  assert.equal(panel.commenting, true);
  assert.equal(panel.comment, '需要补测试');
  assert.equal(panel.commentError, '同步写入异常');
  assert.equal(getBackCalls(), 0);

  // Double submit while savingComment is true is ignored
  const first = panel.submitComment(hunk);
  const second = panel.submitComment(hunk);
  assert.equal(panel.savingComment, true);
  assert.equal(calls, 2);
  resolveSlow(true);
  await Promise.all([first, second]);
  assert.equal(panel.savingComment, false);
  assert.equal(panel.commenting, false);
  assert.equal(getBackCalls(), 1);
});

test('6A-7 #43781: switching review source, target props, mode, or file clears comment draft without cross-target leak', async () => {
  const { panel } = await mountedPanel();

  // Switch review source
  panel.openCommentEditor();
  panel.comment = 'Draft on source 0';
  panel.commentError = 'old error';
  panel.selectSource(1);
  assert.equal(panel.commenting, false);
  assert.equal(panel.comment, '');
  assert.equal(panel.commentError, '');
  assert.equal(panel.pendingCommentId, '');
  assert.equal(panel.start, -1);

  // Switch thread/workspace target props
  panel.selectedPath = 'src/c.ts';
  panel.start = 0;
  panel.end = 0;
  panel.openCommentEditor();
  panel.comment = 'Draft on thread 1';
  panel.threadId = 'thr-2';
  panel.targetPropsChanged();
  assert.equal(panel.commenting, false);
  assert.equal(panel.comment, '');
  assert.equal(panel.pendingCommentId, '');

  // Switch review mode / baseRef via load()
  panel.selectSource(0);
  panel.selectedPath = 'src/a.ts';
  panel.start = 0;
  panel.end = 0;
  panel.openCommentEditor();
  panel.comment = 'Draft on working tree';
  panel.mode = 'branch-range';
  panel.baseRef = 'main';
  await panel.load();
  assert.equal(panel.commenting, false);
  assert.equal(panel.comment, '');
  assert.equal(panel.pendingCommentId, '');

  // Stepping to another file clears comment draft
  panel.selectedPath = 'src/a.ts';
  panel.start = 0;
  panel.end = 0;
  panel.openCommentEditor();
  panel.comment = 'Draft on file a';
  panel.stepFile(1);
  assert.equal(panel.selectedPath, 'src/b.ts');
  assert.equal(panel.commenting, false);
  assert.equal(panel.comment, '');
  assert.equal(panel.pendingCommentId, '');
});

test('6A-7 #43781: ReviewPanel source renders commentError inline, locks TextArea while saving, and wires openCommentEditor', () => {
  assert.match(source, /onCompose:\s*\(context:\s*Object,\s*label:\s*string\)\s*=>\s*boolean\s*\|\s*Promise<boolean>/);
  assert.match(source, /TextArea\(\{ placeholder: '说明这段改动的问题或意图', text: this\.comment \}\)\s*\.enabled\(!this\.savingComment\)/);
  assert.match(source, /if \(this\.commentError\)\s*\{\s*Text\(this\.commentError\)/);
  assert.match(source, /onTap:\s*\(\)\s*=>\s*\{\s*this\.openCommentEditor\(\);\s*\}/);
});

test('ReviewPanel late save success or failure after switching target/editor or unmount does not close newer editor or call onBack', async () => {
  let resolveFirst;
  let resolveSecond;
  let callIndex = 0;
  const { panel, hunk, getBackCalls } = await mountedPanel({
    onCompose: () => {
      callIndex += 1;
      if (callIndex === 1) {
        return new Promise((resolve) => { resolveFirst = resolve; });
      }
      return new Promise((resolve) => { resolveSecond = resolve; });
    }
  });

  // Start saving on source 0
  panel.openCommentEditor();
  panel.comment = 'Old draft on source 0';
  const firstSave = panel.submitComment(hunk);
  assert.equal(panel.savingComment, true);

  // Switch review source while first save is still in flight and open a newer editor
  panel.selectSource(1);
  panel.selectedPath = 'src/c.ts';
  const hunk2 = panel.hunks()[0];
  panel.selectedHunk = hunk2.header;
  panel.start = 0;
  panel.end = 0;
  panel.openCommentEditor();
  const newerId = panel.pendingCommentId;
  panel.comment = 'Newer draft on source 1';
  assert.equal(panel.savingComment, false);

  // Late success of the old save MUST NOT touch the newer editor or call onBack
  resolveFirst(true);
  await firstSave;
  assert.equal(panel.commenting, true);
  assert.equal(panel.comment, 'Newer draft on source 1');
  assert.equal(panel.pendingCommentId, newerId);
  assert.equal(panel.commentError, '');
  assert.equal(getBackCalls(), 0);

  // Start saving on newer editor, then unmount before it resolves -> must not call onBack
  const secondSave = panel.submitComment(hunk2);
  assert.equal(panel.savingComment, true);
  panel.aboutToDisappear();
  resolveSecond(true);
  await secondSave;
  assert.equal(getBackCalls(), 0);
});

test('FilesPanel awaits onCompose, preserves fileComment and stable id on failure, locks TextArea, and guards late saves', async () => {
  const filesSource = await readFile(new URL('../entry/src/main/ets/components/FilesPanel.ets', import.meta.url), 'utf8');
  assert.match(filesSource, /onCompose:\s*\(context:\s*Object,\s*label:\s*string\)\s*=>\s*boolean\s*\|\s*Promise<boolean>/);
  assert.match(filesSource, /TextArea\(\{ placeholder: '针对整个文件的评论', text: this\.fileComment \}\)\s*\.enabled\(!this\.savingContext\)/);
  assert.match(filesSource, /if \(this\.fileCommentError\)\s*\{\s*Text\(this\.fileCommentError\)/);

  const methodSlice = filesSource.slice(
    filesSource.indexOf('  private addSelectionContext('),
    filesSource.indexOf('  private selectedMediaKind(')
  );
  const { FilesComposeHarness } = await import(data(compile(`
    import { fileCommentContext, fileSelectionContext } from ${JSON.stringify(r5Url)};
    export class FilesComposeHarness {
      alive = true;
      cwd = '/repo';
      selectedPath = 'src/app.ts';
      file = { relativePath: 'src/app.ts', contents: 'line1\\nline2', truncated: false, byteLength: 11, exists: true };
      sourceLines = ['line1', 'line2'];
      selectionStart = 0;
      selectionEnd = 1;
      fileCommentOpen = false;
      fileComment = '';
      fileCommentError = '';
      savingContext = false;
      pendingFileCommentId = '';
      contextSaveGeneration = 0;
      statuses = [];
      onCompose = () => true;
      reportStatus(value) { this.statuses.push(value); }
      selectedText() {
        const from = Math.min(this.selectionStart, this.selectionEnd);
        const to = Math.max(this.selectionStart, this.selectionEnd);
        return this.sourceLines.slice(from, to + 1).join('\\n');
      }
      ${methodSlice}
    }
  `)));

  const panel = new FilesComposeHarness();
  const seenIds = [];
  let mode = 'false';
  panel.onCompose = async (ctx) => {
    seenIds.push(ctx.contextId);
    if (mode === 'false') return false;
    if (mode === 'throw') throw new Error('写入失败');
    return true;
  };

  panel.openFileCommentEditor();
  const initialId = panel.pendingFileCommentId;
  assert.ok(initialId);
  panel.fileComment = '请检查边界条件';

  // Failure (return false) preserves draft, open state, and id
  await panel.submitFileComment();
  assert.equal(panel.fileCommentOpen, true);
  assert.equal(panel.fileComment, '请检查边界条件');
  assert.equal(panel.pendingFileCommentId, initialId);
  assert.equal(panel.savingContext, false);
  assert.match(panel.fileCommentError, /保存失败.*已保留/);

  // Failure (throw) preserves draft, open state, and id
  mode = 'throw';
  await panel.submitFileComment();
  assert.equal(panel.fileCommentOpen, true);
  assert.equal(panel.fileComment, '请检查边界条件');
  assert.equal(panel.pendingFileCommentId, initialId);
  assert.equal(panel.fileCommentError, '写入失败');

  // Retry succeeds with exact same contextId and closes editor
  mode = 'ok';
  await panel.submitFileComment();
  assert.deepEqual(seenIds, [initialId, initialId, initialId]);
  assert.equal(panel.fileCommentOpen, false);
  assert.equal(panel.fileComment, '');
  assert.equal(panel.fileCommentError, '');
  assert.equal(panel.pendingFileCommentId, '');

  // Late file-comment success after switching file does NOT close newer file's editor
  let releaseSlow;
  panel.onCompose = () => new Promise((resolve) => { releaseSlow = resolve; });
  panel.openFileCommentEditor();
  panel.fileComment = 'Old file comment';
  const slow = panel.submitFileComment();
  assert.equal(panel.savingContext, true);
  panel.selectedPath = 'src/other.ts';
  panel.closeFileCommentEditor();
  panel.openFileCommentEditor();
  panel.fileComment = 'New file comment';
  releaseSlow(true);
  await slow;
  assert.equal(panel.fileCommentOpen, true);
  assert.equal(panel.fileComment, 'New file comment');

  // addSelectionContext awaits onCompose and preserves selection on failure
  panel.selectionStart = 0;
  panel.selectionEnd = 1;
  panel.onCompose = async () => false;
  await panel.addSelectionContext();
  assert.equal(panel.selectionStart, 0);
  assert.equal(panel.selectionEnd, 1);

  // Extending/changing selection while save is pending must NOT clear the newer selection on success
  let releaseSel;
  panel.selectionStart = 0;
  panel.selectionEnd = 0;
  panel.onCompose = () => new Promise((resolve) => { releaseSel = resolve; });
  const pendingSel = panel.addSelectionContext();
  panel.selectionStart = 0;
  panel.selectionEnd = 1;
  releaseSel(true);
  await pendingSel;
  assert.equal(panel.selectionStart, 0);
  assert.equal(panel.selectionEnd, 1);

  // Unchanged selection clears on success
  panel.onCompose = async () => true;
  await panel.addSelectionContext();
  assert.equal(panel.selectionStart, -1);
  assert.equal(panel.selectionEnd, -1);

  // Source guards selectLine and pickRow while saving
  assert.ok(filesSource.includes('private selectLine(index: number): void {\n    if (this.savingContext) return;'));
  const reviewSource = await readFile(new URL('../entry/src/main/ets/components/ReviewPanel.ets', import.meta.url), 'utf8');
  assert.ok(reviewSource.includes('private pickRow(hunk: DiffHunk, index: number): void {\n    if (this.savingComment) return;'));
  assert.ok(reviewSource.includes('this.start === submittedStart && this.end === submittedEnd &&'));
  assert.ok(reviewSource.includes('this.selectedHunk === submittedHunk'));
});

test('Slice 6 #43867 & #43378: ReviewPanel preserves deleted -- and added ++ diff lines and whitespace file paths in review comments', async () => {
  const specialDiff = [
    'diff --git a/src/query.sql  b/src/query.sql ',
    '--- a/src/query.sql ',
    '+++ b/src/query.sql ',
    '@@ -1,3 +1,3 @@',
    ' select 1;',
    '--- old comment',
    '----',
    '+-- new comment',
    '+++ counter'
  ].join('\n');
  const { panel, composeCalls } = await mountedPanel({
    selectedPath: 'src/query.sql ',
    sources: [{ id: 'working', title: 'Working Tree', diff: specialDiff }]
  });
  assert.deepEqual(panel.files.map(f => f.path), ['src/query.sql ']);
  panel.selectedPath = 'src/query.sql ';
  const hunk = panel.hunks()[0];
  assert.deepEqual(
    hunk.rows.map(r => [r.kind, r.text]),
    [
      ['context', 'select 1;'],
      ['del', '-- old comment'],
      ['del', '---'],
      ['add', '-- new comment'],
      ['add', '++ counter']
    ]
  );
  panel.selectedHunk = hunk.header;
  panel.start = 1;
  panel.end = 4;
  panel.openCommentEditor();
  panel.comment = '检查注释和自增行';
  await panel.submitComment(hunk);
  assert.equal(composeCalls.length, 1);
  assert.equal(composeCalls[0].ctx.payload.filePath, 'src/query.sql ');
  assert.ok(composeCalls[0].ctx.payload.diff.includes('--- old comment'));
  assert.ok(composeCalls[0].ctx.payload.diff.includes('+++ counter'));
});
