// Listing card – shared by the customer app and the admin preview.
import { esc, money } from './common.js';

export function listingCard(c, i = 0) {
  const s = c.summary;
  let sticker;
  if (c.type === 'boost') sticker = `<span class="sticker hot"><small>ENTRY</small>FREE</span>`;
  else if (s?.hasOffers) sticker = `<span class="sticker ${s.flat ? 'hot' : ''}"><small>${s.flat ? 'FLAT' : 'UP TO'}</small>${s.maxPct}% OFF</span>`;
  else sticker = `<span class="sticker"><small>OFFER</small>SOON</span>`;
  const brand = c.brand?.logo;
  const topStyle = brand ? `background:${esc(c.brand.bg || '#fff')}` : c.cover ? `background-image:linear-gradient(0deg,rgba(0,0,0,.45),rgba(0,0,0,.05)),url('${esc(c.cover)}')` : c.type === 'boost' ? 'background:linear-gradient(150deg,#2E3192,#1B1464)' : 'background:linear-gradient(150deg,#D9577F,#9C2F5F)';
  const km = typeof c.distanceKm === 'number' ? (c.distanceKm < 0.1 ? 'Near you' : c.distanceKm + ' km') : null;
  const info = c.type === 'boost'
    ? [c.boost?.dateText, c.boost?.venue, km].filter(Boolean).join(' · ')
    : ([c.area, km].filter(Boolean).join(' · ') || c.tagline || '');
  const foot = c.type === 'boost' ? '🎟️ No payment needed' : s?.hasOffers ? `${s.serviceCount} services · from ${money(s.fromPrice)}` : `${s?.serviceCount || 0} services · prices soon`;
  return `<a class="card" href="/b/${esc(c.slug)}" style="animation-delay:${i * 60}ms">
    <div class="ctop ${brand ? 'brand' : ''}" style="${topStyle}"><span class="tag">${c.type === 'boost' ? '★ FREE PASS' : '★ RAPIDO EXCLUSIVE'}</span>
      ${brand ? `<img class="brandimg" src="${esc(brand)}" alt="${esc(c.name)} logo">` : !c.cover ? `<span class="em">${c.type === 'boost' ? '🎓' : '💇'}</span>` : ''}${sticker}</div>
    <div class="cbody"><h3>${esc(c.name)}</h3><div class="info">${esc(info)}</div>
      <div class="foot"><span>${esc(foot)}</span><span class="go ${c.type === 'boost' ? 'y' : ''}">${c.type === 'boost' ? 'Get free pass' : 'View services'}</span></div></div></a>`;
}
