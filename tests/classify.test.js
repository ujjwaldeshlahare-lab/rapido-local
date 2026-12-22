import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, parseList, classifyItem } from '../public/classify.js';

test('pasted lists: name, price and optional discount', () => {
  const { items, skipped } = parseList('Hair spa, 1999, 20%\nKids haircut 699\nGlobal colour – ₹3,499 – 25% off\nKeratin\t4999\t30\n3 month membership 4999 10\nPedicure Rs 799/-\nno price here');
  assert.deepEqual(items.map(i => [i.name, i.price, i.discount]), [
    ['Hair spa', 1999, 20], ['Kids haircut', 699, null], ['Global colour', 3499, 25], ['Keratin', 4999, 30], ['3 month membership', 4999, 10], ['Pedicure', 799, null],
  ]);
  assert.deepEqual(skipped, ['no price here']);
});

test('headings steer the category', () => {
  const { items } = parseList('Men:\nHaircut 300\nBeard trim, 150');
  assert.deepEqual(items.map(i => classifyItem(i, 'salons')), [{ group: 'Men', section: 'Haircut' }, { group: 'Men', section: 'Beard & shave' }]);
});

test('salon items land in sensible categories', () => {
  const cases = { "Men's haircut": 'Men', 'Women haircut': 'Women', 'Kids haircut': 'Kids', 'Root touch up': 'Hair', 'Gel polish': 'Nails', 'Classic pedicure': 'Nails',
    'Full arms rica wax': 'Waxing', 'Eyebrow threading': 'Waxing', 'O3 facial': 'Skin', 'Body polish': 'Body & massage', 'Bridal makeup': 'Makeup', 'Hair spa + haircut combo': 'Packages' };
  for (const [name, group] of Object.entries(cases)) assert.equal(classify(name, 'salons').group, group, name);
  assert.equal(classify('Cappuccino', 'food').section, 'Coffee');
  assert.equal(classify('Yoga class', 'fitness').group, 'Classes');
  assert.equal(classify('Something unusual', 'salons').group, 'Services');
});
