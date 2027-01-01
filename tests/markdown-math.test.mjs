import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { markdownUrl } from './load-core.mjs';

const md = await import(markdownUrl);

function collectFormulas(markdown, literalMath = false) {
  const out = [];
  const visitSpans = (spans) => {
    for (const span of spans) {
      if (span.kind === 'math') {
        out.push([span.display ? 'display' : 'inline', span.text]);
      }
    }
  };
  for (const block of md.markdownDocument(markdown, literalMath)) {
    if (block.kind === 'math') {
      out.push(['display', block.text]);
    } else if (block.kind === 'paragraph' || block.kind === 'heading' || block.kind === 'quote') {
      visitSpans(block.spans);
    } else if (block.kind === 'list') {
      for (const item of block.items) visitSpans(item.spans);
    } else if (block.kind === 'table') {
      for (const cell of block.header) visitSpans(md.inlineSpans(cell, undefined, 0, literalMath));
      for (const row of block.rows) {
        for (const cell of row) visitSpans(md.inlineSpans(cell, undefined, 0, literalMath));
      }
    }
  }
  return out;
}

test('parses all four LaTeX delimiters and closed math code fences', () => {
  assert.deepEqual(
    collectFormulas('Inline $x^2$ and \\(y_1\\), display $$a+b$$ and \\[c\\].'),
    [
      ['inline', 'x^2'],
      ['inline', 'y_1'],
      ['display', 'a+b'],
      ['display', 'c']
    ]
  );

  assert.deepEqual(collectFormulas('$$\n\\frac{a}{b}\n$$'), [['display', '\\frac{a}{b}']]);
  assert.deepEqual(
    collectFormulas('Where\n\\[\n\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n\\]\nholds.'),
    [['display', '\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}']]
  );
  const blocks = md.markdownDocument('Where\n\\[\n\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n\\]\nholds.');
  assert.deepEqual(blocks.map((b) => b.kind), ['paragraph', 'math', 'paragraph']);
  assert.equal(blocks[0].text, 'Where');
  assert.equal(blocks[2].text, 'holds.');

  assert.deepEqual(collectFormulas('\\[\nx\n  \\]'), [['display', 'x']]);
  assert.deepEqual(collectFormulas('```math\nE = mc^2\n```'), [['display', 'E = mc^2']]);
  assert.deepEqual(collectFormulas('~~~math\n\\sum_{i=1}^n i\n~~~'), [['display', '\\sum_{i=1}^n i']]);
});

test('keeps block syntax and lone operators inside display math blocks', () => {
  assert.deepEqual(collectFormulas('\\[ x_a\n=\ny_b \\]\n\n\\[ x\n-\nb \\]'), [
    ['display', 'x_a\n=\ny_b'],
    ['display', 'x\n-\nb']
  ]);
  assert.deepEqual(collectFormulas('Where \\[ x\n-\ny \\] holds.'), [['display', 'x\n-\ny']]);
  assert.deepEqual(collectFormulas('\\[\nx\n- y\n# z\n\\]\nafter'), [['display', 'x\n- y\n# z']]);
  assert.deepEqual(collectFormulas('> $$\n> x\n> $$'), [['display', 'x']]);
  assert.deepEqual(collectFormulas('$$x^2\n+y^2$$'), [['display', 'x^2\n+y^2']]);
  assert.deepEqual(collectFormulas('- So:\n  $$\n  x\n  =\n  y\n  $$'), [['display', 'x\n=\ny']]);
});

test('keeps prices, shell variables, and skill tokens as prose', () => {
  const proseCases = [
    '价格 $5 到 $10 之间。',
    'It costs $5 and $10.',
    'Budget $5-$10 per seat, or $20,000-$30,000 a year.',
    'Plans are $5/$10 monthly.',
    'Pay $5,$10 now.',
    'Run $browser then $deploy on it.',
    'Set $HOME before running.',
    'Set $HOME,$PATH before running.',
    'Set $HOME, $PATH before running.',
    'Set $HOME,$_PATH before running.',
    'Set $home,$path before running.',
    'Set $HOME,${PATH} before running.',
    'Set $HOME,$? before running.',
    'Set $HOME,$@ before running.',
    'Set $HOME,$(pwd) before running.',
    'Pay $1,000,$2,000 now.'
  ];
  for (const prose of proseCases) {
    assert.deepEqual(collectFormulas(prose), [], `Expected no math in: ${prose}`);
  }
});

test('leaves code, escapes, links, file labels, and numeric citations alone', () => {
  const noMathCases = [
    'Use `$x$` in code.',
    'It costs $5 and $10, and `$HOME` stays code.',
    'Export $PATH, then `$HOME`.',
    '\\(a `\\)` b',
    'Set $TOKEN, then open [users](https://graph.microsoft.com/v1.0/users?$select=id).',
    'Set $TOKEN, then open <https://graph.microsoft.com/v1.0/users?$select=id>.',
    '```\n$x$ \\(y\\)\n```',
    'Escaped \\$x\\$ stays.',
    'Escaped \\\\(x\\\\) stays.',
    'See [docs](https://example.com/\\(a\\)) here.',
    'As shown in \\[1\\] and \\[2, 3\\].',
    'Edit [routes/$id.tsx](/repo/routes/$id.tsx) and [a/$b.ts](/repo/a/$b.ts).',
    'Pay $10 to edit [\\_app.$id.tsx](/repo/_app.$id.tsx) and [page.tsx](/repo/routes/$id/page.tsx).',
    'Edit [$verify-pr](/skills/verify-pr/SKILL.md:6) and [$fixup-external](/skills/fixup-external/SKILL.md:6).',
    'The meaning of $$\n=\nIn Bash, $$ expands to the PID.'
  ];
  for (const sample of noMathCases) {
    assert.deepEqual(collectFormulas(sample), [], `Expected no math in: ${sample}`);
  }

  assert.deepEqual(
    collectFormulas('Pay $5 for [$x^2$](/r/$id.ts) and $[0,1)$.'),
    [['inline', 'x^2'], ['inline', '[0,1)']]
  );
  assert.deepEqual(
    collectFormulas('Pay $5 for [$[0,1)$](https://example.com)'),
    [['inline', '[0,1)']]
  );
  assert.deepEqual(collectFormulas('$[a,b](x)$'), [['inline', '[a,b](x)']]);
  assert.deepEqual(
    collectFormulas('Cost $a\\$b$ and \\(\\left(x\\right)\\).'),
    [['inline', 'a\\$b'], ['inline', '\\left(x\\right)']]
  );
});

test('keeps unclosed formulas and fences literal while streaming', () => {
  assert.deepEqual(collectFormulas('Energy \\(E = mc'), []);
  assert.deepEqual(collectFormulas('$$\nx^2'), []);
  assert.deepEqual(collectFormulas('$$E=mc^2'), []);
  assert.deepEqual(collectFormulas('\\[\n  '), []);
  assert.deepEqual(collectFormulas('\\[\n1]'), []);
  assert.deepEqual(collectFormulas('\\[\nx^2\n- y'), []);

  const unclosedFence = md.markdownDocument('```math\nE = mc^2');
  assert.equal(unclosedFence[0].kind, 'code');
  assert.equal(unclosedFence[0].language, 'math');

  const samples = [
    'Energy \\(E = mc^2\\) and $$\\sum_i x_i$$ done.',
    'Where\n\\[\n  x + y\n  \\]\ndone.',
    '```math\n\\frac{1}{2}\n```\nafter'
  ];
  for (const sample of samples) {
    for (let end = 0; end <= sample.length; end += 1) {
      assert.doesNotThrow(() => md.markdownDocument(sample.slice(0, end)));
    }
  }
});

test('keeps pipes inside table math in a single cell and parses heading math', () => {
  const tableDoc = '| Name | Value |\n| --- | --- |\n| x | \\(\\frac{1}{|x|}\\) |';
  const blocks = md.markdownDocument(tableDoc);
  assert.equal(blocks[0].kind, 'table');
  assert.equal(blocks[0].rows.length, 1);
  assert.equal(blocks[0].rows[0].length, 2);
  assert.deepEqual(collectFormulas(tableDoc), [['inline', '\\frac{1}{|x|}']]);

  const headingDoc = '## 7. 公式 \\(\\theta_t\\) 与 $x_i^2$';
  const headingBlocks = md.markdownDocument(headingDoc);
  assert.equal(headingBlocks[0].kind, 'heading');
  assert.deepEqual(collectFormulas(headingDoc), [['inline', '\\theta_t'], ['inline', 'x_i^2']]);
});

test('literalMath keeps all formulas literal and mathText does not corrupt \\left', () => {
  const sample = 'Inline $x^2$ and \\(y_1\\)\n\n$$\n\\frac{a}{b}\n$$\n\n```math\nz^2\n```';
  assert.deepEqual(collectFormulas(sample, true), []);
  assert.ok(!md.mathText('\\left(x\\right)').includes('≤ft'));
});

test('native RaTeX artifacts, KaTeX fonts, and ArkTS renderer wiring are present', async () => {
  const libStat = await stat(new URL('../entry/libs/arm64-v8a/libratex_ohos.so', import.meta.url));
  assert.ok(libStat.size > 100_000, 'libratex_ohos.so must be built');

  const fontFiles = [
    'KaTeX_AMS-Regular.ttf',
    'KaTeX_Caligraphic-Regular.ttf',
    'KaTeX_Fraktur-Bold.ttf',
    'KaTeX_Fraktur-Regular.ttf',
    'KaTeX_Main-Bold.ttf',
    'KaTeX_Main-BoldItalic.ttf',
    'KaTeX_Main-Italic.ttf',
    'KaTeX_Main-Regular.ttf',
    'KaTeX_Math-BoldItalic.ttf',
    'KaTeX_Math-Italic.ttf',
    'KaTeX_SansSerif-Bold.ttf',
    'KaTeX_SansSerif-Italic.ttf',
    'KaTeX_SansSerif-Regular.ttf',
    'KaTeX_Script-Regular.ttf',
    'KaTeX_Size1-Regular.ttf',
    'KaTeX_Size2-Regular.ttf',
    'KaTeX_Size3-Regular.ttf',
    'KaTeX_Size4-Regular.ttf',
    'KaTeX_Typewriter-Regular.ttf'
  ];
  for (const fontFile of fontFiles) {
    const info = await stat(new URL('../entry/src/main/resources/rawfile/fonts/' + fontFile, import.meta.url));
    assert.ok(info.size > 4000, `${fontFile} must be bundled`);
  }

  const mdView = await readFile(new URL('../entry/src/main/ets/components/MarkdownView.ets', import.meta.url), 'utf8');
  assert.match(mdView, /renderMathFormula/);
  assert.match(mdView, /ImageSpan\(span\.rendered\.pixelMap\)/);
  assert.match(mdView, /baselineOffset\(LengthMetrics\.vp\(-span\.rendered\.depthVp\)\)/);
  assert.match(mdView, /literalMath/);

  const ability = await readFile(new URL('../entry/src/main/ets/entryability/EntryAbility.ets', import.meta.url), 'utf8');
  assert.match(ability, /setMathResourceManager/);
});

test('long code block collapse threshold, table formula column widths, and MarkdownView scroll wiring', async () => {
  assert.equal(md.shouldCollapseCodeBlock(1), false);
  assert.equal(md.shouldCollapseCodeBlock(md.CODE_BLOCK_COLLAPSE_LINES), false);
  assert.equal(md.shouldCollapseCodeBlock(md.CODE_BLOCK_COLLAPSE_LINES + 1), true);

  // Table formula columns expand past old 440vp cap up to 680vp (beyond 656vp formula scrolls inside cell).
  assert.equal(md.computeTableMathColumnWidth(136, 80), 136);
  assert.equal(md.computeTableMathColumnWidth(136, 200), 224);
  assert.equal(md.computeTableMathColumnWidth(136, 520), 544);
  assert.equal(md.computeTableMathColumnWidth(136, 900), md.TABLE_MATH_MAX_COLUMN_WIDTH_VP);
  assert.equal(md.computeTableMathColumnWidth(300, 120), 300);

  const mdView = await readFile(new URL('../entry/src/main/ets/components/MarkdownView.ets', import.meta.url), 'utf8');
  assert.match(mdView, /\.maxLines\(1\)/);
  assert.match(mdView, /NestedScrollMode\.SELF_FIRST/);
  assert.match(mdView, /expandedCode/);
  assert.match(mdView, /展开全部/);
  assert.match(mdView, /computeTableMathColumnWidth/);
  assert.match(mdView, /flattenCodeBlockTokens/);
  assert.match(mdView, /flowTextGroup/);

  const flat = md.flattenCodeBlockTokens(md.codeTokens('const a = 1;\n\nconst b = 2;', 'ts'));
  assert.equal(flat.map(t => t.text).join(''), 'const a = 1;\n\nconst b = 2;');
});
