import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteOrder, offerSummary, allServices, merchantNet, unlockFee, DEFAULT_UNLOCK } from '../server/pricing.js';

import seedMenu from '../data/seed/care-wellness-menu.js';
const menu = structuredClone(seedMenu);
const care = { discountPct: 40, partPct: 25, taxStatus: 'registered', gstPct: 5, menu };
const svc = name => allServices(menu).find(s => s.name === name);

test('CaRE menu has all 214 services and Balayage is price on request', () => {
  assert.equal(allServices(menu).length, 214);
  assert.equal(svc('Balayage').priceOnRequest, true);
});

test('flat 40% off, 5% GST; ₹99 unlock fee taken off the store bill', () => {
  const q = quoteOrder(care, [{ serviceId: svc('Kids haircut').id, variantId: '0', quantity: 1 }]);
  assert.equal(q.subtotal, 419);          // 699 × 0.6 = 419.4 → 419
  assert.equal(q.gst, 20.95);
  assert.equal(q.total, 439.95);
  assert.equal(q.dueNow, 99);
  assert.equal(q.dueAtStore, 340.95);     // 439.95 − 99
  assert.equal(q.savings, 280);
});

test('unlock fee rule: ≤ ₹1,000 → ₹99 · ₹1,001–₹1,999 → 10% · ≥ ₹2,000 → ₹199', () => {
  const cases = [[50, 50], [400, 99], [1000, 99], [1001, 100], [1234, 123], [1500, 150], [1994, 199], [1999, 199], [2000, 199], [9000, 199]];
  for (const [value, fee] of cases) assert.equal(unlockFee(value), fee, `₹${value}`);
  assert.equal(unlockFee(50, { mode: 'extra' }), 99); // "extra" mode adds the fee on top, so it isn't capped at the order value
});

test('fee is worked out on the whole order; "extra" mode leaves the store bill untouched', () => {
  const m = { discountPct: 0, taxStatus: 'unregistered', gstPct: null, menu: { groups: [{ name: 'Hair', sections: [{ name: 'Spa', services: [
    { id: 'x', name: 'Hair spa', variants: [{ id: '0', label: '', regularPrice: 800 }] },
  ] }] }] } };
  const q = quoteOrder(m, [{ serviceId: 'x', variantId: '0', quantity: 2 }]); // ₹1,600 → 10% = ₹160
  assert.deepEqual([q.total, q.dueNow, q.dueAtStore, q.feeMode], [1600, 160, 1440, 'deduct']);
  const q2 = quoteOrder(m, [{ serviceId: 'x', variantId: '0', quantity: 3 }], { ...DEFAULT_UNLOCK, mode: 'extra' }); // ₹2,400 → ₹199
  assert.deepEqual([q2.dueNow, q2.dueAtStore], [199, 2400]);
});

test('hair-length option and parts add up', () => {
  const q = quoteOrder(care, [{ serviceId: svc('Botox').id, variantId: '2', quantity: 1 }, { serviceId: svc('Eyebrows').id, variantId: '0', quantity: 1 }]);
  assert.equal(q.lines[0].variantLabel, 'Long');
  assert.equal(Math.round((q.dueNow + q.dueAtStore) * 100), Math.round(q.total * 100));
});

test('unregistered merchants get no GST line', () => {
  const q = quoteOrder({ ...care, taxStatus: 'unregistered', gstPct: null }, [{ serviceId: svc('Kids haircut').id, variantId: '0', quantity: 2 }]);
  assert.equal(q.showGst, false);
  assert.equal(q.gst, 0);
  assert.equal(q.total, 838);
});

test('rejects tampered or invalid lines', () => {
  const id = svc('Kids haircut').id;
  assert.throws(() => quoteOrder(care, [{ serviceId: id, variantId: '0', quantity: 1, price: 1 }]));
  assert.throws(() => quoteOrder(care, [{ serviceId: id, variantId: '0', quantity: 1 }, { serviceId: id, variantId: '0', quantity: 1 }]));
  assert.throws(() => quoteOrder(care, [{ serviceId: id, variantId: '9', quantity: 1 }]));
  assert.throws(() => quoteOrder(care, [{ serviceId: id, variantId: '0', quantity: 0 }]));
  assert.throws(() => quoteOrder(care, [{ serviceId: svc('Balayage').id, variantId: '0', quantity: 1 }]));
});

test('offer summary drives the listing sticker', () => {
  const s = offerSummary(care);
  assert.deepEqual([s.hasOffers, s.flat, s.maxPct, s.serviceCount], [true, true, 40, 214]);
  assert.equal(s.fromPrice, 41); // Nail art per stone ₹69 → ₹41
});

test('merchant net from discount or net rate', () => {
  assert.equal(merchantNet({ merchantOffer: { type: 'discount', value: 50 }, variants: [{}] }, { regularPrice: 500 }), 250);
  assert.equal(merchantNet({ merchantOffer: { type: 'net', value: 300 }, variants: [{}] }, { regularPrice: 500 }), 300);
});

test('distance ignores missing or 0,0 locations', async () => {
  const { distanceKm } = await import('../server/util.js');
  assert.equal(distanceKm({ lat: 12.91, lng: 77.64 }, { lat: 0, lng: 0 }), null);
  assert.equal(distanceKm({ lat: 12.91, lng: 77.64 }, { lat: null, lng: null }), null);
  assert.ok(distanceKm({ lat: 12.91, lng: 77.64 }, { lat: 12.93, lng: 77.62 }) < 5);
});

test('prices that already include GST add nothing on top', () => {
  const s = allServices(menu).find(x => !x.priceOnRequest && x.variants[0].regularPrice === 1000) || allServices(menu).find(x => !x.priceOnRequest);
  const items = [{ serviceId: s.id, variantId: s.variants[0].id, quantity: 1 }];
  const ex = quoteOrder(care, items), inc = quoteOrder({ ...care, pricesInclGst: true }, items);
  assert.equal(ex.total, ex.subtotal + ex.gst);
  assert.equal(inc.total, inc.subtotal);
  assert.equal(inc.gstIncluded, true);
  assert.ok(inc.gst > 0 && inc.gst < ex.gst);
});
