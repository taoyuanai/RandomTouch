const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const {
  sha1, verifySignature, verifyEncryptedSignature, decryptMessage, parseMediaEvent,
} = require('../src/services/wxCallback');

test('明文签名校验', () => {
  const token = 'rt-token';
  const timestamp = '1700000000';
  const nonce = 'abc123';
  const signature = sha1([token, timestamp, nonce]);
  assert.equal(verifySignature({ token, timestamp, nonce, signature }), true);
  assert.equal(verifySignature({ token, timestamp, nonce, signature: 'bad' }), false);
  assert.equal(verifySignature({ token: '', timestamp, nonce, signature }), false);
});

test('安全模式签名校验', () => {
  const token = 'rt-token';
  const timestamp = '1700000000';
  const nonce = 'abc123';
  const encrypt = 'ciphertext';
  const msgSignature = sha1([token, timestamp, nonce, encrypt]);
  assert.equal(verifyEncryptedSignature({ token, timestamp, nonce, encrypt, msgSignature }), true);
  assert.equal(verifyEncryptedSignature({ token, timestamp, nonce, encrypt: 'x', msgSignature }), false);
});

function encryptForTest(msg, appid) {
  const key = crypto.randomBytes(32);
  const iv = key.slice(0, 16);
  const msgBuf = Buffer.from(msg, 'utf8');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(msgBuf.length, 0);
  const raw = Buffer.concat([crypto.randomBytes(16), lenBuf, msgBuf, Buffer.from(appid, 'utf8')]);
  const padN = 32 - (raw.length % 32);
  const padded = Buffer.concat([raw, Buffer.alloc(padN, padN)]);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  cipher.setAutoPadding(false);
  const encrypted = Buffer.concat([cipher.update(padded), cipher.final()]).toString('base64');
  const aesKey = key.toString('base64').replace(/=+$/, '');
  return { encrypted, aesKey };
}

test('安全模式解密 + appid 校验', () => {
  const payload = JSON.stringify({ Event: 'wxa_media_check', trace_id: 't1', result: { suggest: 'pass' } });
  const { encrypted, aesKey } = encryptForTest(payload, 'wx-test-appid');
  assert.equal(aesKey.length, 43);
  const out = decryptMessage(encrypted, aesKey);
  assert.equal(out.msg, payload);
  assert.equal(out.appid, 'wx-test-appid');
  assert.throws(() => decryptMessage(encrypted, 'short'));
});

test('media 事件解析', () => {
  assert.deepEqual(
    parseMediaEvent({ Event: 'wxa_media_check', trace_id: 'a', result: { suggest: 'risky' } }),
    { traceId: 'a', suggest: 'risky' }
  );
  assert.deepEqual(
    parseMediaEvent({ Event: 'wxa_media_check', trace_id: 'b', result: { suggest: 'review' } }),
    { traceId: 'b', suggest: 'pending' }
  );
  assert.deepEqual(
    parseMediaEvent({ Event: 'wxa_media_check', trace_id: 'c', isrisky: 0 }),
    { traceId: 'c', suggest: 'pass' }
  );
  assert.equal(parseMediaEvent({ Event: 'other' }), null);
  assert.equal(parseMediaEvent('not-json'), null);
});
