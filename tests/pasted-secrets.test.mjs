import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const pastedSecretsPath = new URL('../entry/src/main/ets/protocol/PastedSecrets.ts', import.meta.url);
const pastedSecretsRaw = await readFile(pastedSecretsPath, 'utf8');
const pastedSecretsUrl = data(compile(pastedSecretsRaw.replace("'./Wire'", JSON.stringify(wireUrl))));
const PastedSecrets = await import(pastedSecretsUrl);

const sheetPath = new URL('../entry/src/main/ets/components/SecretPasteSheet.ets', import.meta.url);
const sheetRaw = await readFile(sheetPath, 'utf8');

const {
  PASTED_SECRET_MAX_CHARS,
  SECRET_PROVIDER_SLUG_PATTERN,
  SECRET_REFERENCE_PATH_PATTERN,
  SECRET_REQUEST_FAILURE_REASONS,
  secretRequestPageUrl,
  supportsPastedSecretFiles,
  supportsPastedSecretReferences,
  supportsSecretRequestReferences,
  detectSecretPasteKind,
  looksLikeSecretPaste,
  buildStorePastedValuePayload,
  buildStorePastedReferencePayload,
  parseStorePastedResult,
  formatStoredSecretPromptReference,
  pastedSecretErrorMessage,
  safePastedSecretSubmitError
} = PastedSecrets;

const hex = (len) => '0123456789abcdef'.repeat(8).slice(0, len);
const base62 = (len) => 'aB3dEF5gH7jK9mN1pQ2rS4tU6vW8xY0zA'.repeat(8).slice(0, len);

test('constants match upstream secretRequest and secretReference contracts', () => {
  assert.equal(PASTED_SECRET_MAX_CHARS, 4096);
  assert.equal(SECRET_PROVIDER_SLUG_PATTERN.test('1Password'), true);
  assert.equal(SECRET_PROVIDER_SLUG_PATTERN.test('vault_prod-1'), true);
  assert.equal(SECRET_PROVIDER_SLUG_PATTERN.test('-leading-dash'), false);
  assert.equal(SECRET_PROVIDER_SLUG_PATTERN.test('bad slug'), false);
  assert.equal(SECRET_REFERENCE_PATH_PATTERN.test('op://vault/item/field'), true);
  assert.equal(SECRET_REFERENCE_PATH_PATTERN.test('line1\nline2'), false);
  assert.equal(SECRET_REFERENCE_PATH_PATTERN.test('line1\rline2'), false);
});

test('secretRequestPageUrl accepts only http/https URLs with non-empty host', () => {
  assert.equal(
    secretRequestPageUrl('https://accounts.google.com/o/oauth2/auth?x=1'),
    'https://accounts.google.com/o/oauth2/auth?x=1'
  );
  assert.equal(
    secretRequestPageUrl('http://localhost:3000/setup?step=2#token'),
    'http://localhost:3000/setup?step=2#token'
  );
  assert.equal(
    secretRequestPageUrl('HTTPS://api.example.com/keys'),
    'https://api.example.com/keys'
  );
  assert.equal(
    secretRequestPageUrl('http://[::1]:8080/oauth'),
    'http://[::1]:8080/oauth'
  );
  assert.equal(
    secretRequestPageUrl('  https://dash.cloudflare.com/profile/api-tokens  '),
    'https://dash.cloudflare.com/profile/api-tokens'
  );

  const rejected = [
    '',
    '   ',
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'ftp://files.example.com/key.pem',
    'https://',
    'http://',
    'https://?state=x',
    'https:///path',
    'https://#frag',
    'https://:8080/path',
    'https://user@',
    'https://example.com:99999/path',
    'https://example.com:0/path',
    'https://example.com:abc/path',
    '/relative/path',
    '//protocol-relative.example.com/path',
    'example.com/no-scheme',
    'not a url',
    'https://example.com/a\nb',
    'https://example.com/a\rb',
    'https://example.com/\x00',
    'https://example.com/\x7f',
    '\nhttps://example.com/',
    'https://evil.com\\@good.com/',
    'https://bad host.com/path',
    'https://.example.com/path',
    'https://a..b.com/path'
  ];
  for (const url of rejected) {
    assert.equal(secretRequestPageUrl(url), null, `expected null for ${JSON.stringify(url)}`);
  }
});

test('capability helpers read root, capabilities, environment.capabilities, and descriptor.capabilities', () => {
  assert.equal(supportsPastedSecretReferences(undefined), false);
  assert.equal(supportsPastedSecretReferences({}), false);
  assert.equal(supportsPastedSecretReferences({ pastedSecretReferences: false }), false);
  assert.equal(supportsPastedSecretReferences({ pastedSecretReferences: true }), true);
  assert.equal(supportsPastedSecretReferences({ capabilities: { pastedSecretReferences: true } }), true);
  assert.equal(
    supportsPastedSecretReferences({ environment: { capabilities: { pastedSecretReferences: true } } }),
    true
  );
  assert.equal(
    supportsPastedSecretReferences({ descriptor: { capabilities: { pastedSecretReferences: true } } }),
    true
  );
  assert.equal(
    supportsPastedSecretReferences({ capabilities: {}, environment: { capabilities: { pastedSecretReferences: true } } }),
    true
  );
  assert.equal(
    supportsPastedSecretReferences({ pastedSecretReferences: false, environment: { capabilities: { pastedSecretReferences: true } } }),
    false
  );

  assert.equal(supportsSecretRequestReferences(undefined), false);
  assert.equal(supportsSecretRequestReferences({ secretRequestReferences: true }), true);
  assert.equal(
    supportsSecretRequestReferences({ environment: { capabilities: { secretRequestReferences: true } } }),
    true
  );
  assert.equal(
    supportsSecretRequestReferences({ descriptor: { capabilities: { secretRequestReferences: true } } }),
    true
  );

  assert.equal(supportsPastedSecretFiles({ pastedSecretFiles: true }), true);
  assert.equal(supportsPastedSecretFiles({ capabilities: { pastedSecretFiles: true } }), true);
  assert.equal(supportsPastedSecretFiles({}), false);
});

test('looksLikeSecretPaste & detectSecretPasteKind detect high-confidence credentials without echoing them', () => {
  const positives = [
    ['OpenAI', `sk-proj-${base62(40)}`],
    ['OpenAI legacy', `sk-${base62(20)}T3BlbkFJ${base62(20)}`],
    ['OpenRouter', `sk-or-v1-${hex(64)}`],
    ['Anthropic', `sk-ant-api03-${base62(48)}AA`],
    ['Stripe sk_live', `sk_live_${base62(32)}`],
    ['Stripe rk_live', `rk_live_${base62(32)}`],
    ['Groq', `gsk_${base62(52)}`],
    ['GitHub ghp', `ghp_${base62(36)}`],
    ['GitHub gho', `gho_${base62(36)}`],
    ['GitHub ghu', `ghu_${base62(36)}`],
    ['GitHub ghs', `ghs_${base62(36)}`],
    ['GitHub ghr', `ghr_${base62(36)}`],
    ['GitHub fine-grained', `github_pat_${base62(22)}_${base62(40)}`],
    ['GitLab', `glpat-${base62(24)}`],
    ['Slack xoxb', `xoxb-1234567890-1234567890-${base62(28)}`],
    ['Slack xoxp', `xoxp-1234567890-1234567890-${base62(28)}`],
    ['Slack xoxa', `xoxa-2-1234567890-1234567890-${base62(28)}`],
    ['AWS access key', 'AKIAIOSFODNN7EXAMPLE'],
    ['Google AIza', `AIza${base62(35)}`],
    [
      'PEM private key',
      `-----BEGIN RSA PRIVATE KEY-----\n${base62(64)}\n${base62(64)}\n-----END RSA PRIVATE KEY-----`
    ],
    [
      'PEM PKCS8 private key',
      `-----BEGIN PRIVATE KEY-----\n${base62(64)}\n-----END PRIVATE KEY-----`
    ],
    [
      'JWT',
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
    ],
    ['Bearer token', `Bearer ${base62(36)}`],
    ['Authorization Bearer', `Authorization: Bearer ${base62(36)}`],
    ['Env assignment', `OPENAI_API_KEY="sk-proj-${base62(40)}"`]
  ];

  for (const [label, secret] of positives) {
    assert.equal(looksLikeSecretPaste(secret), true, `expected true for ${label}`);
    const kind = detectSecretPasteKind(secret);
    assert.ok(kind.length > 0, `expected non-empty kind for ${label}`);
    // Never echo any portion of the raw secret in the kind label
    assert.equal(kind.includes(secret.slice(0, 12)), false, `kind leaked secret prefix for ${label}`);
    assert.equal(kind.includes(secret.slice(-10)), false, `kind leaked secret suffix for ${label}`);
  }
});

test('looksLikeSecretPaste avoids false positives on ordinary prose, Chinese text, code, and public env vars', () => {
  const negatives = [
    '',
    '   ',
    '请帮我修复这个组件的布局问题，并补充单元测试。',
    'Hello world, please explain how async/await works in ArkTS.',
    'const apiKey = process.env.OPENAI_API_KEY;\nconsole.log("configured");',
    'function greet(name: string) { return `Hello, ${name}!`; }',
    'https://platform.openai.com/api-keys',
    'a7f3c9e1b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2',
    '3f2b8c1e-9d4a-4b7e-8f6c-2a1d0e9b7c5f',
    'sk-proj-this-is-the-name-of-a-very-long-project-slug',
    'sk-proj-My-Project-2024-backend-service-deployment-config',
    `ghp_${'a'.repeat(36)}`,
    `NEXT_PUBLIC_FIREBASE_KEY=AIza${base62(35)}`,
    `VITE_MAPS_API_KEY=AIza${base62(35)}`,
    '-----BEGIN PRIVATE KEY----- mentioned in documentation without body',
    'Bearer short',
    'Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'Please inspect sk-proj-abc123XYZ789def456GHI012 in the sentence above'
  ];

  for (const sample of negatives) {
    assert.equal(looksLikeSecretPaste(sample), false, `unexpected secret detection for ${JSON.stringify(sample)}`);
    assert.equal(detectSecretPasteKind(sample), '');
  }
});

test('buildStorePastedValuePayload trims, accepts up to 4096 chars, and rejects empty or 4097 chars', () => {
  const ok = buildStorePastedValuePayload('  thread-1  ', '  my-secret-value  ');
  assert.deepEqual(ok, { threadId: 'thread-1', value: 'my-secret-value' });

  const exactMax = 'x'.repeat(4096);
  assert.deepEqual(
    buildStorePastedValuePayload('thread-1', `  ${exactMax}  `),
    { threadId: 'thread-1', value: exactMax }
  );

  assert.throws(() => buildStorePastedValuePayload('', 'secret'), /会话标识/);
  assert.throws(() => buildStorePastedValuePayload('   ', 'secret'), /会话标识/);
  assert.throws(() => buildStorePastedValuePayload('thread-1', ''), /不能为空/);
  assert.throws(() => buildStorePastedValuePayload('thread-1', '   \n\t  '), /不能为空/);
  assert.throws(() => buildStorePastedValuePayload('thread-1', 'x'.repeat(4097)), /4096/);
});

test('buildStorePastedReferencePayload enforces capability gating and slug/path validation', () => {
  assert.throws(
    () => buildStorePastedReferencePayload('thread-1', '1Password', 'op://vault/item/field', false),
    /当前服务端不支持密钥提供方引用，请直接输入密钥值/
  );

  const ok = buildStorePastedReferencePayload(' thread-1 ', ' 1Password ', ' op://vault/item/field ', true);
  assert.deepEqual(ok, {
    threadId: 'thread-1',
    reference: {
      provider: '1Password',
      reference: 'op://vault/item/field'
    }
  });

  assert.throws(() => buildStorePastedReferencePayload('', '1Password', 'op://v/i/f', true), /会话标识/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '', 'op://v/i/f', true), /提供方/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '-bad', 'op://v/i/f', true), /提供方/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', 'a'.repeat(65), 'op://v/i/f', true), /提供方/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '1Password', '', true), /引用路径/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '1Password', 'op://v/i\nf', true), /引用路径/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '1Password', 'op://v/i\rf', true), /引用路径/);
  assert.throws(() => buildStorePastedReferencePayload('thread-1', '1Password', 'x'.repeat(1025), true), /引用路径/);
});

test('parseStorePastedResult and formatStoredSecretPromptReference validate paths and never leak secrets', () => {
  const filePath = `/state/secrets/files/${hex(32)}`;
  assert.deepEqual(parseStorePastedResult({ file: `  ${filePath}  ` }), { file: filePath });

  assert.throws(() => parseStorePastedResult(null));
  assert.throws(() => parseStorePastedResult({}));
  assert.throws(() => parseStorePastedResult({ file: '' }));
  assert.throws(() => parseStorePastedResult({ file: '   ' }));
  assert.throws(() => parseStorePastedResult({ file: '/tmp/bad\npath' }));
  assert.throws(() => parseStorePastedResult({ file: 123 }));

  const snippet = formatStoredSecretPromptReference(filePath);
  assert.equal(
    snippet,
    `SECRET (saved in \`${filePath}\`; read it inside commands and never print it)`
  );
  // Matches upstream pastedSecretReferenceFiles pattern
  const upstreamPattern =
    /\b([A-Za-z_][A-Za-z0-9_]{0,63}) \(saved in `([^`\r\n]+[\\/]secrets[\\/]files[\\/][0-9a-f]{32})`; read it inside commands and never print it\)/;
  const match = upstreamPattern.exec(snippet);
  assert.ok(match !== null);
  assert.equal(match[1], 'SECRET');
  assert.equal(match[2], filePath);

  // Named safe env var works, while raw secret passed as name is rejected and replaced with SECRET
  assert.equal(
    formatStoredSecretPromptReference(filePath, 'OPENAI_API_KEY'),
    `OPENAI_API_KEY (saved in \`${filePath}\`; read it inside commands and never print it)`
  );
  const rawGhp = `ghp_${base62(36)}`;
  const sanitized = formatStoredSecretPromptReference(filePath, rawGhp);
  assert.equal(sanitized.includes(rawGhp), false);
  assert.ok(sanitized.startsWith('SECRET (saved in `'));

  assert.throws(() => formatStoredSecretPromptReference(''));
  assert.throws(() => formatStoredSecretPromptReference('/tmp/has`backtick'));
  assert.throws(() => formatStoredSecretPromptReference('/tmp/has\nnewline'));
});

test('pastedSecretErrorMessage covers all 14 upstream reasons and reference_unreadable provider name', () => {
  assert.equal(SECRET_REQUEST_FAILURE_REASONS.length, 14);
  const seenMessages = new Set();
  for (const reason of SECRET_REQUEST_FAILURE_REASONS) {
    const msg = pastedSecretErrorMessage(reason);
    assert.equal(typeof msg, 'string');
    assert.ok(msg.length > 0, `missing message for ${reason}`);
    assert.notEqual(msg, '密钥操作失败，请重试', `reason ${reason} fell back to generic`);
    seenMessages.add(msg);
  }
  assert.equal(seenMessages.size, 14);

  const withProvider = pastedSecretErrorMessage('reference_unreadable', '1Password');
  assert.ok(withProvider.includes('1Password'));
  assert.ok(withProvider.includes('解锁'));

  const withoutProvider = pastedSecretErrorMessage('reference_unreadable');
  assert.equal(withoutProvider.includes('「'), false);

  assert.equal(pastedSecretErrorMessage('unknown_future_reason'), '密钥操作失败，请重试');

  // safePastedSecretSubmitError never echoes raw unknown error text (which could contain secret)
  const rawSecret = `sk-proj-${base62(40)}`;
  const safeErr = safePastedSecretSubmitError(new Error(`Transport failed with ${rawSecret}`));
  assert.equal(safeErr.includes(rawSecret), false);
  assert.equal(safeErr, pastedSecretErrorMessage('store_failed'));

  assert.equal(
    safePastedSecretSubmitError({ errorTag: 'SecretRequestError', errorReason: 'reference_unreadable' }, '1Password'),
    pastedSecretErrorMessage('reference_unreadable', '1Password')
  );
  assert.ok(
    safePastedSecretSubmitError({ errorTag: 'EnvironmentAuthorizationError' }).includes('权限')
  );
});

test('SecretPasteSheet.ets satisfies privacy wipe lifecycle, input hardening, and zero draft/prefs persistence', () => {
  // Privacy lifecycle hooks
  assert.ok(sheetRaw.includes("@StorageLink('t3Foreground')"), 'must observe t3Foreground');
  assert.ok(sheetRaw.includes("@Watch('onForegroundChanged')"), 'must watch foreground changes');
  assert.ok(sheetRaw.includes('aboutToDisappear()'), 'must implement aboutToDisappear');
  assert.ok(sheetRaw.includes('wipeSecrets()'), 'must define and call wipeSecrets');

  // Verify wipeSecrets clears all sensitive states
  const wipeBlockMatch = /private wipeSecrets\(\): void \{([\s\S]*?)\}/.exec(sheetRaw);
  assert.ok(wipeBlockMatch !== null, 'wipeSecrets method body must exist');
  assert.ok(wipeBlockMatch[1].includes("this.secretValue = ''"), 'wipeSecrets must clear secretValue');
  assert.ok(wipeBlockMatch[1].includes('this.secretVisible = false'), 'wipeSecrets must reset secretVisible');
  assert.ok(wipeBlockMatch[1].includes("this.referencePath = ''"), 'wipeSecrets must clear referencePath');

  // Verify wipeSecrets is invoked in foreground drop, disappear, close, and successful submit before onInserted
  const fgBlock = /private onForegroundChanged\(\): void \{([\s\S]*?)\n  \}/.exec(sheetRaw);
  assert.ok(fgBlock !== null && fgBlock[1].includes('this.wipeSecrets()'), 'foreground loss must wipe secrets');
  const disappearBlock = /aboutToDisappear\(\): void \{([\s\S]*?)\n  \}/.exec(sheetRaw);
  assert.ok(disappearBlock !== null && disappearBlock[1].includes('this.wipeSecrets()'), 'disappear must wipe secrets');
  const closeBlock = /private handleClose\(\): void \{([\s\S]*?)\n  \}/.exec(sheetRaw);
  assert.ok(closeBlock !== null && closeBlock[1].includes('this.wipeSecrets()'), 'close must wipe secrets');

  const submitWipeIdx = sheetRaw.indexOf('this.wipeSecrets();', sheetRaw.indexOf('private async submit()'));
  const onInsertedIdx = sheetRaw.indexOf('this.onInserted(');
  assert.ok(submitWipeIdx > 0 && onInsertedIdx > submitWipeIdx, 'wipeSecrets must run before onInserted');

  // Reference capability watch resets referenceMode
  assert.ok(sheetRaw.includes("@Watch('onCanUseReferencesChanged')"), 'must watch canUseReferences');
  const refWatchBlock = /private onCanUseReferencesChanged\(\): void \{([\s\S]*?)\n  \}/.exec(sheetRaw);
  assert.ok(
    refWatchBlock !== null && refWatchBlock[1].includes('this.referenceMode = false'),
    'losing canUseReferences must reset referenceMode'
  );

  // Input hardening
  assert.ok(sheetRaw.includes('InputType.Password'), 'secret input must use InputType.Password');
  assert.ok(sheetRaw.includes('.enableAutoFill(false)'), 'secret input must disable autofill');
  assert.ok(sheetRaw.includes('.maxLength(PASTED_SECRET_MAX_CHARS)'), 'secret input must enforce 4096 maxLength');

  // Zero writes or imports to WorkspacePrefs / composer draft
  assert.equal(/WorkspacePrefs/.test(sheetRaw), false, 'must not reference WorkspacePrefs');
  assert.equal(/composerDraft|saveDraft|setDraft|draftText/i.test(sheetRaw), false, 'must not touch composer draft');

  // Theme token hygiene (consistent with theme-tokens.test.mjs)
  assert.equal(
    /\.fontColor\((?:[^()\n]|\([^()\n]*\))*app\.color\.primary\b/.test(sheetRaw),
    false,
    'must use app.color.primary_text rather than app.color.primary for fontColor'
  );
  assert.equal(
    /\.backgroundColor\((?:[^()\n]|\([^()\n]*\))*app\.color\.danger\b/.test(sheetRaw),
    false,
    'must use app.color.danger_bg rather than app.color.danger for backgroundColor'
  );
});
