const test = require('node:test');
const assert = require('node:assert');
const { validateDraft } = require('../src/services/reviewRules');

function draft(over) {
  return Object.assign({
    title: '多云的下午',
    intro: '把今天的云和心情装进八张卡里，慢慢抽。',
    coverImage: 'https://cdn.example.com/cover.jpg',
    cat: 'mood',
    type: 'collect',
    price: 0,
    trial: 0,
    signatureIdx: 0,
    signatureNote: '',
    pool: Array.from({ length: 8 }, (_, i) => ({ w: '词' + i, b: '一句解释 ' + i })),
  }, over || {});
}

test('合法草稿', () => {
  assert.deepEqual(validateDraft(draft()), []);
});

test('缺封面 / 简介过短 / 完整卡不足', () => {
  const errs = validateDraft(draft({ coverImage: '', intro: '太短', pool: draft().pool.slice(0, 7) }));
  assert.ok(errs.some(e => e.includes('封面')));
  assert.ok(errs.some(e => e.includes('简介')));
  assert.ok(errs.some(e => e.includes('完整卡')));
});

test('分类 / 类型 / 价格规则', () => {
  const errs = validateDraft(draft({ cat: 'unknown', type: 'x', price: 12, trial: 0 }));
  assert.ok(errs.some(e => e.includes('分类')));
  assert.ok(errs.some(e => e.includes('类型')));
  assert.ok(errs.some(e => e.includes('试抽')));
});

test('卡面长度与题眼范围', () => {
  const pool = draft().pool;
  pool[0].w = '这个卡面词明显超过了二十四个字的上限应该被审核规则拦住';
  const errs = validateDraft(draft({ pool, signatureIdx: 99 }));
  assert.ok(errs.some(e => e.includes('24')));
  assert.ok(errs.some(e => e.includes('题眼')));
});

test('超过 40 张不允许', () => {
  const pool = Array.from({ length: 41 }, (_, i) => ({ w: '词' + i, b: '解释 ' + i }));
  const errs = validateDraft(draft({ pool, signatureIdx: -1 }));
  assert.ok(errs.some(e => e.includes('40')));
});
