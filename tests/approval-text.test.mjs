import test from 'node:test';
import assert from 'node:assert/strict';
import { coreUrl } from './load-core.mjs';
import { RpcFailure } from '../entry/src/main/ets/protocol/Wire.ts';

const {
  APPROVAL_TEXT_LIMIT,
  PUSH_HOOKS_APPROVAL_QUESTION,
  approvalTextParts,
  canUseSecretReferences,
  cards,
  mapSecretRequestError,
  pushHooksApprovalRows,
  redactUrlForStatus,
  secretRequestErrorMessage
} = await import(coreUrl);

function hasLoneSurrogate(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

test('approvalTextParts keeps newlines and tabs unchanged and names control/bidi/ignorable characters', () => {
  const plain = approvalTextParts('echo "hello"\n\tsecond line');
  assert.deepEqual(plain, {
    parts: [{ text: 'echo "hello"\n\tsecond line' }],
    tail: [],
    shownLength: 25,
    hiddenLength: 0,
    length: 25
  });

  const cases = [
    ['\r', '\\r'],
    ['\b', '\\b'],
    ['\u001B', '\\e'],
    ['\u0000', 'U+0000'],
    ['\u202E', 'U+202E'],
    ['\u200B', 'U+200B'],
    ['\u2028', 'U+2028'],
    ['\u2029', 'U+2029'],
    ['\u007F', 'U+007F'],
    ['\u009F', 'U+009F'],
    ['\uFEFF', 'U+FEFF'],
    ['\u{E0001}', 'U+E0001']
  ];
  for (const [ch, expected] of cases) {
    const input = 'a' + ch + 'b';
    const scan = approvalTextParts(input);
    assert.deepEqual(scan.parts, [
      { text: 'a' },
      { text: expected, named: true },
      { text: 'b' }
    ], `expected ${expected} for code point`);
    assert.equal(scan.hiddenLength, 0);
    assert.equal(scan.tail.length, 0);
    assert.equal(scan.shownLength, input.length);
    assert.equal(scan.length, input.length);
  }
});

test('approvalTextParts coalesces adjacent undrawn characters into a single named run', () => {
  const scan = approvalTextParts('git \u202E\u200B\r\b\u001Bstatus');
  assert.deepEqual(scan.parts, [
    { text: 'git ' },
    { text: 'U+202EU+200B\\r\\b\\e', named: true },
    { text: 'status' }
  ]);
  assert.equal(scan.hiddenLength, 0);
});

test('approvalTextParts preserves valid emoji sequences while naming stray/spoofed joiners and selectors', () => {
  const validEmojis = [
    '👨‍👩‍👧‍👦',
    '👩‍💻',
    '👩🏽‍💻',
    '👩‍❤️‍👨',
    '❤️',
    '⚠️',
    '☺︎',
    '1️⃣',
    '#️⃣',
    '*️⃣'
  ];
  for (const emoji of validEmojis) {
    const input = `ok ${emoji} done`;
    const scan = approvalTextParts(input);
    assert.deepEqual(scan.parts, [{ text: input }], `emoji ${emoji} should remain intact`);
    assert.equal(scan.parts.some((part) => part.named), false);
  }

  const spoofedCases = [
    ['a\u200Db', [{ text: 'a' }, { text: 'U+200D', named: true }, { text: 'b' }]],
    ['a\uFE0Fb', [{ text: 'a' }, { text: 'U+FE0F', named: true }, { text: 'b' }]],
    ['\u200D', [{ text: 'U+200D', named: true }]],
    ['1\uFE0F', [{ text: '1' }, { text: 'U+FE0F', named: true }]],
    ['👩\u200Da', [{ text: '👩' }, { text: 'U+200D', named: true }, { text: 'a' }]],
    ['a\u200D💻', [{ text: 'a' }, { text: 'U+200D', named: true }, { text: '💻' }]]
  ];
  for (const [input, expected] of spoofedCases) {
    const scan = approvalTextParts(input);
    assert.deepEqual(scan.parts, expected, `spoofed sequence ${JSON.stringify(input)} must be named`);
  }
});

test('approvalTextParts enforces default and custom length/run budgets, preserves surrogate pairs, and omits ellipsis when head and tail meet', () => {
  assert.deepEqual(APPROVAL_TEXT_LIMIT, {
    length: 100000,
    namedRuns: 2000,
    tailLength: 4000,
    tailNamedRuns: 200
  });

  // Exceeding length splits into head + tail with exact UTF-16 hiddenLength
  const longText = 'A'.repeat(60) + 'M'.repeat(50) + 'Z'.repeat(30);
  const split = approvalTextParts(longText, { length: 50, namedRuns: 10, tailLength: 20, tailNamedRuns: 5 });
  assert.equal(split.parts.length, 1);
  assert.equal(split.parts[0].text, 'A'.repeat(30));
  assert.equal(split.tail.length, 1);
  assert.equal(split.tail[0].text, 'Z'.repeat(20));
  assert.equal(split.shownLength, 30);
  assert.equal(split.hiddenLength, longText.length - 30 - 20);
  assert.equal(split.length, longText.length);

  // Surrogate pair straddling headEnd or tailStart never yields a lone surrogate
  const straddle = 'a😀' + 'm'.repeat(10) + '😀b';
  // length = 1 + 2 + 10 + 2 + 1 = 16; headEnd = 4 - 2 = 2 (splits first 😀 at 1..2!), tailStart = 16 - 2 = 14 (splits second 😀 at 13..14!)
  const safe = approvalTextParts(straddle, { length: 4, namedRuns: 10, tailLength: 2, tailNamedRuns: 10 });
  for (const part of [...safe.parts, ...safe.tail]) {
    assert.equal(hasLoneSurrogate(part.text), false, `lone surrogate found in ${JSON.stringify(part.text)}`);
  }
  assert.equal(safe.parts.map((p) => p.text).join(''), 'a');
  assert.equal(safe.tail.map((p) => p.text).join(''), 'b');
  assert.equal(safe.shownLength, 1);
  assert.equal(safe.hiddenLength, straddle.length - 1 - 1);

  // When head stops on namedRuns and tail covers the remainder, head and tail merge with no ellipsis
  const meetText = 'a\u200Bb\u200Bc';
  const met = approvalTextParts(meetText, { length: 100, namedRuns: 1, tailLength: 100, tailNamedRuns: 5 });
  assert.equal(met.hiddenLength, 0);
  assert.deepEqual(met.tail, []);
  assert.equal(met.shownLength, meetText.length);
  assert.deepEqual(met.parts, [
    { text: 'a' },
    { text: 'U+200B', named: true },
    { text: 'b' },
    { text: 'U+200B', named: true },
    { text: 'c' }
  ]);

  // Excessive named runs in head capped at namedRuns, tail keeps only the last tailNamedRuns runs
  const manyRuns = '0\u200B1\u200B2\u200B3\u200B4\u200B5\u200B6';
  const capped = approvalTextParts(manyRuns, { length: 100, namedRuns: 2, tailLength: 100, tailNamedRuns: 2 });
  assert.equal(capped.parts.filter((p) => p.named).length, 2);
  assert.equal(capped.tail.filter((p) => p.named).length, 2);
  assert.deepEqual(capped.parts, [
    { text: '0' },
    { text: 'U+200B', named: true },
    { text: '1' },
    { text: 'U+200B', named: true },
    { text: '2' }
  ]);
  assert.deepEqual(capped.tail, [
    { text: '4' },
    { text: 'U+200B', named: true },
    { text: '5' },
    { text: 'U+200B', named: true },
    { text: '6' }
  ]);
  // Hidden middle is "\u200B3\u200B" (3 UTF-16 units)
  assert.equal(capped.shownLength, 5);
  assert.equal(capped.hiddenLength, 3);
  assert.equal(capped.length, manyRuns.length);
});

test('cards parses pushHooks and appName, ignores malformed pushHooks cleanly, builds ordered rows, and keeps approvalOptions verbatim', () => {
  assert.equal(PUSH_HOOKS_APPROVAL_QUESTION, '是否运行此仓库的推送钩子？');
  const req = { id: 'req-1', status: 'pending', responseCapability: { type: 'live' } };
  const options = [
    { decision: 'accept', label: 'Run hooks', warning: 'Executes scripts' },
    { decision: 'decline', label: 'Skip', warning: '' }
  ];
  const [card] = cards([req], [{
    id: 'ap-1',
    type: 'approval_request',
    requestId: 'req-1',
    requestKind: 'push_hooks',
    appName: '  Git Push  ',
    prompt: 'push hooks prompt',
    reason: 'pre-push detected',
    options,
    pushHooks: {
      branch: 'main',
      files: ['.git/hooks/pre-push', '.husky/pre-push'],
      commands: [
        { name: 'lint', command: 'npm run lint' },
        { name: 'test', command: 'npm test' }
      ]
    }
  }]);

  assert.equal(card.kind, 'approval');
  assert.equal(card.appName, 'Git Push');
  assert.deepEqual(card.approvalOptions, options);
  assert.deepEqual(card.pushHooks, {
    branch: 'main',
    files: ['.git/hooks/pre-push', '.husky/pre-push'],
    commands: [
      { name: 'lint', command: 'npm run lint' },
      { name: 'test', command: 'npm test' }
    ]
  });
  assert.deepEqual(pushHooksApprovalRows(card.pushHooks), [
    { label: '分支', code: 'main' },
    { label: '钩子文件', code: '.git/hooks/pre-push' },
    { label: '钩子文件', code: '.husky/pre-push' },
    { label: '已配置钩子', name: 'lint', code: 'npm run lint' },
    { label: '已配置钩子', name: 'test', code: 'npm test' }
  ]);

  // Malformed pushHooks payloads are rejected cleanly without dropping the approval card
  for (const badPushHooks of [
    null,
    'main',
    [],
    { branch: 123, files: [], commands: [] },
    { branch: 'main', files: ['ok', 42], commands: [] },
    { branch: 'main', files: [], commands: [{ name: 'only-name' }] },
    { branch: 'main', files: [], commands: [null] }
  ]) {
    const [fallback] = cards([req], [{
      id: 'ap-bad',
      type: 'approval_request',
      requestId: 'req-1',
      requestKind: 'command',
      prompt: 'git push',
      pushHooks: badPushHooks
    }]);
    assert.equal(fallback.kind, 'approval');
    assert.equal(fallback.pushHooks, undefined);
    assert.equal(fallback.detail, 'git push');
  }
});

test('canUseSecretReferences is fail-closed, secretRequestErrorMessage preserves EnvironmentAuthorizationError, and redactUrlForStatus strips tokens', () => {
  assert.equal(canUseSecretReferences(undefined), false);
  assert.equal(canUseSecretReferences(null), false);
  assert.equal(canUseSecretReferences({ authenticated: false, permissions: ['providers:manage'] }), false);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: ['orchestration:operate'] }), false);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: [], scopes: ['providers:manage'] }), false);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: ['providers:manage'] }), true);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: ['providers:manage'] }, {}), false);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: ['providers:manage'] }, { secretRequestReferences: false }), false);
  assert.equal(canUseSecretReferences({ authenticated: true, permissions: ['providers:manage'] }, { secretRequestReferences: true }), true);
  assert.equal(canUseSecretReferences({ authenticated: true, scopes: ['orchestration:operate'] }, { secretRequestReferences: true }), true);
  assert.equal(canUseSecretReferences({ authenticated: true, scopes: ['orchestration:read'] }, { secretRequestReferences: true }), false);

  const authRpc = new RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'EnvironmentAuthorizationError',
    '',
    'This session lacks providers:manage scope'
  );
  assert.equal(secretRequestErrorMessage(authRpc), 'This session lacks providers:manage scope');
  // Preserves message across mapSecretRequestError -> secretRequestErrorMessage double pass
  const mapped = mapSecretRequestError(authRpc);
  assert.equal(secretRequestErrorMessage(mapped), 'This session lacks providers:manage scope');

  const authWithoutMessage = new RpcFailure(
    '服务端拒绝请求或任务失败，请在远端服务端核对详情',
    true,
    'EnvironmentAuthorizationError',
    '',
    ''
  );
  assert.equal(secretRequestErrorMessage(authWithoutMessage), '当前连接没有管理秘密引用的权限，请直接输入敏感值或联系管理员');
  assert.equal(
    secretRequestErrorMessage({ errorTag: 'EnvironmentAuthorizationError' }),
    '当前连接没有管理秘密引用的权限，请直接输入敏感值或联系管理员'
  );

  // URL redaction
  assert.equal(redactUrlForStatus('https://accounts.example.com/oauth?code=secret#frag=tok'), 'https://accounts.example.com');
  assert.equal(redactUrlForStatus('https://user:pass@accounts.example.com:8443/path?k=v'), 'https://accounts.example.com:8443');
  assert.equal(redactUrlForStatus('https://accounts.example.com:443/path?k=v'), 'https://accounts.example.com');
  assert.equal(redactUrlForStatus('http://localhost:3000/callback?token=1'), 'http://localhost:3000');
  assert.equal(redactUrlForStatus('http://[::1]:8080/auth?secret=abc'), 'http://[::1]:8080');
  assert.equal(redactUrlForStatus('javascript:alert(1)'), '');
  assert.equal(redactUrlForStatus('file:///etc/passwd'), '');
  assert.equal(redactUrlForStatus('https://bad host/path'), '');
  assert.equal(redactUrlForStatus('https://example.com:70000/path'), '');
  assert.equal(redactUrlForStatus(''), '');
});
