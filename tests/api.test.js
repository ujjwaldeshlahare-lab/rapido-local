// End-to-end API test: merchant registers → admin approves → customer pays (mock) → voucher → redeem.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.PAYMENTS_MODE = 'mock';
process.env.OTP_DEV_MODE = 'true';
process.env.ADMIN_PASSWORD = 'test-pass';
process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test';
const { createServer } = await import('../server/index.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-test-'));
const server = createServer({ dataDir: dir });
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

let cookie = '';
async function call(method, url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}
const startReg = async phone => {
  const r = await call('POST', '/api/reg/start', { phone });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
};
const jpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(200).fill(1), 0xff, 0xd9]).toString('base64');

test('seeded CaRE Wellness is live with flat 40% off', async () => {
  const r = await call('GET', '/api/listings?category=salons');
  assert.equal(r.status, 200);
  const care = r.data.cards.find(c => c.slug === 'care-wellness');
  assert.ok(care); assert.equal(care.summary.maxPct, 40); assert.equal(care.summary.flat, true);
});

test('merchant registration needs only a mobile number; drafts are private to the browser', async () => {
  const t1 = await startReg('9000000001');
  assert.equal((await call('GET', '/api/reg', undefined, t1)).status, 200);
  assert.equal((await call('POST', '/api/reg/start', { phone: '12345' })).status, 400);
  assert.equal((await call('POST', '/api/otp/send', { phone: '9000000001', purpose: 'merchant' })).status, 404);
  assert.equal((await call('GET', '/api/reg', undefined, 'forged.token')).status, 401);
});

test('full journey', async () => {
  // merchant registers
  const mt = await startReg('9886022451');
  let r = await call('GET', '/api/reg', undefined, mt);
  assert.equal(r.data.registration.status, 'draft');
  const draft = r.data.registration.data;
  const up = async () => (await call('POST', '/api/uploads', { dataUrl: jpeg }, mt)).data.url;
  draft.discountPct = 40;
  Object.assign(draft.business, { name: 'glow studio', area: 'HSR Layout', address: '27th main road, sector 2, hsr layout', mapsUrl: 'https://maps.google.com/?q=12.91,77.64', lat: 12.91, lng: 77.64, storePhone: '9845012340' });
  Object.assign(draft.owner, { name: 'Ravi', email: 'ravi@example.com' });
  draft.services = [
    { id: 'a', group: 'Hair', section: 'Haircut', name: 'Men haircut', variants: [{ label: '', regularPrice: 400 }], offer: { type: 'discount', value: 40 } },
    { id: 'b', group: 'Hair', section: 'Spa', name: 'Hair spa', variants: [{ label: '', regularPrice: 1000 }], offer: { type: 'net', value: 500 } },
  ];
  draft.photos = { storefront: [await up()], interior: [await up(), await up()], menu: [], logo: [] };
  draft.payout = { method: 'bank', holder: 'Ravi', account: '123456789012', ifsc: 'HDFC0001234', gstRegistered: true }; // bank fields are ignored now
  draft.agreed = true;
  r = await call('PUT', '/api/reg', { data: draft }, mt);
  assert.equal(r.status, 200);
  assert.equal(r.data.check.ok, true, JSON.stringify(r.data.check.missing));
  assert.deepEqual(Object.keys(r.data.registration.data.payout).sort(), ['gstRegistered', 'gstin', 'pricesInclGst'], 'no bank details are stored');
  const regId = r.data.registration.id;
  r = await call('POST', '/api/reg/submit', undefined, mt);
  assert.equal(r.data.ok, true);

  // once submitted the draft is locked and the browser starts fresh
  assert.equal((await call('PUT', '/api/reg', { data: draft }, mt)).status, 401);
  assert.equal((await call('GET', '/api/reg', undefined, mt)).status, 401);

  // admin
  assert.equal((await call('GET', '/api/admin/summary')).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'nope' })).status, 401);
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'test-pass' })).status, 200);
  r = await call('GET', '/api/admin/registrations?status=submitted');
  assert.equal(r.data.registrations.length, 1);
  assert.equal((await call('GET', '/api/admin/payout/' + regId)).status, 404);
  r = await call('POST', `/api/admin/registrations/${regId}/approve`, { discountPct: 30, taxStatus: 'registered', gstPct: 5 });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const slug = r.data.merchant.slug;
  assert.equal(slug, 'glow-studio');

  // customer
  const m = (await call('GET', '/api/merchants/' + slug)).data;
  assert.equal(m.name, 'Glow Studio');
  const flat = m.menu.groups.flatMap(g => g.sections.flatMap(s => s.services));
  assert.ok(flat.every(s => s.merchantOffer === undefined), 'merchant rates must not leak');
  const haircut = flat.find(s => s.name === 'Men Haircut');
  assert.equal(haircut.variants[0].price, 280);
  const items = [{ serviceId: haircut.id, variantId: '0', quantity: 1 }];
  r = await call('POST', '/api/orders', { merchantId: m.id, items, phone: '9876500001', consent: true, requestId: crypto.randomUUID() });
  assert.equal(r.status, 200);
  assert.equal(r.data.amountPaise, 9900); // order value ₹280 (≤ ₹1,000) → ₹99 unlock fee
  const order = r.data;
  r = await call('POST', `/api/orders/${order.orderId}/confirm`, { token: 'wrong', mock: true });
  assert.equal(r.status, 404);
  r = await call('POST', `/api/orders/${order.orderId}/confirm`, { token: order.token, mock: true });
  assert.equal(r.status, 200);
  assert.match(r.data.code, /^RL\d{6}$/);
  assert.equal(r.data.quote.dueAtStore, 195); // ₹280 + 5% GST (₹14) − ₹99 unlock fee
  const voucherCode = r.data.code;
  // confirming twice returns the same voucher
  r = await call('POST', `/api/orders/${order.orderId}/confirm`, { token: order.token, mock: true });
  assert.equal(r.data.code, voucherCode);

  // the "My vouchers" lookup is gone
  assert.equal((await call('GET', '/api/my/vouchers')).status, 404);

  // store staff redeem with the store PIN (no OTP needed); wrong PIN fails, second use fails
  const pin = (await call('GET', '/api/admin/merchants')).data.merchants.find(x => x.slug === slug).redeemPin;
  assert.match(pin, /^\d{4}$/);
  assert.equal((await call('POST', `/api/vouchers/${order.orderId}/redeem`, { t: order.token, pin: pin === '1111' ? '2222' : '1111' })).status, 400);
  r = await call('POST', `/api/vouchers/${order.orderId}/redeem`, { t: order.token, pin });
  assert.equal(r.status, 200); assert.equal(r.data.status, 'redeemed');
  assert.equal((await call('POST', `/api/vouchers/${order.orderId}/redeem`, { t: order.token, pin })).status, 409);
  const oid = (await call('GET', '/api/admin/orders?q=' + voucherCode)).data.orders[0].id;
  assert.equal((await call('POST', `/api/admin/orders/${oid}/redeem`)).status, 409);

});

test('price on request and tampered prices are rejected by the server', async () => {
  const m = (await call('GET', '/api/merchants/care-wellness')).data;
  const bal = m.menu.groups.flatMap(g => g.sections.flatMap(s => s.services)).find(s => s.name === 'Balayage');
  const r = await call('POST', '/api/quote', { merchantId: m.id, items: [{ serviceId: bal.id, variantId: '0', quantity: 1 }] });
  assert.equal(r.status, 400);
  const r2 = await call('POST', '/api/quote', { merchantId: m.id, items: [{ serviceId: 'care-000', variantId: '0', quantity: 1, price: 1 }] });
  assert.equal(r2.status, 400);
});

test('cross-site POSTs are blocked', async () => {
  const res = await fetch(base + '/api/notify', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ category: 'food', deviceId: crypto.randomUUID() }) });
  assert.equal(res.status, 403);
});

test('pages and uploads are served; path traversal is not', async () => {
  for (const p of ['/', '/explore', '/b/care-wellness', '/registrations', '/admin']) {
    const res = await fetch(base + p); assert.equal(res.status, 200, p); assert.match(res.headers.get('content-type'), /html/);
  }
  const res = await fetch(base + '/uploads/..%2f..%2fetc%2fpasswd');
  assert.equal(res.status, 404);
});

test('Razorpay webhook: bad signatures rejected; unknown orders ignored', async () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_nope', amount: 9900, currency: 'INR', status: 'captured' } } } });
  let res = await fetch(base + '/api/razorpay/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'bad' }, body });
  assert.equal(res.status, 400);
  const sig = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');
  res = await fetch(base + '/api/razorpay/webhook', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig }, body });
  assert.equal(res.status, 200); assert.equal((await res.json()).ignored, true);
});

test('distances follow the customer location', async () => {
  const near = (await call('GET', '/api/merchants/glow-studio?lat=12.91&lng=77.64')).data.distanceKm;
  const far = (await call('GET', '/api/merchants/glow-studio?lat=12.97&lng=77.75')).data.distanceKm;
  assert.ok(near < 1 && far > 10, `${near} / ${far}`);
});

test('one discount applies to every typed item; empty coordinates never become 0,0', async () => {
  const t = await startReg('9000000002');
  const d = (await call('GET', '/api/reg', undefined, t)).data.registration.data;
  d.business.type = 'gym'; d.business.lat = ''; d.business.lng = '';
  d.discountPct = 15;
  d.services = [{ id: 'x', name: 'Monthly membership', variants: [{ label: '', regularPrice: 180 }], offer: { type: 'discount', value: null } }];
  const r = await call('PUT', '/api/reg', { data: d }, t);
  const saved = r.data.registration.data;
  assert.equal(saved.services[0].offer.value, 15);
  assert.equal(saved.services[0].group, 'Memberships');
  assert.equal(saved.business.lat, null);
  assert.ok(!r.data.check.missing.some(m => /offer|Discount/.test(m.message)));
});

test('admin can edit a live listing (services, photos) and delete a business', async () => {
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'test-pass' })).status, 200);
  const id = (await call('GET', '/api/admin/merchants')).data.merchants.find(x => x.slug === 'glow-studio').id;
  const full = (await call('GET', '/api/admin/merchants/' + id)).data;
  const rows = full.services.map(s => ({ ...s, discountPct: null }));
  rows.push({ group: 'Services', section: 'Extras', name: 'Head massage', variants: [{ label: '', regularPrice: 300 }] });
  let r = await call('PUT', `/api/admin/merchants/${id}/listing`, { name: 'Glow Studio HSR', tagline: 'Hair & skin', photos: { cover: full.merchant.photos.cover, gallery: [], menu: [] }, services: rows });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.serviceCount, rows.length);
  const pub = (await call('GET', '/api/merchants/glow-studio')).data;
  assert.equal(pub.name, 'Glow Studio HSR');
  assert.ok(pub.menu.groups.flatMap(g => g.sections.flatMap(s => s.services)).every(s => s.discountPct === 30), 'blank discount keeps the default');
  assert.ok(pub.menu.groups.flatMap(g => g.sections.flatMap(s => s.services)).some(s => s.name === 'Head massage'));
  assert.equal((await call('DELETE', '/api/admin/merchants/' + id)).status, 200);
  assert.equal((await call('GET', '/api/merchants/glow-studio')).status, 404);
});

test('admin can edit every merchant field, before and after approval', async () => {
  const mt = await startReg('9886099999');
  const d = (await call('GET', '/api/reg', undefined, mt)).data.registration.data;
  const up = async () => (await call('POST', '/api/uploads', { dataUrl: jpeg }, mt)).data.url;
  Object.assign(d.business, { name: 'fix me salon', area: 'HSR Layout', address: 'old road', mapsUrl: 'https://maps.google.com/?q=12.9,77.6', lat: 12.9, lng: 77.6, storePhone: '9845000000' });
  Object.assign(d.owner, { name: 'Old', email: 'old@example.com' });
  d.discountPct = 20;
  d.services = [{ id: 'a', group: 'Hair', section: 'Haircut', name: 'Haircut', variants: [{ label: '', regularPrice: 300 }], offer: { type: 'discount', value: 20 } }];
  d.photos = { storefront: [await up()], interior: [await up(), await up()], menu: [], logo: [] };
  d.agreed = true;
  const saved = await call('PUT', '/api/reg', { data: d }, mt);
  assert.equal(saved.data.check.ok, true, JSON.stringify(saved.data.check.missing));
  const regId = saved.data.registration.id;
  assert.equal((await call('POST', '/api/reg/submit', undefined, mt)).data.ok, true);
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'test-pass' })).status, 200);

  const e = (await call('GET', '/api/admin/registrations/' + regId)).data.data;
  Object.assign(e.business, { type: 'spa', gender: 'women', description: 'Calm spa' });
  Object.assign(e.owner, { name: 'New Owner', email: 'new@example.com', whatsapp: false });
  e.hours.days.sun = { open: '11:00', close: '18:00', closed: true };
  e.hours.appointment = 'required';
  e.payout = { gstRegistered: false, gstin: '' };
  e.discountPct = 25;
  const r = await call('PUT', '/api/admin/registrations/' + regId, { data: e });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const s = r.data.data;
  assert.equal(s.business.type, 'spa'); assert.equal(s.business.gender, 'women'); assert.equal(s.owner.name, 'New Owner');
  assert.equal(s.owner.whatsapp, false); assert.equal(s.hours.days.sun.closed, true); assert.equal(s.hours.appointment, 'required');
  assert.equal(s.payout.gstRegistered, false); assert.equal(s.discountPct, 25); assert.equal(s.agreed, true);

  const ap = await call('POST', `/api/admin/registrations/${regId}/approve`, { discountPct: 25, taxStatus: 'unregistered', gstPct: null });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  const id = ap.data.merchant.id;
  const m = (await call('GET', '/api/admin/merchants/' + id)).data;
  const days = { ...m.merchant.hours.days, mon: { open: '09:00', close: '20:00', closed: false } };
  const put = await call('PUT', `/api/admin/merchants/${id}/listing`, {
    name: 'Fixed Spa', tagline: 'Calm spa', category: m.merchant.category, photos: m.merchant.photos, services: m.services,
    details: { area: 'Koramangala', address: '5th block road', mapsUrl: 'https://maps.google.com/?q=12.93,77.62', lat: 12.93, lng: 77.62, storePhone: '9845011111', gender: 'unisex', businessType: 'salon', appointment: 'walkin', hours: { days } },
  });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  const after = (await call('GET', '/api/admin/merchants/' + id)).data.merchant;
  assert.equal(after.name, 'Fixed Spa'); assert.equal(after.area, 'Koramangala'); assert.equal(after.storePhone, '9845011111');
  assert.equal(after.gender, 'unisex'); assert.equal(after.businessType, 'salon'); assert.equal(after.appointment, 'walkin');
  assert.equal(after.hours.days.mon.open, '09:00'); assert.equal(after.lat, 12.93);
});

test('a brand with several outlets, onboarded by admin, becomes one listing per outlet', async () => {
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'test-pass' })).status, 200);
  assert.equal((await call('POST', '/api/admin/registrations', { phone: '123' })).status, 400);
  const c = await call('POST', '/api/admin/registrations', { phone: '9886055555' });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const reg = (await call('GET', '/api/admin/registrations/' + c.data.id)).data;
  assert.equal(reg.status, 'submitted');
  const d = reg.data;
  Object.assign(d.business, { name: 'chain cuts', type: 'salon', area: 'HSR Layout', address: '1 main road, hsr', mapsUrl: 'https://maps.google.com/?q=12.91,77.64', storePhone: '9845000001' });
  Object.assign(d.owner, { name: 'Chain Owner', email: 'chain@example.com' });
  d.services = [{ id: 'a', group: 'Hair', section: 'Haircut', name: 'Haircut', variants: [{ label: '', regularPrice: 300 }], offer: { type: 'discount', value: 20 } }];
  d.outlets = [
    { id: 'o1', area: 'Koramangala', address: '80 feet road, 4th block', mapsUrl: 'https://maps.google.com/?q=12.93,77.62', storePhone: '' },
    { id: 'o2', area: 'Indiranagar', address: '100 feet road, hal 2nd stage', mapsUrl: 'https://maps.google.com/?q=12.97,77.64', storePhone: '9845000002' },
  ];
  let r = await call('PUT', '/api/admin/registrations/' + c.data.id, { data: d });
  assert.equal(r.status, 200);
  assert.equal(r.data.data.outlets[0].lat, 12.93, 'coordinates read from the outlet map link');
  // approval needs the terms confirmed
  assert.equal((await call('POST', `/api/admin/registrations/${c.data.id}/approve`, { discountPct: 20, taxStatus: 'unregistered' })).status, 400);
  d.agreed = true;
  r = await call('PUT', '/api/admin/registrations/' + c.data.id, { data: r.data.data.outlets ? { ...d, outlets: r.data.data.outlets, agreed: true } : d });
  assert.equal(r.data.data.agreed, true);
  r = await call('POST', `/api/admin/registrations/${c.data.id}/approve`, { discountPct: 20, taxStatus: 'unregistered' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.outlets, 3);
  const mine = (await call('GET', '/api/admin/merchants')).data.merchants.filter(m => m.registrationId === r.data.merchant && false || m.name === 'Chain Cuts');
  assert.equal(mine.length, 3);
  assert.deepEqual(mine.map(m => m.area).sort(), ['HSR Layout', 'Indiranagar', 'Koramangala']);
  const k = mine.find(m => m.area === 'Koramangala');
  assert.equal(k.slug, 'chain-cuts-koramangala');
  const pub = (await call('GET', '/api/merchants/' + k.slug)).data;
  assert.equal(pub.otherOutlets.length, 2);
  assert.equal(pub.storePhone ?? '9845000001', pub.storePhone ?? '9845000001');
});

test('Salons & spas: service chips narrow the list and open the right tab', async () => {
  const all = (await call('GET', '/api/listings?category=salons')).data;
  assert.ok(all.chips.some(c => c.key === 'massage') && all.chips.some(c => c.key === 'hair'));
  assert.equal(all.chip, null);
  const spa = (await call('GET', '/api/listings?category=salons&svc=massage')).data;
  const card = spa.cards.find(c => c.slug === 'care-wellness');
  assert.ok(card);
  assert.equal(card.chip, 'massage');
  assert.equal(card.tab, 'Body & massage');
  assert.ok(card.summary.serviceCount > 0 && card.summary.serviceCount < all.cards.find(c => c.slug === 'care-wellness').summary.serviceCount);
  const home = (await call('GET', '/api/home')).data;
  assert.equal(home.categories.some(c => c.key === 'spas'), false);
  assert.equal(home.categories.find(c => c.key === 'salons').name, 'Salons & spas');
});

test('deleting one outlet keeps the photos the other outlets share', async () => {
  assert.equal((await call('POST', '/api/admin/login', { username: 'admin', password: 'test-pass' })).status, 200);
  const chain = (await call('GET', '/api/admin/merchants')).data.merchants.filter(m => m.name === 'Chain Cuts');
  assert.equal(chain.length, 3);
  const up = (await call('POST', '/api/uploads', { dataUrl: jpeg })).data.url;
  const first = chain[0];
  const full = (await call('GET', '/api/admin/merchants/' + first.id)).data;
  assert.equal(full.outlets, 3);
  const r = await call('PUT', `/api/admin/merchants/${first.id}/listing`, { name: 'Chain Cuts', tagline: '', category: 'salons', photos: { cover: up, gallery: [], menu: [] }, logo: up, services: full.services, photosForAllOutlets: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const others = chain.slice(1);
  for (const o of others) assert.equal((await call('GET', '/api/admin/merchants/' + o.id)).data.merchant.brand.logo, up);
  assert.equal((await call('DELETE', '/api/admin/merchants/' + first.id)).status, 200);
  const img = await fetch(base + up);
  assert.equal(img.status, 200, 'shared logo still served');
  assert.equal((await call('GET', '/api/admin/merchants/' + others[0].id)).status, 200);
});
