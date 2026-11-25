/* 微信消息推送验签 / 解密（内容安全异步回调）。
 * 支持明文模式（signature）与安全模式（msg_signature + AES-256-CBC）。
 */
const crypto = require('crypto');

function sha1(parts) {
  return crypto.createHash('sha1')
    .update(parts.filter(v => v != null).map(String).sort().join(''))
    .digest('hex');
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function verifySignature({ token, timestamp, nonce, signature }) {
  if (!token || !signature || !timestamp || !nonce) return false;
  return safeEqual(sha1([token, timestamp, nonce]), signature);
}

function verifyEncryptedSignature({ token, timestamp, nonce, encrypt, msgSignature }) {
  if (!token || !msgSignature || !timestamp || !nonce || !encrypt) return false;
  return safeEqual(sha1([token, timestamp, nonce, encrypt]), msgSignature);
}

/* EncodingAESKey 为 43 位 base64（补一个 = 后为 32 字节）。
 * 明文结构：random(16) + msg_len(4) + msg + appid，PKCS#7 填充。 */
function decryptMessage(encrypt, aesKeyB64) {
  const key = Buffer.from(String(aesKeyB64 || '') + '=', 'base64');
  if (key.length !== 32) throw new Error('invalid EncodingAESKey');
  const iv = key.slice(0, 16);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  decipher.setAutoPadding(false);
  let buf = Buffer.concat([
    decipher.update(Buffer.from(String(encrypt || ''), 'base64')),
    decipher.final(),
  ]);
  const pad = buf[buf.length - 1];
  if (!pad || pad > 32) throw new Error('invalid padding');
  buf = buf.slice(0, buf.length - pad);
  const len = buf.readUInt32BE(16);
  const msg = buf.slice(20, 20 + len).toString('utf8');
  const appid = buf.slice(20 + len).toString('utf8');
  return { msg, appid };
}

function parseBody(body) {
  if (!body) return null;
  if (typeof body === 'string') {
    try { return JSON.parse(body); } catch (e) { return null; }
  }
  return body;
}

/* 只处理 wxa_media_check；suggest: pass / review / risky → pass / pending / risky */
function parseMediaEvent(body) {
  const msg = parseBody(body);
  if (!msg) return null;
  const event = msg.Event || msg.event;
  if (event !== 'wxa_media_check') return null;
  const traceId = String(msg.trace_id || msg.traceId || '');
  const raw = (msg.result && msg.result.suggest)
    || (Number(msg.isrisky) === 1 ? 'risky' : Number(msg.isrisky) === 0 ? 'pass' : '');
  const suggest = raw === 'risky' ? 'risky' : raw === 'pass' ? 'pass' : 'pending';
  return { traceId, suggest };
}

module.exports = {
  sha1, verifySignature, verifyEncryptedSignature, decryptMessage, parseMediaEvent,
};
