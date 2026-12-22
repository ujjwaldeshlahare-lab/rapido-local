// /registrations – merchant sign-up for Local Pass (salons & spas).
import { $, $$, esc, api, toast, store, resizeImage } from './common.js';
import { classify, classifyItem, parseList, groupsFor } from './classify.js';
import { loadLocalities, areaOptions, pinOf, areaByPin, matchArea } from './areas.js';

const root = $('#app');
const STEPS = [
  { key: 'business', title: 'Business', h: 'Tell us about<br>your business' },
  { key: 'owner', title: 'Owner', h: 'Who runs<br>the place?' },
  { key: 'hours', title: 'Hours', h: 'When are<br>you open?' },
  { key: 'services', title: 'Prices', h: 'Your prices<br>&amp; offer' },
  { key: 'photos', title: 'Photos', h: 'Show off<br>your space' },
  { key: 'payout', title: 'GST & review', h: 'GST &amp;<br>final check' },
];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAMES = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

let META, token = store.get('rl_merchant_token'), reg = null, data = null, step = 0, lastCheck = null, dirty = false;

const top = (right = '') =>
  `<header class="top"><a class="logo" href="/"><img class="brandimg" src="/assets/brand/rapido-logo.png" alt="Rapido" onerror="this.parentNode.classList.add('nologo');this.remove()"><span class="wm">rapido</span></a>${right}</header>`;
const get = (path) => path.split('.').reduce((o, k) => o?.[k], data);
const set = (path, v) => { const ks = path.split('.'); let o = data; ks.slice(0, -1).forEach(k => { o = o[k]; }); o[ks.at(-1)] = v; dirty = true; };

async function boot() {
  [META] = await Promise.all([api('/api/meta'), loadLocalities()]);
  if (!token) return landing();
  try { await loadReg(); }
  catch (e) { if (e.status === 401) { forget(); return landing(); } throw e; }
}
function forget() { token = null; store.set('rl_merchant_token', null); reg = null; data = null; dirty = false; }

/** Resume an unsubmitted draft on this browser. */
async function loadReg() {
  const r = await api('/api/reg', { token });
  reg = r.registration; data = reg.data; lastCheck = r.check;
  step = Math.min(store.get('rl_reg_step:' + reg.id, 0), STEPS.length - 1);
  wizard();
}

/* ───────── R0 landing ───────── */
function landing() {
  const types = META.businessTypes.map(t => `<span>${esc(t.label)}</span>`).join('');
  root.innerHTML = `${top('<span class="loc">For businesses</span>')}
  <div class="hero2"><div class="ring"></div>
    <h1>India's biggest ride app can now send customers to your store.</h1><p>Your offer reaches people nearby at the moment they're deciding where to go – right inside the Rapido app.</p></div>
  <div class="stats"><div><b>90M+</b><span>people use Rapido every month*</span></div><div><b>#1</b><span>ride app in India by users*</span></div><div><b>₹0</b><span>to join</span></div></div>
  <div class="pad">
    <h2 class="lh">Why Rapido brings the highest-intent customers</h2>
    <div class="intent">
      <div><b>They're already on the move</b>People open Rapido to go somewhere. You reach them while they're choosing where – not while they're scrolling a feed.</div>
      <div><b>Getting to you is easy</b>Your customers are already Rapido riders, so a trip to your store is just a ride away.</div>
      <div><b>They pay before they arrive</b>Customers pay to unlock your offer first, so the people who walk in are ready to buy.</div>
      <div><b>Only people near you</b>Your offer is shown to customers close to your store – no paying for far-away reach.</div>
    </div>
    <h2 class="lh">How you can use it</h2>
    <div class="why">
      <div><b>Fill quiet hours</b>Turn slow weekday afternoons into paid visits.</div>
      <div><b>Launch a new outlet</b>Get your first customers through the door fast.</div>
      <div><b>Win new regulars</b>A first-visit offer brings people who come back at full price.</div>
      <div><b>Use spare capacity</b>Empty chairs, tables and slots become customers.</div>
    </div>
    <h2 class="lh">Simple for you</h2>
    <div class="why">
      <div><b>No upfront cost</b>No listing or ad fee. You only give the discount you choose.</div>
      <div><b>Paid at your counter</b>Customers pay you directly. No payouts, no bank details needed.</div>
      <div><b>No app for your staff</b>Customers show their pass on their phone. Check it, give the discount, done.</div>
      <div><b>Live in ~48 hours</b>Register in 10 minutes; our team reviews and calls you.</div>
    </div>
    <h2 class="lh">How it works</h2>
    <div class="steps3">
      <div><i>1</i><b>Register</b><span>Your details, prices or a photo of your rate card, and a few store photos.</span></div>
      <div><i>2</i><b>We review &amp; call</b><span>We check everything and set up your listing with you.</span></div>
      <div><i>3</i><b>Customers visit</b><span>They unlock your offer on Rapido, show their pass and pay you the rest.</span></div>
    </div>
    <h2 class="lh">What a customer pays · example</h2>
    <div class="math"><div class="r"><span>Your regular price</span><span>₹1,500</span></div><div class="r"><span>Rapido customer price (your offer)</span><span>₹1,000</span></div><div class="r"><span>Customer unlocks the deal on Rapido</span><span>₹99</span></div><div class="r k"><span>Customer pays you at your store</span><span>₹901</span></div></div>
    <p class="sub" style="font-size:12.5px;margin-top:8px">The unlock fee is ₹99 for bills up to ₹1,000, 10% up to ₹1,999 and ₹199 above. It's Rapido's share and is taken off the customer's bill.</p>
    <h2 class="lh">Who can join</h2>
    <div class="typechips">${types}</div>
    <h2 class="lh">What you'll need</h2>
    <div class="boxtext" style="margin-top:8px;font-weight:700;line-height:1.9">A storefront photo and 2+ photos inside<br>Your prices (type them or upload your rate card) and your discount<br>Opening hours<br>GSTIN, if you have one</div>
    <details class="faq"><summary>How do I get paid?</summary><p>Directly by the customer, at your store. Rapido only collects the small unlock fee online, which is taken off the customer's bill – so we never hold your money and don't need your bank details.</p></details>
    <details class="faq"><summary>Is there any fee?</summary><p>No upfront, listing or ad fee. The customer's unlock fee (₹99–₹199) is Rapido's share and is taken off their bill at your store.</p></details>
    <details class="faq"><summary>How does a customer redeem the offer?</summary><p>The customer shows their Rapido Local pass – on their phone or as a saved image. It lists the services, your discounted price and the unlock fee they already paid. Give them your discount and take the unlock fee off their bill. No app, login or PIN needed.</p></details>
    <details class="faq"><summary>Can I change prices or photos later?</summary><p>Yes – call or message the Rapido Local team and we'll update your listing.</p></details>
    <details class="faq"><summary>Do I have to give a discount on everything?</summary><p>You choose one discount when you register. Our team can set different discounts for specific items with you.</p></details>
    <p class="srcnote">*Sensor Tower estimates, 28 Sep – 27 Oct 2026: Rapido had 94M monthly active users in India – more than twice Uber (40M) and four times Ola (22M).</p>
  </div>
  <div class="footbar"><button class="btn y" id="start">Register my business →</button></div>`;
  $('#start').onclick = () => login('Let’s start with your mobile number');
}

/* ───────── OTP login ───────── */
function login(title) {
  root.innerHTML = `${top()}<div class="pad" style="margin-top:18px">
    <h1>${esc(title)}</h1><p class="sub" style="margin-top:8px">We'll call you on this number about your listing. It takes about 10 minutes and you can stop and continue later on this phone.</p>
    <div class="field"><label for="ph">Owner mobile number</label><div class="prefix"><span>+91</span><input class="input" id="ph" inputmode="numeric" maxlength="10" autocomplete="tel-national"></div></div>
    <p class="errmsg" id="err" hidden></p>
  </div><div class="footbar"><button class="btn" style="flex:.45" id="back">Back</button><button class="btn y" id="go">Continue →</button></div>`;
  $('#back').onclick = landing;
  $('#ph').focus();
  $('#go').onclick = async () => {
    const err = $('#err'); err.hidden = true;
    try {
      const r = await api('/api/reg/start', { method: 'POST', body: { phone: $('#ph').value.replace(/\D/g, '') } });
      token = r.token; store.set('rl_merchant_token', token);
      reg = r.registration; data = reg.data; step = 0; wizard();
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
}

/* ───────── wizard ───────── */
async function save(quiet = false) {
  data.services = data.services.filter(x => x.name.trim() || x.variants.some(v => v.regularPrice)); // ignore empty rows
  const r = await api('/api/reg', { method: 'PUT', token, body: { data } });
  reg = r.registration; data = reg.data; lastCheck = r.check; dirty = false;
  store.set('rl_reg_step:' + reg.id, step);
  if (!quiet) toast('Saved ✓');
  return r;
}

function wizard() {
  const s = STEPS[step];
  root.innerHTML = `${top()}
  <div class="prog"><div class="row"><span>Step ${step + 1} of ${STEPS.length} · ${esc(s.title)}</span><span>${reg ? esc(reg.ref) : 'Not saved yet'}</span></div>
    <div class="segs">${STEPS.map((x, i) => `<i class="${i < step ? 'done' : i === step ? 'cur' : ''}"></i>`).join('')}</div></div>
  <div class="pad" style="margin-top:18px">
    <h1>${s.h}</h1>
    <div id="form">${FORMS[s.key]()}</div>
    <p class="errmsg" id="err" hidden></p>
  </div>
  <div class="footbar"><button class="btn" style="flex:.45" id="back">Back</button><button class="btn ${step === STEPS.length - 1 ? 'd' : 'y'}" id="next">${step === STEPS.length - 1 ? 'Submit for review' : 'Continue →'}</button></div>`;
  bind($('#form'));
  BINDS[s.key]?.();
  $('#back').onclick = async () => {
    if (step === 0) { try { if (dirty) await save(true); } catch { /* keep going */ } return landing(); }
    try { if (dirty) await save(true); } catch { /* keep going */ }
    step--; wizard(); window.scrollTo(0, 0);
  };
  $('#next').onclick = async () => {
    const err = $('#err'); err.hidden = true;
    const btn = $('#next'); btn.disabled = true;
    try {
      const r = await save(true);
      if (step < STEPS.length - 1) {
        const miss = r.check.missing.filter(m => m.section === s.key);
        if (miss.length) toast('Saved. Still needed here: ' + miss.map(m => m.message).join(', '));
        step++; store.set('rl_reg_step:' + reg.id, step); wizard(); window.scrollTo(0, 0);
      } else {
        const sub = await api('/api/reg/submit', { method: 'POST', token });
        if (!sub.ok) { err.innerHTML = 'Please complete:<br>' + sub.missing.map(m => `• ${esc(m.message)} <button class="linkbtn" data-goto="${m.section}">Fix</button>`).join('<br>'); err.hidden = false; bindGoto(err); }
        else { store.set('rl_reg_step:' + reg.id, null); forget(); thanks(sub.ref); window.scrollTo(0, 0); }
      }
    } catch (e) { err.textContent = e.message; err.hidden = false; }
    finally { btn.disabled = false; }
  };
}
function bindGoto(el) { $$('[data-goto]', el).forEach(b => b.onclick = () => { step = STEPS.findIndex(s => s.key === b.dataset.goto); wizard(); window.scrollTo(0, 0); }); }

/** Generic binding for inputs with data-f="path", option buttons data-o="path|value", switches data-sw="path". */
function bind(scope = document) {
  $$('[data-f]', scope).forEach(el => el.addEventListener('input', () => set(el.dataset.f, el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value)));
  $$('[data-o]', scope).forEach(el => el.addEventListener('click', () => {
    const [path, val] = el.dataset.o.split('|'); set(path, val);
    $$(`[data-o^="${path}|"]`).forEach(x => x.classList.toggle('on', x === el));
  }));
  $$('[data-sw]', scope).forEach(el => el.addEventListener('click', () => {
    const path = el.dataset.sw, v = !get(path); set(path, v);
    el.querySelector('.switch')?.classList.toggle('on', v); el.classList.contains('switch') && el.classList.toggle('on', v);
    if (el.dataset.rerender) { FORMS_RERENDER(); }
  }));
}
function FORMS_RERENDER() { $('#form').innerHTML = FORMS[STEPS[step].key](); bind($('#form')); BINDS[STEPS[step].key]?.(); }

const opt = (path, value, label, sub = '') => `<button type="button" class="optc ${get(path) === value ? 'on' : ''}" data-o="${path}|${value}">${label}${sub ? `<small>${sub}</small>` : ''}</button>`;
const field = (label, inner, hint = '') => `<div class="field"><label>${label}</label>${inner}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
const input = (path, attrs = '') => `<input class="input" data-f="${path}" value="${esc(get(path) ?? '')}" ${attrs}>`;
const swRow = (path, title, sub, rerender = false) => `<div class="switchrow" data-sw="${path}" ${rerender ? 'data-rerender="1"' : ''}><div style="flex:1"><b>${title}</b>${sub ? `<span class="sub" style="font-size:12.5px">${sub}</span>` : ''}</div><span class="switch ${get(path) ? 'on' : ''}"></span></div>`;

/* More outlets of the same brand. Name, prices, hours and photos are shared; each outlet has its own address. */
const newOutlet = () => ({ id: 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), area: '', pincode: '', address: '', mapsUrl: '', lat: null, lng: null, storePhone: '' });
function outletsHtml() {
  const list = data.outlets || (data.outlets = []);
  return `<h2 class="lh" style="margin-top:28px">More outlets</h2>
    <p class="sub" style="margin-top:4px">Have more than one outlet? Add them here – they get the same name, prices, offer, hours and photos. Each outlet shows up near its own customers.</p>
    ${list.map((o, i) => `<div class="svcard outlet">
      <div class="h"><b>Outlet ${i + 2}${o.area ? ' · ' + esc(o.area) : ''}</b><button type="button" class="linkbtn red" data-rmout="${i}">Remove</button></div>
      ${areaPin(`outlets.${i}`)}
      ${field('Full address *', `<textarea class="input" data-f="outlets.${i}.address" maxlength="240" rows="2">${esc(o.address)}</textarea>`)}
      ${field('Google Maps link *', `<input class="input" data-f="outlets.${i}.mapsUrl" value="${esc(o.mapsUrl)}" inputmode="url" placeholder="Paste this outlet's Google Maps link">`)}
      ${field('Store phone', `<div class="prefix"><span>+91</span><input class="input" data-f="outlets.${i}.storePhone" value="${esc(o.storePhone)}" inputmode="numeric" maxlength="10" placeholder="Same as main"></div>`)}
    </div>`).join('')}
    <button type="button" class="addrow" id="addOutlet">+ Add ${list.length ? 'another' : 'an'} outlet</button>
    <details class="pastebox"><summary>Many outlets? Paste a list</summary>
      <p class="hint">One outlet per line: <b>Area or PIN code | Full address | Google Maps link | Phone</b> (phone optional). Copy straight from Excel or Google Sheets.</p>
      <textarea class="input" id="outletPaste" rows="5" placeholder="Koramangala | 80 Feet Road, 4th Block | https://maps.app.goo.gl/... | 9845000000"></textarea>
      <button type="button" class="btn y" id="outletPasteBtn" style="margin-top:10px">Add these outlets</button>
    </details>`;
}
/** "Area | Address | Maps link | Phone" lines (tabs from a spreadsheet also work). */
function parseOutlets(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const c = l.split(/\s*[|\t]\s*/);
    const pinCell = c.find(x => /^5\d{5}$/.test(x));
    const area = matchArea(c[0]) || (pinCell ? matchArea(pinCell) : null) || '';
    const rest = c.filter((x, i) => !(i === 0 && area && matchArea(x)) && x !== pinCell);
    const url = rest.find(x => /^https?:\/\//.test(x)) || '';
    const phone = rest.find(x => /^(\+?91)?\d{10}$/.test(x.replace(/\s/g, ''))) || '';
    const address = rest.filter(x => x !== url && x !== phone).join(', ');
    return { ...newOutlet(), area, pincode: pinCell || pinOf(area), address, mapsUrl: url, storePhone: phone.replace(/\D/g, '').slice(-10) };
  });
}

/** Area dropdown (with PIN codes) and a PIN box that picks the area. base = 'business' or 'outlets.N'. */
const areaPin = base => `<div class="grid2 apin">${field('Area *', `<select class="input" data-f="${base}.area" data-area="${base}">${areaOptions(get(base + '.area'))}</select>`)}
  ${field('PIN code', `<input class="input" data-f="${base}.pincode" data-pin="${base}" value="${esc(get(base + '.pincode') || '')}" inputmode="numeric" maxlength="6" placeholder="560034">`)}</div>`;
function bindAreaPin(scope = document) {
  $$('[data-area]', scope).forEach(el => el.addEventListener('change', () => {
    const p = pinOf(el.value); const box = $(`[data-pin="${el.dataset.area}"]`, scope);
    if (p && box) { box.value = p; set(el.dataset.area + '.pincode', p); }
  }));
  $$('[data-pin]', scope).forEach(el => el.addEventListener('input', () => {
    if (!/^\d{6}$/.test(el.value)) return;
    const sel = $(`[data-area="${el.dataset.pin}"]`, scope), hits = areaByPin(el.value);
    if (sel && hits.length && !hits.includes(sel.value)) { sel.value = hits[0]; set(el.dataset.pin + '.area', hits[0]); }
  }));
}

const FORMS = {
  business: () => `
    ${field('Business name *', input('business.name', 'maxlength="80" autocomplete="organization"'), 'As shown on your signboard.')}
    ${field('Type of business *', `<div class="opts">${META.businessTypes.map(t => opt('business.type', t.key, esc(t.label))).join('')}</div>`)}
    ${META.genderedTypes.includes(get('business.type')) ? field('Who do you serve? *', `<div class="opts">${opt('business.gender', 'unisex', 'Unisex')}${opt('business.gender', 'men', 'Men')}${opt('business.gender', 'women', 'Women')}</div>`) : ''}
    ${areaPin('business')}
    ${field('Full address *', `<textarea class="input" data-f="business.address" maxlength="240" rows="3">${esc(get('business.address'))}</textarea>`)}
    ${field('Google Maps link *', input('business.mapsUrl', 'inputmode="url" placeholder="Paste your Google Maps place link"'), `<span id="mapsState">${Number.isFinite(get('business.lat')) ? '✓ Location found' : 'We use this for distance and Rapido rides to your door.'}</span>`)}
    ${field('Public store phone *', `<div class="prefix"><span>+91</span><input class="input" data-f="business.storePhone" value="${esc(get('business.storePhone'))}" inputmode="numeric" maxlength="10"></div>`)}
    ${field('One-line description', input('business.description', 'maxlength="160" placeholder="e.g. Cosy café with all-day breakfast"'), 'Shown under your name.')}
    ${outletsHtml()}`,
  owner: () => `<p class="sub" style="margin-top:8px">We'll use this to contact you about your listing. Not shown to customers.</p>
    ${field('Owner name *', input('owner.name', 'maxlength="80" autocomplete="name"'))}
    ${field('Owner mobile', `<div class="input" style="display:flex;justify-content:space-between">${esc(String(data.owner.phone).replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))}</div>`, 'We will call you on this number to confirm your listing.')}
    ${field('Email *', input('owner.email', 'type="email" autocomplete="email" maxlength="120"'))}
    ${swRow('owner.whatsapp', 'Updates on WhatsApp', 'Approval and booking alerts')}`,
  hours: () => {
    const h = data.hours;
    const row = d => `<div class="day ${h.days[d].closed ? 'off' : ''}"><span class="d">${DAY_NAMES[d]}</span><span class="t">${h.days[d].closed ? 'Closed' : `<input type="time" data-time="${d}|open" value="${h.days[d].open}"> – <input type="time" data-time="${d}|close" value="${h.days[d].close}">`}</span><button type="button" class="switch ${h.days[d].closed ? '' : 'on'}" data-closed="${d}" aria-label="Open on ${DAY_NAMES[d]}"></button></div>`;
    return `${swRow('hours.same', 'Same hours every open day', 'Turn off to set each day', true)}
      <div class="boxtext" style="padding:4px 14px">${h.same
        ? `<div class="day"><span class="d">All</span><span class="t"><input type="time" data-time="all|open" value="${h.days.mon.open}"> – <input type="time" data-time="all|close" value="${h.days.mon.close}"></span></div>${DAYS.map(d => `<div class="day ${h.days[d].closed ? 'off' : ''}"><span class="d">${DAY_NAMES[d]}</span><span class="t">${h.days[d].closed ? 'Closed' : 'Open'}</span><button type="button" class="switch ${h.days[d].closed ? '' : 'on'}" data-closed="${d}"></button></div>`).join('')}`
        : DAYS.map(row).join('')}</div>
      ${field('Do customers need an appointment? *', `<div class="opts col">${opt('hours.appointment', 'walkin', '🚶 Walk-ins welcome')}${opt('hours.appointment', 'preferred', '📅 Appointment preferred', 'Shown as “Book before visiting”')}${opt('hours.appointment', 'required', '🔒 Appointment only')}</div>`)}`;
  },
  services: () => {
    const upload = `<div class="ups">${data.photos.menu.map((u, i) => `<div class="up"><img src="${esc(u)}" alt=""><button type="button" class="del" data-del="menu|${i}" aria-label="Remove">✕</button></div>`).join('')}${data.photos.menu.length < 6 ? `<label class="up add"><b>+</b>Add photo<input type="file" accept="image/*" multiple hidden data-file="menu"></label>` : ''}</div>`;
    return `<p class="sub" style="margin-top:8px">How would you like to add your prices?</p>
      <div class="opts">${['type', 'card'].map(k => `<button type="button" class="optc ${(k === 'card') === !!data.menuOnly ? 'on' : ''}" data-mode="${k}">${k === 'type' ? 'Type them in' : 'Upload rate card'}<small>${k === 'type' ? 'Item name and price' : 'Photo of your menu – we add the items'}</small></button>`).join('')}</div>
      ${field('Discount for Rapido customers *', `<div class="prefix"><span>%</span><input class="input" id="disc" inputmode="numeric" maxlength="2" placeholder="e.g. 20" value="${esc(data.discountPct ?? '')}"></div>`, data.menuOnly ? 'One discount on everything – our team can set different discounts for specific items with you.' : 'Used for every item, unless you set a different % on an item below.')}
      <div class="discx" id="discx">${discExplain()}</div>
      ${data.menuOnly
        ? `${field('Rate card / menu photos *', upload, 'Clear photos of every page. Our team adds the items and calls you to confirm.')}`
        : `<div class="addbox">
             <b>Add your items</b>
             <span>Type or paste your whole list – one item per line: <b>name, price, discount</b>. The discount is optional. We sort everything into categories for you.</span>
             <textarea class="input" id="bt" rows="6" placeholder="${esc(sampleList())}"></textarea>
             <button type="button" class="btn y" id="bok">Add &amp; sort items</button>
           </div>
           ${data.services.length ? svcList() : ''}`}`;
  },
  photos: () => {
    const grp = (key, label, req, max, sub) => `${field(`${label} ${req ? '*' : ''} <span class="sub" style="font-size:12px">· ${sub}</span>`, `<div class="ups">${data.photos[key].map((u, i) => `<div class="up"><img src="${esc(u)}" alt="">${key === 'storefront' ? '<span class="cover">COVER</span>' : ''}<button type="button" class="del" data-del="${key}|${i}" aria-label="Remove">✕</button></div>`).join('')}${data.photos[key].length < max ? `<label class="up add" data-up="${key}"><b>＋</b>Add<input type="file" accept="image/*" ${max > 1 ? 'multiple' : ''} hidden data-file="${key}"></label>` : ''}</div>`)}`;
    return `<p class="sub" style="margin-top:8px">Bright, clear photos get more customers. Landscape works best.</p>
      ${grp('storefront', 'Storefront', true, 1, '1 photo, becomes your cover')}
      ${grp('interior', 'Inside your store', true, 8, 'at least 2, up to 8')}
      ${data.menuOnly ? '' : grp('menu', 'Menu / rate card', false, 6, 'optional')}
      ${grp('logo', 'Logo', false, 1, 'optional')}
      <div class="mintbox">✓ Tips: hold your phone sideways (landscape), switch on the lights, shoot from the door, avoid people's faces.</div>`;
  },
  payout: () => {
    const p = data.payout;
    const miss = lastCheck?.missing || [];
    return `${swRow('payout.gstRegistered', 'GST registered', 'Turn off if your business is not registered for GST', true)}
      ${p.gstRegistered ? field('GSTIN', input('payout.gstin', 'maxlength="15" style="text-transform:uppercase" placeholder="29ABCDE1234F1Z5"')) : ''}
      ${p.gstRegistered ? swRow('payout.pricesInclGst', 'My prices include GST', 'Turn on if the prices you entered already include GST. Leave off if GST is added on the bill.') : ''}
      <div class="mintbox" style="margin-top:18px">🪙 Customers pay a small unlock fee to Rapido online and pay the rest directly to you at the store. No bank details needed.</div>
      <div class="lbl" style="margin-top:22px">Your details</div>
      <div class="boxtext" style="padding:2px 14px">
        ${[['business', `<b>${esc(data.business.name || 'Business name missing')}${data.outlets?.length ? ' · ' + (data.outlets.length + 1) + ' outlets' : ''}</b><span class="s">${esc([META.businessTypes.find(t => t.key === data.business.type)?.label.replace(/^\S+\s/, ''), META.genderedTypes.includes(data.business.type) ? data.business.gender : '', data.business.area].filter(Boolean).join(' · '))}</span>`],
          ['owner', `<b>${esc(data.owner.name || 'Owner name missing')}</b><span class="s">${esc(String(data.owner.phone).replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))}</span>`],
          ['hours', `<b>${DAYS.filter(d => !data.hours.days[d].closed).length} open days</b><span class="s">${esc({ walkin: 'Walk-ins welcome', preferred: 'Appointment preferred', required: 'Appointment only' }[data.hours.appointment])}</span>`],
          ['services', `<b>${data.menuOnly ? 'Rate card upload' : data.services.length + ' items'}${data.discountPct ? ' · ' + data.discountPct + '% off' : ''}</b><span class="s">${esc(data.services.slice(0, 3).map(s => s.name).join(', '))}${data.services.length > 3 ? ' +' + (data.services.length - 3) : ''}</span>`],
          ['photos', `<b>${data.photos.storefront.length + data.photos.interior.length + data.photos.menu.length} photos</b><span class="s">${data.photos.storefront.length} storefront · ${data.photos.interior.length} inside · ${data.photos.menu.length} menu</span>`],
        ].map(([k, html]) => `<div class="sumrow"><div>${html}</div><button class="linkbtn ${miss.some(m => m.section === k) ? 'red' : ''}" data-goto="${k}">${miss.some(m => m.section === k) ? 'Fix' : 'Edit'}</button></div>`).join('')}
      </div>
      <label class="check"><input type="checkbox" id="agree" ${data.agreed ? 'checked' : ''}> <span>I agree to the <a href="#" id="terms">Rapido Local merchant terms</a> and confirm these prices and my discount are valid for at least 90 days.</span></label>`;
  },
};
/* ───────── services: bulk add, smart sort, bulk edit ───────── */
const bizCat = () => META.businessTypes.find(t => t.key === data.business.type)?.category || 'salons';
const sampleList = () => ({
  spas: 'Swedish massage 60 min, 2499, 20%\nDeep tissue massage, 2999\nBody scrub 1499 15%\nFoot reflexology, 999',
  fitness: 'Monthly membership, 2499\n3 month membership 5999 20%\nYoga class, 400\nPersonal training 12 sessions 9000 10',
  gaming: 'PS5 – 1 hour, 300\nBowling 1 game 450 20%\nVR experience, 500',
}[bizCat()] || "Hair spa, 1999, 20%\nMen's haircut, 300\nKids haircut 499\nGel polish 799 30");
const picked = new Set();
const ensureCats = () => data.services.forEach(x => { if (!x.group) Object.assign(x, classify(x.name, bizCat())); });
const pctOf = x => (x.offer?.type === 'discount' && x.offer.custom ? x.offer.value : null);
function svcList() {
  ensureCats();
  const order = groupsFor(bizCat());
  const groups = [...new Set(data.services.map(x => x.group))].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const opts = sel => [...new Set([...order, sel])].map(g => `<option ${g === sel ? 'selected' : ''}>${esc(g)}</option>`).join('');
  const row = i => { const x = data.services[i]; return `<div class="srow ${picked.has(x.id) ? 'on' : ''}" data-i="${i}">
      <input type="checkbox" class="pick" data-pick ${picked.has(x.id) ? 'checked' : ''} aria-label="Select ${esc(x.name)}">
      <input class="input nm" data-q="name" value="${esc(x.name)}" maxlength="80" aria-label="Item name">
      <select class="input cat" data-q="cat" aria-label="Category">${opts(x.group)}</select>
      <div class="prefix"><span>₹</span><input class="input" data-q="price" inputmode="numeric" value="${esc(x.variants[0]?.regularPrice ?? '')}" placeholder="0" aria-label="Price"></div>
      <div class="prefix"><span>%</span><input class="input" data-q="disc" inputmode="numeric" maxlength="2" value="${esc(pctOf(x) ?? '')}" placeholder="${esc(data.discountPct ?? '')}" aria-label="Discount"></div>
      <small class="qcp" data-cp="${i}">${custLine(x)}</small></div>`; };
  return `<div class="bulkbar"><label><input type="checkbox" id="selAll" ${picked.size && picked.size === data.services.length ? 'checked' : ''}> Select all</label><span class="n">${data.services.length} items · ${groups.length} categories</span></div>
    <div class="bulkacts" id="bulkacts" ${picked.size ? '' : 'hidden'}>
      <b>${picked.size} selected</b>
      <div class="ba"><div class="prefix"><span>%</span><input class="input" id="bdisc" inputmode="numeric" maxlength="2" placeholder="e.g. 25"></div><button type="button" class="btn sm" id="bSet">Set discount</button></div>
      <div class="ba"><select class="input" id="bMove"><option value="">Move to category…</option>${order.map(g => `<option>${esc(g)}</option>`).join('')}</select><button type="button" class="btn sm red" id="bDel">Delete</button></div>
    </div>
    <div class="shead"><span>Item · category</span><span>Price</span><span>Disc.</span></div>
    ${groups.map(g => {
      const idx = data.services.map((x, i) => x.group === g ? i : -1).filter(i => i >= 0);
      const secs = [...new Set(idx.map(i => data.services[i].section || ''))];
      return `<div class="ghead">${esc(META.groups.find(x => x.name === g)?.emoji || '•')} ${esc(g)} <small>${idx.length}</small></div>` +
        secs.map(sec => (secs.length > 1 || (sec && sec !== g) ? `<div class="shd">${esc(sec || 'Other')}</div>` : '') + idx.filter(i => (data.services[i].section || '') === sec).map(row).join('')).join('');
    }).join('')}`;
}
/** Unlock fee (same rule as the server) and plain-language discount explanations. */
const feeFor = v => { const u = META.unlock; if (v <= u.minUpto) return Math.min(u.min, v); if (v >= u.maxFrom) return u.max; return Math.min(u.max, Math.max(u.min, Math.round(v * u.pct / 100))); };
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const custLine = x => { const p = x.variants[0]?.regularPrice, d = pctOf(x) ?? data.discountPct; return p && d ? `Rapido customers pay ${inr(p * (100 - d) / 100)} (${d}% off)` : ''; };
function refreshDisc() {
  const box = $('#discx'); if (box) box.innerHTML = discExplain();
  $$('[data-cp]').forEach(el => { const x = data.services[Number(el.dataset.cp)]; if (x) el.textContent = custLine(x); });
}
function discExplain() {
  const d = data.discountPct, first = data.services.find(x => x.variants[0]?.regularPrice);
  const price = first?.variants[0].regularPrice || 1000, name = first?.name || 'a ₹1,000 service';
  if (!d) return `<b>How the discount works</b><span>Pick the % off you'll give Rapido customers. Customers see your price with this discount, pay Rapido a small unlock fee online, and pay you the rest at your store.</span>`;
  const cp = Math.round(price * (100 - d) / 100), fee = feeFor(cp);
  return `<b>How your ${d}% discount works${first ? ' · ' + esc(name) : ''}</b>
    <div class="dx"><span>Your price</span><s>${inr(price)}</s></div>
    <div class="dx"><span>Rapido customer price (${d}% off)</span><b>${inr(cp)}</b></div>
    <div class="dx"><span>Customer pays Rapido online to unlock</span><span>${inr(fee)}</span></div>
    <div class="dx k"><span>Customer pays you at your store</span><b>${inr(cp - fee)}</b></div>
    <span>The unlock fee is Rapido's share: ₹${META.unlock.min} up to ₹${META.unlock.minUpto.toLocaleString('en-IN')}, ${META.unlock.pct}% up to ₹${(META.unlock.maxFrom - 1).toLocaleString('en-IN')}, ₹${META.unlock.max} above – worked out on the whole bill and taken off it. There's no other fee.</span>`;
}
const newRow = () => ({ id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), group: '', section: '', name: '', duration: null, note: '', onwards: false, handsOrToes: false, variants: [{ label: '', regularPrice: null }], offer: { type: 'discount', value: null, custom: false } });

const BINDS = {
  business: () => {
    bindAreaPin($('#form'));
    $$('[data-o^="business.type|"]').forEach(b => b.addEventListener('click', () => FORMS_RERENDER())); // show/hide "who do you serve"
    const m = $('[data-f="business.mapsUrl"]');
    m.addEventListener('change', async () => {
      $('#mapsState').textContent = 'Finding location…';
      try {
        const r = await api('/api/reg/maps', { method: 'POST', token, body: { url: m.value } });
        if (r.coords) { set('business.lat', r.coords.lat); set('business.lng', r.coords.lng); $('#mapsState').textContent = '✓ Location found'; }
        else $('#mapsState').textContent = 'Saved. Our team will confirm the exact location.';
      } catch { $('#mapsState').textContent = 'Saved. Our team will confirm the exact location.'; }
    });
    $('#addOutlet').onclick = () => { data.outlets.push(newOutlet()); dirty = true; FORMS_RERENDER(); $$('.outlet').at(-1)?.scrollIntoView({ block: 'center' }); };
    $$('[data-rmout]').forEach(b => b.onclick = () => { data.outlets.splice(Number(b.dataset.rmout), 1); dirty = true; FORMS_RERENDER(); });
    $('#outletPasteBtn').onclick = () => {
      const add = parseOutlets($('#outletPaste').value);
      if (!add.length) return toast('Paste one outlet per line');
      data.outlets.push(...add); dirty = true; FORMS_RERENDER();
      const noArea = add.filter(o => !o.area).length;
      toast(`${add.length} outlet${add.length > 1 ? 's' : ''} added${noArea ? ` · choose the area for ${noArea}` : ''}`);
    };
  },
  hours: () => {
    $$('[data-time]').forEach(el => el.addEventListener('change', () => {
      const [d, k] = el.dataset.time.split('|');
      (d === 'all' ? DAYS : [d]).forEach(x => { data.hours.days[x][k] = el.value; }); dirty = true;
    }));
    $$('[data-closed]').forEach(el => el.addEventListener('click', () => { const d = el.dataset.closed; data.hours.days[d].closed = !data.hours.days[d].closed; dirty = true; FORMS_RERENDER(); }));
  },
  services: () => {
    $$('[data-mode]').forEach(b => b.addEventListener('click', () => { data.menuOnly = b.dataset.mode === 'card'; dirty = true; FORMS_RERENDER(); }));
    $('#disc').addEventListener('input', e => {
      const v = Number(e.target.value.replace(/\D/g, '')) || null;
      data.discountPct = v; data.services.forEach(x => { if (x.offer.type === 'discount' && !x.offer.custom) x.offer.value = v; }); dirty = true;
      $$('[data-q="disc"]').forEach(el => { el.placeholder = v ?? ''; });
      refreshDisc();
    });
    if (data.menuOnly) return BINDS.photos();
    data.services = data.services.filter(x => x.name.trim() || x.variants.some(v => v.regularPrice)); // no empty rows
    $('#bok').addEventListener('click', () => {
      const { items, skipped } = parseList($('#bt').value);
      if (!items.length) { toast(skipped.length ? 'Couldn’t read those lines – write a name and a price on each line' : 'Type or paste your items first'); return; }
      for (const it of items) {
        const r = newRow(); r.name = it.name; r.variants[0].regularPrice = it.price; r.onwards = it.onwards;
        r.offer = { type: 'discount', value: it.discount ?? data.discountPct, custom: it.discount !== null };
        Object.assign(r, classifyItem(it, bizCat()));
        data.services.push(r);
      }
      dirty = true; FORMS_RERENDER(); save(true).catch(() => {});
      const cats = new Set(items.map(it => classifyItem(it, bizCat()).group)).size;
      toast(`Added ${items.length} item${items.length > 1 ? 's' : ''} in ${cats} categor${cats > 1 ? 'ies' : 'y'}${skipped.length ? ` · ${skipped.length} line${skipped.length > 1 ? 's' : ''} skipped` : ''}`);
    });
    $$('.srow').forEach(row => {
      const x = data.services[Number(row.dataset.i)];
      $('[data-q="name"]', row).addEventListener('input', e => { x.name = e.target.value; dirty = true; });
      $('[data-q="name"]', row).addEventListener('change', () => { if (!x.manualCat) { const c = classify(x.name, bizCat()); if (c.group !== x.group || c.section !== x.section) { Object.assign(x, c); FORMS_RERENDER(); } } });
      $('[data-q="cat"]', row).addEventListener('change', e => { x.group = e.target.value; x.section = classify(x.name, bizCat()).group === x.group ? classify(x.name, bizCat()).section : ''; x.manualCat = true; dirty = true; FORMS_RERENDER(); });
      $('[data-q="price"]', row).addEventListener('input', e => { x.variants[0].regularPrice = Number(e.target.value.replace(/\D/g, '')) || null; dirty = true; refreshDisc(); });
      $('[data-q="disc"]', row).addEventListener('input', e => {
        const v = Math.min(90, Number(e.target.value.replace(/\D/g, '')) || 0) || null;
        x.offer = { type: 'discount', value: v ?? data.discountPct, custom: v !== null }; dirty = true; refreshDisc();
      });
      $('[data-pick]', row).addEventListener('change', e => { e.target.checked ? picked.add(x.id) : picked.delete(x.id); FORMS_RERENDER(); });
    });
    $('#selAll')?.addEventListener('change', e => { picked.clear(); if (e.target.checked) data.services.forEach(x => picked.add(x.id)); FORMS_RERENDER(); });
    const chosen = () => data.services.filter(x => picked.has(x.id));
    $('#bSet')?.addEventListener('click', () => {
      const v = Number($('#bdisc').value.replace(/\D/g, ''));
      if (!v || v > 90) return toast('Enter a discount between 1 and 90%');
      chosen().forEach(x => { x.offer = { type: 'discount', value: v, custom: true }; });
      toast(`${v}% off set on ${picked.size} item${picked.size > 1 ? 's' : ''}`); picked.clear(); dirty = true; FORMS_RERENDER();
    });
    $('#bMove')?.addEventListener('change', e => {
      const g = e.target.value; if (!g) return;
      chosen().forEach(x => { x.group = g; x.section = classify(x.name, bizCat()).group === g ? classify(x.name, bizCat()).section : ''; x.manualCat = true; });
      toast(`Moved ${picked.size} to ${g}`); picked.clear(); dirty = true; FORMS_RERENDER();
    });
    $('#bDel')?.addEventListener('click', () => {
      if (!confirm(`Delete ${picked.size} item${picked.size > 1 ? 's' : ''}?`)) return;
      data.services = data.services.filter(x => !picked.has(x.id)); picked.clear(); dirty = true; FORMS_RERENDER();
    });
  },
  photos: () => {
    $$('[data-del]').forEach(b => b.addEventListener('click', () => { const [k, i] = b.dataset.del.split('|'); data.photos[k].splice(Number(i), 1); dirty = true; FORMS_RERENDER(); }));
    $$('[data-file]').forEach(inp => inp.addEventListener('change', async () => {
      const key = inp.dataset.file, max = { storefront: 1, interior: 8, menu: 6, logo: 1 }[key];
      const files = Array.from(inp.files).slice(0, max - data.photos[key].length);
      inp.closest('.up').classList.add('busy');
      for (const f of files) {
        try {
          const dataUrl = await resizeImage(f, key === 'menu' ? 2000 : 1600);
          const r = await api('/api/uploads', { method: 'POST', token, body: { dataUrl } });
          data.photos[key].push(r.url); dirty = true;
        } catch (e) { toast(e.message); }
      }
      FORMS_RERENDER(); save(true).catch(() => {});
    }));
  },
  payout: () => {
    $('#agree').addEventListener('change', e => { data.agreed = e.target.checked; dirty = true; });
    $('#terms').addEventListener('click', e => { e.preventDefault(); termsSheet(); });
    bindGoto($('#form'));
  },
};

/* ───────── after submitting ───────── */
// The draft is locked once submitted and this browser forgets it, so a refresh starts fresh.
function thanks(ref) {
  root.innerHTML = `${top()}<div class="pad" style="margin-top:18px">
    <div class="mintbox" style="display:flex;gap:12px;align-items:center;font-size:14px"><span style="width:42px;height:42px;border-radius:50%;background:var(--green);color:#fff;display:grid;place-items:center;font-size:22px;flex:none">✓</span><span><b style="font-size:17px;color:var(--ink)">Submitted for review</b><br>Ref ${esc(ref)}</span></div>
    <h1 style="margin-top:20px">Thank you!</h1>
    <p class="sub" style="margin-top:8px">Our team will check your details and call you within 48 hours. When a Rapido customer visits, give them your discount and take the unlock fee shown on their pass off the bill.</p>
  </div><div class="footbar"><button class="btn y" id="done">Done</button></div>`;
  $('#done').onclick = landing;
}

function termsSheet() {
  const u = META.unlock || { min: 99, max: 199, pct: 10, minUpto: 1000, maxFrom: 2000 };
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet" style="text-align:left;max-height:85vh;overflow:auto"><h3>Rapido Local merchant terms</h3>
    <ol class="terms">
      <li><b>Your offer.</b> You give Rapido Local customers the discount you entered on every listed item, for at least 90 days from going live.</li>
      <li><b>How customers pay.</b> Customers pay Rapido an unlock fee online (₹${u.min} for bills up to ₹${u.minUpto.toLocaleString('en-IN')}, ${u.pct}% up to ₹${(u.maxFrom - 1).toLocaleString('en-IN')}, ₹${u.max} above). It is taken off the customer's bill, and you collect the rest, including GST, directly at your store. Rapido does not hold or pay out your money.</li>
      <li><b>Passes.</b> Accept every valid Rapido Local pass during its validity (one visit per pass). Give the customer your discount and take the unlock fee they paid to Rapido off their bill – you bear the unlock fee.</li>
      <li><b>Correct details.</b> Prices, photos, address and hours you share are accurate and kept up to date. Prices include all charges except GST.</li>
      <li><b>Listing.</b> Rapido may review, edit for clarity, pause or remove a listing – for example after customer complaints or wrong information.</li>
      <li><b>Stopping.</b> You can stop with 15 days' notice. Passes already sold must still be honoured.</li>
      <li><b>Photos and data.</b> You allow Rapido to show your photos, logo and details on Rapido Local. Your contact details are used only to run your listing.</li>
    </ol>
    <button class="btn y" id="tok">Close</button></div>`;
  document.body.appendChild(o);
  $('#tok', o).onclick = () => o.remove();
  o.addEventListener('click', e => { if (e.target === o) o.remove(); });
}

window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); } });
boot().catch(e => { root.innerHTML = `${top()}<div class="pad empty">${esc(e.message)}</div>`; });
