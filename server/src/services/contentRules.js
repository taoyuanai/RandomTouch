/* 运营内容 JSON 校验（与 tools/validate-content.js 规则一致，纯函数）。 */
const CATS = ['food', 'work', 'city', 'mood', 'life', 'bond', 'muse', 'walk', 'know'];
const PRICE_TIERS = [0, 0.9, 1.9, 2.9, 3.9, 5.9];

function validateContent(j) {
  const errs = [];
  if (!j || typeof j !== 'object') return ['内容不是对象'];
  if (!j.title || String(j.title).length > 12) errs.push('title');
  if (!j.covT || String(j.covT).length > 6) errs.push('covT');
  if (!CATS.includes(j.cat)) errs.push('cat=' + j.cat);
  if (!['collect', 'resident'].includes(j.type)) errs.push('type');
  if (!PRICE_TIERS.includes(Number(j.price))) errs.push('price');
  if (Number(j.price) > 0 && !(Number(j.trial) >= 1)) errs.push('trial');
  if (!Array.isArray(j.pool) || j.pool.length < 8 || j.pool.length > 40) {
    errs.push('pool=' + ((j.pool || []).length));
  }
  if (j.count != null && Number(j.count) !== (j.pool || []).length) errs.push('count != pool');
  (j.pool || []).forEach((c, i) => {
    if (!c || !c.w || String(c.w).length > 8) errs.push(`pool[${i}].w`);
    if (!c || !c.b || !String(c.b).trim()) errs.push(`pool[${i}].b`);
  });
  if (j.signatureIdx != null && (j.signatureIdx < 0 || j.signatureIdx >= (j.pool || []).length)) {
    errs.push('signatureIdx');
  }
  if (j.cat === 'know' && !(j.disclaimer && String(j.disclaimer).trim())) errs.push('know 需 disclaimer');
  if (j.disclaimer && String(j.disclaimer).length > 20) errs.push('disclaimer 超长');
  return errs;
}

module.exports = { CATS, validateContent };
