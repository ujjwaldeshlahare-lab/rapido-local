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

/* Salons & spas is one category. Customers narrow it by service type with chips; each chip is a set of
 * menu groups (set by smart sort at registration, checked by the merchant, fixable in admin). */
export const SERVICE_CHIPS = [
  { key: 'hair', name: 'Hair', groups: ['Hair', 'Men', 'Women', 'Kids'] },
  { key: 'skin', name: 'Skin & facials', groups: ['Skin'] },
  { key: 'nails', name: 'Nails', groups: ['Nails'] },
  { key: 'waxing', name: 'Waxing', groups: ['Waxing'] },
  { key: 'makeup', name: 'Makeup', groups: ['Makeup'] },
  { key: 'massage', name: 'Massage & body', groups: ['Body & massage'] },
  { key: 'packages', name: 'Packages', groups: ['Packages'] },
];
const SALON_GROUPS = new Set(['Hair', 'Women', 'Men', 'Kids', 'Skin', 'Waxing', 'Nails', 'Makeup']);
const SPA_WORDS = /massage|reflexolog|\bspa\b|body (scrub|polish|wrap)|aroma|potli|shirodhara|abhyanga|deep tissue/i;
/** Which chip a service belongs to. A massage filed under "Services"/"Other" still counts as Massage & body;
 *  services inside a salon group stay there (head massage = Hair, spa pedicure = Nails). */
export function chipOf(groupName, sectionName = '', serviceName = '') {
  const c = SERVICE_CHIPS.find(x => x.groups.includes(groupName));
  if (c) return c.key;
  if (!SALON_GROUPS.has(groupName) && SPA_WORDS.test(`${sectionName} ${serviceName}`)) return 'massage';
  return null;
}
/** The part of a menu that falls under a chip. */
export function menuForChip(menu, chip) {
  if (!chip) return menu;
  return {
    ...menu,
    groups: (menu?.groups || []).map(g => ({ ...g, sections: g.sections.map(s => ({ ...s, services: s.services.filter(v => chipOf(g.name, s.name, v.name) === chip) })).filter(s => s.services.length) }))
      .filter(g => g.sections.length),
  };
}
/** Chips a business offers. */
export const chipsOf = m => [...new Set((m.menu?.groups || []).flatMap(g => g.sections.flatMap(s => s.services.map(v => chipOf(g.name, s.name, v.name)))).filter(Boolean))];

/** Listing card data. */
export function cardView(m, from = config.defaults.center, chip = null) {
  // With a chip picked, the card's offer is for those services, and the business page opens on them.
  const sub = chip ? menuForChip(m.menu, chip) : null;
  const summary = m.type === 'pass' ? offerSummary(sub ? { ...m, menu: sub } : m) : null;
  return {
    chip: chip || null, tab: sub?.groups?.[0]?.name || null, businessType: m.businessType || null, id: m.id, slug: m.slug, type: m.type, category: m.category, name: m.name, area: m.area || '',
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

/** Full business page data, with merchant-only fields removed. */
export function publicView(m, from = config.defaults.center) {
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
    id: m.id, slug: m.slug, type: m.type, category: m.category, name: m.name, tagline: m.tagline || '',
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
