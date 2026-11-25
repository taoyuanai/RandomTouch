#!/usr/bin/env node
/* 每日提醒发送（cron / systemd timer 每 10 分钟执行一次）。
 * 依赖 .env：WX_APPID / WX_SECRET / WX_TMPL_REMIND / WX_TMPL_REMIND_DATA。
 * 同一用户同一天最多发送一条；已抽卡、未订阅、未开启提醒的用户会被跳过。
 */
const { sendDueReminders } = require('../src/services/remind');
const { pool } = require('../src/db');
const { redis } = require('../src/redis');

(async () => {
  const out = await sendDueReminders();
  console.log('[remind]', JSON.stringify(out));
})().catch(err => {
  console.error('[remind] 失败:', err && err.message ? err.message : err);
  process.exitCode = 1;
}).finally(async () => {
  try { await pool.end(); } catch (e) { /* ignore */ }
  try { redis.quit(); } catch (e) { /* ignore */ }
});
