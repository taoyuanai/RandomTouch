/* 微信内容安全异步回调（消息推送）。
 * 平台配置：消息推送 URL = https://你的域名/api/v1/sec/callback，数据格式 JSON。
 * 需要 WX_CALLBACK_TOKEN；安全模式另需 WX_CALLBACK_AES_KEY。
 */
const express = require('express');
const config = require('../config');
const { pool } = require('../db');
const {
  verifySignature, verifyEncryptedSignature, decryptMessage, parseMediaEvent,
} = require('../services/wxCallback');

const router = express.Router();

function reply(res, status, text) {
  res.status(status).type('text/plain').send(text);
}

async function applyMediaResult({ traceId, suggest }) {
  const [[task]] = await pool.query(
    'SELECT * FROM sec_media_tasks WHERE trace_id = ?', [traceId]
  );
  if (!task) return false;

  const now = Date.now();
  await pool.query(
    'UPDATE sec_media_tasks SET status = ?, updated_ts = ? WHERE trace_id = ?',
    [suggest, now, traceId]
  );
  if (task.kind === 'stamp') {
    await pool.query('UPDATE stamps SET sec_media = ? WHERE id = ?', [suggest, task.ref_id]);
  } else if (task.kind === 'cover' && suggest === 'risky') {
    // 封面违规：整份投稿退回，运营可在 set_reviews 看到 rejected
    await pool.query(
      "UPDATE set_reviews SET status = 'rejected' WHERE id = ? AND status = 'reviewing'",
      [task.ref_id]
    );
  }
  return true;
}

/* 微信后台配置消息推送时的 URL 验证（GET）：验签后原样返回 echostr */
router.get('/callback', (req, res) => {
  const q = req.query || {};
  const { token, aesKey } = config.wxCallback;
  if (!token) return reply(res, 503, 'callback not configured');

  let echo = String(q.echostr || '');
  if (q.encrypt_type === 'aes' || q.msg_signature) {
    const ok = verifyEncryptedSignature({
      token, timestamp: q.timestamp, nonce: q.nonce, encrypt: echo, msgSignature: q.msg_signature,
    });
    if (!ok) return reply(res, 401, 'invalid signature');
    if (!aesKey) return reply(res, 503, 'aes key not configured');
    try {
      const dec = decryptMessage(echo, aesKey);
      if (config.wx.appid && dec.appid !== config.wx.appid) return reply(res, 401, 'appid mismatch');
      echo = dec.msg;
    } catch (e) {
      return reply(res, 400, 'decrypt failed');
    }
  } else {
    const ok = verifySignature({
      token, timestamp: q.timestamp, nonce: q.nonce, signature: q.signature,
    });
    if (!ok) return reply(res, 401, 'invalid signature');
  }
  return reply(res, 200, echo);
});

router.post('/callback', async (req, res) => {
  const q = req.query || {};
  const { token, aesKey } = config.wxCallback;
  if (!token) return reply(res, 503, 'callback not configured');

  let body = req.body;
  const encrypted = q.encrypt_type === 'aes' || (body && (body.Encrypt || body.encrypt));
  if (encrypted) {
    const encrypt = (body && (body.Encrypt || body.encrypt)) || '';
    const ok = verifyEncryptedSignature({
      token, timestamp: q.timestamp, nonce: q.nonce, encrypt, msgSignature: q.msg_signature,
    });
    if (!ok) return reply(res, 401, 'invalid signature');
    if (!aesKey) return reply(res, 503, 'aes key not configured');
    let dec;
    try {
      dec = decryptMessage(encrypt, aesKey);
    } catch (e) {
      return reply(res, 400, 'decrypt failed');
    }
    if (config.wx.appid && dec.appid !== config.wx.appid) return reply(res, 401, 'appid mismatch');
    body = dec.msg;
  } else {
    const ok = verifySignature({
      token, timestamp: q.timestamp, nonce: q.nonce, signature: q.signature,
    });
    if (!ok) return reply(res, 401, 'invalid signature');
  }

  const event = parseMediaEvent(body);
  if (event && event.traceId) {
    try {
      await applyMediaResult(event);
    } catch (e) {
      console.error('[sec] media callback failed', e && e.message ? e.message : e);
      return reply(res, 500, 'retry');
    }
  }
  return reply(res, 200, 'success');
});

module.exports = router;
