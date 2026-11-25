#!/usr/bin/env node
/* 投稿审核 CLI（运营在服务器执行）。
 *
 * 用法：
 *   node scripts/review.js list [reviewing|approved|rejected]
 *   node scripts/review.js approve <reviewId>
 *   node scripts/review.js reject <reviewId> [--reason=文案]
 */
const { listReviews, approveReview, rejectReview } = require('../src/services/reviewAdmin');
const { pool } = require('../src/db');

function arg(name) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : '';
}

(async () => {
  const cmd = process.argv[2] || 'list';
  let out;
  if (cmd === 'list') {
    out = await listReviews(process.argv[3] || 'reviewing');
  } else if (cmd === 'approve') {
    out = await approveReview(process.argv[3]);
  } else if (cmd === 'reject') {
    out = await rejectReview(process.argv[3], arg('reason'));
  } else {
    throw new Error('未知命令：' + cmd);
  }
  console.log(JSON.stringify(out, null, 2));
})().catch(err => {
  console.error('[review] 失败:', err && err.message ? err.message : err);
  process.exitCode = 1;
}).finally(async () => {
  try { await pool.end(); } catch (e) { /* ignore */ }
});
