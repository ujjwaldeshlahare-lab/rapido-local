// Merchant registration: draft shape, cleaning, validation and conversion into a live merchant.
import { BUSINESS_TYPES, SERVICE_GROUPS, DAYS, APPOINTMENT_RULES } from './catalog.js';
import { properCase, normPhone, encrypt } from './util.js';

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, min, max) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const fl = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const urlList = (v, max) => (Array.isArray(v) ? v : []).filter(u => typeof u === 'string' && /^\/uploads\/[\w.-]+$/.test(u)).slice(0, max);

export function emptyDraft(phone) {
  const day = { open: '10:00', close: '21:00', closed: false };
  return {
    business: { name: '', type: 'salon', gender: 'unisex', area: '', address: '', mapsUrl: '', lat: null, lng: null, storePhone: '', description: '' },
    owner: { name: '', email: '', phone, whatsapp: true },
    hours: { same: true, days: Object.fromEntries(DAYS.map(d => [d, { ...day }])), appointment: 'preferred' },
    services: [], menuOnly: false,
    photos: { storefront: [], interior: [], menu: [], logo: [] },
    payout: { method: 'upi', upi: '', holder: '', accountLast4: '', accountEnc: '', ifsc: '', gstin: '', gstRegistered: true },
    payments: { full: true, partial: true },
    agreed: false,
  };
}

/** Keep only known fields with sane sizes. `prev` keeps encrypted payout fields when not re-entered. */
export async function cleanDraft(input, prev, phone, dataKey) {
  const d = emptyDraft(phone);
  const b = input?.business || {};
  d.business = {
    name: str(b.name, 80), type: BUSINESS_TYPES.some(t => t.key === b.type) ? b.type : 'salon',
    gender: ['unisex', 'men', 'women'].includes(b.gender) ? b.gender : 'unisex',
    area: str(b.area, 60), address: str(b.address, 240), mapsUrl: str(b.mapsUrl, 300),
    lat: fl(b.lat), lng: fl(b.lng), storePhone: str(b.storePhone, 20), description: str(b.description, 160),
  };
  const o = input?.owner || {};
  d.owner = { name: str(o.name, 80), email: str(o.email, 120), phone, whatsapp: o.whatsapp !== false };
  const h = input?.hours || {};
  d.hours.same = h.same !== false;
  d.hours.appointment = APPOINTMENT_RULES[h.appointment] ? h.appointment : 'preferred';
  for (const day of DAYS) {
    const x = h.days?.[day] || {};
    const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
    d.hours.days[day] = { open: t(x.open) || '10:00', close: t(x.close) || '21:00', closed: !!x.closed };
  }
  d.services = (Array.isArray(input?.services) ? input.services : []).slice(0, 400).map((s, i) => {
    const variants = (Array.isArray(s.variants) ? s.variants : []).slice(0, 4)
      .map(v => ({ label: str(v.label, 30), regularPrice: int(v.regularPrice, 1, 500000) }));
    const offer = s.offer || {};
    return {
      id: str(s.id, 40) || 's' + i,
      group: SERVICE_GROUPS.some(g => g.name === s.group) ? s.group : 'Other',
      section: str(s.section, 60), name: str(s.name, 80), duration: int(s.duration, 5, 600),
      note: str(s.note, 80), onwards: !!s.onwards, handsOrToes: !!s.handsOrToes,
      variants: variants.length ? variants : [{ label: '', regularPrice: null }],
      offer: { type: offer.type === 'net' ? 'net' : 'discount', value: offer.type === 'net' ? int(offer.value, 1, 500000) : int(offer.value, 1, 90) },
    };
  });
  d.menuOnly = !!input?.menuOnly;
  const p = input?.photos || {};
  d.photos = { storefront: urlList(p.storefront, 1), interior: urlList(p.interior, 8), menu: urlList(p.menu, 6), logo: urlList(p.logo, 1) };
  const po = input?.payout || {};
  const pp = prev?.payout || {};
  d.payout = {
    method: po.method === 'bank' ? 'bank' : 'upi',
    upi: str(po.upi, 60), holder: str(po.holder, 80), ifsc: str(po.ifsc, 11).toUpperCase(),
    gstin: str(po.gstin, 15).toUpperCase(), gstRegistered: po.gstRegistered !== false,
    accountLast4: pp.accountLast4 || '', accountEnc: pp.accountEnc || '',
  };
  const acct = String(po.account || '').replace(/\s/g, '');
  if (/^\d{6,18}$/.test(acct)) { d.payout.accountEnc = await encrypt(acct, dataKey); d.payout.accountLast4 = acct.slice(-4); }
  d.payments = { full: input?.payments?.full !== false, partial: input?.payments?.partial !== false };
  d.agreed = input?.agreed === true;
  return d;
}

/** Returns {ok, missing:[{section, message}]}. */
export function validateForSubmit(d) {
  const miss = [];
  const need = (cond, section, message) => { if (!cond) miss.push({ section, message }); };
  need(d.business.name.length >= 2, 'business', 'Business name');
  need(d.business.area, 'business', 'Area');
  need(d.business.address.length >= 8, 'business', 'Full address');
  need(/^https?:\/\//.test(d.business.mapsUrl), 'business', 'Google Maps link');
  need(normPhone(d.business.storePhone), 'business', 'Store phone (10-digit mobile)');
  need(d.owner.name.length >= 2, 'owner', 'Owner name');
  need(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.owner.email), 'owner', 'Owner email');
  need(DAYS.some(x => !d.hours.days[x].closed), 'hours', 'At least one open day');
  if (d.menuOnly) need(d.photos.menu.length >= 1, 'services', 'Menu photo (you chose to upload your menu)');
  else {
    need(d.services.length >= 1, 'services', 'At least one service');
    d.services.forEach((s, i) => {
      need(s.name, 'services', `Service ${i + 1}: name`);
      need(s.variants.every(v => v.regularPrice), 'services', `${s.name || 'Service ' + (i + 1)}: regular price`);
      need(s.offer.value, 'services', `${s.name || 'Service ' + (i + 1)}: your offer`);
      if (s.offer.type === 'net' && s.offer.value) need(s.variants.length === 1 && s.offer.value < s.variants[0].regularPrice, 'services', `${s.name}: net rate must be below regular price`);
    });
  }
  need(d.photos.storefront.length === 1, 'photos', 'Storefront photo');
  need(d.photos.interior.length >= 2, 'photos', 'At least 2 photos of the inside');
  if (d.payout.method === 'upi') need(/^[\w.-]{2,}@[a-z]{2,}$/i.test(d.payout.upi), 'payout', 'UPI ID');
  else need(d.payout.holder && d.payout.accountEnc && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(d.payout.ifsc), 'payout', 'Bank account details');
  need(d.agreed, 'payout', 'Agreement to merchant terms');
  return { ok: miss.length === 0, missing: miss };
}

/** Automatic checks shown to admins. */
export async function autoChecks(db, reg, d) {
  const checks = [];
  const add = (ok, text) => checks.push({ ok, text });
  add(true, 'Owner mobile verified by OTP');
  add(Number.isFinite(d.business.lat) && Number.isFinite(d.business.lng), Number.isFinite(d.business.lat) ? 'Location found from Maps link' : 'Location not found – add latitude/longitude');
  const dup = await db.one("SELECT ref FROM registrations WHERE id != ? AND status != 'rejected' AND (phone = ? OR json_extract(data,'$.business.mapsUrl') = ?)", reg.id, reg.phone, d.business.mapsUrl || '-');
  add(!dup, dup ? `Possible duplicate of ${dup.ref}` : 'No duplicate phone / Maps link');
  const proper = properCase(d.business.name);
  add(proper === d.business.name, proper === d.business.name ? 'Business name formatted' : `Name will be formatted as “${proper}”`);
  if (/\bsolan\b/i.test(d.business.name)) add(false, 'Name contains “Solan” – check spelling');
  const offers = d.services.filter(s => s.offer.type === 'discount' && s.offer.value);
  const high = offers.filter(s => s.offer.value > 70), low = offers.filter(s => s.offer.value < 10);
  if (high.length) add(false, `${high.length} service(s) with merchant discount above 70%`);
  if (low.length) add(false, `${low.length} service(s) with merchant discount below 10%`);
  add(d.photos.interior.length >= 2, `${d.photos.interior.length} inside photo(s)`);
  add(d.payout.method === 'upi' ? !!d.payout.upi : !!d.payout.accountEnc, 'Payout details provided');
  return checks;
}

/** Try to read coordinates from a Google Maps URL (also follows short links when online). */
export async function coordsFromMapsUrl(url) {
  const parse = u => {
    const m = String(u).match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || String(u).match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*(-?\d+\.\d+)/) || String(u).match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    return m ? { lat: Number(m[1]), lng: Number(m[2]) } : null;
  };
  const direct = parse(url);
  if (direct) return direct;
  try {
    const u = new URL(url);
    if (!/(^|\.)goo\.gl$|(^|\.)google\.[a-z.]+$/.test(u.hostname)) return null;
    let next = url;
    for (let i = 0; i < 4; i++) {
      const res = await fetch(next, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      const loc = res.headers.get('location');
      if (!loc) break;
      const found = parse(decodeURIComponent(loc));
      if (found) return found;
      next = new URL(loc, next).toString();
    }
  } catch { /* offline or blocked – admin can enter coordinates */ }
  return null;
}

/** Build merchant data from an approved registration. */
export function merchantFromRegistration(d, pricing) {
  const groups = [];
  const groupOf = name => {
    let g = groups.find(x => x.name === name);
    if (!g) { g = { name, emoji: SERVICE_GROUPS.find(x => x.name === name)?.emoji || '⭐', sections: [] }; groups.push(g); }
    return g;
  };
  d.services.forEach((s, i) => {
    const g = groupOf(s.group);
    const secName = s.section ? properCase(s.section) : s.group;
    let sec = g.sections.find(x => x.name === secName);
    if (!sec) { sec = { name: secName, note: '', services: [] }; g.sections.push(sec); }
    const override = pricing?.overrides?.[s.id];
    sec.services.push({
      id: 'svc-' + String(i).padStart(3, '0') + '-' + s.id.replace(/[^\w-]/g, '').slice(0, 12),
      name: properCase(s.name), note: s.note, duration: s.duration, onwards: s.onwards, handsOrToes: s.handsOrToes,
      variants: s.variants.map((v, j) => ({ id: String(j), label: v.label, regularPrice: v.regularPrice })),
      merchantOffer: s.offer,
      ...(Number.isInteger(override) ? { discountPct: override } : {}),
    });
  });
  groups.sort((a, b) => SERVICE_GROUPS.findIndex(x => x.name === a.name) - SERVICE_GROUPS.findIndex(x => x.name === b.name));
  const type = BUSINESS_TYPES.find(t => t.key === d.business.type) || BUSINESS_TYPES[0];
  const gender = { unisex: 'Unisex', men: 'Men', women: 'Women' }[d.business.gender];
  return {
    category: type.category,
    data: {
      name: properCase(d.business.name), tagline: d.business.description || `${gender} ${type.label.replace(/^\S+\s/, '').toLowerCase()}`,
      businessType: type.key, gender: d.business.gender, area: d.business.area, address: properCase(d.business.address),
      lat: d.business.lat, lng: d.business.lng, mapsUrl: d.business.mapsUrl, storePhone: normPhone(d.business.storePhone),
      hours: d.hours, appointment: d.hours.appointment,
      brand: d.photos.logo[0] ? { logo: d.photos.logo[0], bg: '#FFFFFF' } : null,
      photos: { cover: d.photos.storefront[0] || null, gallery: [...d.photos.storefront, ...d.photos.interior], menu: d.photos.menu },
      menu: { groups },
      notes: [],
    },
  };
}
