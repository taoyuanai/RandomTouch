#!/usr/bin/env node
/* 运营内容导入（生产/测试）：读取 validate-content 同规则的 JSON 并写入 sets/set_cards。
 *
 * 用法：
 *   node scripts/import-content.js <目录|文件.json...> [--dry-run]
 *
 * 约定：
 * - JSON 可带 id；不带则自动分配。
 * - 仅更新内容字段，不清空 likes / earn / total_drawn 等运营数据。
 * - 卡池会被整体替换（idx 从 0 重新编号）；建议在开服前或下架窗口执行。
 */
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const time = require('../src/services/time');
const { validateContent } = require('../src/services/contentRules');

function collectFiles(args) {
  const out = [];
  args.forEach(p => {
    const abs = path.resolve(p);
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      fs.readdirSync(abs).filter(f => f.endsWith('.json')).sort()
        .forEach(f => out.push(path.join(abs, f)));
    } else {
      out.push(abs);
    }
  });
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const dryRun = argv.includes('--dry-run');
  const files = collectFiles(argv.filter(a => !a.startsWith('--')));
  if (!files.length) throw new Error('请提供内容目录或 JSON 文件');

  const items = files.map(f => {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    const errs = validateContent(j);
    if (errs.length) throw new Error(`${f} 校验失败：${errs.join(', ')}`);
    return { file: f, j };
  });

  console.log(`[content] ${items.length} 个文件校验通过${dryRun ? '（dry-run）' : ''}`);
  if (dryRun) return;

  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port,
    user: config.db.user, password: config.db.password, database: config.db.database,
    charset: 'utf8mb4', decimalNumbers: true, dateStrings: true, timezone: '+08:00',
  });
  const now = Date.now();
  let nextId = 0;
  try {
    const [[maxRow]] = await conn.query('SELECT COALESCE(MAX(id), 0) AS maxId FROM sets');
    nextId = Number(maxRow.maxId) + 1;

    await conn.beginTransaction();
    for (const { j } of items) {
      const creatorName = String(j.creator || '运营').slice(0, 64);
      await conn.query(
        'INSERT IGNORE INTO creators (name, user_id, base_fans, created_at) VALUES (?, NULL, 0, ?)',
        [creatorName, now]
      );
      const [[creator]] = await conn.query('SELECT id FROM creators WHERE name = ?', [creatorName]);

      const id = Number(j.id) > 0 ? Number(j.id) : nextId++;
      nextId = Math.max(nextId, id + 1);
      const pool = j.pool || [];
      const sig = j.signatureIdx != null ? Number(j.signatureIdx) : -1;
      const dateText = String(j.date || time.todayMD(now)).slice(0, 8);
      const releasedAt = time.mdToDateKey(j.date, now) || time.todayKey(now);

      await conn.query(
        `INSERT INTO sets
          (id, title, cov_t, cov_s, cover, cover_image, cat, type, price, trial, \`count\`,
           signature_idx, signature_note, intro, creator_id, heat, released_at, date_text,
           disclaimer, likes, status, total_drawn, earn, buyers, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE
           title=VALUES(title), cov_t=VALUES(cov_t), cov_s=VALUES(cov_s),
           cover=VALUES(cover), cover_image=VALUES(cover_image), cat=VALUES(cat),
           type=VALUES(type), price=VALUES(price), trial=VALUES(trial), \`count\`=VALUES(\`count\`),
           signature_idx=VALUES(signature_idx), signature_note=VALUES(signature_note),
           intro=VALUES(intro), creator_id=VALUES(creator_id), heat=VALUES(heat),
           released_at=VALUES(released_at), date_text=VALUES(date_text),
           disclaimer=VALUES(disclaimer), status='published'`,
        [id, String(j.title).slice(0, 64), String(j.covT).slice(0, 32), String(j.covS || '').slice(0, 128),
          String(j.cover || 'c1').slice(0, 8), String(j.coverImage || '').slice(0, 512),
          j.cat, j.type, Number(j.price || 0), Number(j.trial || 0), pool.length,
          sig, String(j.signatureNote || '').slice(0, 64), String(j.intro || ''),
          creator.id, Number(j.heat || 0), releasedAt, dateText,
          String(j.disclaimer || '').slice(0, 64), 0, 'published', 0, 0, 0, now]
      );

      await conn.query('DELETE FROM set_cards WHERE set_id = ?', [id]);
      for (let i = 0; i < pool.length; i++) {
        await conn.query(
          'INSERT INTO set_cards (set_id, idx, w, b) VALUES (?,?,?,?)',
          [id, i, String(pool[i].w).slice(0, 64), String(pool[i].b)]
        );
      }
    }
    await conn.commit();
    console.log(`[content] 已导入 ${items.length} 个卡集（最大 id ${nextId - 1}）`);
  } catch (err) {
    try { await conn.rollback(); } catch (e) { /* ignore */ }
    throw err;
  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error('[content] 失败:', err && err.message ? err.message : err);
  process.exit(1);
});
