/* 运营审核后台：/admin（页面）+ /admin/api/*（需 ADMIN_TOKEN）。
 * 不依赖小程序登录态；生产通过 Nginx HTTPS 暴露。
 */
const express = require('express');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { asyncHandler } = require('../http/respond');
const { listReviews, approveReview, rejectReview } = require('../services/reviewAdmin');

const router = express.Router();

function tokenOk(req) {
  const want = String(config.adminToken || '');
  const got = String(req.get('x-admin-token') || '');
  if (!want || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

function requireAdmin(req, res, next) {
  if (!config.adminToken) {
    return res.status(503).json({ ok: false, message: 'ADMIN_TOKEN 未配置' });
  }
  if (!tokenOk(req)) {
    return res.status(401).json({ ok: false, message: '管理员令牌无效' });
  }
  next();
}

/* 页面本身不含数据；数据接口必须带令牌 */
router.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../../admin/index.html'));
});

router.get('/api/reviews', requireAdmin, asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'reviewing');
  const items = await listReviews(status);
  res.json({ ok: true, status, items });
}));

router.post('/api/reviews/:id/approve', requireAdmin, asyncHandler(async (req, res) => {
  const out = await approveReview(req.params.id);
  res.json({ ok: true, ...out });
}));

router.post('/api/reviews/:id/reject', requireAdmin, asyncHandler(async (req, res) => {
  const reason = String((req.body && req.body.reason) || '未通过审核').slice(0, 200);
  const out = await rejectReview(req.params.id, reason);
  res.json({ ok: true, ...out });
}));

module.exports = router;
