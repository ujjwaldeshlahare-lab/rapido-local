// Seeds the first live merchant (CaRE Wellness) on an empty database. Disable with SEED_DEMO=false.
import menu from '../data/seed/care-wellness-menu.js';
import { nowIso } from './util.js';
import { DAYS } from './catalog.js';

export async function seed(db) {
  if ((await db.one('SELECT COUNT(*) AS n FROM merchants')).n > 0) return false;
  const t = nowIso();
  const data = {
    name: 'CaRE Wellness',
    tagline: 'A unisex salon for hair, skin, body and nails',
    businessType: 'salon', gender: 'unisex',
    area: '', address: '', lat: null, lng: null, mapsUrl: '', storePhone: '',
    hours: { same: true, days: Object.fromEntries(DAYS.map(d => [d, { open: '10:00', close: '21:00', closed: false }])), appointment: 'preferred' },
    appointment: 'preferred',
    brand: { logo: '/assets/merchants/care-logo.png', sub: '/assets/merchants/care-franchise.png', subAlt: 'A CurlCare franchise', bg: '#FFFAF4' },
    photos: { cover: null, gallery: [], menu: [] },
    menu: structuredClone(menu),
    notes: [
      'Prices for some hair services depend on hair length: Short – up to shoulder · Medium – up to upper back · Long – below upper back.',
      '“From” prices are starting prices; the salon confirms the final price and your discount still applies.',
      'Nail prices are the same for hands or toes.',
      'Menu prices exclude GST.',
    ],
    redeemPin: String(1000 + Math.floor(Math.random() * 9000)),
    setupTodo: ['Add CaRE’s own rate per service (net or discount) – booking amount uses 25% of the customer price until then', 'Add address, Maps link and coordinates', 'Confirm opening hours', 'Confirm GST rate from a CaRE invoice', 'Confirm Balayage price'],
  };
  const code = 'RLM-' + String(await db.next('merchant')).padStart(4, '0');
  // ON CONFLICT: two copies of the app may seed at the same moment; only one row is kept.
  await db.run(`INSERT INTO merchants (id, slug, type, status, category, merchant_code, data, discount_pct, part_pct, tax_status, gst_pct, featured, created_at, updated_at)
          VALUES (?, ?, 'pass', 'live', 'salons', ?, ?, 40, 25, 'registered', 5, 1, ?, ?) ON CONFLICT DO NOTHING`,
  'm_care_wellness', 'care-wellness', code, JSON.stringify(data), t, t);
  return true;
}
