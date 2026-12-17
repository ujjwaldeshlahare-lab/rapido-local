import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { quoteOrder, offerSummary, allServices, merchantNet } from '../server/pricing.js';

import seedMenu from '../data/seed/care-wellness-menu.js';
const menu = structuredClone(seedMenu);
const care = { discountPct: 40, partPct: 25, taxStatus: 'registered', gstPct: 5, menu };
const svc = name => allServices(menu).find(s => s.name === name);

test('CaRE menu has all 214 services and Balayage is price on request', () => {
  assert.equal(allServices(menu).length, 214);
  assert.equal(svc('Balayage').priceOnRequest, true);
});

test('flat 40% off, 5% GST; booking falls back to 25% when the merchant shared no rate', () => {
  const q = quoteOrder(care, [{ serviceId: svc('Kids haircut').id, variantId: '0', quantity: 1 }]);
  assert.equal(q.subtotal, 419);          // 699 × 0.6 = 419.4 → 419
  assert.equal(q.gst, 20.95);
  assert.equal(q.total, 439.95);
  assert.equal(q.bookingBasis, 'percent');
  assert.equal(q.dueNow, 105);            // ceil(419 × 25%)
  assert.equal(q.dueAtStore, 334.95);
  assert.equal(q.savings, 280);
});

test('booking amount = customer price − merchant rate; the rest is paid at the store', () => {
  // ₹1,000 service the customer buys for ₹1,000 after discount; merchant rate ₹900 → Rapido ₹100 online, ₹900 at store
  const m = { discountPct: 0, partPct: 25, taxStatus: 'unregistered', gstPct: null, menu: { groups: [{ name: 'Hair', sections: [{ name: 'Spa', services: [
    { id: 'x', name: 'Hair spa', variants: [{ id: '0', label: '', regularPrice: 1000 }], merchantOffer: { type: 'net', value: 900 } },
    { id: 'y', name: 'Facial', variants: [{ id: '0', label: '', regularPrice: 2000 }], merchantOffer: { type: 'discount', value: 30 }, discountPct: 20 },
  ] }] }] } };
  const q = quoteOrder(m, [{ serviceId: 'x', variantId: '0', quantity: 1 }]);
  assert.deepEqual([q.total, q.dueNow, q.dueAtStore, q.bookingBasis], [1000, 100, 900, 'rate']);
  const q2 = quoteOrder(m, [{ serviceId: 'y', variantId: '0', quantity: 2 }]);
  assert.deepEqual([q2.subtotal, q2.dueNow, q2.dueAtStore], [3200, 400, 2800]); // 1600 − 1400 = 200 × 2
});

test('a service with no booking amount cannot be booked', () => {
  const m = { discountPct: 10, partPct: 25, taxStatus: 'unregistered', menu: { groups: [{ name: 'H', sections: [{ name: 'S', services: [
    { id: 'x', name: 'Cut', variants: [{ id: '0', label: '', regularPrice: 1000 }], merchantOffer: { type: 'net', value: 900 } }] }] }] } };
  assert.throws(() => quoteOrder(m, [{ serviceId: 'x', variantId: '0', quantity: 1 }]), /Booking not available/);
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
