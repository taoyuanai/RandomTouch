/* 投稿审核（运营 CLI）：list / approve / reject。
 * 审核通过后才把 set_reviews.payload 落成正式 sets + set_cards。
 */
const { pool, withTx } = require('../db');
const time = require('./time');
const { signedUrl } = require('./cos');
const { CATS, validateDraft } = require('./reviewRules');

function parse(v) {
  if (!v) return {};
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return {}; }
}

async function listReviews(status = 'reviewing') {
  const st = ['reviewing', 'approved', 'rejected'].includes(status) ? status : 'reviewing';
  const [rows] = await pool.query(
    `SELECT r.id, r.user_id, r.payload, r.status, r.submitted_ts, r.submitted_text,
            u.nickname, u.openid
       FROM set_reviews r
       LEFT JOIN users u ON u.id = r.user_id
      WHERE r.status = ?
      ORDER BY r.id ASC`,
    [st]
  );
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [secRows] = await pool.query(
    `SELECT ref_id, status FROM sec_media_tasks
      WHERE kind = 'cover' AND ref_id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  const secMap = {};
  secRows.forEach(r => { secMap[Number(r.ref_id)] = r.status; });
  return Promise.all(rows.map(async r => {
    const p = parse(r.payload);
    return {
      id: r.id,
      userId: r.user_id,
      nickname: r.nickname || '',
      openid: r.openid || '',
      status: r.status,
      submitted: r.submitted_text || '',
      coverSec: secMap[Number(r.id)] || '',
      title: p.title || '',
      intro: p.intro || '',
      cat: p.cat,
      type: p.type,
      price: p.price,
      trial: p.trial,
      coverImage: p.coverImage ? await signedUrl(p.coverImage) : '',
      pool: p.pool || [],
      rejectReason: p.rejectReason || '',
    };
  }));
}

async function creatorFor(conn, user) {
  const [[u]] = await conn.query('SELECT nickname FROM users WHERE id = ?', [user.userId]);
  let name = String((u && u.nickname) || '').trim().slice(0, 64) || `创作者${user.userId}`;
  let [[creator]] = await conn.query('SELECT * FROM creators WHERE name = ?', [name]);
  if (creator && creator.user_id && Number(creator.user_id) !== Number(user.userId)) {
    name = `${name.slice(0, 56)}#${user.userId}`;
    [[creator]] = await conn.query('SELECT * FROM creators WHERE name = ?', [name]);
  }
  if (!creator) {
    const [ins] = await conn.query(
      'INSERT INTO creators (name, user_id, base_fans, created_at) VALUES (?,?,0,?)',
      [name, user.userId, Date.now()]
    );
    [[creator]] = await conn.query('SELECT * FROM creators WHERE id = ?', [ins.insertId]);
  } else if (!creator.user_id) {
    await conn.query('UPDATE creators SET user_id = ? WHERE id = ?', [user.userId, creator.id]);
    creator.user_id = user.userId;
  }
  return creator;
}

async function approveReview(reviewId) {
  const id = Number(reviewId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('review id 不合法');
  return withTx(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT * FROM set_reviews WHERE id = ? FOR UPDATE', [id]
    );
    if (!row) throw new Error('审核记录不存在');
    if (row.status !== 'reviewing') throw new Error(`当前状态为 ${row.status}，不能通过`);

    const draft = parse(row.payload);
    const errs = validateDraft(draft);
    if (errs.length) throw new Error('校验未通过：' + errs.join('；'));

    const creator = await creatorFor(conn, { userId: row.user_id });
    const [[maxRow]] = await conn.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM sets');
    const setId = Number(maxRow.maxId) + 1;
    const now = Date.now();
    const title = String(draft.title).trim();
    const count = draft.pool.length;
    const sig = draft.signatureIdx != null ? Number(draft.signatureIdx) : -1;
    // 知识类必须带免责声明：创作者编辑器没有该字段，审核通过时补默认文案
    const disclaimer = String(draft.disclaimer || '').trim()
      || (draft.cat === 'know' ? '内容仅供轻松阅读，不构成专业建议' : '');

    await conn.query(
      `INSERT INTO sets
        (id, title, cov_t, cov_s, cover, cover_image, cat, type, price, trial, \`count\`,
         signature_idx, signature_note, intro, creator_id, heat, released_at, date_text,
         disclaimer, likes, status, total_drawn, earn, buyers, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [setId, title, title.slice(0, 32), '', 'c1', String(draft.coverImage || ''),
        draft.cat, draft.type, Number(draft.price || 0), Number(draft.trial || 0), count,
        sig, String(draft.signatureNote || '').slice(0, 64),
        String(draft.intro || ''), creator.id, 0, time.todayKey(now), time.todayMD(now),
        disclaimer.slice(0, 64), 0, 'published', 0, 0, 0, now]
    );

    for (let i = 0; i < draft.pool.length; i++) {
      const c = draft.pool[i];
      await conn.query(
        'INSERT INTO set_cards (set_id, idx, w, b) VALUES (?,?,?,?)',
        [setId, i, String(c.w || '').trim().slice(0, 64), String(c.b || '')]
      );
    }

    await conn.query(
      "UPDATE set_reviews SET status = 'approved' WHERE id = ?", [id]
    );
    return { reviewId: id, setId, title };
  });
}

async function rejectReview(reviewId, reason) {
  const id = Number(reviewId);
  if (!Number.isInteger(id) || id <= 0) throw new Error('review id 不合法');
  return withTx(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT * FROM set_reviews WHERE id = ? FOR UPDATE', [id]
    );
    if (!row) throw new Error('审核记录不存在');
    if (row.status !== 'reviewing') throw new Error(`当前状态为 ${row.status}，不能驳回`);
    const payload = parse(row.payload);
    payload.rejectReason = String(reason || '未通过审核').slice(0, 200);
    await conn.query(
      "UPDATE set_reviews SET status = 'rejected', payload = ? WHERE id = ?",
      [JSON.stringify(payload), id]
    );
    return { reviewId: id, status: 'rejected' };
  });
}

module.exports = { CATS, validateDraft, listReviews, approveReview, rejectReview };
