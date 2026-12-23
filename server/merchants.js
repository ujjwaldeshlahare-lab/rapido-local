// Merchant read models: what customers see, what listing cards show.
import { config } from './config.js';
import { offerSummary, allServices, discountFor, customerPrice } from './pricing.js';
import { APPOINTMENT_RULES, DAYS } from './catalog.js';
import { distanceKm } from './util.js';

export function loadMerchant(row) {
  if (!row) return null;
  const data = JSON.parse(row.data);
  return {
    id: row.id, slug: row.slug, type: row.type, status: row.status, category: row.category,
    merchantCode: row.merchant_code, registrationId: row.registration_id, featured: !!row.featured,
    discountPct: row.discount_pct, partPct: row.part_pct, taxStatus: row.tax_status, gstPct: row.gst_pct, pricesInclGst: !!data.pricesInclGst,
    createdAt: row.created_at, updatedAt: row.updated_at,
    ...data,
  };
}

export const getMerchantBySlug = async (db, slug) => loadMerchant(await db.one('SELECT * FROM merchants WHERE slug = ?', slug));
export const getMerchantById = async (db, id) => loadMerchant(await db.one('SELECT * FROM merchants WHERE id = ?', id));
export const liveMerchants = async db => (await db.all("SELECT * FROM merchants WHERE status = 'live'")).map(loadMerchant).filter(boostActive);

function boostActive(m) {
  if (m.type !== 'boost') return true;
  const t = Date.now();
  return (!m.boost?.startsAt || Date.parse(m.boost.startsAt) <= t) && (!m.boost?.endsAt || Date.parse(m.boost.endsAt) > t);
}

export function rideLink(m) {
  if (Number.isFinite(m.lat) && Number.isFinite(m.lng)) {
    return config.rideLinkTemplate.replace('{lat}', m.lat).replace('{lng}', m.lng).replace('{name}', encodeURIComponent(m.name));
  }
  return m.mapsUrl || null;
}

export function hoursText(hours) {
  if (!hours?.days) return null;
  const fmt = t => {
    if (!t) return '';
    const [h, mi] = t.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM', hh = ((h + 11) % 12) + 1;
    return hh + (mi ? ':' + String(mi).padStart(2, '0') : '') + ' ' + ap;
  };
  const open = DAYS.filter(d => !hours.days[d]?.closed);
  if (!open.length) return null;
  const first = hours.days[open[0]];
  const same = open.every(d => hours.days[d].open === first.open && hours.days[d].close === first.close);
  const range = `${fmt(first.open)} – ${fmt(first.close)}`;
  if (same && open.length === 7) return `Open daily, ${range}`;
  const closed = DAYS.filter(d => hours.days[d]?.closed).map(d => d[0].toUpperCase() + d.slice(1));
  return same ? `${range}${closed.length ? ' · closed ' + closed.join(', ') : ''}` : 'Hours vary by day';
}

/* A salon that also offers massages shows up under Spas too (with only its spa services),
 * and a spa that also does hair or nails shows up under Salons (with only those). */
const SALON_GROUPS = new Set(['Hair', 'Women', 'Men', 'Kids', 'Skin', 'Waxing', 'Nails', 'Makeup']);
const SPA_WORDS = /massage|reflexolog|\bspa\b|body (scrub|polish|wrap)|aroma|potli|shirodhara|abhyanga|thai|swedish|deep tissue/i;
// Spa = the Body & massage group, or a massage/spa service filed outside the salon groups (Hair, Nails…).
const isSpa = (g, s, svc) => g.name === 'Body & massage' || (!SALON_GROUPS.has(g.name) && SPA_WORDS.test(`${s.name} ${svc.name}`));
const CROSS = {
  spas: (g, s, svc) => isSpa(g, s, svc),
  salons: (g, s, svc) => SALON_GROUPS.has(g.name) && !isSpa(g, s, svc),
};
const crossable = c => c === 'salons' || c === 'spas';

/** The menu as seen from a category: the whole menu in its own category, only the matching services in the other. */
export function menuFor(m, cat) {
  if (!cat || cat === m.category || !CROSS[cat] || !crossable(m.category)) return m.menu;
  const keep = CROSS[cat];
  return {
    ...m.menu,
    groups: (m.menu?.groups || []).map(g => ({ ...g, sections: g.sections.map(s => ({ ...s, services: s.services.filter(svc => keep(g, s, svc)) })).filter(s => s.services.length) }))
      .filter(g => g.sections.length),
  };
}
/** Does this business belong in the category – its own, or Salons/Spas through its services? */
export function inCategory(m, cat) {
  if (m.category === cat) return true;
  return m.type === 'pass' && crossable(cat) && crossable(m.category) && allServices(menuFor(m, cat)).length > 0;
}

/** Listing card data. */
export function cardView(m, from = config.defaults.center, cat = null) {
  const via = cat && cat !== m.category && crossable(cat) ? cat : null;
  const summary = m.type === 'pass' ? offerSummary(via ? { ...m, menu: menuFor(m, via) } : m) : null;
  return {
    via, id: m.id, slug: m.slug, type: m.type, category: m.category, name: m.name, area: m.area || '',
    tagline: m.tagline || '', brand: m.brand || null, cover: m.photos?.cover || null,
    distanceKm: distanceKm(from, { lat: m.lat, lng: m.lng }),
    summary, boost: m.type === 'boost' ? m.boost : null, featured: m.featured,
    chain: m.brandRef && m.registrationId ? m.registrationId : null,
  };
}

/** Nearest first (unknown locations last). A chain shows only its nearest outlet, with a count of the others. */
export function nearestFirst(cards) {
  const d = c => (typeof c.distanceKm === 'number' ? c.distanceKm : 9999);
  const sorted = [...cards].sort((a, b) => d(a) - d(b) || (b.summary?.maxPct || 0) - (a.summary?.maxPct || 0));
  const seen = new Map(), out = [];
  for (const c of sorted) {
    if (c.chain && seen.has(c.chain)) { seen.get(c.chain).moreOutlets += 1; continue; }
    const card = { ...c, moreOutlets: 0 };
    if (c.chain) seen.set(c.chain, card);
    out.push(card);
  }
  return out;
}

/** Full business page data, with merchant-only fields removed. via = the category it was opened from. */
export function publicView(m0, from = config.defaults.center, via = null) {
  const v = via && via !== m0.category && crossable(via) && crossable(m0.category) ? via : null;
  const m = v ? { ...m0, menu: menuFor(m0, v) } : m0;
  const menu = {
    groups: (m.menu?.groups || []).map(g => ({
      name: g.name, emoji: g.emoji,
      sections: g.sections.map(s => ({
        name: s.name, note: s.note || '',
        services: s.services.map(svc => {
          const pct = discountFor(m, svc);
          return {
            id: svc.id, name: svc.name, note: svc.note || '', duration: svc.duration || null,
            onwards: !!svc.onwards, handsOrToes: !!svc.handsOrToes, priceOnRequest: !!svc.priceOnRequest,
            discountPct: pct,
            variants: (svc.variants || []).map(v => ({ id: v.id, label: v.label || '', regularPrice: v.regularPrice, price: pct === null ? null : customerPrice(v.regularPrice, pct) })),
          };
        }),
      })),
    })),
  };
  return {
    via: v, id: m.id, slug: m.slug, type: m.type, category: m.category, name: m.name, tagline: m.tagline || '',
    gender: m.gender || null, area: m.area || '', address: m.address || '', businessType: m.businessType || null,
    hoursText: hoursText(m.hours), appointment: APPOINTMENT_RULES[m.appointment] || null,
    brand: m.brand || null, photos: { cover: m.photos?.cover || null, gallery: m.photos?.gallery || [] }, notes: m.notes || [],
    distanceKm: distanceKm(from, { lat: m.lat, lng: m.lng }), rideLink: rideLink(m), mapsUrl: m.mapsUrl || null,
    discountPct: m.discountPct, partPct: m.partPct, taxStatus: m.taxStatus, gstPct: m.gstPct, pricesInclGst: !!m.pricesInclGst,
    summary: m.type === 'pass' ? offerSummary(m) : null,
    serviceCount: allServices(m.menu).length,
    boost: m.type === 'boost' ? m.boost : null,
    menu,
  };
}
