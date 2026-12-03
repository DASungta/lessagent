import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)(
  (process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents') +
  '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript'
);

const nextFdMap = new Map();
let fdSeq = 10;

const mockFileIo = {
  OpenMode: {
    CREATE: 0o100,
    READ_WRITE: 0o2,
    TRUNC: 0o1000
  },
  readTextSync(filePath) {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const e = new Error('ENOENT');
        e.code = 13900002;
        throw e;
      }
      throw err;
    }
  },
  openSync(filePath) {
    const fd = fdSeq++;
    const realFd = fs.openSync(filePath, 'w+');
    nextFdMap.set(fd, realFd);
    return { fd };
  },
  writeSync(fd, content) {
    return fs.writeSync(nextFdMap.get(fd), content);
  },
  fsyncSync(fd) {
    fs.fsyncSync(nextFdMap.get(fd));
  },
  closeSync(file) {
    const realFd = nextFdMap.get(file.fd);
    if (realFd !== undefined) {
      nextFdMap.delete(file.fd);
      fs.closeSync(realFd);
    }
  },
  renameSync(from, to) {
    fs.renameSync(from, to);
  }
};

globalThis.__mockPrivacyFileIo = mockFileIo;

const source = (await readFile(new URL('../entry/src/main/ets/services/PrivacyConsent.ets', import.meta.url), 'utf8'))
  .replace("import { fileIo } from '@kit.CoreFileKit';", 'const fileIo = globalThis.__mockPrivacyFileIo;')
  .replace("import { BusinessError } from '@kit.BasicServicesKit';", '');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 }
}).outputText;
const Privacy = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

test('privacy consent defaults to false, persists atomically on accept, and rejects stale or corrupt files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't3-privacy-'));
  try {
    assert.equal(Privacy.preparePrivacyConsent(dir), false);
    assert.equal(Privacy.isPrivacyConsentAccepted(), false);

    Privacy.acceptPrivacyConsent();
    assert.equal(Privacy.isPrivacyConsentAccepted(), true);

    const savedPath = path.join(dir, 'privacy-consent-v1.json');
    const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
    assert.equal(saved.schemaVersion, 1);
    assert.equal(saved.acceptedVersion, Privacy.PRIVACY_CONSENT_VERSION);
    assert.ok(typeof saved.acceptedAt === 'string' && saved.acceptedAt.length > 0);

    // Reloading in a fresh session preserves acceptance (including Push Kit disclosure)
    assert.equal(Privacy.preparePrivacyConsent(dir), true);
    assert.equal(Privacy.isPrivacyConsentAccepted(), true);
    assert.equal(Privacy.isPushConsentAccepted(), true);

    // P0 #4: Pre-Push-Kit v2 record on disk (missing pushKitDisclosed) keeps general app consent accepted
    // while keeping Push Kit gated until explicit Push Kit confirmation.
    fs.writeFileSync(savedPath, JSON.stringify({ schemaVersion: 1, acceptedVersion: 2, acceptedAt: '2026-01-01T00:00:00Z' }));
    assert.equal(Privacy.preparePrivacyConsent(dir), true);
    assert.equal(Privacy.isPrivacyConsentAccepted(), true);
    assert.equal(Privacy.isPushConsentAccepted(), false);

    Privacy.acceptPushKitConsent();
    assert.equal(Privacy.isPushConsentAccepted(), true);
    const upgraded = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
    assert.equal(upgraded.acceptedVersion, 2);
    assert.equal(upgraded.acceptedAt, '2026-01-01T00:00:00Z');
    assert.equal(upgraded.pushKitDisclosed, true);
    assert.equal(Privacy.preparePrivacyConsent(dir), true);
    assert.equal(Privacy.isPushConsentAccepted(), true);

    // Older version (including v1 from Phase 1) forces re-consent
    fs.writeFileSync(savedPath, JSON.stringify({ schemaVersion: 1, acceptedVersion: 1, acceptedAt: '2025-01-01T00:00:00Z' }));
    assert.equal(Privacy.preparePrivacyConsent(dir), false);
    assert.equal(Privacy.isPrivacyConsentAccepted(), false);
    assert.equal(Privacy.isPushConsentAccepted(), false);

    // Corrupt JSON fails closed
    fs.writeFileSync(savedPath, '{not-json');
    assert.equal(Privacy.preparePrivacyConsent(dir), false);
    assert.equal(Privacy.isPrivacyConsentAccepted(), false);
    assert.equal(Privacy.isPushConsentAccepted(), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('privacy consent text uses independent LessAgent / 简码 branding, upgrades to v2, and discloses host/cloud/cleanup voice flows', async () => {
  assert.match(Privacy.PRIVACY_POLICY_SUMMARY, /简码（LessAgent）/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /简码（LessAgent）/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /T3 Tools Inc\./);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /华为技术有限公司/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /非官方第三方/);
  assert.doesNotMatch(Privacy.PRIVACY_POLICY_SUMMARY, /T3 Harmony|T3 Code Harmony/);
  assert.doesNotMatch(Privacy.PRIVACY_POLICY_DETAIL, /T3 Harmony|T3 Code Harmony/);
  assert.equal(Privacy.PRIVACY_CONSENT_VERSION, 2);
  assert.match(Privacy.PRIVACY_POLICY_SUMMARY, /设备端离线/);
  assert.match(Privacy.PRIVACY_POLICY_SUMMARY, /OpenAI.*xAI.*OpenRouter/);
  assert.match(Privacy.PRIVACY_POLICY_SUMMARY, /文本润色/);
  assert.match(Privacy.PRIVACY_POLICY_SUMMARY, /切回本机/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /点击语音输入按钮并开始录音后/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /默认使用本机设备端离线识别/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /已配对宿主机环境/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /OpenAI \/ xAI \/ OpenRouter/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /文本润色/);
  assert.match(Privacy.PRIVACY_POLICY_DETAIL, /随时切回/);
  assert.doesNotMatch(Privacy.PRIVACY_POLICY_DETAIL, /进入「语音输入」页面/);

  for (const locale of ['base', 'zh_CN', 'en_US']) {
    const raw = JSON.parse(await readFile(new URL(`../entry/src/main/resources/${locale}/element/string.json`, import.meta.url), 'utf8'));
    const mic = raw.string.find((item) => item.name === 'microphone_reason');
    assert.ok(mic, `${locale} must define microphone_reason`);
    if (locale === 'en_US') {
      assert.match(mic.value, /on-device/i);
      assert.match(mic.value, /paired environment/i);
    } else {
      assert.match(mic.value, /设备端离线/);
      assert.match(mic.value, /已配对环境/);
    }
  }
});
