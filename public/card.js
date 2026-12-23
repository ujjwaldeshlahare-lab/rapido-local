// Listing card – shared by the customer app and the admin preview.
import { esc, money } from './common.js';

// Category card photos: free stock photos from Pexels (Pexels licence – free for commercial use, no credit needed).
// Swap any id for your own photo later; a category without a photo falls back to a plain card.
export const PEXELS = { salons: 3993453, spas: 6187418, fitness: 35540076, gaming: 29702648, fashion: 5490970, footwear: 4914808,
  eyewear: 5201989, jewellery: 1616096, education: 40895265, health: 6074931, pets: 6130994 };
export const catPhoto = k => PEXELS[k] ? `https://images.pexels.com/photos/${PEXELS[k]}/pexels-photo-${PEXELS[k]}.jpeg?auto=compress&cs=tinysrgb&w=360&h=480&fit=crop` : '';


export function listingCard(c, i = 0) {
  const s = c.summary;
  let sticker;
  if (c.type === 'boost') sticker = `<span class="sticker obadge">Free entry</span>`;
  else if (s?.hasOffers) sticker = `<span class="sticker obadge"><i>%</i>${s.flat ? 'Flat' : 'Up to'} ${s.maxPct}% off</span>`;
  else sticker = `<span class="sticker obadge soon">Offers soon</span>`;
  const brand = c.brand?.logo;
  const photo = c.cover || catPhoto(c.category);
  const topStyle = brand ? `background:${esc(c.brand.bg || '#fff')}` : c.type === 'boost' ? 'background:#2B2F7A' : photo ? `background-image:url('${esc(photo)}')` : 'background:var(--soft)';
  const km = typeof c.distanceKm === 'number' ? (c.distanceKm < 0.1 ? 'Near you' : c.distanceKm + ' km') : null;
  const info = c.type === 'boost'
    ? [c.boost?.dateText, c.boost?.venue, km].filter(Boolean).join(' · ')
    : ([c.businessType === 'spa' ? 'Spa' : '', c.area, km, c.moreOutlets ? `+${c.moreOutlets} more outlet${c.moreOutlets > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || c.tagline || '');
  const foot = c.type === 'boost' ? 'No payment needed' : s?.hasOffers ? `${s.serviceCount} services · from ${money(s.fromPrice)} with coupon` : `${s?.serviceCount || 0} services · prices soon`;
  return `<a class="card" href="/b/${esc(c.slug)}${c.chip && c.tab ? '?tab=' + encodeURIComponent(c.tab) : ''}" style="animation-delay:${i * 60}ms">
    <div class="ctop ${brand ? 'brand' : ''}" style="${topStyle}"><span class="tag">${c.type === 'boost' ? '★ FREE PASS' : '★ RAPIDO EXCLUSIVE'}</span>
      ${brand ? `<img class="brandimg" src="${esc(brand)}" alt="${esc(c.name)} logo">` : ''}${sticker}</div>
    <div class="cbody"><h3>${esc(c.name)}</h3><div class="info">${esc(info)}</div>
      <div class="foot"><span>${esc(foot)}</span><span class="go ${c.type === 'boost' ? 'y' : ''}">${c.type === 'boost' ? 'Get free pass' : 'View services'}</span></div></div></a>`;
}
