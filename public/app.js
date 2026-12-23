// Customer app: home → listing → business page → checkout → voucher, plus My vouchers.
import { $, $$, esc, money, api, toast, buzz, store, uuid, sheet, fmtDate, fmtDateTime } from './common.js';
import { listingCard, catPhoto } from './card.js';

const root = $('#app');
let META = null;

// Keep campaign attribution (e.g. ?campaign_id=…&ad_placement=…) for the session.
(() => {
  const p = new URLSearchParams(location.search), keep = {};
  for (const k of ['campaign_id', 'ad_placement', 'utm_source', 'utm_medium', 'utm_campaign', 'cluster']) if (p.get(k)) keep[k] = p.get(k).slice(0, 100);
  if (Object.keys(keep).length) store.sset('attribution', keep);
})();

/* ───────── router ───────── */
const routes = [
  [/^\/$/, home],
  [/^\/explore\/?$/, explore],
  [/^\/b\/([\w-]+)\/?$/, business],
  [/^\/checkout\/?$/, checkout],
  [/^\/v\/([\w-]+)\/?$/, voucher],
];
export function go(path, replace = false) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  render();
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || !routes.some(([re]) => re.test(u.pathname))) return;
  e.preventDefault();
  go(u.pathname + u.search);
});
window.addEventListener('popstate', render);

async function render() {
  document.querySelectorAll('.overlay, .bar').forEach(el => el.remove()); document.body.classList.remove('hasbar');
  root.classList.remove('tinted'); root.style.removeProperty('--tint');
  document.getElementById('toast')?.classList.remove('on');
  try {
    META ??= await api('/api/meta');
    for (const [re, fn] of routes) {
      const m = location.pathname.match(re);
      if (m) { await fn(...m.slice(1)); window.scrollTo(0, 0); return; }
    }
    root.innerHTML = `${header()}<div class="pad empty">Page not found. <a href="/">Go home</a></div>`;
  } catch (e) {
    root.innerHTML = `${header()}<div class="pad empty">${esc(e.message)}<br><br><a class="btn y" href="/">Back to home</a></div>`;
  }
}

/* ───────── shared bits ───────── */
const initials = n => String(n || '').split(/\s+/).filter(w => w && !/^(the|a|an)$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const ICON = { pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>', search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>', clock: '<svg viewBox="0 0 24 24" fill="none" stroke="#6F6B61" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>', cal: '<svg viewBox="0 0 24 24" fill="none" stroke="#6F6B61" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>', pin2: '<svg viewBox="0 0 24 24" fill="none" stroke="#6F6B61" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>' };
const catByKey = k => META.categories.find(c => c.key === k);
function header({ ticker = null } = {}) {
  return `<header class="top"><a class="logo" href="/"><img class="brandimg" src="/assets/brand/rapido-logo.png" alt="Rapido" onerror="this.parentNode.classList.add('nologo');this.remove()"><span class="wm">rapido</span></a><button class="loc" id="locBtn" title="Change location">${ICON.pin}${esc(myLoc()?.area || META?.defaultArea || 'Bengaluru')} <span style="color:#A39E92">▾</span></button></header>
  ${ticker?.length ? `<div class="ticker" aria-hidden="true"><div>${[...ticker, ...ticker].map(t => `<span>${esc(t)}</span>`).join('')}</div></div>` : ''}`;
}
const footer = () => `<footer class="site">Exclusive local deals, only on Rapido</footer>`;

/* ───────── location ───────── */
// The customer's location sets the area shown in the header and the distances on every card.
const myLoc = () => store.get('rl_loc', null);
const locQS = () => { const l = myLoc(); return l?.lat !== undefined ? `lat=${l.lat}&lng=${l.lng}` : ''; };
function kmBetween(a, b, c, d) {
  const r = x => x * Math.PI / 180, h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
function nearestArea(lat, lng) {
  let best = null, bd = Infinity;
  for (const [name, [a, b]] of Object.entries(META?.areaCoords || {})) { const d = kmBetween(lat, lng, a, b); if (d < bd) { bd = d; best = name; } }
  return bd <= 6 ? best : null;
}
/** Ask the browser for the location. Resolves true when found. */
function locate(fresh = false) {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition(pos => {
      const lat = +pos.coords.latitude.toFixed(4), lng = +pos.coords.longitude.toFixed(4);
      store.set('rl_loc', { lat, lng, area: nearestArea(lat, lng) || 'Near you', src: 'gps', at: Date.now() });
      resolve(true);
    }, () => resolve(false), { enableHighAccuracy: false, timeout: 10000, maximumAge: fresh ? 0 : 600000 });
  });
}
/** Every page load: re-read the GPS location (unless the customer picked an area by hand) and
 *  redraw the home / listing page if they have moved, so "nearest first" is always right. */
async function refreshLocation() {
  const cur = myLoc();
  if (!cur || cur.src !== 'gps') return; // first visit asks on the home page; a hand-picked area stays
  if (!await locate(true)) return;
  const now = myLoc();
  if (kmBetween(cur.lat, cur.lng, now.lat, now.lng) > 0.2 && /^\/(explore)?$/.test(location.pathname)) render();
}
function locSheet() {
  const cur = myLoc()?.area;
  sheet(`<h3>Where are you?</h3><p class="sub" style="margin-top:6px">We show deals and distances from here.</p>
    <button class="btn d" id="gps" style="margin-top:16px">Use my current location</button>
    <p class="errmsg" id="gerr" hidden>Couldn't get your location. Allow location access, or pick your area below.</p>
    <div class="lbl" style="margin:18px 0 8px;text-align:left">Or pick your area</div>
    <div class="chips" style="flex-wrap:wrap;overflow:visible">${Object.keys(META.areaCoords || {}).map(a => `<button class="chip ${a === cur ? 'on' : ''}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div>`,
  (el, close) => {
    $('#gps', el).onclick = async () => {
      $('#gps', el).textContent = 'Finding you…';
      if (await locate()) { close(); toast('Showing deals near ' + myLoc().area); render(); }
      else { $('#gps', el).textContent = 'Use my current location'; $('#gerr', el).hidden = false; }
    };
    $$('[data-area]', el).forEach(b => b.onclick = () => {
      const [lat, lng] = META.areaCoords[b.dataset.area];
      store.set('rl_loc', { lat, lng, area: b.dataset.area, src: 'pick', at: Date.now() });
      close(); render();
    });
  });
}
document.addEventListener('click', e => { if (e.target.closest('#locBtn')) locSheet(); });
const supportText = () => { const sp = META.support || {}; return [sp.phone && `<a href="tel:${esc(sp.phone)}">${esc(sp.phone)}</a>`, sp.email && `<a href="mailto:${esc(sp.email)}">${esc(sp.email)}</a>`].filter(Boolean).join(' · '); };
const unlockText = () => { const u = META.unlock || { min: 99, max: 199 }; return `₹${u.min}–₹${u.max}`; };

function deviceId() {
  let id = store.get('rl_device');
  if (!id) { id = uuid(); store.set('rl_device', id); }
  return id;
}
const notified = () => store.get('rl_notified', {});

/* ───────── home: the vibe reel ─────────
   A swipeable reel of category cards. Whatever sits under the pointer is "your vibe":
   the headline, the page colour and the drop card below all change with it.
   Live vibes show their deals; locked vibes fill up as neighbours ask for them. */
const MOOD = {
  salons: ['a glow-up', '✨', 'Hair, skin, nails & a little me-time.'],
  spas: ['some me-time', '💆', 'Massages, body spas & wellness.'],
  education: ['learning stuff', '🧠', 'Workshops, classes & events near you.'],
  fitness: ['a sweat sesh', '💪', 'Gyms, yoga & dance studios.'],
  fashion: ['retail therapy', '🛍️', 'Local labels & boutiques.'],
  eyewear: ['new specs', '👓', 'Frames, lenses & eye tests.'],
  footwear: ['fresh kicks', '👟', 'Sneakers, sandals & repairs.'],
  pets: ['pamper the pet', '🐾', 'Grooming & spa days for your pet.'],
  jewellery: ['some shine', '💍', 'Jewellery & accessories.'],
  gaming: ['game night', '🎮', 'Arcades, bowling & gaming cafés.'],
  health: ['a health check', '🩺', 'Labs & diagnostics.'],
};
const TINT = { salons: '#FFD9E4', spas: '#E6DDF7', education: '#DCD8FF', fitness: '#CFF3DC', fashion: '#FFE1C7', food: '#FFE9A8', eyewear: '#D3ECFF', footwear: '#E9E1D3', pets: '#F7DEC9', jewellery: '#F4D9FF', gaming: '#D6F5F2', health: '#DDF1E1' };
const FACES = ['😎', '🤩', '😋', '🫶', '🥳', '🙌', '😍', '🤙'];
/* One short line under a business name: area and distance, the same shape for every business. */
const pickMeta = p => {
  const km = typeof p.distanceKm === 'number' ? (p.distanceKm < 0.1 ? 'Near you' : p.distanceKm + ' km') : '';
  return [p.area, km].filter(Boolean).join(' · ') || p.tagline || '';
};
const myAsk = () => { const n = notified(); return Array.isArray(n) ? Object.fromEntries(n.map(k => [k, 0])) : n; };

async function home() {
  const data = await api('/api/home?' + locQS());
  const cats = [...data.categories].sort((a, b) => (b.live > 0) - (a.live > 0) || b.live - a.live);
  const goal = data.unlockGoal || 100;
  let idx = Math.max(0, cats.findIndex(c => c.key === store.get('rl_vibe')));
  if (!store.get('rl_vibe')) idx = Math.max(0, cats.findIndex(c => c.live));
  const h = new Date().getHours();

  root.innerHTML = `${header({ ticker: data.ticker })}
  <section class="view home reelhome" id="home">
    <div class="pad">
      <h1 class="mood"><span class="lead">I'm in the mood for</span><span class="word" id="word"><b></b></span></h1>
    </div>
    <div class="reelwrap">
      <div class="pointer" aria-hidden="true">▼</div>
      <div class="reel" id="reel" role="listbox" aria-label="Pick your vibe">
        ${cats.map((c, i) => `<button class="rcard ${c.live ? 'live' : 'locked'}" role="option" data-i="${i}" aria-label="${esc(c.name)}" style="${catPhoto(c.key) ? `background-image:url('${catPhoto(c.key)}')` : ''}">
          <span class="bdg">${c.live ? (c.maxPct ? `<span class="obadge"><i>%</i>Up to ${c.maxPct}% off</span>` : '') : '<span class="obadge soon">Coming soon</span>'}</span>
          <span class="cap"><b>${esc(c.key === 'salons' ? c.name : c.name.split(' & ')[0])}</b><small>${c.live ? `${c.live} near you` : 'Ask for it here'}</small></span></button>`).join('')}
      </div>
      <div class="reelhint" id="hint">Swipe to browse · <button class="spin" id="spin">Surprise me</button></div>
    </div>
    <div class="pad"><div class="drop" id="drop" aria-live="polite"></div></div>
    <div class="pad">
      ${data.boost ? eventCard(data.boost) : ''}
      <h2 class="vibehead">How it works</h2>
      <div class="howrow"><div><b>1</b>Pick a category and a deal</div><div><b>2</b>Unlock it online for ${unlockText()}</div><div><b>3</b>Show your pass and pay the rest there</div></div>
    </div>
  </section>${footer()}`;

  root.classList.add('tinted');
  const reel = $('#reel'), cards = $$('.rcard', reel), drop = $('#drop'), word = $('#word b'), homeEl = $('#home');
  let shown = -1, settleT = null;

  const setWord = c => {
    const [w, e] = MOOD[c.key] || [c.vibe, c.emoji];
    word.parentElement.classList.remove('flip'); void word.offsetWidth; word.parentElement.classList.add('flip');
    word.textContent = w;
  };

  const drawDrop = () => {
    const c = cats[idx], [, emo, tag] = MOOD[c.key] || ['', c.emoji, ''];
    drop.style.setProperty('--tint', TINT[c.key] || '#fff');
    drop.className = 'drop ' + (c.live ? 'is-live' : 'is-locked');
    if (c.live) {
      drop.innerHTML = `<div class="dtop">${c.maxPct ? `<span class="obadge"><i>%</i>Up to ${c.maxPct}% off</span>` : ''}<span class="pill">${c.live} open near you</span></div>
        <h3>${esc(c.name)}</h3><p class="sub">${esc(tag)}</p>
        <div class="picks">${c.picks.map((p, i) => `<a class="dpick" href="/b/${esc(p.slug)}" style="--d:${i * 70}ms">
          <span class="th">${p.brand?.logo ? `<img src="${esc(p.brand.logo)}" alt="">` : esc(initials(p.name))}</span>
          <span class="nm"><b>${esc(p.name)}</b><small>${esc(pickMeta(p))}</small></span>
          <span class="tag">${p.summary?.hasOffers ? (p.summary.flat ? 'Flat ' : 'Up to ') + p.summary.maxPct + '% off' : 'Offers soon'}</span><span class="chev" aria-hidden="true">›</span></a>`).join('')}</div>
        <a class="btn d" href="/explore?category=${c.key}">Show me the deals</a>`;
    } else {
      const mine = myAsk()[c.key];
      const n = Math.max(c.waiting || 0, mine || 0);
      const pct = Math.min(100, Math.max(3, n / goal * 100));
      drop.innerHTML = `<div class="dtop"><span class="pill">Coming soon to ${esc(myLoc()?.area || META.defaultArea)}</span></div>
        <h3>${esc(c.name)}</h3><p class="sub">${esc(tag)}</p>
        <div class="fill"><i style="width:${pct}%"></i></div>
        <p class="fillnote">${n === 0 ? 'Be the first to ask.' : `${n} of ${goal} neighbours have asked.`} At ${goal}, we bring it here.</p>
        <button class="btn ${mine ? '' : 'd'} want" id="want" ${mine ? 'disabled' : ''}>${mine ? `You're on the list – we'll let you know` : `I want this here`}</button>`;
      $('#want')?.addEventListener('click', async e => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          const r = await api('/api/notify', { method: 'POST', body: { category: c.key, deviceId: deviceId() } });
          const pos = r.waiting; c.waiting = Math.max(c.waiting || 0, pos);
          store.set('rl_notified', { ...myAsk(), [c.key]: pos });
          buzz([10, 30, 10]);
          setTimeout(drawDrop, 350);
        } catch (err) { btn.disabled = false; toast(err.message); }
      });
    }
    drop.classList.remove('in'); void drop.offsetWidth; drop.classList.add('in');
  };

  const select = (i, { quiet = false } = {}) => {
    if (i === shown) return;
    idx = shown = i;
    const c = cats[i];
    cards.forEach((el, j) => el.setAttribute('aria-selected', j === i));
    root.style.setProperty('--tint', TINT[c.key] || '#fff');
    setWord(c);
    if (!quiet) buzz(6);
    clearTimeout(settleT);
    settleT = setTimeout(() => { store.set('rl_vibe', c.key); drawDrop(); }, quiet ? 0 : 160);
  };

  // coverflow: scale/tilt cards by distance from the centre, select the nearest.
  let raf = 0;
  const paint = () => {
    raf = 0;
    const mid = reel.scrollLeft + reel.clientWidth / 2;
    let best = 0, bestD = Infinity;
    cards.forEach((el, i) => {
      const c = el.offsetLeft + el.offsetWidth / 2, d = (c - mid) / el.offsetWidth;
      const a = Math.min(1, Math.abs(d));
      el.style.transform = `perspective(600px) rotateY(${Math.max(-1, Math.min(1, d)) * -22}deg) scale(${1 - a * 0.18}) translateY(${a * 10}px)`;
      el.style.opacity = 1 - Math.min(0.55, Math.abs(d) * 0.35);
      el.style.zIndex = 10 - Math.round(Math.abs(d) * 2);
      if (Math.abs(d) < bestD) { bestD = Math.abs(d); best = i; }
    });
    select(best);
  };
  reel.addEventListener('scroll', () => { raf ||= requestAnimationFrame(paint); }, { passive: true });
  const centre = (i, smooth = true) => {
    const el = cards[i];
    reel.scrollTo({ left: el.offsetLeft - (reel.clientWidth - el.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
  };
  // Tap a side card to bring it to the middle; tap the middle card to open that category's listing.
  reel.addEventListener('click', e => {
    const b = e.target.closest('.rcard'); if (!b) return;
    const i = +b.dataset.i;
    if (i === idx) go('/explore?category=' + cats[i].key); else centre(i);
  });
  reel.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); centre(Math.max(0, Math.min(cards.length - 1, idx + (e.key === 'ArrowRight' ? 1 : -1)))); }
  });

  // slot-machine spin: whizz through the reel and land on a random live vibe.
  $('#spin').onclick = () => {
    const liveIdx = cats.map((c, i) => c.live ? i : -1).filter(i => i >= 0);
    const pool = liveIdx.length ? liveIdx : cats.map((_, i) => i);
    const target = pool.length > 1 ? pool.filter(i => i !== idx)[Math.floor(Math.random() * (pool.length - 1))] : pool[0];
    const hops = cards.length + target, start = performance.now(), dur = 1500;
    homeEl.classList.add('spinning');
    const step = t => {
      const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3);
      const i = Math.round(e * hops) % cards.length;
      centre(i, false);
      if (k < 1) requestAnimationFrame(step);
      else { centre(target); homeEl.classList.remove('spinning'); buzz([8, 40, 8]);  }
    };
    requestAnimationFrame(step);
  };

  word.textContent = '';
  requestAnimationFrame(() => { centre(idx, false); shown = -1; paint(); });
  // First visit: ask for the location so the area and distances are right.
  if (!myLoc() && !store.get('rl_loc_asked')) {
    store.set('rl_loc_asked', 1);
    setTimeout(async () => { if (await locate() && location.pathname === '/') { toast('Showing deals near ' + myLoc().area); render(); } }, 600);
  }
  // nudge the reel once on first visit so people see it moves
  if (!store.get('rl_reel_seen')) {
    store.set('rl_reel_seen', 1);
    setTimeout(() => { reel.classList.add('nudge'); setTimeout(() => reel.classList.remove('nudge'), 1200); }, 700);
  }
}

/** Little emoji fountain from an element. */
function burst(from, emojis) {
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 10; i++) {
    const s = document.createElement('span');
    s.className = 'confetti'; s.textContent = emojis[i % emojis.length];
    s.style.left = r.left + r.width / 2 + 'px'; s.style.top = r.top + r.height / 2 + 'px';
    s.style.setProperty('--x', (Math.random() * 220 - 110) + 'px');
    s.style.setProperty('--y', (-80 - Math.random() * 120) + 'px');
    s.style.setProperty('--r', (Math.random() * 120 - 60) + 'deg');
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 900);
  }
}

function eventCard(b) {
  return `<a class="event" href="/b/${esc(b.slug)}"><div class="ring"></div><span class="live">Free event</span>
    <h3>${esc(b.name)}</h3><p>${esc([b.boost?.dateText, b.boost?.timeText, b.boost?.venue].filter(Boolean).join(' · '))}</p>
    <span class="go">Get free pass</span></a>`;
}

/* ───────── listing ───────── */
async function explore() {
  const params = new URLSearchParams(location.search);
  const cat = params.get('category') || 'all';
  let q = params.get('q') || '';
  const svc = params.get('svc') || '';
  const data = await api('/api/listings?category=' + encodeURIComponent(cat) + '&q=' + encodeURIComponent(q) + (svc ? '&svc=' + encodeURIComponent(svc) : '') + '&' + locQS());
  const c = catByKey(cat);
  root.innerHTML = `${header()}
  <section class="pad view">
    <div class="search" style="margin-top:14px">${ICON.search}<input id="q" value="${esc(q)}" placeholder="Search salons, services, events" enterkeyhint="search" aria-label="Search"></div>
    <nav class="chips" style="margin-top:14px" aria-label="Categories">
      <a class="chip ${cat === 'all' ? 'on' : ''}" href="/explore">All</a>
      ${data.categories.map(k => `<a class="chip ${cat === k.key ? 'on' : ''}" href="/explore?category=${k.key}">${esc(k.name)}</a>`).join('')}
    </nav>
    ${data.chips?.length ? `<nav class="chips svcchips" aria-label="Services"><a class="chip ${data.chip ? '' : 'on'}" href="/explore?category=${esc(cat)}">All services</a>${data.chips.map(k => `<a class="chip ${data.chip === k.key ? 'on' : ''}" href="/explore?category=${esc(cat)}&svc=${k.key}">${esc(k.name)}</a>`).join('')}</nav>` : ''}
    <div class="listhead"><h2 class="h2">${q ? 'Results' : esc(data.chip ? data.chips.find(k => k.key === data.chip).name : c ? c.name : 'Everything live')}</h2><span class="sub">${data.cards.length} ${data.cards.length === 1 ? 'place' : 'places'} near you</span></div>
    <div id="cards">${data.cards.length ? data.cards.map(listingCard).join('') : `<div class="empty">${q ? `Nothing matches “${esc(q)}” yet.` : 'Nothing live here yet.'}</div>`}</div>
    <div class="more"><b>More places are coming</b><span class="sub">Gyms, cafés, gaming and more are joining.</span><br><button class="pill-btn" id="moreBtn">Tell me when they're live</button></div>
  </section>${footer()}`;
  const input = $('#q');
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go('/explore?' + new URLSearchParams({ ...(cat !== 'all' ? { category: cat } : {}), ...(input.value.trim() ? { q: input.value.trim() } : {}) }), true); });
  $('#moreBtn').onclick = () => { const k = META.categories.find(x => !data.categories.some(y => y.key === x.key))?.key; if (k) store.set('rl_vibe', k); go('/'); };
}

/* ───────── business page ───────── */
const cartKey = id => 'cart:' + id;
const getCart = id => store.sget(cartKey(id), {});
const setCart = (id, c) => store.sset(cartKey(id), c);

/** Hero photos: swipeable, auto-advances every 3.5s, no dots. Pauses while touched or off-screen. */
function heroAutoplay() {
  const el = document.getElementById('hslides');
  if (!el || el.children.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let hold = false, t;
  const tick = () => {
    if (!document.body.contains(el)) return clearInterval(t);
    if (hold || document.hidden) return;
    const w = el.clientWidth, i = Math.round(el.scrollLeft / w), n = el.children.length;
    el.scrollTo({ left: ((i + 1) % n) * w, behavior: i + 1 === n ? 'auto' : 'smooth' });
  };
  ['touchstart', 'pointerdown'].forEach(e => el.addEventListener(e, () => { hold = true; }, { passive: true }));
  ['touchend', 'pointerup'].forEach(e => el.addEventListener(e, () => { setTimeout(() => { hold = false; }, 2500); }, { passive: true }));
  t = setInterval(tick, 3500);
}

async function business(slug) {
  const tab = new URLSearchParams(location.search).get('tab');
  const m = await api('/api/merchants/' + encodeURIComponent(slug) + '?' + locQS());
  if (m.type === 'boost') return boostPage(m);
  const svcs = m.menu.groups.flatMap((g, gi) => g.sections.flatMap(s => s.services.map(x => ({ ...x, gi, section: s.name }))));
  const byId = new Map(svcs.map(s => [s.id, s]));
  const sel = {};
  // Opened from a service chip (e.g. Massage & body): start on that part of the menu.
  let q = '', cur = Math.max(0, m.menu.groups.findIndex(g => g.name === tab)), sub = '';
  const s = m.summary;
  const slides = [...new Set([m.photos?.cover, ...(m.photos?.gallery || [])].filter(Boolean))];
  const heroStyle = slides.length ? '' : m.brand?.logo ? `background:${esc(m.brand.bg || '#fff')}` : (m.photos?.cover || catPhoto(m.category)) ? `background-image:url('${esc(m.photos?.cover || catPhoto(m.category))}')` : '';
  const gender = { unisex: 'Unisex', men: 'Men', women: 'Women' }[m.gender];
  root.innerHTML = `<section class="view">
    ${slides.length ? `<div class="hero hslides" id="hslides" aria-label="Photos of ${esc(m.name)}">${slides.map((u, i) => `<div class="hs"><img class="blur" src="${esc(u)}" alt="" aria-hidden="true" ${i ? 'loading="lazy"' : ''}><img src="${esc(u)}" alt="" ${i ? 'loading="lazy"' : ''}></div>`).join('')}</div>` : `<div class="hero ${m.brand?.logo ? 'brand' : ''}" style="${heroStyle}">
      ${m.brand?.logo ? `<img class="blogo" src="${esc(m.brand.logo)}" alt="${esc(m.name)} logo">${m.brand.sub ? `<img class="bsub" src="${esc(m.brand.sub)}" alt="${esc(m.brand.subAlt || '')}">` : ''}` : ''}
    </div>`}
    <div class="bhead">
      ${slides.length && m.brand?.logo ? `<div class="blogo-row"><img class="blogo-sm" src="${esc(m.brand.logo)}" alt="${esc(m.name)} logo" onerror="this.remove()"><h1>${esc(m.name)}</h1></div>` : `<h1>${esc(m.name)}</h1>`}
      <p class="bdesc">${esc([m.tagline, `${catByKey(m.category)?.name || 'Salons & spas'} · ${m.serviceCount} services`].filter(Boolean).join(' · '))}</p>
      <div class="bfacts">
        <div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span><small>Timings</small><b>${esc(m.hoursText || 'Ask the store')}</b></span></div>
        <div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg><span><small>${typeof m.distanceKm === 'number' ? 'Distance' : 'Area'}</small><b>${typeof m.distanceKm === 'number' ? (m.distanceKm < 0.1 ? 'Near you' : m.distanceKm + ' km') + (m.area ? ' · ' + esc(m.area) : '') : esc(m.area || 'On your pass')}</b></span></div>
        <div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20c.8-3.5 3.2-5 6-5s5.2 1.5 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.5c2.4 0 4.4 1.3 5 4.5"/></svg><span><small>For</small><b>${esc(gender || 'Everyone')}</b></span></div>
        <div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg><span><small>Booking</small><b>${esc(m.appointment || 'Walk-ins welcome')}</b></span></div>
      </div>
      ${m.otherOutlets?.length ? `<div class="outlets"><span>Also at</span>${m.otherOutlets.map(o => `<a href="/b/${esc(o.slug)}${tab ? '?tab=' + encodeURIComponent(tab) : ''}">${esc(o.area || 'Another outlet')}${typeof o.distanceKm === 'number' ? ` · ${o.distanceKm} km` : ''}</a>`).join('')}</div>` : ''}
    </div>
    ${s?.hasOffers ? `<div class="deal"><div class="dwrap"><div class="big">${s.maxPct}%</div><div><b>${s.flat ? `Flat ${s.maxPct}% off on every service` : `Up to ${s.maxPct}% off`}</b><p>Apply your Rapido coupon at checkout. Unlock for ${unlockText()}, pay the rest at the store.${m.taxStatus === 'registered' && m.gstPct ? (m.pricesInclGst ? ' Prices include GST.' : ` GST (${m.gstPct}%) is added on the bill.`) : ''}</p></div></div></div>`
    : `<div class="deal"><div class="dwrap" style="background:var(--soft)"><div><b>Offers are coming soon</b><p>This place is setting up its Rapido deals.</p><button class="pill-btn" id="offerNotify">Let me know when they're live</button></div></div></div>`}
    <div class="stick"><div class="search">${ICON.search}<input id="q" placeholder="Search ${m.serviceCount} services" aria-label="Search services"></div>
      <div class="chips" id="gchips">${m.menu.groups.map((g, i) => `<button class="chip ${i === cur ? 'on' : ''}" data-g="${i}">${esc(g.name)}<small>${g.sections.reduce((n, x) => n + x.services.length, 0)}</small></button>`).join('')}</div></div>
    <div class="pad" id="menu"></div>
    <div class="pad">
      <div class="infocard">
        <h2>How it works</h2>
        <ol class="isteps"><li><i>1</i><span>Add services – your discount is already on.</span></li><li><i>2</i><span>Unlock it online for ${unlockText()}.</span></li><li><i>3</i><span>Show your pass at ${esc(m.name)} and pay the rest there.</span></li></ol>
        <h2>Plan your visit</h2>
        <div class="irows">${m.hoursText ? `<div>${ICON.clock}${esc(m.hoursText)}</div>` : ''}${m.appointment ? `<div>${ICON.cal}${esc(m.appointment)}</div>` : ''}<div>${ICON.pin2}${esc(m.address || m.area || 'Exact address comes with your pass')}</div></div>
        ${m.rideLink ? `<a class="btn" id="rideBiz" href="${esc(m.rideLink)}">Ride to the store with Rapido</a>` : ''}
        ${m.notes?.length ? `<h2>Good to know</h2><ul class="inotes">${m.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      </div>
    </div></section>${footer()}`;
  heroAutoplay();

  const renderMenu = () => {
    const cart = getCart(m.id);
    const row = x => {
      const vi = sel[x.id] ?? 0, v = x.variants[vi], key = x.id + '|' + (v?.id ?? '0'), n = cart[key] || 0;
      const sub = [x.note, x.handsOrToes ? 'Hands or toes' : '', x.variants.length > 1 && x.variants[0].label === 'Short' ? 'Price by hair length' : '', x.duration ? x.duration + ' min' : ''].filter(Boolean).join(' · ');
      const priced = !x.priceOnRequest && v && v.price !== null;
      return `<div class="svc ${n ? 'sel' : ''}"><div style="flex:1;min-width:0"><div class="n">${esc(x.name)}</div>${sub ? `<div class="d">${esc(sub)}</div>` : ''}
        ${x.variants.length > 1 ? `<div class="vars">${x.variants.map((vv, j) => `<button class="${j === vi ? 'on' : ''}" data-var="${esc(x.id)}|${j}">${esc(vv.label)}</button>`).join('')}</div>` : ''}
        ${x.priceOnRequest ? '<div class="d" style="margin-top:6px">Price on request – ask at the salon</div>' : v ? `<div class="price">${x.onwards ? '<span class="from">from</span>' : ''}<b>${money(v.regularPrice)}</b>${priced ? `<em>${x.discountPct}% off in cart</em>` : ''}</div>` : ''}</div>
        ${x.priceOnRequest ? '' : !priced ? '<button class="add" disabled>Soon</button>' : n ? `<div class="step"><button data-k="${esc(key)}" data-d="-1" aria-label="Remove one">−</button><span>${n}</span><button data-k="${esc(key)}" data-d="1" aria-label="Add one">+</button></div>` : `<button class="add" data-k="${esc(key)}" data-d="1">Add</button>`}</div>`;
    };
    let html = '';
    if (q) {
      const hits = svcs.filter(x => (x.name + ' ' + x.section + ' ' + m.menu.groups[x.gi].name).toLowerCase().includes(q));
      html = hits.length ? `<div class="sechead"><b>${hits.length} results</b></div>` + hits.map(x => `<div class="d" style="margin:12px 0 -4px;font-weight:800;color:var(--terra);font-size:11.5px;letter-spacing:.8px;text-transform:uppercase">${esc(x.section)}</div>` + row(x)).join('')
        : `<div class="empty">No services match “${esc(q)}”.</div>`;
    } else {
      const g = m.menu.groups[cur];
      if (g) {
        const secs = g.sections;
        html += `<div class="group">${esc(g.name)}</div>`;
        if (secs.length > 1) html += `<div class="subchips" id="subchips"><button class="${sub ? '' : 'on'}" data-sub="">All</button>${secs.map(x => `<button class="${sub === x.name ? 'on' : ''}" data-sub="${esc(x.name)}">${esc(x.name)}</button>`).join('')}</div>`;
        secs.filter(x => !sub || x.name === sub).forEach(sct => { html += `<div class="sechead"><b>${esc(sct.name)}</b><span>${esc(sct.note || sct.services.length + (sct.services.length === 1 ? ' service' : ' services'))}</span></div>` + sct.services.map(x => row({ ...x, gi: cur, section: sct.name })).join(''); });
        if (cur < m.menu.groups.length - 1) html += `<button class="nextcat" data-g="${cur + 1}">Next: ${esc(m.menu.groups[cur + 1].name)} →</button>`;
      }
    }
    $('#menu').innerHTML = html;
    drawBar();
  };
  const drawBar = () => {
    document.querySelector('.bar')?.remove(); document.body.classList.remove('hasbar');
    const cart = getCart(m.id);
    let n = 0, total = 0, reg = 0;
    for (const [k, qty] of Object.entries(cart)) {
      const [id, vid] = k.split('|'), x = byId.get(id), v = x?.variants.find(vv => vv.id === vid);
      if (!v || v.price === null) continue;
      n += qty; total += v.price * qty; reg += v.regularPrice * qty;
    }
    if (!n) return;
    const bar = document.createElement('div');
    bar.className = 'bar'; document.body.classList.add('hasbar');
    bar.innerHTML = `<div><small>${n} service${n > 1 ? 's' : ''} · coupon at checkout</small><b>${money(reg)}</b></div><button>Checkout</button>`;
    bar.querySelector('button').onclick = () => go('/checkout?m=' + encodeURIComponent(m.slug));
    document.body.appendChild(bar);
  };
  $('#menu').addEventListener('click', e => {
    const vb = e.target.closest('[data-var]');
    if (vb) { const [id, j] = vb.dataset.var.split('|'); sel[id] = Number(j); renderMenu(); return; }
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const cart = getCart(m.id), k = b.dataset.k, d = Number(b.dataset.d);
    for (const other of Object.keys(sessionStorage)) if (other.startsWith('cart:') && other !== cartKey(m.id) && d > 0 && Object.keys(store.sget(other, {})).length) { sessionStorage.removeItem(other); toast('Started a new cart – one place per order'); }
    cart[k] = Math.max(0, Math.min(10, (cart[k] || 0) + d));
    if (!cart[k]) delete cart[k];
    setCart(m.id, cart);
    if (d > 0) { buzz(8); toast(byId.get(k.split('|')[0]).name + ' added'); }
    renderMenu();
  });
  // Show one category at a time: pick it from the chips (or "Next"), or search across everything.
  const pick = gi => {
    cur = gi; sub = '';
    if (q) { q = ''; $('#q').value = ''; }
    $$('#gchips .chip').forEach(c => c.classList.toggle('on', Number(c.dataset.g) === gi));
    $(`#gchips [data-g="${gi}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    renderMenu();
    const top = $('#menu').getBoundingClientRect().top + window.scrollY - $('.stick').offsetHeight;
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'smooth' });
  };
  $('#q').addEventListener('input', e => {
    q = e.target.value.trim().toLowerCase();
    $$('#gchips .chip').forEach(c => c.classList.toggle('on', !q && Number(c.dataset.g) === cur));
    renderMenu();
  });
  $('#gchips').addEventListener('click', e => { const b = e.target.closest('[data-g]'); if (b) pick(Number(b.dataset.g)); });
  $('#menu').addEventListener('click', e => {
    const sb = e.target.closest('[data-sub]'); if (sb) { sub = sb.dataset.sub; renderMenu(); return; }
    const nb = e.target.closest('.nextcat'); if (nb) pick(Number(nb.dataset.g));
  });
  $('#offerNotify')?.addEventListener('click', async () => {
    try { const r = await api('/api/notify', { method: 'POST', body: { category: m.category, deviceId: deviceId() } }); store.set('rl_notified', { ...myAsk(), [m.category]: r.waiting }); toast('We’ll let you know when offers are live'); }
    catch (e) { toast(e.message); }
  });
  renderMenu();
}

/* ───────── Local Boost (free pass) page ───────── */
function boostPage(m) {
  const b = m.boost || {};
  root.innerHTML = `<section class="view">
    <div class="hero" style="background:linear-gradient(150deg,#2E3192,#1B1464);align-items:flex-start;justify-content:flex-end;padding:20px;height:260px">
      <span class="badge" style="margin:0 0 10px">FREE ENTRY</span>
      <h1 style="color:#fff;font-size:34px">${esc(m.name)}</h1>
      <p style="opacity:.88;font-size:14px;margin-top:8px;font-weight:600">${esc(m.tagline)}</p></div>
    <div class="pad">
      <div class="how" style="grid-template-columns:1fr 1fr;margin-top:18px">
        ${[[b.dateText, b.dayText], [b.timeText, 'Timing'], [b.venue, b.venueDetail], ['Free entry', b.audience]].filter(f => f[0]).map(f => `<div><b style="font-size:14.5px">${esc(f[0])}</b>${esc(f[1] || '')}</div>`).join('')}
      </div>
      <h2 class="secttl">Get your free pass</h2>
      <div class="box">
        ${b.audienceOptions?.length ? `<div class="field" style="margin-top:0"><label>Who's coming?</label><div class="vars" id="who">${b.audienceOptions.map((o, i) => `<button class="${i ? '' : 'on'}" type="button">${esc(o)}</button>`).join('')}</div></div>` : ''}
        <div class="field"><label for="nm">Your name</label><input class="input" id="nm" autocomplete="name" maxlength="60"></div>
        <div class="field"><label for="ph">Mobile number</label><div class="prefix"><span>+91</span><input class="input" id="ph" inputmode="numeric" maxlength="10" autocomplete="tel-national"></div></div>
        <label class="check"><input type="checkbox" id="ok"> I agree to receive my pass and event updates on this number.</label>
        <p class="errmsg" id="err" hidden></p>
        <button class="btn d" id="go">Get free pass · ₹0</button>
      </div>

    </div></section>${footer()}`;
  $('#who')?.addEventListener('click', e => { const t = e.target.closest('button'); if (t) $$('#who button').forEach(x => x.classList.toggle('on', x === t)); });
  $('#go').onclick = async () => {
    const err = $('#err'); err.hidden = true;
    try {
      const v = await api('/api/boost/claim', { method: 'POST', body: { merchantId: m.id, name: $('#nm').value, phone: $('#ph').value, who: $('#who .on')?.textContent || '', consent: $('#ok').checked } });
      rememberVoucher(v); go(`/v/${v.id}?t=${v.accessToken}&new=1`);
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
}

/* ───────── checkout ───────── */
async function checkout() {
  const slug = new URLSearchParams(location.search).get('m');
  if (!slug) return go('/', true);
  const m = await api('/api/merchants/' + encodeURIComponent(slug));
  const cart = getCart(m.id);
  const items = Object.entries(cart).map(([k, quantity]) => { const [serviceId, variantId] = k.split('|'); return { serviceId, variantId, quantity }; });
  if (!items.length) return go('/b/' + slug, true);
  let q;
  try { q = await api('/api/quote', { method: 'POST', body: { merchantId: m.id, items } }); }
  catch (e) { setCart(m.id, {}); throw new Error(e.message + ' Your cart was cleared – please add services again.'); }
  const requestId = store.sget('req:' + m.id) || uuid();
  store.sset('req:' + m.id, requestId);
  // Show the base prices first; the customer applies the Rapido coupon and watches the total drop.
  const code = m.summary?.flat ? 'RAPIDO' + m.summary.maxPct : 'RAPIDOLOCAL';
  const gstRate = q.showGst ? q.gstPct : 0;
  const gstBefore = q.gstIncluded ? Math.round(q.regular * gstRate / (100 + gstRate)) : Math.round(q.regular * gstRate) / 100;
  const totalBefore = q.gstIncluded ? q.regular : q.regular + gstBefore;
  let applied = false;
  root.innerHTML = `<section class="pad view">
    <div style="margin-top:18px"><div class="lbl">Checkout</div><b style="font-size:16px">${esc(m.name)}</b></div>
    <div class="box">
      ${q.lines.map(l => `<div class="line"><span>${esc(l.name)}${l.variantLabel ? ' (' + esc(l.variantLabel) + ')' : ''}${l.quantity > 1 ? ' × ' + l.quantity : ''}${l.onwards ? ' <span style="color:var(--muted);font-size:12px">(from)</span>' : ''}</span><span>${money(l.regularPrice * l.quantity)}</span></div>`).join('')}
      <div class="cpn" id="coupon"><div class="ctag">%</div><div class="ctext"><b>${esc(code)}</b><span>${m.summary?.flat ? 'Flat ' + m.summary.maxPct + '% off' : 'Up to ' + (m.summary?.maxPct || '') + '% off'} · Rapido Local coupon</span></div><button class="capply" id="applyBtn">Apply</button></div>
      <div class="line save" id="saveLine" hidden><span>Coupon ${esc(code)}</span><span id="saveAmt">−₹0</span></div>
      ${q.showGst ? (q.gstIncluded ? `<div class="line mut"><span>Includes GST (${q.gstPct}%)</span><span id="gstAmt">${money(gstBefore)}</span></div>` : `<div class="line mut"><span>GST (${q.gstPct}%)</span><span id="gstAmt">${money(gstBefore)}</span></div>`) : ''}
      <div class="line tot"><span>Total</span><span><s id="totOld" hidden>${money(totalBefore)}</s> <b id="totAmt">${money(totalBefore)}</b></span></div>
    </div>
    <div id="afterCoupon" hidden>
    <div class="split">
      <div class="now"><small>Pay now</small><b>${money(q.dueNow)}</b><span>Paid online to Rapido to unlock this deal</span></div>
      <div><small>At the store</small><b>${money(q.dueAtStore)}</b><span>Pay ${esc(m.name)} when you visit${q.feeMode === 'deduct' ? ' – unlock fee already taken off' : ''}</span></div>
    </div>
    <div class="booknote ${m.appointment === 'Walk-ins welcome' ? 'walk' : ''}"><b>${esc(m.appointment || 'Book before visiting')}</b><span>${m.appointment === 'Walk-ins welcome' ? 'No booking needed – just show your pass.' : 'Book your slot with the store before you go. Tell them you booked via Rapido.'}</span></div>
    <p class="fine">Unlock fee: ₹${META.unlock.min} for bills up to ₹${META.unlock.minUpto.toLocaleString('en-IN')} · ${META.unlock.pct}% up to ₹${(META.unlock.maxFrom - 1).toLocaleString('en-IN')} · ₹${META.unlock.max} above.</p>
    </div>
    <div class="field" style="margin-top:20px"><label for="ph">Mobile number for your pass</label><div class="prefix"><span>+91</span><input class="input" id="ph" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number"></div></div>
    <label class="check"><input type="checkbox" id="ok"> I agree to the offer terms: valid ${passHours()} hours, one visit, and the pass is non-refundable unless the store can't provide these services${q.hasOnwards ? ', and any difference on “from” prices is settled at the salon with the discount applied' : ''}.</label>
    <p class="errmsg" id="err" hidden></p>
    <button class="btn y" id="payBtn">Apply coupon ${esc(code)}</button>
    <p class="fine">${supportText() ? `Store couldn't provide the service? Contact us for a refund – ${supportText()}. ` : ''}We use your number only for this voucher and support. ${META.payments.mode === 'mock' ? '<b>Test mode – no real money is charged.</b>' : 'Payments are processed securely by Razorpay.'}</p>
  </section>`;
  const saved = store.get('rl_phone'); if (saved) $('#ph').value = saved;
  const countTo = (el, from, to, ms = 900) => new Promise(done => {
    const t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = money(Math.round(from + (to - from) * e)); if (k < 1) requestAnimationFrame(step); else { el.textContent = money(to); done(); } };
    requestAnimationFrame(step);
  });
  const applyCoupon = async () => {
    if (applied) return; applied = true;
    const box = $('#coupon'); box.classList.add('on'); $('#applyBtn').textContent = 'Applied ✓'; $('#applyBtn').disabled = true;
    buzz([8, 30, 8]);
    $('#saveLine').hidden = false; $('#totOld').hidden = false;
    const tasks = [countTo($('#saveAmt'), 0, q.savings).then(() => { $('#saveAmt').textContent = '−' + money(q.savings); }), countTo($('#totAmt'), totalBefore, q.total, 1100)];
    if ($('#gstAmt')) tasks.push(countTo($('#gstAmt'), gstBefore, q.gst));
    $('#saveAmt').textContent = '−₹0';
    await Promise.all(tasks);
    $('#saveAmt').textContent = '−' + money(q.savings);
    $('#afterCoupon').hidden = false; $('#afterCoupon').classList.add('in');
    $('#payBtn').textContent = `Unlock for ${money(q.dueNow)}`;
    toast(`You saved ${money(q.savings)} with ${code}`);
  };
  $('#applyBtn').onclick = applyCoupon;
  $('#payBtn').onclick = async () => {
    if (!applied) return applyCoupon();
    const err = $('#err'), btn = $('#payBtn'); err.hidden = true;
    if (!META.payments.enabled) { err.textContent = 'Online unlocking is not available yet.'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Starting payment…';
    try {
      const phone = $('#ph').value.replace(/\D/g, '');
      const order = await api('/api/orders', { method: 'POST', body: { merchantId: m.id, items, phone, consent: $('#ok').checked, requestId, attribution: store.sget('attribution', {}) } });
      store.set('rl_phone', phone);
      const result = await collectPayment(order, phone, m);
      const v = await api(`/api/orders/${order.orderId}/confirm`, { method: 'POST', body: { token: order.token, ...result } });
      setCart(m.id, {}); sessionStorage.removeItem('req:' + m.id);
      rememberVoucher(v); buzz([20, 50, 20]);
      go(`/v/${v.id}?t=${v.accessToken}&new=1`);
    } catch (e) {
      err.textContent = e.message; err.hidden = false;
      if (e.status === 409 && /Start a new checkout/.test(e.message)) sessionStorage.removeItem('req:' + m.id);
    } finally { btn.disabled = false; btn.textContent = `Unlock for ${money(q.dueNow)}`; }
  };
}

/** Opens the payment step and resolves with the fields the server needs to confirm the payment. */
function collectPayment(order, phone, m) {
  if (META.payments.mode === 'mock') {
    return new Promise((resolve, reject) => sheet(`<div class="bigemoji">🧪</div><h3>Test payment</h3>
      <p class="sub" style="margin-top:6px">Mock gateway – no money moves. Choose an outcome.</p>
      <div class="box" style="text-align:left"><div class="line tot" style="border:0;margin:0;padding:0"><span>Unlock fee</span><span>${money(order.amountPaise / 100)}</span></div></div>
      <button class="btn y" id="ok">Pay ${money(order.amountPaise / 100)} (success)</button><button class="btn" id="no">Cancel payment</button>`,
    (el, close) => {
      $('#ok', el).onclick = () => { close(); resolve({ mock: true }); };
      $('#no', el).onclick = () => { close(); reject(new Error('Payment cancelled.')); };
    }));
  }
  return new Promise((resolve, reject) => {
    const open = () => {
      const rzp = new window.Razorpay({
        key: META.payments.keyId, order_id: order.gatewayOrderId, amount: order.amountPaise, currency: 'INR',
        name: 'Rapido Local', description: 'Unlock · ' + m.name, ...(inWebView() ? { webview_intent: true } : {}), prefill: { contact: '+91' + phone }, theme: { color: '#F7CF46' },
        handler: r => resolve({ razorpay_order_id: r.razorpay_order_id, razorpay_payment_id: r.razorpay_payment_id, razorpay_signature: r.razorpay_signature }),
        modal: { ondismiss: () => reject(new Error('Payment cancelled.')) },
      });
      rzp.on('payment.failed', r => reject(new Error(r.error?.description || 'Payment failed. No voucher was issued.')));
      rzp.open();
    };
    if (window.Razorpay) return open();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = open; s.onerror = () => reject(new Error('Could not load the payment window. Check your connection.'));
    document.head.appendChild(s);
  });
}

/** True inside an app's in-built browser (Android WebView or iOS WKWebView), where UPI apps open only through the app. */
function inWebView() {
  const ua = navigator.userAgent || '';
  if (/; wv\)/.test(ua) || /\bRapido\b/i.test(ua)) return true;
  return /iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
}

/* ───────── pass wording (page + saved image) ───────── */
const BOOKING = { walkin: 'Walk-ins welcome', preferred: 'Book before visiting', required: 'Appointment only' };
const phoneText = p => (p && /^\d{10}$/.test(p) ? `${p.slice(0, 5)} ${p.slice(5)}` : '');
const passHours = () => META?.passHours || 48;
function passSteps(v) {
  const q = v.quote, book = q.booking || 'preferred';
  const pcts = [...new Set((q.lines || []).map(l => l.discountPct).filter(Boolean))];
  const ph = phoneText(q.storePhone);
  return [
    book === 'walkin' ? 'Walk in during store hours – no booking needed.' : `Book your slot with the store before you go${ph ? ` – call ${ph}` : ''}.`,
    'Tell the store staff you booked via Rapido and show this pass before billing.',
    `The store gives you ${pcts.length === 1 ? pcts[0] + '% off' : 'your Rapido discount'} on these services.`,
    `Pay ${money(q.dueAtStore)} at the store – your ${money(q.dueNow)} is already adjusted.`,
  ];
}
const passTerms = () => `Valid for ${passHours()} hours · one visit · non-refundable unless the store can't provide these services.`;

/* ───────── voucher ───────── */
function rememberVoucher(v) {
  const list = store.get('rl_vouchers', []).filter(x => x.id !== v.id);
  list.unshift({ id: v.id, t: v.accessToken, name: v.merchantName, code: v.code, at: v.paidAt });
  store.set('rl_vouchers', list.slice(0, 30));
}

async function voucher(id) {
  const p = new URLSearchParams(location.search);
  const t = p.get('t') || '';
  const v = await api(`/api/vouchers/${encodeURIComponent(id)}?t=${encodeURIComponent(t)}`);
  rememberVoucher(v);
  const q = v.quote, boost = v.kind === 'boost';
  const status = v.status === 'redeemed' ? 'redeemed' : (v.expiresAt && Date.parse(v.expiresAt) < Date.now() ? 'expired' : 'issued');
  const statusText = { issued: 'Ready to use', redeemed: 'Used on ' + fmtDate(v.redeemedAt), expired: 'Expired' }[status];
  const code = v.code.replace(/^RL(\d+)/, 'RL $1');
  const dropText = [v.merchantName, (boost ? q.boost?.venue : q.area) || META.city].filter(Boolean).join(', ');
  root.innerHTML = `<section class="pad view">
    ${p.get('new') ? `<div class="ok"><span class="c">✓</span><div><b style="font-size:15px">${boost ? 'Your free pass is ready' : 'Unlocked'}</b><div class="sub">${boost ? esc((v.name ? v.name + ' · ' : '') + v.phone) : 'You saved ' + money(q.savings) + ' with Rapido'}</div></div></div>` : `<div style="margin-top:18px"><b style="font-size:16px">Your pass</b></div>`}
    <div class="ticket">
      <div class="t1"><div class="lbl" style="color:var(--ink);opacity:.65">${boost ? 'Free entry pass' : 'Your pass · valid till ' + esc(fmtDateTime(v.expiresAt))}</div><h3>${esc(v.merchantName)}</h3>${boost ? '' : `<span class="bookchip ${q.booking === 'walkin' ? 'walk' : ''}">${esc(BOOKING[q.booking] || BOOKING.preferred)}</span>`}
        <div style="font-size:13.5px;font-weight:700;margin-top:4px">${boost ? esc([q.boost?.dateText, q.boost?.timeText, q.boost?.venue].filter(Boolean).join(' · ')) : q.lines.map(l => esc(l.name + (l.variantLabel ? ' (' + l.variantLabel + ')' : '') + (l.quantity > 1 ? ' × ' + l.quantity : ''))).join(' · ')}</div></div>
      <div class="t2"><div class="lbl">Pass code – show it at the ${boost ? 'entrance' : 'counter'} before billing</div><div class="codebig">${esc(code)}</div><span class="vstatus ${status}">${esc(statusText)}</span>
        <div class="box" style="text-align:left;margin-top:14px">${boost ? '<div class="line tot" style="color:var(--green);border:0;margin:0;padding:0"><span>Amount</span><span>FREE</span></div>'
          : `<div class="line"><span>Total</span><span>${money(q.regular)}</span></div><div class="line save"><span>Rapido discount</span><span>−${money(q.savings)}</span></div>${q.showGst ? `<div class="line mut"><span>${q.gstIncluded ? 'Includes GST' : 'GST'} (${q.gstPct}%)</span><span>${money(q.gst)}</span></div>` : ''}<div class="line mut"><span>Already paid on Rapido</span><span>−${money(q.dueNow)}</span></div><div class="line tot"><span>Pay at the store</span><span>${money(q.dueAtStore)}</span></div>${q.hasOnwards ? '<div class="line mut"><span>Includes “from” prices – final amount confirmed at the store</span></div>' : ''}`}</div>
        ${boost ? '' : `<h4 class="howh">How to use</h4><ol class="isteps" style="text-align:left">${passSteps(v).map((t, i) => `<li><i>${i + 1}</i><span>${esc(t)}</span></li>`).join('')}</ol><p class="fine" style="text-align:left;margin-top:10px">${esc(passTerms())}</p>`}</div>
    </div>
    ${status === 'issued' ? `<div class="dlnote">Save your pass – this page may close after your ride. Show it at the ${boost ? 'entrance' : 'store'}.</div>` : ''}
    ${v.rideLink ? `<a class="btn y" id="ride" href="${esc(v.rideLink)}">Book a Rapido to the store</a>` : ''}
    <button class="btn d" id="dl">Save pass to phone</button>
    ${dropText ? `<button class="btn" id="copyDrop">Copy drop location</button><p class="fine" style="text-align:center;margin-top:6px">${esc(dropText)}</p>` : ''}
    ${supportText() ? `<p class="fine" style="text-align:center">Need help? ${supportText()}</p>` : ''}
  </section>`;
  $('#dl').onclick = () => downloadVoucher(v, code, status, statusText);
  $('#copyDrop')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(dropText); }
    catch { const t = document.createElement('textarea'); t.value = dropText; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    toast('Drop location copied – paste it in Rapido'); buzz(10);
  });
}

/* ───────── downloadable voucher (PNG) ───────── */
// Draws the voucher on a canvas so it can be saved to the phone and shown offline at the store.
async function downloadVoucher(v, code, status, statusText) {
  // Rapido-style pass image: grey page, white cards, yellow accents, no QR and no website link.
  await document.fonts?.load?.('800 40px Figtree').catch(() => {});
  const logo = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '/assets/brand/rapido-logo.png'; });
  const q = v.quote, boost = v.kind === 'boost', W = 1080, PAD = 56, IN = 52;
  // Same look as the app: dark on dark phones, light on light ones (or the theme the app link asked for).
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const INK = dark ? '#F3F4F6' : '#111214', MUTED = dark ? '#A3A7AE' : '#5B5F66', LINE = dark ? '#2C2E33' : '#E4E5EA', GREEN = dark ? '#4CC384' : '#177A3F',
    MINT = dark ? '#16301F' : '#E6F4EA', BG = dark ? '#0F1012' : '#F2F2F7', CARD = dark ? '#1B1C1F' : '#FFFFFF', YEL = '#F7CB46', ONYEL = '#111214', AMBER = dark ? '#3A2F10' : '#FFF4D6';
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  const wrap = (text, maxW) => { const out = []; let line = ''; for (const w of String(text).split(' ')) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; };
  const CW = W - PAD * 2, TX = PAD + IN, TW = CW - IN * 2;
  // numbers
  const pcts = [...new Set((q.lines || []).map(l => l.discountPct).filter(Boolean))];
  const pctText = pcts.length === 1 ? `${pcts[0]}%` : '';
  const items = boost ? [] : q.lines.map(l => [l.name + (l.variantLabel ? ` (${l.variantLabel})` : '') + (l.quantity > 1 ? ` × ${l.quantity}` : ''), l.regularPrice * l.quantity]);
  x.font = font(600, 32);
  const itemRows = items.slice(0, 8).map(([t, p]) => [wrap(t, TW - 200).slice(0, 2), p]);
  x.font = font(500, 30);
  const addr = q.area ? wrap(q.area, TW).slice(0, 2) : [];
  const steps = boost ? ['Show this pass at the entrance.', 'Entry is free – nothing to pay.'] : passSteps(v);
  const bookText = boost ? '' : (BOOKING[q.booking] || BOOKING.preferred);
  x.font = font(600, 32);
  const stepRows = steps.map(t => wrap(t, TW - 70));
  x.font = font(500, 26);
  const termRows = boost ? [] : wrap(passTerms(), TW);
  // layout heights
  x.font = font(800, 58);
  const nameLines = wrap(v.merchantName, TW).slice(0, 2);
  const passH = 64 + 96 + nameLines.length * 70 + addr.length * 42 + (bookText ? 66 : 0) + 10 + 200 + 54 + 56;
  const billH = boost ? 0 : 80 + itemRows.reduce((n, [ls]) => n + ls.length * 42 + 18, 0) + 5 * 56 + (q.showGst ? 50 : 0) + 120;
  const howH = 90 + stepRows.reduce((n, ls) => n + ls.length * 42 + 22, 0) + (termRows.length ? termRows.length * 36 + 30 : 0) + 20;
  const H = 150 + passH + 28 + (billH ? billH + 28 : 0) + howH + 110;
  c.width = W; c.height = H;
  const rr = (X, Y, w, h, r) => { x.beginPath(); x.roundRect(X, Y, w, h, r); };
  const card = (Y, h) => { x.fillStyle = CARD; rr(PAD, Y, CW, h, 36); x.fill(); };
  const rowLR = (l, r, Y, opt = {}) => { x.fillStyle = opt.color || INK; x.font = font(opt.w || 600, opt.px || 32); x.textAlign = 'left'; x.fillText(l, TX, Y); x.textAlign = 'right'; x.fillText(r, TX + TW, Y); x.textAlign = 'left'; };
  x.fillStyle = BG; x.fillRect(0, 0, W, H);
  // header
  if (logo) { const lh = 60, lw = logo.width * lh / logo.height; x.drawImage(logo, PAD, 46, lw, lh); }
  else { x.fillStyle = YEL; rr(PAD, 46, 180, 60, 30); x.fill(); x.fillStyle = INK; x.font = font(800, 34); x.fillText('rapido', PAD + 28, 88); }
  x.fillStyle = INK; x.font = font(700, 34); x.textAlign = 'right'; x.fillText('Local pass', W - PAD, 88); x.textAlign = 'left';
  // pass card
  let y = 150; card(y, passH);
  let cy = y + 64;
  const ok = status === 'issued';
  x.font = font(800, 26); const sw = x.measureText(statusText).width + 44;
  x.fillStyle = ok ? MINT : '#FDECEC'; rr(TX, cy - 34, sw, 48, 24); x.fill(); x.fillStyle = ok ? GREEN : '#B42318'; x.fillText(statusText, TX + 22, cy);
  cy += 40 + 56;
  x.fillStyle = INK; x.font = font(800, 58); for (const l of nameLines) { x.fillText(l, TX, cy); cy += 70; }
  x.fillStyle = MUTED; x.font = font(500, 30); for (const l of addr) { x.fillText(l, TX, cy - 10); cy += 42; }
  if (bookText) {
    const walk = q.booking === 'walkin';
    x.font = font(700, 28); const bw = x.measureText(bookText).width + 44;
    x.fillStyle = walk ? MINT : AMBER; rr(TX, cy - 22, bw, 50, 25); x.fill();
    x.fillStyle = walk ? GREEN : INK; x.fillText(bookText, TX + 22, cy + 12); cy += 66;
  }
  cy += 10;
  // code box
  x.fillStyle = BG; rr(TX, cy, TW, 200, 28); x.fill();
  x.textAlign = 'center'; x.fillStyle = MUTED; x.font = font(700, 26); x.fillText('Pass code – show at the counter', W / 2, cy + 52);
  x.fillStyle = INK; x.font = font(800, 92); x.fillText(code, W / 2, cy + 150); x.textAlign = 'left';
  cy += 200 + 54;
  x.fillStyle = MUTED; x.font = font(600, 28); x.fillText(boost ? 'Free entry · one visit' : `Valid till ${fmtDateTime(v.expiresAt)} · one visit`, TX, cy);
  y += passH + 28;
  // bill card
  if (!boost) {
    card(y, billH); cy = y + 76;
    x.fillStyle = INK; x.font = font(800, 36); x.fillText('Your bill at the store', TX, cy); cy += 62;
    for (const [ls, p] of itemRows) {
      x.font = font(600, 32); x.fillStyle = INK; ls.forEach((l, k) => x.fillText(l, TX, cy + k * 42));
      x.textAlign = 'right'; x.fillText(money(p), TX + TW, cy); x.textAlign = 'left'; cy += ls.length * 42 + 18;
    }
    x.strokeStyle = LINE; x.lineWidth = 2; x.beginPath(); x.moveTo(TX, cy - 14); x.lineTo(TX + TW, cy - 14); x.stroke(); cy += 34;
    rowLR('Total', money(q.regular), cy, { color: MUTED }); cy += 56;
    rowLR(`Rapido discount${pctText ? ' (' + pctText + ')' : ''}`, '−' + money(q.savings), cy, { color: GREEN, w: 700 }); cy += 56;
    if (q.showGst) { rowLR(q.gstIncluded ? `Includes GST (${q.gstPct}%)` : `GST (${q.gstPct}%)`, (q.gstIncluded ? '' : '+') + money(q.gst), cy, { color: MUTED }); cy += 50; }
    rowLR('Already paid on Rapido', '−' + money(q.dueNow), cy, { color: MUTED }); cy += 40;
    x.fillStyle = YEL; rr(TX - 20, cy, TW + 40, 96, 24); x.fill();
    rowLR('Pay at the store', money(q.dueAtStore), cy + 62, { w: 800, px: 40, color: ONYEL });
    if (q.hasOnwards) { x.fillStyle = MUTED; x.font = font(500, 24); x.fillText('Includes “from” prices – the store confirms the final amount.', TX, cy + 140); }
    y += billH + 28;
  }
  // how to use
  card(y, howH); cy = y + 76;
  x.fillStyle = INK; x.font = font(800, 36); x.fillText('How to use', TX, cy); cy += 64;
  stepRows.forEach((ls, k) => {
    x.fillStyle = YEL; x.beginPath(); x.arc(TX + 22, cy - 11, 22, 0, Math.PI * 2); x.fill();
    x.fillStyle = ONYEL; x.font = font(800, 26); x.textAlign = 'center'; x.fillText(String(k + 1), TX + 22, cy - 2); x.textAlign = 'left';
    x.fillStyle = INK; x.font = font(600, 32); ls.forEach((l, j) => x.fillText(l, TX + 70, cy + j * 42)); cy += ls.length * 42 + 22;
  });
  if (termRows.length) { cy += 8; x.fillStyle = MUTED; x.font = font(500, 26); termRows.forEach(l => { x.fillText(l, TX, cy); cy += 36; }); }
  // footer (no web address)
  x.textAlign = 'center'; x.fillStyle = MUTED; x.font = font(600, 26);
  x.fillText('Exclusive deal on Rapido Local · one pass, one visit', W / 2, H - 50); x.textAlign = 'left';

  c.toBlob(async blob => {
    const name = `rapido-local-pass-${v.code}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    // Phones: the share sheet lets people "Save image". Desktop: a normal download.
    try {
      if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Rapido Local pass' }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    // In some in-app browsers downloads are blocked – show the image so it can be long-pressed and saved.
    sheet(`<div class="lbl">Your voucher</div><img src="${url}" alt="Pass ${esc(code)}" style="width:100%;border-radius:16px;margin-top:10px">
      <p class="sub" style="margin-top:10px">If it didn't save, <b>press and hold the image</b> and choose “Save image”, or take a screenshot.</p><button class="btn" data-close>Done</button>`,
    (el, close) => $('[data-close]', el).onclick = close);
  }, 'image/png');
}

render().then(refreshLocation);
