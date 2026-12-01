const test = require('node:test');
const assert = require('node:assert');
const { validateContent } = require('../src/services/contentRules');

function content(over) {
  return Object.assign({
    title: '云图鉴',
    covT: '云图鉴',
    cat: 'mood',
    type: 'collect',
    price: 0,
    trial: 0,
    pool: Array.from({ length: 8 }, (_, i) => ({ w: '云' + i, b: '解释 ' + i })),
  }, over || {});
}

test('合法运营内容', () => {
  assert.deepEqual(validateContent(content()), []);
});

test('标题/短名/分类/类型', () => {
  const errs = validateContent(content({ title: '一二三四五六七八九十一二三', covT: '一二三四五六七', cat: 'x', type: 'x' }));
  assert.ok(errs.includes('title'));
  assert.ok(errs.includes('covT'));
  assert.ok(errs.includes('cat=x'));
  assert.ok(errs.includes('type'));
});

test('卡池数量与卡片字段', () => {
  const errs = validateContent(content({ pool: [{ w: '一', b: '' }] }));
  assert.ok(errs.some(e => e.startsWith('pool=')));
  assert.ok(errs.some(e => e.includes('pool[0].b')));
});

test('付费需试抽 / 知识类需免责声明', () => {
  const errs = validateContent(content({ price: 1.9, trial: 0 }));
  assert.ok(errs.includes('trial'));
  const know = validateContent(content({ cat: 'know' }));
  assert.ok(know.some(e => e.includes('disclaimer')));
});

test('题眼范围与免责声明长度', () => {
  const errs = validateContent(content({ signatureIdx: 99, disclaimer: '这是一段超过二十个字的免责声明内容需要被拦住' }));
  assert.ok(errs.includes('signatureIdx'));
  assert.ok(errs.includes('disclaimer 超长'));
});
