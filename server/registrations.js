// Merchant registration: draft shape, cleaning, validation and conversion into a live merchant.
import { BUSINESS_TYPES, SERVICE_GROUPS, GENDERED_TYPES, DAYS, APPOINTMENT_RULES } from './catalog.js';
import { properCase, normPhone } from './util.js';
import { BLR_LOCALITIES } from './localities.js';

const pin = (v, area) => (/^\d{6}$/.test(String(v || '').trim()) ? String(v).trim() : BLR_LOCALITIES.find(([a]) => a === area)?.[1] || '');

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, min, max) => { if (v === null || v === undefined || String(v).trim() === '') return null; const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : null; };
const fl = v => { if (v === null || v === undefined || String(v).trim() === '') return null; const n = Number(v); return Number.isFinite(n) && n !== 0 ? n : null; };
const urlList = (v, max) => (Array.isArray(v) ? v : []).filter(u => typeof u === 'string' && /^\/uploads\/[\w.-]+$/.test(u)).slice(0, max);

export function emptyDraft(phone) {
  const day = { open: '10:00', close: '21:00', closed: false };
  return {
    business: { name: '', type: 'salon', gender: 'unisex', area: '', pincode: '', address: '', mapsUrl: '', lat: null, lng: null, storePhone: '', description: '' },
    owner: { name: '', email: '', phone, whatsapp: true },
    hours: { same: true, days: Object.fromEntries(DAYS.map(d => [d, { ...day }])), appointment: 'preferred' },
    services: [], menuOnly: false, discountPct: null,
    photos: { storefront: [], interior: [], menu: [], logo: [] },
    payout: { gstin: '', gstRegistered: true, pricesInclGst: false },
    payments: { full: true, partial: true },
    outlets: [],
    agreed: false,
  };
}

/** Keep only known fields with sane sizes. */
export async function cleanDraft(input, prev, phone, dataKey) {
  const d = emptyDraft(phone);
  const b = input?.business || {};
  d.business = {
    name: str(b.name, 80), type: BUSINESS_TYPES.some(t => t.key === b.type) ? b.type : 'salon',
    gender: ['unisex', 'men', 'women'].includes(b.gender) ? b.gender : 'unisex',
    area: str(b.area, 60), pincode: pin(b.pincode, str(b.area, 60)), address: str(b.address, 240), mapsUrl: str(b.mapsUrl, 300),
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
  d.discountPct = int(input?.discountPct, 1, 90);
  const defGroup = (BUSINESS_TYPES.find(t => t.key === d.business.type) || BUSINESS_TYPES[0]).group;
  d.services = (Array.isArray(input?.services) ? input.services : []).slice(0, 400).map((s, i) => {
    const variants = (Array.isArray(s.variants) ? s.variants : []).slice(0, 4)
      .map(v => ({ label: str(v.label, 30), regularPrice: int(v.regularPrice, 1, 500000) }));
    const offer = s.offer || {};
    return {
      id: str(s.id, 40) || 's' + i,
      group: SERVICE_GROUPS.some(g => g.name === s.group) ? s.group : defGroup,
      section: str(s.section, 60), name: str(s.name, 80), duration: int(s.duration, 5, 600),
      note: str(s.note, 80), onwards: !!s.onwards, handsOrToes: !!s.handsOrToes,
      variants: variants.length ? variants : [{ label: '', regularPrice: null }],
      offer: offer.type === 'net' ? { type: 'net', value: int(offer.value, 1, 500000) } : { type: 'discount', value: int(offer.value, 1, 90) ?? d.discountPct, custom: !!offer.custom && int(offer.value, 1, 90) !== null },
    };
  });
  d.menuOnly = !!input?.menuOnly;
  const p = input?.photos || {};
  d.photos = { storefront: urlList(p.storefront, 1), interior: urlList(p.interior, 8), menu: urlList(p.menu, 6), logo: urlList(p.logo, 1) };
  // Customers pay the merchant directly at the store, so no bank or UPI details are collected – only GST.
  const po = input?.payout || {};
  d.payout = { gstin: str(po.gstin, 15).toUpperCase(), gstRegistered: po.gstRegistered !== false, pricesInclGst: po.gstRegistered !== false && po.pricesInclGst === true };
  // More outlets of the same brand: each has its own address and location; name, prices, hours and photos are shared.
  d.outlets = (Array.isArray(input?.outlets) ? input.outlets : []).slice(0, 50).map((o, i) => ({
    id: str(o?.id, 24).replace(/[^\w-]/g, '') || 'o' + Date.now().toString(36) + i,
    area: str(o?.area, 60), pincode: pin(o?.pincode, str(o?.area, 60)), address: str(o?.address, 240), mapsUrl: str(o?.mapsUrl, 300),
    lat: fl(o?.lat), lng: fl(o?.lng), storePhone: str(o?.storePhone, 20),
  }));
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
  if (d.menuOnly) {
    need(d.photos.menu.length >= 1, 'services', 'Rate card photo');
    need(d.discountPct, 'services', 'Discount for Rapido customers');
  } else {
    need(d.services.length >= 1, 'services', 'At least one item with a price');
    let askedDiscount = false;
    d.services.forEach((s, i) => {
      need(s.name, 'services', `Service ${i + 1}: name`);
      need(s.variants.every(v => v.regularPrice), 'services', `${s.name || 'Service ' + (i + 1)}: regular price`);
      if (!s.offer.value && !d.discountPct) { if (!askedDiscount) need(false, 'services', 'Discount for Rapido customers'); askedDiscount = true; }
      else need(s.offer.value, 'services', `${s.name || 'Item ' + (i + 1)}: your offer`);
      if (s.offer.type === 'net' && s.offer.value) need(s.variants.length === 1 && s.offer.value < s.variants[0].regularPrice, 'services', `${s.name}: net rate must be below regular price`);
    });
  }
  need(d.photos.storefront.length === 1, 'photos', 'Storefront photo');
  need(d.photos.interior.length >= 2, 'photos', 'At least 2 photos of the inside');
  (d.outlets || []).forEach((o, i) => {
    const n = `Outlet ${i + 2}`;
    need(o.area, 'business', `${n}: area`);
    need(o.address.length >= 8, 'business', `${n}: full address`);
    need(/^https?:\/\//.test(o.mapsUrl) || (Number.isFinite(o.lat) && Number.isFinite(o.lng)), 'business', `${n}: Google Maps link`);
    if (o.storePhone) need(normPhone(o.storePhone), 'business', `${n}: store phone (10-digit mobile)`);
  });
  need(d.agreed, 'payout', 'Agreement to merchant terms');
  return { ok: miss.length === 0, missing: miss };
}

/** Automatic checks shown to admins. */
export async function autoChecks(db, reg, d) {
  const checks = [];
  const add = (ok, text) => checks.push({ ok, text });
  add(true, 'Mobile number given (not verified – call to confirm)');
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
  return checks;
}

/** Try to read coordinates from a Google Maps URL. Short links (maps.app.goo.gl, goo.gl, share.google)
 *  are followed, and the final page is scanned for coordinates when the redirects don't carry them. */
export async function coordsFromMapsUrl(url) {
  const parse = u => {
    const t = String(u);
    const m = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)
      || t.match(/[?&](?:q|query|ll|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i)
      || t.match(/\[null,null,(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})\]/);
    if (!m) return null;
    const c = { lat: Number(m[1]), lng: Number(m[2]) };
    return Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 && (c.lat || c.lng) ? c : null;
  };
  const direct = parse(url);
  if (direct) return direct;
  try {
    const u = new URL(url);
    if (!/(^|\.)goo\.gl$|(^|\.)google\.[a-z.]+$|^share\.google$|(^|\.)google$/.test(u.hostname)) return null;
    let next = u.toString();
    for (let i = 0; i < 6; i++) {
      const res = await fetch(next, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(6000) });
      const loc = res.headers.get('location');
      if (loc) {
        const found = parse(loc) || parse(decodeURIComponent(loc));
        if (found) return found;
        next = new URL(loc, next).toString();
        continue;
      }
      if (res.ok) { const body = (await res.text()).slice(0, 600_000); return parse(body) || parse(decodeURIComponent(body.replace(/%(?![0-9A-F]{2})/gi, ''))); }
      break;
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
      name: properCase(d.business.name), tagline: d.business.description || (GENDERED_TYPES.includes(type.key) ? `${gender} ` : '') + type.label.replace(/^\S+\s/, '').toLowerCase(),
      businessType: type.key, gender: d.business.gender, area: d.business.area, pincode: d.business.pincode || '', address: properCase(d.business.address),
      lat: d.business.lat, lng: d.business.lng, mapsUrl: d.business.mapsUrl, storePhone: normPhone(d.business.storePhone),
      hours: d.hours, appointment: d.hours.appointment,
      brand: d.photos.logo[0] ? { logo: d.photos.logo[0], bg: '#FFFFFF' } : null,
      photos: { cover: d.photos.storefront[0] || null, gallery: [...d.photos.storefront, ...d.photos.interior], menu: d.photos.menu },
      menu: { groups },
      notes: [],
    },
  };
}

/** Clean an admin-edited service list for a live listing and rebuild menu.groups from it. */
export function listingMenu(rows, previous = []) {
  const prev = new Map(previous.map(x => [x.id, x]));
  const groups = [];
  const groupOf = name => {
    let g = groups.find(x => x.name === name);
    if (!g) { g = { name, emoji: SERVICE_GROUPS.find(x => x.name === name)?.emoji || '⭐', sections: [] }; groups.push(g); }
    return g;
  };
  (Array.isArray(rows) ? rows : []).slice(0, 600).forEach((r, i) => {
    const name = str(r?.name, 80);
    if (!name) return;
    const por = !!r.priceOnRequest;
    const variants = (Array.isArray(r.variants) ? r.variants : []).slice(0, 6)
      .map((v, j) => ({ id: String(j), label: str(v?.label, 30), regularPrice: int(v?.regularPrice, 1, 500000) }))
      .filter(v => por || v.regularPrice);
    if (!variants.length && !por) return;
    const old = prev.get(String(r.id || ''));
    const g = groupOf(SERVICE_GROUPS.some(x => x.name === r.group) ? r.group : 'Other');
    const secName = str(r.section, 60) || g.name;
    let sec = g.sections.find(x => x.name === secName);
    if (!sec) { sec = { name: secName, note: '', services: [] }; g.sections.push(sec); }
    const pct = int(r.discountPct, 0, 90);
    sec.services.push({
      ...(old || {}),
      id: old?.id || 'svc-' + Date.now().toString(36) + '-' + i,
      name, note: str(r.note, 80), onwards: !!r.onwards, priceOnRequest: por,
      variants: variants.length ? variants : [{ id: '0', label: '', regularPrice: null }],
      ...(pct === null ? { discountPct: undefined } : { discountPct: pct }),
    });
  });
  groups.sort((a, b) => SERVICE_GROUPS.findIndex(x => x.name === a.name) - SERVICE_GROUPS.findIndex(x => x.name === b.name));
  return { groups };
}

/** Photo lists for a live listing: uploaded files or bundled assets only. */
export function listingPhotos(p) {
  const ok = u => typeof u === 'string' && /^\/(uploads|assets)\/[\w./-]+$/.test(u) && !u.includes('..');
  const list = (v, max) => (Array.isArray(v) ? v : []).filter(ok).slice(0, max);
  return { cover: ok(p?.cover) ? p.cover : null, gallery: list(p?.gallery, 12), menu: list(p?.menu, 8) };
}
