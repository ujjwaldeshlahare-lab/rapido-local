// Customer app: home → listing → business page → checkout → voucher, plus My vouchers.
import { $, $$, esc, money, api, toast, buzz, store, uuid, sheet, fmtDate } from './common.js';
import { qrSvg, qrMatrix } from './qr.js';
import { listingCard } from './card.js';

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
  document.querySelectorAll('.overlay, .bar').forEach(el => el.remove());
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
const catByKey = k => META.categories.find(c => c.key === k);
function header({ ticker = null } = {}) {
  return `<header class="top"><a class="logo" href="/"><img class="brandimg" src="/assets/brand/rapido-logo.png" alt="Rapido" onerror="this.parentNode.classList.add('nologo');this.remove()"><span class="wm">rapido</span><em>local</em></a><button class="loc" id="locBtn" title="Change location">📍 ${esc(myLoc()?.area || META?.defaultArea || 'Bengaluru')} ▾</button></header>
  ${ticker?.length ? `<div class="ticker" aria-hidden="true"><div>${[...ticker, ...ticker].map(t => `<span>${esc(t)}</span>`).join('')}</div></div>` : ''}`;
}
const footer = () => `<footer class="site">Exclusive local deals, only on Rapido 🛵</footer>`;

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
  for (const [name, [a, b]] of Object.entries(META.areaCoords || {})) { const d = kmBetween(lat, lng, a, b); if (d < bd) { bd = d; best = name; } }
  return bd <= 6 ? best : null;
}
/** Ask the browser for the location. Resolves true when found. */
function locate() {
  return new Promise(resolve => {
    if (!navigator.geolocation) return resolve(false);
    navigator.geolocation.getCurrentPosition(pos => {
      const lat = +pos.coords.latitude.toFixed(4), lng = +pos.coords.longitude.toFixed(4);
      store.set('rl_loc', { lat, lng, area: nearestArea(lat, lng) || 'Near you', src: 'gps', at: Date.now() });
      resolve(true);
    }, () => resolve(false), { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  });
}
function locSheet() {
  const cur = myLoc()?.area;
  sheet(`<div class="bigemoji">📍</div><h3>Where are you?</h3><p class="sub" style="margin-top:6px">We show deals and distances from here.</p>
    <button class="btn d" id="gps" style="margin-top:16px">📍 Use my current location</button>
    <p class="errmsg" id="gerr" hidden>Couldn't get your location. Allow location access, or pick your area below.</p>
    <div class="lbl" style="margin:18px 0 8px;text-align:left">Or pick your area</div>
    <div class="chips" style="flex-wrap:wrap;overflow:visible">${Object.keys(META.areaCoords || {}).map(a => `<button class="chip ${a === cur ? 'on' : ''}" data-area="${esc(a)}">${esc(a)}</button>`).join('')}</div>`,
  (el, close) => {
    $('#gps', el).onclick = async () => {
      $('#gps', el).textContent = 'Finding you…';
      if (await locate()) { close(); toast('📍 Showing deals near ' + myLoc().area); render(); }
      else { $('#gps', el).textContent = '📍 Use my current location'; $('#gerr', el).hidden = false; }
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
  education: ['learning stuff', '🧠', 'Workshops, classes & events near you.'],
  fitness: ['a sweat sesh', '💪', 'Gyms, yoga & dance studios.'],
  fashion: ['retail therapy', '🛍️', 'Local labels & boutiques.'],
  food: ['a food run', '🍜', 'Cafés, desserts & late-night bites.'],
  eyewear: ['new specs', '👓', 'Frames, lenses & eye tests.'],
  footwear: ['fresh kicks', '👟', 'Sneakers, sandals & repairs.'],
  pets: ['pamper the pet', '🐾', 'Grooming & spa days for your pet.'],
  jewellery: ['some shine', '💍', 'Jewellery & accessories.'],
  gaming: ['game night', '🎮', 'Arcades, bowling & gaming cafés.'],
  health: ['a health check', '🩺', 'Labs & diagnostics.'],
};
const TINT = { salons: '#FFD9E4', education: '#DCD8FF', fitness: '#CFF3DC', fashion: '#FFE1C7', food: '#FFE9A8', eyewear: '#D3ECFF', footwear: '#E9E1D3', pets: '#F7DEC9', jewellery: '#F4D9FF', gaming: '#D6F5F2', health: '#DDF1E1' };
const FACES = ['😎', '🤩', '😋', '🫶', '🥳', '🙌', '😍', '🤙'];
const myAsk = () => { const n = notified(); return Array.isArray(n) ? Object.fromEntries(n.map(k => [k, 0])) : n; };

async function home() {
  const data = await api('/api/home?' + locQS());
  const cats = [...data.categories].sort((a, b) => (b.live > 0) - (a.live > 0) || b.live - a.live);
  const goal = data.unlockGoal || 100;
  let idx = Math.max(0, cats.findIndex(c => c.key === store.get('rl_vibe')));
  if (!store.get('rl_vibe')) idx = Math.max(0, cats.findIndex(c => c.live));
  const h = new Date().getHours();
  const greet = h < 5 ? 'Up late? 🌙' : h < 12 ? 'Morning ☀️' : h < 17 ? 'Afternoon 🌤️' : h < 21 ? 'Evening 🌆' : 'Night owl mode 🦉';

  root.innerHTML = `${header({ ticker: data.ticker })}
  <section class="view home reelhome" id="home">
    <div class="pad">
      <p class="greet">${esc(greet)} · ${esc(myLoc()?.area || META.defaultArea)}</p>
      <h1 class="mood">I'm in the<br>mood for <span class="word" id="word"><b></b></span></h1>
    </div>
    <div class="reelwrap">
      <div class="pointer" aria-hidden="true">▼</div>
      <div class="reel" id="reel" role="listbox" aria-label="Pick your vibe">
        ${cats.map((c, i) => `<button class="rcard ${c.live ? 'live' : 'locked'}" role="option" data-i="${i}" style="--tint:${TINT[c.key] || '#fff'}">
          <span class="re">${esc(MOOD[c.key]?.[1] || c.emoji)}</span>
          <b>${esc(c.name.split(' & ')[0])}</b>
          <small>${c.live ? `<i class="dot"></i>${c.live} live` : '🔒 soon'}</small></button>`).join('')}
      </div>
      <div class="reelhint" id="hint">swipe to pick · tap to open · or <button class="spin" id="spin">🎲 spin</button></div>
    </div>
    <div class="pad"><div class="drop" id="drop" aria-live="polite"></div></div>
    <div class="pad">
      ${data.boost ? eventCard(data.boost) : ''}
      <h2 class="vibehead">HOW IT WORKS</h2>
      <div class="howrow"><div><b>1</b>Pick a vibe &amp; a deal</div><div><b>2</b>Unlock it for ${unlockText()}</div><div><b>3</b>Pay the rest there &amp; ride over</div></div>
    </div>
  </section>${footer()}`;

  root.classList.add('tinted');
  const reel = $('#reel'), cards = $$('.rcard', reel), drop = $('#drop'), word = $('#word b'), homeEl = $('#home');
  let shown = -1, settleT = null;

  const setWord = c => {
    const [w, e] = MOOD[c.key] || [c.vibe, c.emoji];
    word.parentElement.classList.remove('flip'); void word.offsetWidth; word.parentElement.classList.add('flip');
    word.textContent = `${w} ${e}`;
  };

  const drawDrop = () => {
    const c = cats[idx], [, emo, tag] = MOOD[c.key] || ['', c.emoji, ''];
    drop.style.setProperty('--tint', TINT[c.key] || '#fff');
    drop.className = 'drop ' + (c.live ? 'is-live' : 'is-locked');
    if (c.live) {
      drop.innerHTML = `<div class="dtop"><span class="pill live"><i class="dot"></i>${c.live} LIVE NEAR YOU</span>${c.maxPct ? `<span class="burst">UP TO<b>${c.maxPct}%</b>OFF</span>` : ''}</div>
        <h3>${esc(c.name)}</h3><p class="sub">${esc(tag)}</p>
        <div class="picks">${c.picks.map((p, i) => `<a class="dpick" href="/b/${esc(p.slug)}" style="--d:${i * 70}ms">
          <span class="th">${p.brand?.logo ? `<img src="${esc(p.brand.logo)}" alt="">` : esc(emo)}</span>
          <span class="nm"><b>${esc(p.name)}</b><small>${esc([p.area || p.tagline, p.distanceKm !== null && p.distanceKm !== undefined ? p.distanceKm + ' km' : ''].filter(Boolean).join(' · ').slice(0, 42))}</small></span>
          <span class="tag">${p.summary?.hasOffers ? (p.summary.flat ? '' : 'up to ') + p.summary.maxPct + '%' : 'soon'}</span></a>`).join('')}</div>
        <a class="btn d" href="/explore?category=${c.key}">Show me the deals →</a>`;
    } else {
      const mine = myAsk()[c.key];
      const n = Math.max(c.waiting || 0, mine || 0);
      const pct = Math.min(100, Math.max(3, n / goal * 100));
      drop.innerHTML = `<div class="dtop"><span class="pill">🔒 DROPPING SOON</span></div>
        <h3>${esc(c.name)}</h3><p class="sub">${esc(tag)} It unlocks in your area once ${goal} neighbours ask.</p>
        <div class="crowd">${n === 0 ? '<span>👀</span><b class="first">Be the first to ask</b>' : ''}${n === 0 ? '' : FACES.slice(0, Math.min(6, Math.max(1, Math.ceil(n / 3)))).map((f, i) => `<span style="--d:${i * 60}ms">${f}</span>`).join('')}${n > 6 ? `<em>+${n - Math.min(6, Math.ceil(n / 3))}</em>` : ''}</div>
        <div class="fill"><i style="width:${pct}%"></i><span>${n} / ${goal} want this</span></div>
        <button class="btn d want" id="want" ${mine ? 'disabled' : ''}>${mine ? `✓ You're #${mine} · we'll ping you first` : `🙋 I want this here`}</button>`;
      $('#want')?.addEventListener('click', async e => {
        const btn = e.currentTarget; btn.disabled = true;
        try {
          const r = await api('/api/notify', { method: 'POST', body: { category: c.key, deviceId: deviceId() } });
          const pos = r.waiting; c.waiting = Math.max(c.waiting || 0, pos);
          store.set('rl_notified', { ...myAsk(), [c.key]: pos });
          burst(btn, ['🙌', '🎉', FACES[pos % FACES.length], '✨']); buzz([10, 30, 10]);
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
      else { centre(target); homeEl.classList.remove('spinning'); buzz([8, 40, 8]); setTimeout(() => burst(cards[target], ['✨', '🎉', '⭐']), 250); }
    };
    requestAnimationFrame(step);
  };

  word.textContent = '';
  requestAnimationFrame(() => { centre(idx, false); shown = -1; paint(); });
  // First visit: ask for the location so the area and distances are right.
  if (!myLoc() && !store.get('rl_loc_asked')) {
    store.set('rl_loc_asked', 1);
    setTimeout(async () => { if (await locate() && location.pathname === '/') { toast('📍 Showing deals near ' + myLoc().area); render(); } }, 600);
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
  return `<a class="event" href="/b/${esc(b.slug)}"><div class="ring"></div><span class="live"><i></i>FREE EVENT</span>
    <h3>${esc(b.name)}</h3><p>${esc([b.boost?.dateText, b.boost?.timeText, b.boost?.venue].filter(Boolean).join(' · '))}</p>
    <span class="go">Get free pass →</span></a>`;
}

/* ───────── listing ───────── */
async function explore() {
  const params = new URLSearchParams(location.search);
  const cat = params.get('category') || 'all';
  let q = params.get('q') || '';
  const data = await api('/api/listings?category=' + encodeURIComponent(cat) + '&q=' + encodeURIComponent(q) + '&' + locQS());
  const c = catByKey(cat);
  root.innerHTML = `${header()}
  <section class="pad view">
    <div class="search" style="margin-top:12px">🔍 <input id="q" value="${esc(q)}" placeholder="Search salons, services, events" enterkeyhint="search" aria-label="Search"></div>
    <nav class="chips" style="margin-top:14px" aria-label="Categories">
      <a class="chip ${cat === 'all' ? 'on' : ''}" href="/explore">✨ All</a>
      ${data.categories.map(k => `<a class="chip ${cat === k.key ? 'on' : ''}" href="/explore?category=${k.key}">${esc(k.chip)} ${esc(k.name)}</a>`).join('')}
    </nav>
    <div class="listhead"><div><div class="lbl">Near you</div><h2 class="h2">${q ? 'Results' : esc(c ? c.name : 'Everything live')}</h2></div><span class="sub">${data.cards.length} ${data.cards.length === 1 ? 'place' : 'places'}</span></div>
    <div id="cards">${data.cards.length ? data.cards.map(listingCard).join('') : `<div class="empty">${q ? `Nothing matches “${esc(q)}” yet.` : 'Nothing live here yet.'}</div>`}</div>
    <div class="more"><b>More spots coming near you 👀</b><span class="sub">Gyms, cafés, gaming &amp; more are onboarding.</span><br><button class="pill-btn" id="moreBtn">🔔 Tell me when they drop</button></div>
  </section>${footer()}`;
  const input = $('#q');
  input.addEventListener('keydown', e => { if (e.key === 'Enter') go('/explore?' + new URLSearchParams({ ...(cat !== 'all' ? { category: cat } : {}), ...(input.value.trim() ? { q: input.value.trim() } : {}) }), true); });
  $('#moreBtn').onclick = () => { const k = META.categories.find(x => !data.categories.some(y => y.key === x.key))?.key; if (k) store.set('rl_vibe', k); go('/'); };
}

/* ───────── business page ───────── */
const cartKey = id => 'cart:' + id;
const getCart = id => store.sget(cartKey(id), {});
const setCart = (id, c) => store.sset(cartKey(id), c);

async function business(slug) {
  const m = await api('/api/merchants/' + encodeURIComponent(slug) + '?' + locQS());
  if (m.type === 'boost') return boostPage(m);
  const svcs = m.menu.groups.flatMap((g, gi) => g.sections.flatMap(s => s.services.map(x => ({ ...x, gi, section: s.name }))));
  const byId = new Map(svcs.map(s => [s.id, s]));
  const sel = {};
  let q = '';
  const s = m.summary;
  const heroStyle = m.brand?.logo ? `background:${esc(m.brand.bg || '#fff')}` : m.photos?.cover ? `background-image:linear-gradient(0deg,rgba(0,0,0,.35),rgba(0,0,0,.05)),url('${esc(m.photos.cover)}')` : '';
  const gender = { unisex: '👫 Unisex', men: '🧔 Men', women: '👩 Women' }[m.gender];
  root.innerHTML = `<section class="view">
    <div class="hero ${m.brand?.logo ? 'brand' : ''}" style="${heroStyle}">
      <a class="round" href="/explore?category=${esc(m.category)}" aria-label="Back">←</a><button class="round share" id="share" aria-label="Share">↗</button>
      ${m.brand?.logo ? `<img class="blogo" src="${esc(m.brand.logo)}" alt="${esc(m.name)} logo">${m.brand.sub ? `<img class="bsub" src="${esc(m.brand.sub)}" alt="${esc(m.brand.subAlt || '')}">` : ''}` : !m.photos?.cover ? '<span class="bem">💇</span>' : ''}
    </div>
    <div class="titlecard"><div class="lbl">Salons &amp; spas · Rapido exclusive</div><h1>${esc(m.name)}</h1>
      ${m.tagline ? `<div class="sub" style="margin-top:6px">${esc(m.tagline)}</div>` : ''}
      <div class="meta">${gender ? `<span>${gender}</span>` : ''}${m.hoursText ? `<span class="open">${esc(m.hoursText)}</span>` : ''}${m.distanceKm !== null ? `<span>📍 ${m.distanceKm} km</span>` : m.area ? `<span>📍 ${esc(m.area)}</span>` : ''}${m.appointment ? `<span>📅 ${esc(m.appointment)}</span>` : ''}<span>🧾 ${m.serviceCount} services</span></div></div>
    ${s?.hasOffers ? `<div class="deal"><div class="big"><small>${s.flat ? 'FLAT' : 'UP TO'}</small>${s.maxPct}% OFF</div><p>${s.flat ? 'On every service on the menu. Unlock it online for ' + unlockText() + ', pay the rest here.' : 'On services across the menu. Prices below already include your discount.'}</p></div>
      <div class="coupon">🎟️ RAPIDOFAM auto-applied · prices below already include your discount</div>`
    : `<div class="more" style="margin:18px 20px 0"><b>Offers dropping soon 👀</b><span class="sub">This place is setting up its Rapido deals.</span><br><button class="pill-btn" id="offerNotify">🔔 Notify me when offers drop</button></div>`}
    <div class="stick"><div class="search">🔍 <input id="q" placeholder="Search services – e.g. facial, haircut, wax" aria-label="Search services"></div>
      <div class="chips" id="gchips">${m.menu.groups.map((g, i) => `<button class="chip" data-g="${i}">${esc(g.emoji)} ${esc(g.name)}</button>`).join('')}</div></div>
    <div class="pad" id="menu"></div>
    <div class="pad">
      <h2 class="secttl">How it works</h2>
      <div class="how"><div><b>🛒</b>Add services. Your discount is already on.</div><div><b>🪙</b>Unlock it online for ${unlockText()}.</div><div><b>✨</b>Show your code at ${esc(m.name)} &amp; pay the rest there.</div></div>
      ${m.notes?.length ? `<h2 class="secttl">Good to know</h2><div class="boxtext">${m.notes.map(n => '• ' + esc(n)).join('<br>')}</div>` : ''}
      ${m.photos?.gallery?.length ? `<h2 class="secttl">Inside ${esc(m.name)}</h2><div class="gallery">${m.photos.gallery.map(u => `<img src="${esc(u)}" alt="" loading="lazy">`).join('')}</div>` : ''}
      ${m.photos?.menu?.length ? `<h2 class="secttl">Menu &amp; rate card</h2><div class="gallery">${m.photos.menu.map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Menu" loading="lazy"></a>`).join('')}</div>` : ''}
      <h2 class="secttl">Plan your visit</h2>
      <div class="boxtext">${m.hoursText ? '🕒 ' + esc(m.hoursText) + '<br>' : ''}${m.appointment ? '📅 ' + esc(m.appointment) + '<br>' : ''}📍 ${esc(m.address || m.area || 'Address will be shared with your voucher')}
        ${m.rideLink ? `<a class="btn" href="${esc(m.rideLink)}" target="_blank" rel="noopener">🛵 Ride there</a>` : ''}</div>
    </div></section>${footer()}`;

  const renderMenu = () => {
    const cart = getCart(m.id);
    const row = x => {
      const vi = sel[x.id] ?? 0, v = x.variants[vi], key = x.id + '|' + (v?.id ?? '0'), n = cart[key] || 0;
      const sub = [x.note, x.handsOrToes ? 'Hands or toes' : '', x.variants.length > 1 && x.variants[0].label === 'Short' ? 'Price by hair length' : '', x.duration ? x.duration + ' min' : ''].filter(Boolean).join(' · ');
      const priced = !x.priceOnRequest && v && v.price !== null;
      return `<div class="svc"><div style="flex:1;min-width:0"><div class="n">${esc(x.name)}</div>${sub ? `<div class="d">${esc(sub)}</div>` : ''}
        ${x.variants.length > 1 ? `<div class="vars">${x.variants.map((vv, j) => `<button class="${j === vi ? 'on' : ''}" data-var="${esc(x.id)}|${j}">${esc(vv.label)}</button>`).join('')}</div>` : ''}
        ${x.priceOnRequest ? '<div class="d" style="margin-top:6px">Price on request – ask at the salon</div>' : v ? `<div class="price">${x.onwards ? '<span class="from">from</span>' : ''}${priced ? `<b>${money(v.price)}</b><s>${money(v.regularPrice)}</s><em>${x.discountPct}% OFF</em>` : `<b>${money(v.regularPrice)}</b>`}</div>` : ''}</div>
        ${x.priceOnRequest ? '' : !priced ? '<button class="add" disabled>Soon</button>' : n ? `<div class="step"><button data-k="${esc(key)}" data-d="-1" aria-label="Remove one">−</button><span>${n}</span><button data-k="${esc(key)}" data-d="1" aria-label="Add one">+</button></div>` : `<button class="add" data-k="${esc(key)}" data-d="1">Add +</button>`}</div>`;
    };
    let html = '';
    if (q) {
      const hits = svcs.filter(x => (x.name + ' ' + x.section + ' ' + m.menu.groups[x.gi].name).toLowerCase().includes(q));
      html = hits.length ? `<div class="sechead"><b>${hits.length} results</b></div>` + hits.map(x => `<div class="d" style="margin:12px 0 -4px;font-weight:800;color:var(--terra);font-size:11.5px;letter-spacing:.8px;text-transform:uppercase">${esc(x.section)}</div>` + row(x)).join('')
        : `<div class="empty">No services match “${esc(q)}”.</div>`;
    } else {
      m.menu.groups.forEach((g, gi) => {
        html += `<div class="group" id="g${gi}">${esc(g.emoji)} ${esc(g.name)}</div>`;
        g.sections.forEach(sct => { html += `<div class="sechead"><b>${esc(sct.name)}</b><span>${esc(sct.note || sct.services.length + (sct.services.length === 1 ? ' service' : ' services'))}</span></div>` + sct.services.map(x => row({ ...x, gi, section: sct.name })).join(''); });
      });
    }
    $('#menu').innerHTML = html;
    drawBar();
  };
  const drawBar = () => {
    document.querySelector('.bar')?.remove();
    const cart = getCart(m.id);
    let n = 0, total = 0, reg = 0;
    for (const [k, qty] of Object.entries(cart)) {
      const [id, vid] = k.split('|'), x = byId.get(id), v = x?.variants.find(vv => vv.id === vid);
      if (!v || v.price === null) continue;
      n += qty; total += v.price * qty; reg += v.regularPrice * qty;
    }
    if (!n) return;
    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.innerHTML = `<div><small>${n} service${n > 1 ? 's' : ''} · you save ${money(reg - total)}</small><b>${money(total)}</b><s>${money(reg)}</s></div><button>Checkout →</button>`;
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
    if (d > 0) { buzz(8); toast('✓ ' + byId.get(k.split('|')[0]).name + ' added'); }
    renderMenu();
  });
  $('#q').addEventListener('input', e => { q = e.target.value.trim().toLowerCase(); renderMenu(); });
  $('#gchips').addEventListener('click', e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    if (q) { q = ''; $('#q').value = ''; renderMenu(); }
    $$('#gchips .chip').forEach(c => c.classList.toggle('on', c === b));
    const el = document.getElementById('g' + b.dataset.g);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 130, behavior: 'smooth' });
  });
  $('#share').onclick = async () => {
    const url = location.origin + '/b/' + m.slug;
    try { if (navigator.share) await navigator.share({ title: m.name + ' on Rapido Local', url }); else { await navigator.clipboard.writeText(url); toast('🔗 Link copied'); } } catch { /* cancelled */ }
  };
  $('#offerNotify')?.addEventListener('click', async () => {
    try { const r = await api('/api/notify', { method: 'POST', body: { category: m.category, deviceId: deviceId() } }); store.set('rl_notified', { ...myAsk(), [m.category]: r.waiting }); toast('🔔 We’ll ping you when offers drop'); }
    catch (e) { toast(e.message); }
  });
  renderMenu();
}

/* ───────── Local Boost (free pass) page ───────── */
function boostPage(m) {
  const b = m.boost || {};
  root.innerHTML = `<section class="view">
    <div class="hero" style="background:linear-gradient(150deg,#2E3192,#1B1464);align-items:flex-start;justify-content:flex-end;padding:20px;height:260px">
      <a class="round" href="/" aria-label="Back">←</a>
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
      ${m.rideLink ? `<a class="btn" href="${esc(m.rideLink)}" target="_blank" rel="noopener">🛵 Ride to ${esc(b.venue || 'the venue')}</a>` : ''}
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
  root.innerHTML = `<section class="pad view">
    <div style="display:flex;align-items:center;gap:12px;margin-top:18px"><a class="round" href="/b/${esc(m.slug)}" aria-label="Back">←</a><div><div class="lbl">Checkout</div><b style="font-size:16px">${esc(m.name)}</b></div></div>
    <div class="box">
      ${q.lines.map(l => `<div class="line"><span>${esc(l.name)}${l.variantLabel ? ' (' + esc(l.variantLabel) + ')' : ''}${l.quantity > 1 ? ' × ' + l.quantity : ''}${l.onwards ? ' <span style="color:var(--muted);font-size:12px">(from)</span>' : ''}</span><span>${money(l.regularPrice * l.quantity)}</span></div>`).join('')}
      <div class="applied">🎟️ RAPIDOFAM · ${m.summary?.flat ? 'flat ' + m.summary.maxPct + '% off' : 'your discount'} applied automatically</div>
      <div class="line save"><span>Rapido savings</span><span>−${money(q.savings)}</span></div>
      ${q.showGst ? `<div class="line mut"><span>GST (${q.gstPct}%)</span><span>${money(q.gst)}</span></div>` : ''}
      <div class="line tot"><span>Total</span><span>${money(q.total)}</span></div>
    </div>
    <div class="split">
      <div class="now"><small>UNLOCK NOW</small><b>${money(q.dueNow)}</b><span>Paid online to Rapido to unlock this deal</span></div>
      <div><small>AT THE SALON</small><b>${money(q.dueAtStore)}</b><span>Pay ${esc(m.name)} when you visit${q.feeMode === 'deduct' ? ' – unlock fee already taken off' : ''}</span></div>
    </div>
    <p class="fine">Unlock fee: ₹${META.unlock.min} for bills up to ₹${META.unlock.minUpto.toLocaleString('en-IN')} · ${META.unlock.pct}% up to ₹${(META.unlock.maxFrom - 1).toLocaleString('en-IN')} · ₹${META.unlock.max} above.</p>
    <div class="field" style="margin-top:20px"><label for="ph">Mobile number for your voucher</label><div class="prefix"><span>+91</span><input class="input" id="ph" inputmode="numeric" maxlength="10" autocomplete="tel-national" placeholder="10-digit number"></div></div>
    <label class="check"><input type="checkbox" id="ok"> I agree to the offer terms: valid 30 days, one visit, the unlock fee is non-refundable after the visit${q.hasOnwards ? ', and any difference on “from” prices is settled at the salon with the discount applied' : ''}.</label>
    <p class="errmsg" id="err" hidden></p>
    <button class="btn d" id="payBtn">Unlock for ${money(q.dueNow)} →</button>
    <p class="fine">${supportText() ? `Changed your mind? Contact us before your visit for a refund of the unlock fee – ${supportText()}. ` : ''}We use your number only for this voucher and support. ${META.payments.mode === 'mock' ? '<b>Test mode – no real money is charged.</b>' : 'Payments are processed securely by Razorpay.'}</p>
  </section>`;
  const saved = store.get('rl_phone'); if (saved) $('#ph').value = saved;
  $('#payBtn').onclick = async () => {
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
    } finally { btn.disabled = false; btn.textContent = `Unlock for ${money(q.dueNow)} →`; }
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
        name: 'Rapido Local', description: 'Unlock · ' + m.name, prefill: { contact: '+91' + phone }, theme: { color: '#F7CF46' },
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
  root.innerHTML = `<section class="pad view">
    ${p.get('new') ? `<div class="ok"><span class="c">✓</span><div><b style="font-size:17px">${boost ? 'Your free pass is ready' : 'Booked! 🎉'}</b><div class="sub">${boost ? esc((v.name ? v.name + ' · ' : '') + v.phone) : 'You saved ' + money(q.savings) + ' with Rapido'}</div></div></div>` : `<div style="display:flex;align-items:center;gap:12px;margin-top:18px"><a class="round" href="/" aria-label="Home">←</a><b style="font-size:16px">Your voucher</b></div>`}
    <div class="ticket">
      <div class="t1"><div class="lbl" style="color:var(--ink);opacity:.65">${boost ? 'Free entry pass' : 'Your voucher · valid till ' + esc(fmtDate(v.expiresAt))}</div><h3>${esc(v.merchantName)}</h3>
        <div style="font-size:13.5px;font-weight:700;margin-top:4px">${boost ? esc([q.boost?.dateText, q.boost?.timeText, q.boost?.venue].filter(Boolean).join(' · ')) : q.lines.map(l => esc(l.name + (l.variantLabel ? ' (' + l.variantLabel + ')' : '') + (l.quantity > 1 ? ' × ' + l.quantity : ''))).join(' · ')}</div></div>
      <div class="t2"><div class="lbl">Redemption code</div><div class="qr">${qrSvg(v.code)}</div><div class="codebig">${esc(code)}</div><span class="vstatus ${status}">${esc(statusText)}</span>
        <div class="box" style="text-align:left;margin-top:14px">${boost ? '<div class="line tot" style="color:var(--green);border:0;margin:0;padding:0"><span>Amount</span><span>FREE</span></div>'
          : `<div class="line"><span>Paid to unlock</span><span>${money(q.dueNow)}</span></div><div class="line tot"><span>Pay at salon</span><span>${money(q.dueAtStore)}</span></div>${q.showGst ? `<div class="line mut"><span>Includes GST (${q.gstPct}%)</span><span>${money(q.gst)}</span></div>` : ''}${q.hasOnwards ? '<div class="line mut"><span>Includes “from” prices – final amount confirmed at the salon</span></div>' : ''}`}</div></div>
    </div>
    ${status === 'issued' ? `<div class="dlnote">⚠️ This page may close when your ride ends. <b>Download your voucher</b> to show it at the ${boost ? 'entrance' : 'salon'}.</div>` : ''}
    <button class="btn y" id="dl">⬇️ Download voucher</button>
    <button class="btn" id="show">Show at ${boost ? 'entrance' : 'salon'}</button>
    ${!boost && status === 'issued' ? `<button class="btn" id="staff">🔑 Staff: mark as used</button>` : ''}
    ${v.rideLink ? `<a class="btn" href="${esc(v.rideLink)}" target="_blank" rel="noopener">🛵 Ride there</a>` : ''}
    <a class="btn ghost" href="/explore">← Explore more near you</a>
    <p class="fine" style="text-align:center">Keep the downloaded image or this link. The salon scans the QR or types the code.${supportText() ? '<br>Need help? ' + supportText() : ''}</p>
  </section>`;
  $('#dl').onclick = () => downloadVoucher(v, code, status, statusText);
  $('#show').onclick = () => sheet(`<div class="lbl">Show this to the staff</div><div class="qr" style="width:240px;height:240px">${qrSvg(v.code)}</div><div class="codebig" style="font-size:40px">${esc(code)}</div><p class="sub" style="margin-top:8px">${esc(v.merchantName)}</p><button class="btn" data-close>Done</button>`,
    (el, close) => $('[data-close]', el).onclick = close);
  $('#staff')?.addEventListener('click', () => sheet(`<div class="bigemoji">🔑</div><h3>For salon staff</h3>
      <p class="sub" style="margin-top:6px">Enter your 4-digit store PIN to mark this voucher as used. Collect ${money(q.dueAtStore)} from the customer.</p>
      <input class="input pinbox" id="pin" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="Store PIN">
      <p class="errmsg" id="perr" hidden></p><button class="btn d" id="pok">Mark as used</button><button class="btn" data-close>Cancel</button>`,
  (el, close) => {
    $('[data-close]', el).onclick = close;
    $('#pin', el).focus();
    $('#pok', el).onclick = async () => {
      try { await api(`/api/vouchers/${v.id}/redeem`, { method: 'POST', body: { t, pin: $('#pin', el).value } }); close(); toast('✓ Marked as used'); buzz([20, 40, 20]); render(); }
      catch (e) { $('#perr', el).textContent = e.message; $('#perr', el).hidden = false; }
    };
  }));
}

/* ───────── downloadable voucher (PNG) ───────── */
// Draws the voucher on a canvas so it can be saved to the phone and shown offline at the store.
async function downloadVoucher(v, code, status, statusText) {
  const logo = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = '/assets/brand/rapido-logo.png'; });
  const q = v.quote, boost = v.kind === 'boost', W = 1080, PAD = 72;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, "Segoe UI", Roboto, sans-serif`;
  const wrap = (text, maxW) => { const out = []; let line = ''; for (const w of String(text).split(' ')) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; };
  const items = boost ? [[q.boost?.dateText, q.boost?.timeText, q.boost?.venue].filter(Boolean).join(' · ')]
    : q.lines.map(l => l.name + (l.variantLabel ? ' (' + l.variantLabel + ')' : '') + (l.quantity > 1 ? ' × ' + l.quantity : ''));
  x.font = font(700, 34);
  const itemLines = items.flatMap(t => wrap('• ' + t, W - PAD * 2 - 40)).slice(0, 8);
  x.font = font(700, 30);
  const areaLines = q.area ? wrap('📍 ' + q.area, W - PAD * 2 - 120).slice(0, 2) : [];
  const H = 1500 + itemLines.length * 46 + areaLines.length * 44;
  c.width = W; c.height = H;
  const rr = (X, Y, w, h, r) => { x.beginPath(); x.roundRect(X, Y, w, h, r); };
  x.fillStyle = '#FDF6DF'; x.fillRect(0, 0, W, H);
  // card
  x.fillStyle = '#1D1A14'; rr(PAD + 10, 130, W - PAD * 2, H - 230, 48); x.fill();
  x.fillStyle = '#fff'; rr(PAD, 120, W - PAD * 2, H - 230, 48); x.fill(); x.lineWidth = 5; x.strokeStyle = '#1D1A14'; x.stroke();
  // header band
  x.save(); rr(PAD, 120, W - PAD * 2, 330 + itemLines.length * 46, 48); x.clip(); x.fillStyle = '#F7CF46'; x.fillRect(PAD, 120, W - PAD * 2, 330 + itemLines.length * 46); x.restore();
  if (logo) { const lh = 64, lw = logo.width * lh / logo.height; x.drawImage(logo, PAD, 40, lw, lh); x.fillStyle = '#1D1A14'; x.font = font(600, 40); x.fillText('local', PAD + lw + 14, 86); }
  else { x.fillStyle = '#F7CF46'; rr(PAD, 40, 330, 64, 32); x.fill(); x.fillStyle = '#1D1A14'; x.font = font(900, 38); x.fillText('rapido', PAD + 30, 85); x.font = font(700, 26); x.fillText('local', PAD + 30 + x.measureText('rapido').width * 1.46 + 6, 85); }
  let y = 190;
  x.font = font(900, 26); x.globalAlpha = .65; x.fillText((boost ? 'FREE ENTRY PASS' : 'VALID TILL ' + fmtDate(v.expiresAt).toUpperCase()), PAD + 44, y); x.globalAlpha = 1;
  y += 70; x.font = font(900, 64); for (const l of wrap(v.merchantName, W - PAD * 2 - 88).slice(0, 2)) { x.fillText(l, PAD + 44, y); y += 72; }
  x.font = font(700, 34); for (const l of itemLines) { x.fillText(l, PAD + 44, y); y += 46; }
  y = 120 + 330 + itemLines.length * 46;
  x.setLineDash([16, 12]); x.beginPath(); x.moveTo(PAD, y); x.lineTo(W - PAD, y); x.stroke(); x.setLineDash([]);
  // QR
  const M = qrMatrix(v.code), n = M.length, size = 460, cell = Math.floor(size / (n + 4)), qs = cell * (n + 4), qx = (W - qs) / 2, qy = y + 60;
  x.fillStyle = '#fff'; x.fillRect(qx, qy, qs, qs); x.fillStyle = '#1D1A14';
  M.forEach((row, r) => row.forEach((on, k) => { if (on) x.fillRect(qx + (k + 2) * cell, qy + (r + 2) * cell, cell, cell); }));
  y = qy + qs + 100;
  x.textAlign = 'center'; x.font = font(900, 92); x.fillText(code, W / 2, y);
  y += 60; x.font = font(900, 30); x.fillStyle = status === 'issued' ? '#1F9D55' : '#D93A3A'; x.fillText(statusText.toUpperCase(), W / 2, y);
  x.fillStyle = '#1D1A14'; x.textAlign = 'left';
  // amounts
  y += 50;
  const row = (label, val, bold) => { x.font = font(bold ? 900 : 700, bold ? 40 : 34); x.fillText(label, PAD + 60, y); x.textAlign = 'right'; x.fillText(val, W - PAD - 60, y); x.textAlign = 'left'; y += bold ? 62 : 54; };
  if (boost) row('Amount', 'FREE', true);
  else {
    row('Paid to unlock', money(q.dueNow));
    row('Pay at the salon', money(q.dueAtStore), true);
    if (q.showGst) { x.globalAlpha = .6; row(`Includes GST (${q.gstPct}%)`, money(q.gst)); x.globalAlpha = 1; }
  }
  x.font = font(700, 30); x.globalAlpha = .7; for (const l of areaLines) { x.fillText(l, PAD + 60, y); y += 44; } x.globalAlpha = 1;
  x.textAlign = 'center'; x.font = font(700, 28); x.globalAlpha = .6;
  x.fillText('Show this at the ' + (boost ? 'entrance' : 'salon') + ' · one visit · ' + location.host, W / 2, H - 50); x.globalAlpha = 1;

  c.toBlob(async blob => {
    const name = `rapido-local-voucher-${v.code}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    // Phones: the share sheet lets people "Save image". Desktop: a normal download.
    try {
      if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'Rapido Local voucher' }); return; }
    } catch (e) { if (e?.name === 'AbortError') return; }
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    // In some in-app browsers downloads are blocked – show the image so it can be long-pressed and saved.
    sheet(`<div class="lbl">Your voucher</div><img src="${url}" alt="Voucher ${esc(code)}" style="width:100%;border-radius:16px;margin-top:10px;border:2px solid var(--ink)">
      <p class="sub" style="margin-top:10px">If it didn't save, <b>press and hold the image</b> and choose “Save image”, or take a screenshot.</p><button class="btn" data-close>Done</button>`,
    (el, close) => $('[data-close]', el).onclick = close);
  }, 'image/png');
}

render();
