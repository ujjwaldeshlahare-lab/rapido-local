// JSON API: public (customers), merchant (/registrations) and admin.
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { config } from './config.js';
import {
  HttpError, json, text, readJson, normPhone, maskPhone, newId, nowIso, randomHex, sha256,
  signToken, verifyToken, parseCookies, bearer, rateLimit, clientIp, slugify, properCase, toCsv,
} from './util.js';
import { CATEGORIES, CATEGORY_KEYS, SERVICE_GROUPS, AREAS, AREA_COORDS, BUSINESS_TYPES, GENDERED_TYPES, APPOINTMENT_RULES, DAYS } from './catalog.js';
import { quoteOrder, allServices, offerSummary } from './pricing.js';
import { loadMerchant, getMerchantBySlug, getMerchantById, liveMerchants, cardView, nearestFirst, SERVICE_CHIPS, chipsOf, publicView, rideLink } from './merchants.js';
import { createGatewayOrder, confirmPayment, paymentsMode } from './payments.js';
import { BLR_LOCALITIES } from './localities.js';
import { emptyDraft, cleanDraft, validateForSubmit, autoChecks, coordsFromMapsUrl, merchantFromRegistration, listingMenu, listingPhotos } from './registrations.js';

const routes = [];
const on = (method, pattern, handler) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });

/** Handles /api/* and returns a Response. ctx = { db, files } */
export async function handleApi(req, ctx) {
  const url = new URL(req.url);
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.re);
    if (!m) continue;
    if (req.method !== 'GET') checkOrigin(req, url);
    const res = { headers: {} }; // handlers may add response headers (e.g. Set-Cookie)
    const out = await r.handler({ req, res, url, params: m.groups || {}, ...ctx });
    return out instanceof Response ? out : json(200, out ?? {}, res.headers);
  }
  throw new HttpError(404, 'Not found.');
}

function checkOrigin(req, url) {
  const origin = req.headers.get('origin');
  if (!origin) return; // non-browser clients (tests, curl)
  const host = req.headers.get('x-forwarded-host') || url.host;
  const allowed = new Set([`http://${host}`, `https://${host}`]);
  if (config.siteUrl) allowed.add(config.siteUrl.replace(/\/$/, ''));
  if (!allowed.has(origin)) throw new HttpError(403, 'Not allowed.');
}

/** Customer location from ?lat=&lng= (used for distances), else the default centre. */
function fromQuery(url) {
  const lat = Number(url.searchParams.get('lat')), lng = Number(url.searchParams.get('lng'));
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && url.searchParams.get('lat') ? { lat, lng } : config.defaults.center;
}

const audit = async (db, actor, action, target, detail) =>
  await db.run('INSERT INTO audit_log (actor, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?)', actor, action, target || null, detail ? JSON.stringify(detail) : null, nowIso());

/* ───────────────────────── tokens ───────────────────────── */
// Merchants register with their mobile number only (no OTP, no login). Starting gives the browser a signed
// token for that one draft; it works only while the draft is unsubmitted. After submitting, the page resets.
const merchantToken = (rid, phone) => signToken({ purpose: 'merchant', rid, phone }, config.sessionSecret, 30 * 86400);
async function requireDraft(req, db) {
  const t = verifyToken(bearer(req), config.sessionSecret);
  if (!t || t.purpose !== 'merchant' || !t.rid) throw new HttpError(401, 'Please start again with your mobile number.');
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', t.rid);
  if (!r || r.status !== 'draft') throw new HttpError(401, 'This registration was already submitted. Our team will contact you.');
  return r;
}
function adminUser(req) {
  const t = verifyToken(parseCookies(req).rl_admin, config.sessionSecret);
  return t?.purpose === 'admin' ? t.user : null;
}
function requireAdmin(req) {
  const u = adminUser(req);
  if (!u) throw new HttpError(401, 'Admin sign-in required.');
  return u;
}

/* ───────────────────────── public ───────────────────────── */
on('GET', '/api/meta', async () => ({
  categories: CATEGORIES, groups: SERVICE_GROUPS, areas: AREAS, businessTypes: BUSINESS_TYPES, genderedTypes: GENDERED_TYPES, appointment: APPOINTMENT_RULES,
  passHours: config.defaults.voucherHours,
  payments: { mode: paymentsMode(), enabled: config.payments.serviceCheckoutEnabled, keyId: paymentsMode() === 'razorpay' ? config.payments.razorpayKeyId : null },
  city: config.defaults.city, defaultArea: config.defaults.defaultArea, center: config.defaults.center,
  areaCoords: AREA_COORDS, unlock: config.unlock, support: config.support,
}));

on('GET', '/api/home', async ({ db, url }) => {
  const live = await liveMerchants(db);
  const from = fromQuery(url);
  const waitingBy = Object.fromEntries((await db.all('SELECT category, COUNT(*) AS n FROM notify_signups GROUP BY category')).map(r => [r.category, r.n]));
  const rank = c => (c.summary?.hasOffers ? 0 : 1);
  const categories = CATEGORIES.map(c => {
    const ms = live.filter(m => m.category === c.key && m.type === 'pass');
    // Nearest businesses first, one card per chain; offers before "offers soon" only as a tie-break.
    const cards = nearestFirst(ms.map(m => cardView(m, from)));
    const maxPct = Math.max(0, ...cards.map(x => x.summary?.maxPct || 0));
    return { ...c, live: cards.length, maxPct, picks: cards.slice(0, 3), waiting: waitingBy[c.key] || 0 };
  });
  const boost = live.filter(m => m.type === 'boost').sort((a, b) => b.featured - a.featured)[0];
  const claimsToday = (await db.one("SELECT COUNT(*) AS n FROM orders WHERE state = 'paid' AND paid_at >= ?", new Date(Date.now() - 86400000).toISOString())).n;
  const passes = live.filter(m => m.type === 'pass' && offerSummary(m).hasOffers);
  const ticker = [
    'Salons', 'Spas', 'Nails', ...passes.slice(0, 3).map(m => { const s = offerSummary(m); return `${m.name} · ${s.flat ? 'flat' : 'up to'} ${s.maxPct}% off`; }),
    claimsToday > 0 ? `${claimsToday} booked today` : null, 'Ride there with Rapido', 'Cafés soon', 'Gyms soon',
  ].filter(Boolean);
  return { categories, boost: boost ? cardView(boost, from) : null, ticker, unlockGoal: config.defaults.unlockGoal };
});

on('GET', '/api/listings', async ({ db, url }) => {
  const cat = url.searchParams.get('category');
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const all = await liveMerchants(db);
  let list = all;
  if (cat && cat !== 'all') list = list.filter(m => m.category === cat);
  // Service chips (Salons & spas): which ones these businesses offer, and narrowing by one.
  const chipsHere = cat === 'salons' ? SERVICE_CHIPS.filter(c => list.some(m => chipsOf(m).includes(c.key))).map(({ key, name }) => ({ key, name })) : [];
  const chip = chipsHere.some(c => c.key === url.searchParams.get('svc')) ? url.searchParams.get('svc') : null;
  if (chip) list = list.filter(m => chipsOf(m).includes(chip));
  if (q) list = list.filter(m => [m.name, m.area, m.tagline, ...allServices(m.menu).map(s => s.name + ' ' + s.section)].join(' ').toLowerCase().includes(q));
  const from = fromQuery(url);
  const cards = nearestFirst(list.map(m => cardView(m, from, chip)));
  const liveCats = CATEGORIES.filter(c => all.some(m => m.category === c.key));
  return { cards, categories: liveCats, chips: chipsHere, chip };
});

on('GET', '/api/merchants/:slug', async ({ db, params, url }) => {
  const m = await getMerchantBySlug(db, params.slug);
  if (!m || m.status !== 'live') throw new HttpError(404, 'This business is not available.');
  const view = publicView(m, fromQuery(url));
  // Other live outlets of the same brand (registered together)
  if (m.registrationId) {
    const from = fromQuery(url);
    view.otherOutlets = (await db.all("SELECT * FROM merchants WHERE registration_id = ? AND id != ? AND status = 'live'", m.registrationId, m.id))
      .map(loadMerchant).map(o => ({ slug: o.slug, area: o.area, distanceKm: publicView(o, from).distanceKm }))
      .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999)).slice(0, 20);
  }
  return view;
});

on('POST', '/api/notify', async ({ req, db }) => {
  const b = await readJson(req, 2000);
  if (!CATEGORY_KEYS.includes(b.category)) throw new HttpError(400, 'Unknown category.');
  const contact = normPhone(b.phone) || (/^[a-f0-9-]{36}$/.test(b.deviceId || '') ? b.deviceId : null);
  if (!contact) throw new HttpError(400, 'Invalid request.');
  if (!await rateLimit(db, 'notify:' + clientIp(req), 30, 600000)) throw new HttpError(429, 'Too many requests.');
  await db.run('INSERT INTO notify_signups (category, contact, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING', b.category, contact, nowIso());
  const n = (await db.one('SELECT COUNT(*) AS n FROM notify_signups WHERE category = ?', b.category)).n;
  return { saved: true, waiting: n };
});

async function passMerchant(db, id) {
  const m = await getMerchantById(db, id);
  if (!m || m.status !== 'live' || m.type !== 'pass') throw new HttpError(404, 'This business is not available.');
  return m;
}
function quoteOr400(m, items) {
  try { return quoteOrder(m, items, config.unlock); } catch (e) { throw new HttpError(400, 'Please check your selection. ' + e.message + '.'); }
}

on('POST', '/api/quote', async ({ req, db }) => {
  const b = await readJson(req, 20000);
  const m = await passMerchant(db, b.merchantId);
  return quoteOr400(m, b.items);
});

const orderView = o => {
  const q = JSON.parse(o.quote);
  return {
    id: o.id, kind: o.kind, merchantId: o.merchant_id, merchantName: q.merchantName, merchantSlug: q.merchantSlug,
    code: o.voucher_code, status: o.voucher_status, state: o.state, phone: maskPhone(o.phone), name: o.customer_name,
    paidAt: o.paid_at, expiresAt: o.expires_at, redeemedAt: o.redeemed_at, quote: q, accessToken: o.access_token,
    rideLink: rideFromStored(q.rideLink),
  };
};
/** Passes saved before the Rapido ride link keep working: rebuild it from the stored coordinates. */
function rideFromStored(link) {
  if (!link) return null;
  const m = String(link).match(/(?:destination=|dropLat=)(-?\d+\.\d+)(?:,|&dropLng=)(-?\d+\.\d+)/);
  return m ? config.rideLinkTemplate.replace('{lat}', m[1]).replace('{lng}', m[2]).replace('{name}', '') : link;
}

on('POST', '/api/orders', async ({ req, db }) => {
  if (!config.payments.serviceCheckoutEnabled) throw new HttpError(503, 'Online payment is not available yet.');
  const b = await readJson(req, 20000);
  const phone = normPhone(b.phone);
  if (!phone) throw new HttpError(400, 'Enter a valid 10-digit mobile number.');
  if (b.consent !== true) throw new HttpError(400, 'Please accept the terms to continue.');
  if (!/^[a-f0-9-]{36}$/.test(b.requestId || '')) throw new HttpError(400, 'Invalid request.');
  if (!await rateLimit(db, 'order:' + clientIp(req), 20, 600000)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  const m = await passMerchant(db, b.merchantId);
  const quote = quoteOr400(m, b.items);
  const existing = await db.one('SELECT * FROM orders WHERE request_id = ?', b.requestId);
  if (existing) {
    if (existing.phone !== phone || existing.amount_paise !== quote.dueNowPaise) throw new HttpError(409, 'Start a new checkout.');
    return { orderId: existing.id, gatewayOrderId: existing.gateway_order_id, amountPaise: existing.amount_paise, token: existing.access_token, paid: existing.state === 'paid', quote };
  }
  const snapshot = { ...quote, merchantName: m.name, merchantSlug: m.slug, rideLink: rideLink(m), area: [m.address, m.area].filter(Boolean).join(', '), booking: m.appointment || 'preferred', storePhone: m.storePhone || '' };
  const { gatewayOrderId } = await createGatewayOrder(quote.dueNowPaise, b.requestId, { merchant: m.slug });
  const id = newId('ord_'), token = randomHex(24);
  await db.run(`INSERT INTO orders (id, request_id, kind, merchant_id, phone, payment_option, quote, amount_paise, gateway, gateway_order_id, access_token, state, created_at, attribution)
          VALUES (?, ?, 'service', ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?)`,
  id, b.requestId, m.id, phone, 'book', JSON.stringify(snapshot), quote.dueNowPaise, paymentsMode(), gatewayOrderId, token, nowIso(),
  JSON.stringify(typeof b.attribution === 'object' && b.attribution ? Object.fromEntries(Object.entries(b.attribution).slice(0, 6).map(([k, v]) => [String(k).slice(0, 30), String(v).slice(0, 120)])) : {}));
  return { orderId: id, gatewayOrderId, amountPaise: quote.dueNowPaise, token, paid: false, quote };
});

async function issueVoucher(db, orderId, paymentId, paidAt) {
  // Idempotent: only the first confirmation turns the order into a voucher. voucher_code is UNIQUE,
  // so a clash with another voucher just makes us try a new code.
  const expires = new Date(Date.parse(paidAt) + config.defaults.voucherHours * 3600000).toISOString();
  for (let i = 0; i < 20; i++) {
    const o = await db.one('SELECT * FROM orders WHERE id = ?', orderId);
    if (o.state === 'paid') return o;
    const code = 'RL' + String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    if (await db.one('SELECT 1 FROM orders WHERE voucher_code = ?', code)) continue;
    try {
      await db.run("UPDATE orders SET state = 'paid', payment_id = ?, paid_at = ?, expires_at = ?, voucher_code = ?, voucher_status = 'issued' WHERE id = ? AND state != 'paid'",
        paymentId, paidAt, expires, code, orderId);
    } catch (e) { if (/UNIQUE/i.test(String(e.message))) continue; throw e; }
  }
  const o = await db.one('SELECT * FROM orders WHERE id = ?', orderId);
  if (o.state === 'paid') return o;
  throw new HttpError(503, 'Payment received. Voucher creation needs support – please contact us.');
}

on('POST', '/api/orders/:id/confirm', async ({ req, db, params }) => {
  const b = await readJson(req, 5000);
  const o = await db.one('SELECT * FROM orders WHERE id = ?', params.id);
  if (!o || b.token !== o.access_token) throw new HttpError(404, 'Order not found.');
  if (o.state === 'paid') return orderView(o);
  let paid;
  try { paid = await confirmPayment(o, b); } catch (e) { throw new HttpError(409, e.message + '. If money was deducted, do not pay again – contact support with order ' + o.id + '.'); }
  return orderView(await issueVoucher(db, o.id, paid.paymentId, paid.paidAt));
});

// Razorpay webhook (Dashboard → Webhooks → URL https://<site>/api/razorpay/webhook, events
// payment.captured and order.paid, secret = RAZORPAY_WEBHOOK_SECRET). Issues the voucher even when the
// customer's page closed before it could confirm – e.g. the ride ended right after paying.
on('POST', '/api/razorpay/webhook', async ({ req, db }) => {
  const secret = config.payments.razorpayWebhookSecret;
  if (!secret) throw new HttpError(404, 'Not found.');
  const raw = await req.text();
  if (raw.length > 200_000) throw new HttpError(413, 'Request too large.');
  const sig = req.headers.get('x-razorpay-signature') || '';
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) throw new HttpError(400, 'Bad signature.');
  let ev; try { ev = JSON.parse(raw); } catch { throw new HttpError(400, 'Invalid JSON.'); }
  const p = ev?.payload?.payment?.entity;
  if (!['payment.captured', 'order.paid'].includes(ev?.event) || !p?.order_id) return { ok: true, ignored: true };
  const o = await db.one("SELECT * FROM orders WHERE gateway = 'razorpay' AND gateway_order_id = ?", p.order_id);
  if (!o) return { ok: true, ignored: true };
  if (o.state === 'paid') return { ok: true };
  if (p.status !== 'captured' || p.amount !== o.amount_paise || p.currency !== 'INR' || p.amount_refunded) {
    await audit(db, 'razorpay', 'payment.mismatch', o.id, { payment: p.id, amount: p.amount, status: p.status });
    return { ok: true, ignored: true };
  }
  await issueVoucher(db, o.id, p.id, new Date((p.created_at || Date.now() / 1000) * 1000).toISOString());
  await audit(db, 'razorpay', 'voucher.issued_by_webhook', o.id, { payment: p.id });
  return { ok: true };
});

on('POST', '/api/boost/claim', async ({ req, db }) => {
  const b = await readJson(req, 4000);
  const m = await getMerchantById(db, b.merchantId);
  if (!m || m.status !== 'live' || m.type !== 'boost') throw new HttpError(404, 'This event is not available.');
  const phone = normPhone(b.phone);
  if (!phone) throw new HttpError(400, 'Enter a valid 10-digit mobile number.');
  if (b.consent !== true) throw new HttpError(400, 'Please accept the terms to continue.');
  if (!await rateLimit(db, 'boost:' + clientIp(req), 20, 600000)) throw new HttpError(429, 'Too many attempts.');
  const prior = await db.one("SELECT * FROM orders WHERE kind = 'boost' AND merchant_id = ? AND phone = ?", m.id, phone);
  if (prior) return orderView(prior);
  const id = newId('ord_');
  const snapshot = { merchantName: m.name, merchantSlug: m.slug, who: String(b.who || '').slice(0, 20), rideLink: rideLink(m), boost: m.boost, total: 0, dueNow: 0, dueAtStore: 0, lines: [] };
  await db.run(`INSERT INTO orders (id, request_id, kind, merchant_id, phone, customer_name, payment_option, quote, amount_paise, gateway, access_token, state, created_at)
          VALUES (?, ?, 'boost', ?, ?, ?, 'free', ?, 0, 'free', ?, 'created', ?)`,
  id, newId('req_'), m.id, phone, String(b.name || '').trim().slice(0, 60) || null, JSON.stringify(snapshot), randomHex(24), nowIso());
  return orderView(await issueVoucher(db, id, 'free', nowIso()));
});

on('GET', '/api/vouchers/:id', async ({ db, params, url }) => {
  const o = await db.one('SELECT * FROM orders WHERE id = ?', params.id);
  if (!o || o.access_token !== url.searchParams.get('t') || o.state !== 'paid') throw new HttpError(404, 'Voucher not found.');
  const v = orderView(o);
  if (!v.quote.booking) { const m = await getMerchantById(db, o.merchant_id); v.quote.booking = m?.appointment || 'preferred'; v.quote.storePhone = m?.storePhone || ''; }
  return v;
});

on('POST', '/api/vouchers/:id/redeem', async ({ req, db, params }) => {
  const b = await readJson(req, 1000);
  const o = await db.one('SELECT * FROM orders WHERE id = ?', params.id);
  if (!o || o.access_token !== b.t || o.state !== 'paid') throw new HttpError(404, 'Voucher not found.');
  if (!await rateLimit(db, 'pin:' + o.id, 5, 900000)) throw new HttpError(429, 'Too many wrong PINs. Try again in 15 minutes.');
  if (o.voucher_status === 'redeemed') throw new HttpError(409, 'Already used on ' + o.redeemed_at.slice(0, 10) + '.');
  if (o.expires_at && Date.parse(o.expires_at) < Date.now()) throw new HttpError(409, 'This voucher has expired.');
  const m = await getMerchantById(db, o.merchant_id);
  if (!m) throw new HttpError(409, 'This business is no longer on Rapido Local. Please contact support.');
  const pin = String(b.pin || '').trim();
  if (!m?.redeemPin || pin.length !== m.redeemPin.length || !crypto.timingSafeEqual(Buffer.from(pin), Buffer.from(m.redeemPin))) throw new HttpError(400, 'Wrong store PIN.');
  const upd = await db.run("UPDATE orders SET voucher_status = 'redeemed', redeemed_at = ?, redeemed_by = 'store-pin' WHERE id = ? AND voucher_status != 'redeemed'", nowIso(), o.id);
  if (!upd.meta?.changes) throw new HttpError(409, 'This voucher was just used.');
  await audit(db, m.name, 'voucher.redeemed', o.voucher_code, { by: 'store-pin' });
  return orderView(await db.one('SELECT * FROM orders WHERE id = ?', o.id));
});

/* ───────────────────────── uploads ───────────────────────── */
on('POST', '/api/uploads', async ({ req, db, files }) => {
  const who = adminUser(req) ? 'admin' : (await requireDraft(req, db)).id;
  if (!await rateLimit(db, 'upload:' + who, 60, 3600000) || (who !== 'admin' && !await rateLimit(db, 'uploadip:' + clientIp(req), 40, 3600000))) throw new HttpError(429, 'Too many uploads. Try again later.');
  const b = await readJson(req, 4_500_000);
  const m = String(b.dataUrl || '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new HttpError(400, 'Upload a JPG, PNG or WEBP image.');
  const buf = Buffer.from(m[2], 'base64');
  const sig = buf.subarray(0, 12).toString('hex');
  const ok = (m[1] === 'jpeg' && sig.startsWith('ffd8ff')) || (m[1] === 'png' && sig.startsWith('89504e47')) || (m[1] === 'webp' && sig.startsWith('52494646'));
  if (!ok || buf.length > files.maxBytes) throw new HttpError(400, `Image is invalid or too large (max ${Math.floor(files.maxBytes / 100000) / 10} MB after resizing).`);
  const name = randomHex(12) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  await files.put(name, buf, 'image/' + m[1]);
  return { url: '/uploads/' + name };
});

/* ───────────────────────── merchant registration ───────────────────────── */
const regView = r => r && ({ id: r.id, ref: r.ref, status: r.status, data: maskPayout(JSON.parse(r.data)), flagged: JSON.parse(r.flagged), reviewNote: r.review_note, submittedAt: r.submitted_at, updatedAt: r.updated_at, merchantId: r.merchant_id });
function maskPayout(d) { if (d.payout) { const { gstin, gstRegistered, pricesInclGst } = d.payout; d.payout = { gstin, gstRegistered, pricesInclGst: !!pricesInclGst }; } return d; } // older drafts may still hold bank fields

/** Start a registration with a mobile number only. Every start is a new draft; admin sees possible duplicates. */
on('POST', '/api/reg/start', async ({ req, db }) => {
  const b = await readJson(req, 1000);
  const phone = normPhone(b.phone);
  if (!phone) throw new HttpError(400, 'Enter a valid 10-digit mobile number.');
  if (!await rateLimit(db, 'regstart:' + clientIp(req), 10, 900000)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  const t = nowIso(), id = newId('reg_');
  const ref = `REG-${new Date().getFullYear()}-${String(await db.next('registration')).padStart(4, '0')}`;
  await db.run('INSERT INTO registrations (id, ref, phone, status, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, ref, phone, 'draft', JSON.stringify(emptyDraft(phone)), t, t);
  return { token: merchantToken(id, phone), registration: regView(await db.one('SELECT * FROM registrations WHERE id = ?', id)) };
});

on('GET', '/api/reg', async ({ req, db }) => {
  const r = await requireDraft(req, db);
  return { registration: regView(r), check: validateForSubmit(JSON.parse(r.data)) };
});

on('PUT', '/api/reg', async ({ req, db }) => {
  const r = await requireDraft(req, db);
  const b = await readJson(req, 300_000);
  const data = await cleanDraft(b.data, JSON.parse(r.data), r.phone, config.dataKey);
  await fillCoords(data.business);
  for (const o of data.outlets) await fillCoords(o);
  await db.run("UPDATE registrations SET data = ?, updated_at = ? WHERE id = ? AND status = 'draft'", JSON.stringify(data), nowIso(), r.id);
  return { registration: regView(await db.one('SELECT * FROM registrations WHERE id = ?', r.id)), check: validateForSubmit(data) };
});

on('POST', '/api/reg/submit', async ({ req, db }) => {
  const r = await requireDraft(req, db);
  const check = validateForSubmit(JSON.parse(r.data));
  if (!check.ok) return { ok: false, missing: check.missing };
  const t = nowIso();
  await db.run("UPDATE registrations SET status = 'submitted', submitted_at = ?, updated_at = ?, flagged = '[]' WHERE id = ? AND status = 'draft'", t, t, r.id);
  await audit(db, maskPhone(r.phone), 'registration.submitted', r.ref);
  return { ok: true, ref: r.ref };
});

/** Area list with PIN codes for the registration form and admin (not part of the customer app). */
on('GET', '/api/reg/areas', async () => ({ localities: BLR_LOCALITIES }));

on('POST', '/api/reg/maps', async ({ req, db }) => {
  if (!adminUser(req)) await requireDraft(req, db);
  const b = await readJson(req, 2000);
  return { coords: await coordsFromMapsUrl(String(b.url || '')) };
});

/** A map link but no coordinates: read them from the link (short links are followed). */
async function fillCoords(obj) {
  if (!obj?.mapsUrl || (Number.isFinite(obj.lat) && Number.isFinite(obj.lng))) return;
  const c = await coordsFromMapsUrl(obj.mapsUrl);
  if (c) { obj.lat = c.lat; obj.lng = c.lng; }
}

/* ───────────────────────── admin ───────────────────────── */
on('POST', '/api/admin/login', async ({ req, res, db }) => {
  const b = await readJson(req, 1000);
  if (!await rateLimit(db, 'login:' + clientIp(req), 10, 900000)) throw new HttpError(429, 'Too many attempts. Try again later.');
  const okUser = typeof b.username === 'string' && b.username === config.admin.username;
  const pw = Buffer.from(String(b.password || '')), real = Buffer.from(config.admin.password || '\0');
  const okPw = config.admin.password && pw.length === real.length && crypto.timingSafeEqual(pw, real);
  if (!okUser || !okPw) throw new HttpError(401, 'Wrong username or password.');
  const secure = config.env === 'production' ? '; Secure' : '';
  res.headers['Set-Cookie'] = (`rl_admin=${encodeURIComponent(signToken({ purpose: 'admin', user: b.username }, config.sessionSecret, 12 * 3600))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secure}`);
  return { user: b.username };
});
on('POST', '/api/admin/logout', async ({ res }) => { res.headers['Set-Cookie'] = 'rl_admin=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'; return { ok: true }; });
on('GET', '/api/admin/me', async ({ req }) => ({ user: adminUser(req) }));

on('GET', '/api/admin/summary', async ({ req, db }) => {
  requireAdmin(req);
  const count = async s => (await db.one('SELECT COUNT(*) AS n FROM registrations WHERE status = ?', s)).n;
  const approved = await db.all("SELECT submitted_at, reviewed_at FROM registrations WHERE status = 'approved' AND submitted_at IS NOT NULL AND reviewed_at IS NOT NULL");
  const avgH = approved.length ? Math.round(approved.reduce((a, r) => a + (Date.parse(r.reviewed_at) - Date.parse(r.submitted_at)), 0) / approved.length / 3600000) : null;
  const paid = await db.one("SELECT COUNT(*) AS n, COALESCE(SUM(amount_paise),0) AS p FROM orders WHERE state = 'paid' AND kind = 'service'");
  return {
    pending: await count('submitted'), changes: await count('changes_requested'), drafts: await count('draft'),
    live: (await db.one("SELECT COUNT(*) AS n FROM merchants WHERE status = 'live'")).n, avgHoursToApprove: avgH,
    vouchers: paid.n, collected: paid.p / 100, notify: (await db.one('SELECT COUNT(*) AS n FROM notify_signups')).n,
  };
});

on('GET', '/api/admin/registrations', async ({ req, db, url }) => {
  requireAdmin(req);
  const status = url.searchParams.get('status') || 'submitted';
  const rows = await db.all('SELECT * FROM registrations WHERE status = ? ORDER BY COALESCE(submitted_at, updated_at) ASC LIMIT 500', status);
  return {
    registrations: await Promise.all(rows.map(async r => {
      const d = JSON.parse(r.data), check = validateForSubmit(d);
      const total = 12, done = Math.max(0, total - Math.min(total, check.missing.length));
      return {
        id: r.id, ref: r.ref, status: r.status, name: d.business.name || '(no name yet)', owner: d.owner.name, phone: maskPhone(r.phone),
        type: d.business.type, gender: d.business.gender, area: d.business.area, submittedAt: r.submitted_at, updatedAt: r.updated_at,
        services: d.menuOnly ? 'Menu only' : d.services.length, photos: d.photos.storefront.length + d.photos.interior.length + d.photos.menu.length,
        complete: Math.round(done / total * 100), cover: d.photos.storefront[0] || null,
        flags: (await autoChecks(db, r, d)).filter(c => !c.ok).map(c => c.text),
      };
    })),
  };
});

async function adminRegDetail(db, r) {
  const d = JSON.parse(r.data);
  return {
    ...regView(r), phone: r.phone, reviewedBy: r.reviewed_by, reviewedAt: r.reviewed_at,
    checks: await autoChecks(db, r, d), missing: validateForSubmit(d).missing,
  };
}
/** Admin onboarding: start a registration for a merchant (by their mobile number) and fill it in from admin. */
on('POST', '/api/admin/registrations', async ({ req, db }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 1000);
  const phone = normPhone(b.phone);
  if (!phone) throw new HttpError(400, "Enter the merchant's 10-digit mobile number.");
  const t = nowIso(), id = newId('reg_');
  const ref = `REG-${new Date().getFullYear()}-${String(await db.next('registration')).padStart(4, '0')}`;
  const dup = await db.one("SELECT ref FROM registrations WHERE phone = ? AND status != 'rejected' ORDER BY created_at DESC", phone);
  await db.run("INSERT INTO registrations (id, ref, phone, status, data, created_at, updated_at, submitted_at) VALUES (?, ?, ?, 'submitted', ?, ?, ?, ?)", id, ref, phone, JSON.stringify(emptyDraft(phone)), t, t, t);
  await audit(db, user, 'registration.created_by_admin', ref, {});
  return { id, ref, duplicateOf: dup?.ref || null };
});

on('GET', '/api/admin/registrations/:id', async ({ req, db, params }) => {
  requireAdmin(req);
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', params.id);
  if (!r) throw new HttpError(404, 'Not found.');
  return await adminRegDetail(db, r);
});

on('PUT', '/api/admin/registrations/:id', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', params.id);
  if (!r) throw new HttpError(404, 'Not found.');
  const b = await readJson(req, 400_000);
  const prev = JSON.parse(r.data);
  const data = await cleanDraft(b.data, prev, r.phone, config.dataKey);
  // Terms: the merchant accepts them online, or the admin records that they accepted on a call or in person.
  data.agreed = prev.agreed || b.data?.agreed === true;
  if (data.agreed && !prev.agreed) await audit(db, user, 'registration.terms_confirmed_by_admin', r.ref, {});
  await fillCoords(data.business);
  for (const o of data.outlets) await fillCoords(o);
  await db.run('UPDATE registrations SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(data), nowIso(), r.id);
  await audit(db, user, 'registration.edited', r.ref, { fields: diffKeys(prev, data) });
  return await adminRegDetail(db, await db.one('SELECT * FROM registrations WHERE id = ?', r.id));
});
function diffKeys(a, b, prefix = '') {
  const out = [];
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    const x = a?.[k], y = b?.[k];
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) out.push(...diffKeys(x, y, prefix + k + '.'));
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(prefix + k);
  }
  return out.slice(0, 40);
}

on('POST', '/api/admin/registrations/:id/approve', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 50_000);
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', params.id);
  if (!r || !['submitted', 'changes_requested'].includes(r.status)) throw new HttpError(409, 'Only submitted registrations can be approved.');
  const d = JSON.parse(r.data);
  if (!d.services.length) throw new HttpError(400, 'Add the services (from the menu) before approving.');
  if (!d.agreed) throw new HttpError(400, 'Confirm that the merchant has accepted the terms before approving.');
  const discount = Number(b.discountPct);
  if (!Number.isInteger(discount) || discount < 1 || discount > 90) throw new HttpError(400, 'Set the customer discount (1–90%).');
  const overrides = {};
  for (const [k, v] of Object.entries(b.overrides || {})) if (Number.isInteger(v) && v >= 0 && v <= 90) overrides[k] = v;
  const taxStatus = b.taxStatus === 'unregistered' ? 'unregistered' : 'registered';
  const gstPct = taxStatus === 'registered' ? Number(b.gstPct) : null;
  if (taxStatus === 'registered' && (!Number.isInteger(gstPct) || gstPct < 0 || gstPct > 28)) throw new HttpError(400, 'Set the GST rate.');
  const partPct = 25; // legacy column; the unlock fee now follows config.unlock
  const built = merchantFromRegistration(d, { overrides });
  const t = nowIso();
  // Writes go in one atomic batch. Each write only happens while the registration is still pending,
  // so a double-click (or two admins) can't create the merchant twice.
  const pending = "EXISTS (SELECT 1 FROM registrations WHERE id = ? AND status IN ('submitted', 'changes_requested'))";
  const outlets = d.outlets || [];
  const multi = outlets.length > 0;
  if (multi) built.data.brandRef = r.ref;
  built.data.pricesInclGst = taxStatus === 'registered' && !!d.payout?.pricesInclGst;
  const status = b.goLive === false ? 'paused' : 'live';
  const writes = [];
  const existing = (await db.all('SELECT id, slug, data FROM merchants WHERE registration_id = ?', r.id)).map(x => ({ ...x, d: JSON.parse(x.data) }));
  const usedSlugs = new Set();
  const freeSlug = async base => {
    let slug = slugify(base), i = 2;
    while (usedSlugs.has(slug) || await db.one('SELECT 1 FROM merchants WHERE slug = ?', slug)) slug = slugify(base) + '-' + i++;
    usedSlugs.add(slug); return slug;
  };
  /** Insert a new listing, or update the one this registration made before. */
  const upsert = async (id, data, slugBase) => {
    if (id && existing.some(x => x.id === id)) {
      data.redeemPin = existing.find(x => x.id === id).d.redeemPin || String(crypto.randomInt(1000, 10000));
      writes.push([`UPDATE merchants SET data = ?, category = ?, discount_pct = ?, part_pct = ?, tax_status = ?, gst_pct = ?, updated_at = ? WHERE id = ? AND ${pending}`,
        JSON.stringify(data), built.category, discount, partPct, taxStatus, gstPct, t, id, r.id]);
      return id;
    }
    const nid = newId('m_');
    data.redeemPin = String(crypto.randomInt(1000, 10000));
    const code = 'RLM-' + String(await db.next('merchant')).padStart(4, '0');
    writes.push([`INSERT INTO merchants (id, slug, type, status, category, merchant_code, registration_id, data, discount_pct, part_pct, tax_status, gst_pct, created_at, updated_at)
            SELECT ?, ?, 'pass', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${pending}`,
      nid, await freeSlug(slugBase), status, built.category, code, r.id, JSON.stringify(data), discount, partPct, taxStatus, gstPct, t, t, r.id]);
    return nid;
  };
  const id = await upsert(r.merchant_id, built.data, built.data.name);
  // Every extra outlet becomes its own listing with the same name, prices, hours and photos.
  for (const o of outlets) {
    const data = structuredClone(built.data);
    Object.assign(data, { outletId: o.id, area: o.area, pincode: o.pincode, address: properCase(o.address), mapsUrl: o.mapsUrl, lat: o.lat, lng: o.lng, storePhone: normPhone(o.storePhone) || built.data.storePhone });
    const prev = existing.find(x => x.d.outletId === o.id);
    await upsert(prev?.id, data, `${built.data.name} ${o.area}`);
  }
  writes.push(["UPDATE registrations SET status = 'approved', merchant_id = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ?, flagged = '[]' WHERE id = ? AND status IN ('submitted', 'changes_requested')", id, t, user, t, r.id]);
  const results = await db.batch(writes);
  if (!results.at(-1)?.meta?.changes) throw new HttpError(409, 'This registration was already approved or changed. Refresh and check.');
  const merchant = await getMerchantById(db, id);
  await audit(db, user, 'registration.approved', r.ref, { merchant: merchant.slug, discount, gstPct, partPct, outlets: outlets.length + 1 });
  return { outlets: outlets.length + 1, merchant: { id: merchant.id, slug: merchant.slug, merchantCode: merchant.merchantCode, status: merchant.status, name: merchant.name } };
});

on('POST', '/api/admin/registrations/:id/changes', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 5000);
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', params.id);
  if (!r || r.status !== 'submitted') throw new HttpError(409, 'Only submitted registrations can be sent back.');
  const sections = (Array.isArray(b.sections) ? b.sections : []).filter(s => ['business', 'owner', 'hours', 'services', 'photos', 'payout'].includes(s));
  const note = String(b.note || '').trim().slice(0, 1000);
  if (!sections.length || !note) throw new HttpError(400, 'Pick at least one section and write a note.');
  const t = nowIso();
  await db.run("UPDATE registrations SET status = 'changes_requested', flagged = ?, review_note = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE id = ?", JSON.stringify(sections), note, t, user, t, r.id);
  await audit(db, user, 'registration.changes_requested', r.ref, { sections, note });
  return { ok: true, notifyPhone: r.phone };
});

on('POST', '/api/admin/registrations/:id/reject', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 5000);
  const r = await db.one('SELECT * FROM registrations WHERE id = ?', params.id);
  if (!r || !['submitted', 'changes_requested'].includes(r.status)) throw new HttpError(409, 'This registration cannot be rejected.');
  const reason = String(b.reason || '').trim().slice(0, 1000);
  if (!reason) throw new HttpError(400, 'Give a reason.');
  const t = nowIso();
  await db.run("UPDATE registrations SET status = 'rejected', review_note = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE id = ?", reason, t, user, t, r.id);
  await audit(db, user, 'registration.rejected', r.ref, { reason });
  return { ok: true };
});

on('GET', '/api/admin/merchants', async ({ req, db }) => {
  requireAdmin(req);
  return {
    merchants: await Promise.all((await db.all('SELECT * FROM merchants ORDER BY created_at DESC')).map(loadMerchant).map(async m => ({
      id: m.id, slug: m.slug, name: m.name, type: m.type, status: m.status, category: m.category, merchantCode: m.merchantCode,
      area: m.area, lat: m.lat, lng: m.lng, address: m.address, mapsUrl: m.mapsUrl, featured: m.featured,
      discountPct: m.discountPct, partPct: m.partPct, taxStatus: m.taxStatus, gstPct: m.gstPct,
      summary: m.type === 'pass' ? offerSummary(m) : null, serviceCount: allServices(m.menu).length, setupTodo: m.setupTodo || [],
      redeemPin: m.redeemPin || null, pricesInclGst: !!m.pricesInclGst, brandRef: m.brandRef || null, registrationId: m.registrationId || null,
      vouchers: (await db.one("SELECT COUNT(*) AS n FROM orders WHERE merchant_id = ? AND state = 'paid'", m.id)).n,
      updatedAt: m.updatedAt,
    }))),
  };
});

on('PATCH', '/api/admin/merchants/:id', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 10000);
  const row = await db.one('SELECT * FROM merchants WHERE id = ?', params.id);
  if (!row) throw new HttpError(404, 'Not found.');
  const m = loadMerchant(row);
  const data = JSON.parse(row.data);
  const set = {};
  if (['live', 'paused'].includes(b.status)) set.status = b.status;
  if (Number.isInteger(b.discountPct) && b.discountPct >= 1 && b.discountPct <= 90) set.discount_pct = b.discountPct;
  if (Number.isInteger(b.partPct) && b.partPct >= 5 && b.partPct <= 100) set.part_pct = b.partPct;
  if (['registered', 'unregistered'].includes(b.taxStatus)) set.tax_status = b.taxStatus;
  if (b.gstPct === null || (Number.isInteger(b.gstPct) && b.gstPct >= 0 && b.gstPct <= 28)) set.gst_pct = b.gstPct;
  if (typeof b.featured === 'boolean') set.featured = b.featured ? 1 : 0;
  const oldLink = data.mapsUrl;
  if (typeof b.pricesInclGst === 'boolean') data.pricesInclGst = b.pricesInclGst;
  for (const k of ['area', 'address', 'mapsUrl', 'tagline', 'storePhone']) if (typeof b[k] === 'string') data[k] = k === 'address' ? properCase(b[k]).slice(0, 240) : b[k].trim().slice(0, 240);
  for (const k of ['lat', 'lng']) if (b[k] === null || Number.isFinite(b[k])) data[k] = b[k];
  if (data.mapsUrl !== oldLink && !Number.isFinite(b.lat)) { data.lat = null; data.lng = null; }
  await fillCoords(data);
  if (b.newPin === true) data.redeemPin = String(crypto.randomInt(1000, 10000));
  if (Array.isArray(b.setupTodo)) data.setupTodo = b.setupTodo.map(s => String(s).slice(0, 120)).slice(0, 10);
  set.data = JSON.stringify(data);
  set.updated_at = nowIso();
  const cols = Object.keys(set);
  await db.run(`UPDATE merchants SET ${cols.map(c => c + ' = ?').join(', ')} WHERE id = ?`, ...cols.map(c => set[c]), m.id);
  await audit(db, user, 'merchant.updated', m.slug, { ...b });
  return { ok: true };
});

/** Full listing for the admin editor (includes merchant-only fields). */
on('GET', '/api/admin/merchants/:id', async ({ req, db, params }) => {
  requireAdmin(req);
  const m = await getMerchantById(db, params.id);
  if (!m) throw new HttpError(404, 'Not found.');
  const outlets = m.brandRef && m.registrationId ? (await db.one('SELECT COUNT(*) AS n FROM merchants WHERE registration_id = ?', m.registrationId)).n : 1;
  return { merchant: m, services: allServices(m.menu), outlets };
});

/** Save name, photos and services of a live listing. */
on('PUT', '/api/admin/merchants/:id/listing', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const b = await readJson(req, 600_000);
  const row = await db.one('SELECT * FROM merchants WHERE id = ?', params.id);
  if (!row) throw new HttpError(404, 'Not found.');
  const data = JSON.parse(row.data);
  const name = String(b.name || '').trim().slice(0, 80);
  if (name.length < 2) throw new HttpError(400, 'Business name is required.');
  data.name = name;
  data.tagline = String(b.tagline || '').trim().slice(0, 160);
  data.photos = { ...(data.photos || {}), ...listingPhotos(b.photos) };
  if (b.logo === null) data.brand = null;
  else if (typeof b.logo === 'string' && /^\/(uploads|assets)\/[\w./-]+$/.test(b.logo)) data.brand = { ...(data.brand || {}), logo: b.logo, bg: data.brand?.bg || '#FFFFFF' };
  data.menu = listingMenu(b.services, allServices(data.menu));
  // Store details – everything a merchant fills in at registration can be corrected here.
  const d = b.details;
  const oldLink = data.mapsUrl, oldLat = data.lat, oldLng = data.lng;
  if (d && typeof d === 'object') {
    if (typeof d.pincode === 'string') data.pincode = /^\d{6}$/.test(d.pincode.trim()) ? d.pincode.trim() : '';
    for (const k of ['area', 'address', 'mapsUrl', 'storePhone']) if (typeof d[k] === 'string') data[k] = k === 'address' ? properCase(d[k]).slice(0, 240) : d[k].trim().slice(0, 300);
    for (const k of ['lat', 'lng']) if (d[k] === null || (Number.isFinite(d[k]) && d[k] !== 0)) data[k] = d[k];
    if (['unisex', 'men', 'women'].includes(d.gender)) data.gender = d.gender;
    if (BUSINESS_TYPES.some(t => t.key === d.businessType)) data.businessType = d.businessType;
    if (APPOINTMENT_RULES[d.appointment]) { data.appointment = d.appointment; data.hours = { ...(data.hours || {}), appointment: d.appointment }; }
    if (d.hours?.days) {
      const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
      const days = {};
      for (const day of DAYS) { const x = d.hours.days[day] || {}; days[day] = { open: t(x.open) || '10:00', close: t(x.close) || '21:00', closed: !!x.closed }; }
      data.hours = { ...(data.hours || {}), days };
    }
  }
  if (data.mapsUrl !== oldLink && data.lat === oldLat && data.lng === oldLng) { data.lat = null; data.lng = null; }
  await fillCoords(data);
  const category = CATEGORY_KEYS.includes(b.category) ? b.category : row.category;
  await db.run('UPDATE merchants SET data = ?, category = ?, updated_at = ? WHERE id = ?', JSON.stringify(data), category, nowIso(), row.id);
  // Photos and logo for the whole chain, when asked.
  if (b.photosForAllOutlets === true && data.brandRef && row.registration_id) {
    for (const o of await db.all('SELECT id, data FROM merchants WHERE registration_id = ? AND id != ?', row.registration_id, row.id)) {
      const od = JSON.parse(o.data); od.photos = data.photos; od.brand = data.brand;
      await db.run('UPDATE merchants SET data = ?, updated_at = ? WHERE id = ?', JSON.stringify(od), nowIso(), o.id);
    }
  }
  // A chain lives in one category: moving one outlet moves all its outlets.
  if (category !== row.category && data.brandRef && row.registration_id) {
    await db.run('UPDATE merchants SET category = ?, updated_at = ? WHERE registration_id = ? AND id != ?', category, nowIso(), row.registration_id, row.id);
  }
  await audit(db, user, 'merchant.listing_updated', row.slug, { services: allServices(data.menu).length, category });
  return { ok: true, serviceCount: allServices(data.menu).length };
});

/** Delete a business: listing, its registrations, unpaid orders and its uploaded photos. Paid voucher records stay for accounts. */
on('DELETE', '/api/admin/merchants/:id', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const row = await db.one('SELECT * FROM merchants WHERE id = ?', params.id);
  if (!row) throw new HttpError(404, 'Not found.');
  const data = JSON.parse(row.data);
  // Outlets of a chain share photos and one registration: only remove what no other listing still uses.
  const siblings = row.registration_id ? (await db.one('SELECT COUNT(*) AS n FROM merchants WHERE registration_id = ? AND id != ?', row.registration_id, row.id)).n : 0;
  const others = (await db.all('SELECT data FROM merchants WHERE id != ?', row.id)).map(x => x.data)
    .concat((await db.all('SELECT data FROM registrations WHERE id != ?', siblings ? '-' : row.registration_id || '-')).map(x => x.data));
  const files = [...new Set([data.photos?.cover, ...(data.photos?.gallery || []), ...(data.photos?.menu || []), data.brand?.logo]
    .filter(u => typeof u === 'string' && u.startsWith('/uploads/')).map(u => u.slice('/uploads/'.length)))]
    .filter(f => !others.some(d => d.includes(f)));
  await db.batch([
    ['DELETE FROM merchants WHERE id = ?', row.id],
    ...(siblings ? [] : [['DELETE FROM registrations WHERE merchant_id = ? OR id = ?', row.id, row.registration_id || '-']]),
    ["DELETE FROM orders WHERE merchant_id = ? AND state != 'paid'", row.id],
    ...files.map(f => ['DELETE FROM uploads WHERE name = ?', f]),
  ]);
  await audit(db, user, 'merchant.deleted', row.slug, { name: data.name });
  return { ok: true };
});

on('GET', '/api/admin/orders', async ({ req, db, url }) => {
  requireAdmin(req);
  const q = (url.searchParams.get('q') || '').replace(/\s/g, '').toUpperCase();
  const rows = q
    ? await db.all("SELECT * FROM orders WHERE state = 'paid' AND (voucher_code = ? OR phone LIKE ?) ORDER BY paid_at DESC LIMIT 100", q.startsWith('RL') ? q : 'RL' + q, '%' + q.replace(/\D/g, '').slice(-10) + '%')
    : await db.all("SELECT * FROM orders WHERE state = 'paid' ORDER BY paid_at DESC LIMIT 200");
  return { orders: rows.map(o => ({ ...orderView(o), accessToken: undefined, phone: maskPhone(o.phone), paymentId: o.payment_id, gateway: o.gateway })) };
});

on('POST', '/api/admin/orders/:id/redeem', async ({ req, db, params }) => {
  const user = requireAdmin(req);
  const o = await db.one('SELECT * FROM orders WHERE id = ?', params.id);
  if (!o || o.state !== 'paid') throw new HttpError(404, 'Voucher not found.');
  if (o.voucher_status === 'redeemed') throw new HttpError(409, 'Already redeemed on ' + o.redeemed_at.slice(0, 10) + '.');
  if (o.expires_at && Date.parse(o.expires_at) < Date.now()) throw new HttpError(409, 'Voucher expired.');
  await db.run("UPDATE orders SET voucher_status = 'redeemed', redeemed_at = ?, redeemed_by = ? WHERE id = ?", nowIso(), user, o.id);
  await audit(db, user, 'voucher.redeemed', o.voucher_code);
  return { ok: true };
});

on('GET', '/api/admin/notify', async ({ req, db }) => {
  requireAdmin(req);
  const by = Object.fromEntries((await db.all('SELECT category, COUNT(*) AS n FROM notify_signups GROUP BY category')).map(r => [r.category, r.n]));
  return { counts: CATEGORIES.map(c => ({ ...c, waiting: by[c.key] || 0 })) };
});

on('GET', '/api/admin/audit', async ({ req, db }) => {
  requireAdmin(req);
  return { entries: await db.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200') };
});

on('GET', '/api/admin/export/:what', async ({ req, res, db, params }) => {
  requireAdmin(req);
  let cols, rows;
  if (params.what === 'orders.csv') {
    cols = ['voucher_code', 'kind', 'merchant', 'phone', 'payment_option', 'total', 'paid_online', 'due_at_store', 'gst', 'voucher_status', 'paid_at', 'redeemed_at', 'payment_id'];
    rows = (await db.all("SELECT * FROM orders WHERE state = 'paid' ORDER BY paid_at DESC")).map(o => {
      const q = JSON.parse(o.quote);
      return { ...o, merchant: q.merchantName, total: q.total, paid_online: o.amount_paise / 100, due_at_store: q.dueAtStore, gst: q.gst ?? 0 };
    });
  } else if (params.what === 'registrations.csv') {
    cols = ['ref', 'status', 'name', 'area', 'owner', 'phone', 'email', 'services', 'submitted_at', 'reviewed_at', 'reviewed_by'];
    rows = (await db.all('SELECT * FROM registrations ORDER BY created_at DESC')).map(r => {
      const d = JSON.parse(r.data);
      return { ...r, name: d.business.name, area: d.business.area, owner: d.owner.name, email: d.owner.email, services: d.services.length };
    });
  } else if (params.what === 'notify.csv') {
    cols = ['category', 'contact', 'created_at'];
    rows = await db.all('SELECT * FROM notify_signups ORDER BY created_at DESC');
  } else throw new HttpError(404, 'Not found.');
  return text(200, toCsv(cols, rows), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="rapido-local-${params.what}"`, 'Cache-Control': 'no-store' });
});
