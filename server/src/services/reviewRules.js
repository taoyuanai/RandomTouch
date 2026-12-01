/* 投稿审核规则（纯函数，无 DB/微信依赖，便于单测）。 */
const CATS = ['food', 'work', 'city', 'mood', 'life', 'bond', 'muse', 'walk', 'know'];
const TYPES = ['collect', 'resident'];
const PRICE_TIERS = [0, 0.9, 1.9, 2.9, 3.9, 5.9];

function cardDone(c) {
  return !!(c && String(c.w || '').trim() && String(c.b || '').trim());
}

/* 与客户端 validateCraft 对齐，并补充服务端边界。 */
function validateDraft(d) {
  const errs = [];
  if (!d || typeof d !== 'object') return ['草稿内容为空'];
  const title = String(d.title || '').trim();
  const intro = String(d.intro || '').trim();
  if (title.length < 2) errs.push('标题至少 2 个字');
  if (title.length > 32) errs.push('标题最多 32 个字');
  if (intro.length < 10) errs.push('简介至少 10 个字');
  if (intro.length > 500) errs.push('简介最多 500 个字');
  if (!String(d.coverImage || '').trim()) errs.push('缺少封面');
  if (!CATS.includes(d.cat)) errs.push('分类不合法');
  if (!TYPES.includes(d.type)) errs.push('类型不合法');
  if (!PRICE_TIERS.includes(Number(d.price))) errs.push('价格不在允许档位内');
  if (Number(d.price) > 0 && Number(d.trial) !== 1) errs.push('付费卡集需要 1 张试抽');
  const pool = Array.isArray(d.pool) ? d.pool : [];
  const complete = pool.filter(cardDone);
  if (complete.length < 8) errs.push(`完整卡至少 8 张（现在 ${complete.length} 张）`);
  if (pool.length > 40) errs.push('卡池最多 40 张');
  if (pool.some(c => String(c.w || '').trim().length > 24)) errs.push('卡面词最多 24 个字');
  const sig = d.signatureIdx != null ? Number(d.signatureIdx) : -1;
  if (sig < -1 || sig >= pool.length) errs.push('题眼位置不合法');
  if (String(d.signatureNote || '').length > 64) errs.push('题眼附言最多 64 个字');
  return errs;
}

module.exports = { CATS, TYPES, cardDone, validateDraft };
