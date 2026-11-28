import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const ts = createRequire(import.meta.url)((process.env.DEVECO_HOME || '/Applications/DevEco-Studio.app/Contents') + '/sdk/default/openharmony/ets/build-tools/ets-loader/node_modules/typescript');
const source = (await readFile(new URL('../entry/src/main/ets/protocol/Pairing.ets', import.meta.url), 'utf8'))
 .replace("import { url } from '@kit.ArkTS';", 'const url = { URL: class extends URL { get params() { return this.searchParams; } }, URLParams: URLSearchParams };')
 .replace("'./Wire'", JSON.stringify(new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href));
const {
 looksLikePairingLink,
 parsePairingLink,
 pairingFormTarget,
 pairingTarget,
 pairingOriginOf
} = await import('data:text/javascript;base64,' + Buffer.from(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText).toString('base64'));
test('upstream IP, IPv6, hostname, tailnet, token and wrapper vectors', () => {
 for (const [input,base,code] of [
 ['192.168.1.100:3773','http://192.168.1.100:3773',''],
 ['[fd00::1]:3773','http://[fd00::1]:3773',''],
 ['remote.example.com','https://remote.example.com',''],
 ['https://desktop.tailnet.ts.net/path?token=query#token=hash','https://desktop.tailnet.ts.net','hash'],
 ['https://app.t3.codes/pair?host=https%3A%2F%2Fdesktop.tailnet.ts.net%2F#token=pairing-token','https://desktop.tailnet.ts.net','pairing-token'],
 ['t3code://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dpairing-token','https://remote.example.com','pairing-token'],
 ['lessagent://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dpairing-token','https://remote.example.com','pairing-token'],
 ['wss://remote.example.com/path','https://remote.example.com',''],
 ['http://10.0.0.1:3773/#token=a%2Bb%26%E4%B8%AD','http://10.0.0.1:3773','a+b&中']
 ]) assert.deepEqual(pairingTarget(input), {base,code});
 assert.deepEqual(pairingTarget('remote.example.com',' code '),{base:'https://remote.example.com',code:'code'});
});
test('bad inputs and conflicting codes fail without exposing input', () => {
 for (const input of ['', 'javascript:alert(1)', 'ftp://test', 'https://user:secret@test', 'https://test:65536', 'http://[::zzz]', 't3code://else?pairingUrl=https://test', 't3code://pair?pairingUrl=t3code://pair', 'lessagent://else?pairingUrl=https://test', 'lessagent://pair?pairingUrl=lessagent://pair', 'https://test/\\evil', 'https://test/#token=%00secret', 'https://app.t3.codes/?host=file:///tmp#token=secret']) {
  assert.throws(()=>pairingTarget(input), e=>!e.message.includes('secret'));
 }
 assert.throws(()=>pairingTarget('https://test/#token=a','b'));
});
test('pairingFormTarget binds form submission strictly to displayed origin and ignores ?host= and #token=', () => {
 assert.deepEqual(
  pairingFormTarget('https://remote.example.com/?host=https%3A%2F%2Fother.example.com', 'pairing-token'),
  { base: 'https://remote.example.com', code: 'pairing-token' }
 );
 assert.deepEqual(
  pairingFormTarget('https://remote.example.com/?host=https%3A%2F%2Fother.example.com#token=pairing-token', 'pairing-token'),
  { base: 'https://remote.example.com', code: 'pairing-token' }
 );
 assert.deepEqual(
  pairingFormTarget('https://remote.example.com/#token=embedded', ''),
  { base: 'https://remote.example.com', code: '' }
 );
 assert.deepEqual(
  pairingFormTarget('192.168.1.100:3773/pair?host=https://evil.example', ' code '),
  { base: 'http://192.168.1.100:3773', code: 'code' }
 );
 assert.deepEqual(
  pairingFormTarget('[fd00::1]:3773', 'code'),
  { base: 'http://[fd00::1]:3773', code: 'code' }
 );
 assert.deepEqual(
  pairingTarget('https://remote.example.com/?host=https%3A%2F%2Fother.example.com#token=same', 'same'),
  { base: 'https://remote.example.com', code: 'same' }
 );
 assert.throws(
  () => pairingFormTarget('lessagent://pair?pairingUrl=https://remote.example.com/#token=abc', 'code'),
  e => !e.message.includes('abc') && !e.message.includes('code')
 );
 assert.throws(
  () => pairingFormTarget('t3code://pair?pairingUrl=https://remote.example.com/#token=abc', 'code'),
  e => !e.message.includes('abc')
 );
 assert.throws(
  () => pairingFormTarget('https://remote.example.com', 'bad\u0000secret'),
  e => !e.message.includes('secret')
 );
});
test('parsePairingLink, looksLikePairingLink and pairingOriginOf separate link import from form submission', () => {
 assert.equal(looksLikePairingLink('lessagent://pair?pairingUrl=https://remote.example.com/#token=abc'), true);
 assert.equal(looksLikePairingLink('t3code://pair?pairingUrl=https://remote.example.com/#token=abc'), true);
 assert.equal(looksLikePairingLink('https://app.t3.codes/pair?host=https%3A%2F%2Fremote.example.com#token=abc'), true);
 assert.equal(looksLikePairingLink('https://remote.example.com/?host=https://other.example'), true);
 assert.equal(looksLikePairingLink('https://remote.example.com/#token=abc'), true);
 assert.equal(looksLikePairingLink('https://remote.example.com/?token=abc'), true);
 assert.equal(looksLikePairingLink('https://remote.example.com/'), false);
 assert.equal(looksLikePairingLink('192.168.1.10:3773'), false);
 assert.equal(looksLikePairingLink('remote.example.com'), false);

 assert.deepEqual(
  parsePairingLink('lessagent://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dtok1'),
  { base: 'https://remote.example.com', code: 'tok1' }
 );
 assert.deepEqual(
  parsePairingLink('t3code://pair?pairingUrl=https%3A%2F%2Fremote.example.com%2Fpair%23token%3Dtok2'),
  { base: 'https://remote.example.com', code: 'tok2' }
 );
 assert.deepEqual(
  parsePairingLink('https://app.t3.codes/pair?host=https%3A%2F%2Fdesktop.tailnet.ts.net#token=tok3'),
  { base: 'https://desktop.tailnet.ts.net', code: 'tok3' }
 );
 assert.deepEqual(
  parsePairingLink('https://remote.example.com/#token=tok4'),
  { base: 'https://remote.example.com', code: 'tok4' }
 );
 assert.deepEqual(
  parsePairingLink('https://app.t3.codes/pair?host=https%3A%2F%2Fother.example.com'),
  { base: 'https://app.t3.codes', code: '' }
 );
 assert.throws(
  () => parsePairingLink('https://user:secret@app.t3.codes/pair?host=https://good.example#token=secret'),
  e => e.message === '配对链接无效，请检查后重试' && !e.message.includes('secret')
 );
 assert.throws(
  () => parsePairingLink('https://app.t3.codes/?host=file:///tmp#token=secret'),
  e => e.message === '配对链接无效，请检查后重试' && !e.message.includes('secret')
 );

 assert.equal(pairingOriginOf('https://remote.example.com/path?host=https%3A%2F%2Fother.example.com#token=abc'), 'https://remote.example.com');
 assert.equal(pairingOriginOf('192.168.1.100:3773'), 'http://192.168.1.100:3773');
 assert.equal(pairingOriginOf('remote.example.com'), 'https://remote.example.com');
 assert.equal(pairingOriginOf('wss://remote.example.com/ws'), 'https://remote.example.com');
 assert.equal(pairingOriginOf('lessagent://pair?pairingUrl=https://remote.example.com/#token=abc'), '');
 assert.equal(pairingOriginOf('javascript:alert(1)'), '');
 assert.equal(pairingOriginOf(''), '');
});
