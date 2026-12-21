import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { compile, data } from './load-core.mjs';

const wireUrl = new URL('../entry/src/main/ets/protocol/Wire.ts', import.meta.url).href;
const relayHostRequestsSource = (
  await readFile(new URL('../entry/src/main/ets/protocol/RelayHostRequests.ts', import.meta.url), 'utf8')
).replace("'./Wire'", JSON.stringify(wireUrl));
const relayHostRequestsUrl = data(compile(relayHostRequestsSource));

const {
  encodeUtf8,
  sha256,
  sha256Utf8,
  decodeBase64Strict,
  base64UrlEncode,
  hostKeyThumbprint,
  maskHostRequestAddress,
  hostRequestAddressDigest,
  hostRequestCode,
  verifiedHostRequestCode,
  hostRequestObservedLabel,
  parseRelayHostRequest,
  parseRelayHostRequestsResponse,
  buildApproveHostRequestPayload,
  relayHostRequestStatusLabel,
  relayHostRequestErrorMessage
} = await import(relayHostRequestsUrl);

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Reference upstream BigInt + node:crypto implementation for cross-checking. */
function referenceSha256(buf) {
  return new Uint8Array(crypto.createHash('sha256').update(buf).digest());
}

function referenceThumbprint(pem) {
  const body = pem
    .replace(/\\n/gu, '\n')
    .replace(/-----(BEGIN|END) PUBLIC KEY-----/gu, '')
    .replace(/\s+/gu, '');
  if (!body) return null;
  const der = Buffer.from(body, 'base64');
  return crypto.createHash('sha256').update(der).digest('base64url');
}

function referenceHostRequestCode(requestId, thumbprint) {
  const digest = crypto
    .createHash('sha256')
    .update(`t3-host-request-code-v1:${requestId}:${thumbprint}`, 'utf8')
    .digest();
  let bits = 0n;
  for (const byte of digest.subarray(0, 5)) bits = (bits << 8n) | BigInt(byte);
  let code = '';
  for (let shift = 35n; shift >= 0n; shift -= 5n) {
    code += CODE_ALPHABET[Number((bits >> shift) & 31n)];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function referenceAddressDigest(address) {
  return crypto
    .createHash('sha256')
    .update(`t3-host-request-address-v1:${address.trim().toLowerCase()}`, 'utf8')
    .digest('base64url');
}

function generateSpkiPem(keyType = 'ed25519') {
  const pair = keyType === 'ec'
    ? crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    : crypto.generateKeyPairSync('ed25519');
  return pair.publicKey.export({ type: 'spki', format: 'pem' }).toString();
}

function makeWireRequest(overrides = {}) {
  const pem = overrides.environmentPublicKey ?? generateSpkiPem('ed25519');
  const thumb = overrides.hostKeyThumbprint ?? hostKeyThumbprint(pem);
  return {
    requestId: 'hr_0123456789abcdef_ABCDEF',
    status: 'pending',
    environmentId: 'env_studio_01',
    environmentPublicKey: pem,
    hostKeyThumbprint: thumb,
    managedTunnelsEnabled: true,
    reported: {
      hostName: 'Mac-Studio.local',
      platform: 'darwin',
      arch: 'arm64',
      version: '0.42.0'
    },
    observed: {
      country: 'US',
      city: 'San Francisco',
      asOrganization: 'Cloudflare, Inc.'
    },
    createdAt: '2026-12-21T10:00:00.000Z',
    lastSeenAt: '2026-12-21T10:00:10.000Z',
    expiresAt: '2026-12-21T10:15:00.000Z',
    decidedAt: null,
    ...overrides
  };
}

test('pure-TS SHA-256 and UTF-8 encoder match node:crypto across edge lengths and Unicode vectors', () => {
  const stringVectors = [
    '',
    'abc',
    'a'.repeat(55),
    'a'.repeat(56),
    'a'.repeat(63),
    'a'.repeat(64),
    'a'.repeat(65),
    'a'.repeat(119),
    'a'.repeat(120),
    'a'.repeat(1000),
    '你好世界 🌍 — café résumé naïve',
    '𝕳𝖊𝖑𝖑𝖔 🚀✨ 日本語テスト 한국어',
    't3-host-request-code-v1:hr_abcdefghijklmnop:thumb_12345'
  ];

  for (const input of stringVectors) {
    const expectedUtf8 = new Uint8Array(Buffer.from(input, 'utf8'));
    assert.deepEqual(encodeUtf8(input), expectedUtf8, `UTF-8 mismatch for length ${input.length}`);
    assert.deepEqual(sha256Utf8(input), referenceSha256(Buffer.from(input, 'utf8')));
  }

  // Unpaired surrogates should match TextEncoder (U+FFFD replacement bytes)
  const unpaired = '\uD800hello\uDC00';
  assert.deepEqual(encodeUtf8(unpaired), new TextEncoder().encode(unpaired));
  assert.deepEqual(sha256Utf8(unpaired), referenceSha256(new TextEncoder().encode(unpaired)));

  // Raw binary buffers spanning all byte values 0..255 and multi-block lengths
  for (const size of [0, 1, 2, 3, 55, 56, 64, 127, 128, 256, 513]) {
    const buf = new Uint8Array(size);
    for (let i = 0; i < size; i++) buf[i] = (i * 37 + 13) & 0xff;
    assert.deepEqual(sha256(buf), referenceSha256(buf), `SHA-256 mismatch for binary size ${size}`);
    assert.equal(base64UrlEncode(buf), Buffer.from(buf).toString('base64url'));
  }
});

test('strict Base64 decoder accepts valid padded/unpadded inputs and rejects malformed inputs', () => {
  assert.deepEqual(decodeBase64Strict(''), new Uint8Array(0));
  assert.deepEqual(decodeBase64Strict('Zg=='), new Uint8Array(Buffer.from('f')));
  assert.deepEqual(decodeBase64Strict('Zg'), new Uint8Array(Buffer.from('f')));
  assert.deepEqual(decodeBase64Strict('Zm8='), new Uint8Array(Buffer.from('fo')));
  assert.deepEqual(decodeBase64Strict('Zm8'), new Uint8Array(Buffer.from('fo')));
  assert.deepEqual(decodeBase64Strict('Zm9v'), new Uint8Array(Buffer.from('foo')));
  assert.deepEqual(decodeBase64Strict('Zm9vYg=='), new Uint8Array(Buffer.from('foob')));
  assert.deepEqual(decodeBase64Strict('Zm9vYmE='), new Uint8Array(Buffer.from('fooba')));
  assert.deepEqual(decodeBase64Strict('Zm9vYmFy'), new Uint8Array(Buffer.from('foobar')));

  const invalidCases = [
    'A',        // length mod 4 === 1
    'AAAAA',    // length mod 4 === 1
    '=',        // lone padding
    '==',       // padding without mod 4 === 0
    '===',      // 3 pads
    '====',     // 4 pads
    'A===',     // 3 pads
    'AB=',      // single pad with length 3
    'A=',       // single pad with length 2
    'AAAA=',    // trailing pad on full group
    'AAAA==',   // length 6 with padding
    'AA=A',     // internal padding
    'AA==AA==', // internal padding across groups
    'AB!D',     // invalid character
    'AB-D',     // base64url char rejected by strict standard base64
    'AB_D',     // base64url char rejected by strict standard base64
    'AB D'      // whitespace rejected by raw strict decoder
  ];
  for (const invalid of invalidCases) {
    assert.equal(decodeBase64Strict(invalid), null, `Expected null for invalid Base64: ${JSON.stringify(invalid)}`);
  }
});

test('hostKeyThumbprint matches node:crypto for Ed25519/P-256 PEMs, escaped \\n, whitespace, and invalid inputs', () => {
  const edPem = generateSpkiPem('ed25519');
  const ecPem = generateSpkiPem('ec');

  assert.equal(hostKeyThumbprint(edPem), referenceThumbprint(edPem));
  assert.equal(hostKeyThumbprint(ecPem), referenceThumbprint(ecPem));

  // Literal escaped \n and mixed whitespace must produce the exact same thumbprint
  const escapedPem = edPem.replace(/\n/g, '\\n');
  assert.equal(hostKeyThumbprint(escapedPem), referenceThumbprint(edPem));

  const messyWhitespacePem = `  \t${edPem.replace(/\n/g, ' \r\n\t ')}  `;
  assert.equal(hostKeyThumbprint(messyWhitespacePem), referenceThumbprint(edPem));

  // Empty, headers-only, and invalid Base64 PEMs return null
  assert.equal(hostKeyThumbprint(''), null);
  assert.equal(hostKeyThumbprint('   \n\t  '), null);
  assert.equal(hostKeyThumbprint('-----BEGIN PUBLIC KEY-----\n-----END PUBLIC KEY-----'), null);
  assert.equal(hostKeyThumbprint('-----BEGIN PUBLIC KEY-----\nnot*valid*base64!\n-----END PUBLIC KEY-----'), null);
  assert.equal(hostKeyThumbprint('-----BEGIN PUBLIC KEY-----\nABCDE\n-----END PUBLIC KEY-----'), null);
  assert.equal(hostKeyThumbprint('-----BEGIN PUBLIC KEY-----\nAA=A\n-----END PUBLIC KEY-----'), null);
});

test('hostRequestCode, hostRequestAddressDigest, and maskHostRequestAddress match upstream math', () => {
  const edPem = generateSpkiPem('ed25519');
  const ecPem = generateSpkiPem('ec');
  const cases = [
    ['hr_0123456789abcdef', hostKeyThumbprint(edPem)],
    ['hr_ZZZZ_9999_aaaa_1111', hostKeyThumbprint(ecPem)],
    ['hr_abcdef0123456789_00', 'synthetic-thumbprint-value'],
    ['hr_0000000000000000', '0'.repeat(43)],
    ['hr_ffffffffffffffff', 'z'.repeat(43)]
  ];

  for (const [requestId, thumb] of cases) {
    const code = hostRequestCode(requestId, thumb);
    assert.equal(code, referenceHostRequestCode(requestId, thumb));
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  }

  for (const addr of ['User@Example.COM', '  alice+tag@sub.domain.org  ', '测试@Example.com']) {
    assert.equal(hostRequestAddressDigest(addr), referenceAddressDigest(addr));
  }
  assert.equal(hostRequestAddressDigest('Alice@Example.com'), hostRequestAddressDigest('  alice@example.com '));

  assert.equal(maskHostRequestAddress('taylor@example.com'), 't***@example.com');
  assert.equal(maskHostRequestAddress('a@b.co'), 'a***@b.co');
  assert.equal(maskHostRequestAddress('a@b@c.com'), 'a***@c.com');
  assert.equal(maskHostRequestAddress('@example.com'), '***');
  assert.equal(maskHostRequestAddress('no-at-sign'), '***');
  assert.equal(maskHostRequestAddress(''), '***');
});

test('parseRelayHostRequest validates fields, detects tampered thumbprint/pubkey, and parses list responses safely', () => {
  const validWire = makeWireRequest();
  const parsed = parseRelayHostRequest(validWire);
  assert.ok(parsed);
  assert.equal(parsed.requestId, validWire.requestId);
  assert.equal(parsed.status, 'pending');
  assert.equal(parsed.thumbprintVerified, true);
  assert.equal(parsed.computedThumbprint, validWire.hostKeyThumbprint);
  assert.equal(
    parsed.verificationCode,
    referenceHostRequestCode(validWire.requestId, validWire.hostKeyThumbprint)
  );
  assert.equal(verifiedHostRequestCode(parsed), parsed.verificationCode);
  assert.equal(parsed.observedLabel, 'San Francisco, US · Cloudflare, Inc.');

  // Tampered hostKeyThumbprint -> keeps request visible with thumbprintVerified=false & verificationCode=''
  const tamperedThumb = parseRelayHostRequest(
    makeWireRequest({ hostKeyThumbprint: 'tampered_thumbprint_value_0000000000000000000' })
  );
  assert.ok(tamperedThumb);
  assert.equal(tamperedThumb.thumbprintVerified, false);
  assert.equal(tamperedThumb.verificationCode, '');
  assert.notEqual(tamperedThumb.computedThumbprint, null);
  assert.equal(verifiedHostRequestCode(tamperedThumb), null);

  // Tampered / unparseable public key -> computedThumbprint=null, thumbprintVerified=false, verificationCode=''
  const badPubKey = parseRelayHostRequest(
    makeWireRequest({
      environmentPublicKey: '-----BEGIN PUBLIC KEY-----\n%%%invalid%%%\n-----END PUBLIC KEY-----',
      hostKeyThumbprint: 'claimed_thumbprint'
    })
  );
  assert.ok(badPubKey);
  assert.equal(badPubKey.computedThumbprint, null);
  assert.equal(badPubKey.thumbprintVerified, false);
  assert.equal(badPubKey.verificationCode, '');
  assert.equal(verifiedHostRequestCode(badPubKey), null);

  // Invalid requestId / status / reported rejected
  assert.equal(parseRelayHostRequest(makeWireRequest({ requestId: 'bad_id' })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({ requestId: 'hr_short' })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({ requestId: 'hr_' + 'a'.repeat(65) })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({ status: 'unknown_status' })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({ environmentId: '   ' })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({ reported: null })), undefined);
  assert.equal(parseRelayHostRequest(makeWireRequest({
    reported: { hostName: '', platform: 'darwin', arch: 'arm64', version: '1.0.0' }
  })), undefined);

  // parseRelayHostRequestsResponse skips malformed entries cleanly
  const list = parseRelayHostRequestsResponse({
    requests: [
      validWire,
      { requestId: 'invalid' },
      null,
      makeWireRequest({ requestId: 'hr_9999888877776666', status: 'approved' })
    ]
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].requestId, validWire.requestId);
  assert.equal(list[1].status, 'approved');
  assert.deepEqual(parseRelayHostRequestsResponse({}), []);
});

test('buildApproveHostRequestPayload enforces verified + pending invariants', () => {
  const valid = parseRelayHostRequest(makeWireRequest());
  assert.ok(valid);
  assert.deepEqual(buildApproveHostRequestPayload(valid), {
    hostKeyThumbprint: valid.computedThumbprint
  });

  // Tampered thumbprint must throw
  const tampered = parseRelayHostRequest(makeWireRequest({ hostKeyThumbprint: 'wrong_thumb' }));
  assert.ok(tampered);
  assert.throws(() => buildApproveHostRequestPayload(tampered));

  // Forged thumbprintVerified=true with mismatched key must still throw
  assert.throws(() => buildApproveHostRequestPayload({
    ...tampered,
    thumbprintVerified: true
  }));

  // Non-pending statuses must throw
  for (const status of ['approved', 'linked', 'rejected', 'cancelled', 'expired']) {
    const nonPending = parseRelayHostRequest(makeWireRequest({ status }));
    assert.ok(nonPending);
    assert.throws(() => buildApproveHostRequestPayload(nonPending), `Expected throw for status ${status}`);
  }
});

test('hostRequestObservedLabel formats combinations cleanly and never leaks unexpected IP fields', () => {
  assert.equal(hostRequestObservedLabel(null), '');
  assert.equal(hostRequestObservedLabel(undefined), '');
  assert.equal(hostRequestObservedLabel({ country: null, city: null, asOrganization: null }), '');
  assert.equal(
    hostRequestObservedLabel({ country: 'JP', city: 'Tokyo', asOrganization: 'NTT' }),
    'Tokyo, JP · NTT'
  );
  assert.equal(
    hostRequestObservedLabel({ country: 'JP', city: 'Tokyo', asOrganization: null }),
    'Tokyo, JP'
  );
  assert.equal(
    hostRequestObservedLabel({ country: 'DE', city: null, asOrganization: 'Hetzner' }),
    'DE · Hetzner'
  );
  assert.equal(
    hostRequestObservedLabel({ country: null, city: null, asOrganization: 'Cloudflare' }),
    'Cloudflare'
  );

  // Unexpected IP fields on raw wire object must be stripped and never appear in observed or observedLabel
  const withIp = parseRelayHostRequest(makeWireRequest({
    observed: {
      country: 'SG',
      city: 'Singapore',
      asOrganization: 'DigitalOcean',
      ip: '203.0.113.42',
      clientIp: '198.51.100.7',
      remoteAddress: '2001:db8::1'
    }
  }));
  assert.ok(withIp);
  assert.equal(withIp.observedLabel, 'Singapore, SG · DigitalOcean');
  assert.ok(!withIp.observedLabel.includes('203.0.113.42'));
  assert.ok(!withIp.observedLabel.includes('198.51.100.7'));
  assert.ok(!JSON.stringify(withIp.observed).includes('203.0.113.42'));

  assert.equal(
    hostRequestObservedLabel({
      country: 'GB',
      city: 'London',
      asOrganization: null,
      ip: '192.0.2.99'
    }),
    'London, GB'
  );
});

test('relayHostRequestErrorMessage maps all 4 upstream error codes and 3 invalid reasons', () => {
  const invalidProof = relayHostRequestErrorMessage(400, 'host_request_invalid', 'invalid_proof');
  const invalidAddress = relayHostRequestErrorMessage(400, 'host_request_invalid', 'invalid_address');
  const keyMismatch = relayHostRequestErrorMessage(400, 'host_request_invalid', 'key_mismatch');
  assert.ok(invalidProof.includes('签名证明'));
  assert.ok(invalidAddress.includes('邮箱'));
  assert.ok(keyMismatch.includes('指纹'));
  assert.notEqual(invalidProof, invalidAddress);
  assert.notEqual(invalidAddress, keyMismatch);

  const notFound = relayHostRequestErrorMessage(404, 'host_request_not_found', '');
  assert.ok(notFound.includes('未找到'));

  for (const status of ['pending', 'approved', 'linked', 'rejected', 'cancelled', 'expired']) {
    const conflict = relayHostRequestErrorMessage(409, 'host_request_conflict', '', status);
    assert.ok(conflict.includes(relayHostRequestStatusLabel(status)), `Expected localized status for ${status}`);
  }

  const rateLimited = relayHostRequestErrorMessage(429, 'host_request_rate_limited', '');
  assert.ok(rateLimited.includes('过多'));
});

test('RelayHostRequests.ts has zero Node/Web Crypto/TextEncoder/BigInt dependencies and imports only ./Wire', async () => {
  const src = await readFile(new URL('../entry/src/main/ets/protocol/RelayHostRequests.ts', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const imports = [...codeOnly.matchAll(/^\s*import\s+.+?\s+from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./Wire']);
  assert.equal(/\bTextEncoder\b|\bBigInt\b|\bsubtle\b|\bcreateHash\b|\bBuffer\b/.test(codeOnly), false);
  assert.equal(/\d+n\b/.test(codeOnly), false);
});

test('HostRequestsPanel.ets enforces security labels, danger guard, and lifecycle safety', async () => {
  const src = await readFile(new URL('../entry/src/main/ets/components/HostRequestsPanel.ets', import.meta.url), 'utf8');
  assert.ok(src.includes('主机自报（未经核验）'));
  assert.ok(src.includes('网络观测来源：'));
  assert.ok(src.includes('主机公钥与指纹不匹配，请拒绝此请求'));
  assert.ok(src.includes('aboutToAppear'));
  assert.ok(src.includes('aboutToDisappear'));
  assert.ok(src.includes('private alive: boolean = false'));
  assert.ok(src.includes('req.thumbprintVerified'));
  assert.equal(/\bany\b/.test(src.replace(/\/\/.*$/gm, '')), false);
});
