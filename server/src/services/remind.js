/* 每日抽卡提醒：定时任务调用，向已授权且今日未抽的用户发订阅消息。
 * 幂等：remind_logs(user_id, day_key) 唯一键保证一天最多一条。
 * 模板字段由 WX_TMPL_REMIND / WX_TMPL_REMIND_DATA 配置；未配置则跳过。
 */
const axios = require('axios');
const config = require('../config');
const { pool } = require('../db');
const { getAccessToken } = require('./session');
const time = require('./time');

const WINDOW_MIN = 10;

function pad(n) { return String(n).padStart(2, '0'); }

function hhmm(ts) {
  const d = new Date(ts + 8 * 3600000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function minutesOf(str) {
  const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function inWindow(target, current, windowMin) {
  const a = minutesOf(target);
  const b = minutesOf(current);
  if (a == null || b == null) return false;
  const diff = Math.abs(a - b);
  return Math.min(diff, 1440 - diff) <= windowMin;
}

async function sendOne(token, row) {
  /* 模板：打卡提醒
   * 温馨提醒 thing3 / 提醒时间 time10 / 打卡人 thing11 */
  const data = Object.assign({}, config.wx.tmplRemindData || {});
  data.thing3 = { value: '今天还没抽卡，来抽一张吧' };
  data.time10 = { value: row.time_text || '21:00' };
  data.thing11 = { value: String(row.nickname || '你').slice(0, 20) };

  const resp = await axios.post(
    `https://api.weixin.qq.com/cgi-bin/message/subscribe/send?access_token=${encodeURIComponent(token)}`,
    {
      touser: row.openid,
      template_id: config.wx.tmplRemind,
      page: 'pages/home/index',
      data,
      miniprogram_state: config.isProd ? 'formal' : 'trial',
      lang: 'zh_CN',
    },
    { timeout: 8000, validateStatus: () => true }
  );
  const body = resp.data || {};
  return {
    errcode: Number(body.errcode || 0),
    errmsg: String(body.errmsg || ''),
  };
}

async function sendDueReminders({ now = Date.now() } = {}) {
  if (!config.wx.tmplRemind || !config.wx.appid || !config.wx.secret) {
    return { ok: false, skipped: 'remind_template_not_configured', sent: 0, failed: 0 };
  }

  const day = time.todayKey(now);
  const current = hhmm(now);
  const [rows] = await pool.query(
    `SELECT r.user_id, r.time_text, u.openid, u.nickname
       FROM remind_auth r
       JOIN users u ON u.id = r.user_id
      WHERE r.enabled = 1
        AND EXISTS (SELECT 1 FROM user_set_progress p WHERE p.user_id = r.user_id)
        AND NOT EXISTS (SELECT 1 FROM draw_logs d WHERE d.user_id = r.user_id AND d.day_key = ?)
        AND NOT EXISTS (SELECT 1 FROM remind_logs l WHERE l.user_id = r.user_id AND l.day_key = ?)`,
    [day, day]
  );

  const due = rows.filter(r => inWindow(r.time_text, current, WINDOW_MIN));
  if (!due.length) return { ok: true, day, current, due: 0, sent: 0, failed: 0 };

  const token = await getAccessToken();
  let sent = 0, failed = 0;
  for (const row of due) {
    let out;
    try {
      out = await sendOne(token, row);
    } catch (e) {
      out = { errcode: -1, errmsg: String(e && e.message || e) };
    }
    if (out.errcode === 0) sent++; else failed++;
    await pool.query(
      `INSERT IGNORE INTO remind_logs (user_id, day_key, sent_ts, errcode, errmsg)
       VALUES (?,?,?,?,?)`,
      [row.user_id, day, Date.now(), out.errcode, out.errmsg.slice(0, 255)]
    );
  }
  return { ok: true, day, current, due: due.length, sent, failed };
}

module.exports = { sendDueReminders, inWindow, hhmm };
