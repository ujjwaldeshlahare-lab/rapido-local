// /registrations – merchant sign-up for Local Pass (salons & spas).
import { $, $$, esc, money, api, toast, store, resizeImage, fmtDateTime } from './common.js';

const root = $('#app');
const STEPS = [
  { key: 'business', title: 'Business', h: 'Tell us about<br>your business' },
  { key: 'owner', title: 'Owner', h: 'Who runs<br>the place?' },
  { key: 'hours', title: 'Hours', h: 'When are<br>you open?' },
  { key: 'services', title: 'Services', h: 'Your services<br>&amp; best rates' },
  { key: 'photos', title: 'Photos', h: 'Show off<br>your space' },
  { key: 'payout', title: 'Payout & review', h: 'Payouts &amp;<br>final check' },
];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_NAMES = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

let META, token = store.get('rl_merchant_token'), reg = null, data = null, step = 0, openSvc = null, lastCheck = null, dirty = false;

const top = (right = '<a class="loc" href="mailto:local-support@rapido.bike" style="text-decoration:none">💬 Help</a>') =>
  `<header class="top"><a class="logo" href="/">rapido<em>local</em></a>${right}</header>`;
const get = (path) => path.split('.').reduce((o, k) => o?.[k], data);
const set = (path, v) => { const ks = path.split('.'); let o = data; ks.slice(0, -1).forEach(k => { o = o[k]; }); o[ks.at(-1)] = v; dirty = true; };

async function boot() {
  META = await api('/api/meta');
  if (!token) return landing();
  try { await loadReg(); } catch (e) { if (e.status === 401) { token = null; store.set('rl_merchant_token', null); return landing(); } throw e; }
}

async function loadReg() {
  const r = await api('/api/reg', { token });
  reg = r.registration;
  if (!reg) { data = r.draft; step = 0; return wizard(); }
  data = reg.data;
  if (reg.status === 'draft') { step = Math.min(store.get('rl_reg_step:' + reg.id, 0), STEPS.length - 1); return wizard(); }
  if (reg.status === 'changes_requested') return statusView(r.merchant);
  return statusView(r.merchant);
}

/* ───────── R0 landing ───────── */
function landing() {
  root.innerHTML = `${top('<span class="loc" style="background:var(--ink);color:var(--yellow);border:0">FOR BUSINESSES</span>')}
  <div class="hero2"><div class="ring"></div><div class="lbl" style="color:var(--ink);opacity:.7;position:relative">Salons &amp; spas · Local Pass</div>
    <h1>New customers.<br>Zero upfront cost.</h1><p>List your salon or spa on Rapido Local and reach riders travelling near you.</p></div>
  <div class="pad">
    <div class="why">
      <div><span class="e">📍</span><b>Location intent</b>Riders travelling near your outlet.</div>
      <div><span class="e">💇</span><b>Right audience</b>People looking for your services.</div>
      <div><span class="e">₹0</span><b>No ad fee</b>You keep your rate on every visit.</div>
      <div><span class="e">⏱️</span><b>10 minutes</b>Register now, go live after review.</div>
    </div>
    <div class="lbl" style="margin-top:20px">How you get paid · example</div>
    <div class="math"><div class="r"><span>Your regular price</span><span>₹1,200</span></div><div class="r"><span>Your rate for Rapido customers</span><span>₹900</span></div><div class="r"><span>Customer books on Rapido (online)</span><span>₹100</span></div><div class="r k"><span>Customer pays you at your store</span><span>₹900</span></div></div>
    <p class="sub" style="font-size:12.5px;margin-top:8px">Customers pay a small booking amount to Rapido online and pay your rate directly to you at the store. No waiting for payouts.
    <div class="lbl" style="margin-top:18px">What you'll need</div>
    <div class="boxtext" style="margin-top:8px;font-weight:700;line-height:1.9">📸 Storefront, inside &amp; menu photos<br>💰 Your service prices and the rate you'll offer<br>🕒 Opening hours<br>🏦 UPI or bank details</div>
    <details class="faq"><summary>How do payouts work?</summary><p>You don't wait for payouts. The customer pays Rapido a small booking amount online and pays your rate directly to you at the store when they come in.</p></details>
    <details class="faq"><summary>Can I change prices later?</summary><p>Yes. Log in with your mobile number and send an update. Our team reviews it before it goes live.</p></details>
    <details class="faq"><summary>Is there any fee?</summary><p>No upfront or listing fee. You earn the rate you share with us for each service.</p></details>
    <details class="faq"><summary>How do I mark a voucher as used?</summary><p>You get a 4-digit store PIN when you go live. The customer shows their voucher; your staff taps “Staff: mark as used” on their phone and enters the PIN. No app or login needed.</p></details>
  </div>
  <div class="footbar" style="flex-direction:column"><button class="btn y" id="start">Register my salon →</button><button class="btn ghost" id="status">Already registered? Check status</button></div>`;
  $('#start').onclick = () => login('Let’s start with your mobile number');
  $('#status').onclick = () => login('Log in to check your status');
}

/* ───────── OTP login ───────── */
function login(title) {
  root.innerHTML = `${top()}<div class="pad" style="margin-top:18px">
    <h1>${esc(title)}</h1><p class="sub" style="margin-top:8px">We'll send a one-time code. You'll use this number to log in, check status and update offers.</p>
    <div class="field"><label for="ph">Owner mobile number</label><div class="prefix"><span>+91</span><input class="input" id="ph" inputmode="numeric" maxlength="10" autocomplete="tel-national"></div></div>
    <div class="field" id="codeRow" hidden><label for="code">Enter the 6-digit code</label><input class="input" id="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code" style="letter-spacing:6px;font-size:22px;text-align:center"><div class="hint" id="dev"></div></div>
    <p class="errmsg" id="err" hidden></p>
  </div><div class="footbar"><button class="btn" style="flex:.45" id="back">Back</button><button class="btn y" id="go">Send code</button></div>`;
  let sent = false;
  $('#back').onclick = landing;
  $('#go').onclick = async () => {
    const err = $('#err'); err.hidden = true;
    const phone = $('#ph').value.replace(/\D/g, '');
    try {
      if (!sent) {
        const r = await api('/api/otp/send', { method: 'POST', body: { phone, purpose: 'merchant' } });
        sent = true; $('#codeRow').hidden = false; $('#go').textContent = 'Verify & continue'; $('#code').focus();
        $('#dev').textContent = r.devCode ? `Test mode – your code is ${r.devCode}` : 'Code sent by SMS. Resend in 30 seconds if it doesn’t arrive.';
      } else {
        const t = await api('/api/otp/verify', { method: 'POST', body: { phone, purpose: 'merchant', code: $('#code').value } });
        token = t.token; store.set('rl_merchant_token', token);
        await loadReg();
      }
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  };
}

/* ───────── wizard ───────── */
async function save(quiet = false) {
  const r = await api('/api/reg', { method: 'PUT', token, body: { data } });
  reg = r.registration; data = reg.data; lastCheck = r.check; dirty = false;
  store.set('rl_reg_step:' + reg.id, step);
  if (!quiet) toast('Saved ✓');
  return r;
}

function wizard() {
  const s = STEPS[step];
  const flagged = reg?.status === 'changes_requested' ? reg.flagged : [];
  root.innerHTML = `${top()}
  <div class="prog"><div class="row"><span>Step ${step + 1} of ${STEPS.length} · ${esc(s.title)}</span><span>${reg ? esc(reg.ref) : 'Not saved yet'}</span></div>
    <div class="segs">${STEPS.map((x, i) => `<i class="${i < step ? 'done' : i === step ? 'cur' : ''}"></i>`).join('')}</div></div>
  <div class="pad" style="margin-top:18px">
    ${flagged.includes(s.key) ? `<div class="infobox" style="margin:0 0 14px">✏️ Our team asked you to update this section: “${esc(reg.reviewNote)}”</div>` : ''}
    <h1>${s.h}</h1>
    <div id="form">${FORMS[s.key]()}</div>
    <p class="errmsg" id="err" hidden></p>
  </div>
  <div class="footbar"><button class="btn" style="flex:.45" id="back">Back</button><button class="btn ${step === STEPS.length - 1 ? 'd' : 'y'}" id="next">${step === STEPS.length - 1 ? (reg?.status === 'changes_requested' ? 'Resubmit for review' : 'Submit for review') : 'Continue →'}</button></div>`;
  bind($('#form'));
  BINDS[s.key]?.();
  $('#back').onclick = async () => {
    if (step === 0) { if (reg?.status === 'changes_requested') return statusView(); return landing(); }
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
        else { reg = sub.registration; statusView(); window.scrollTo(0, 0); }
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

const FORMS = {
  business: () => `
    ${field('Business name *', input('business.name', 'maxlength="80" autocomplete="organization"'), 'As shown on your signboard.')}
    ${field('Category *', `<div class="opts">${META.businessTypes.map(t => opt('business.type', t.key, esc(t.label))).join('')}</div>`)}
    ${field('Who do you serve? *', `<div class="opts">${opt('business.gender', 'unisex', 'Unisex')}${opt('business.gender', 'men', 'Men')}${opt('business.gender', 'women', 'Women')}</div>`)}
    ${field('Area *', `<select class="input" data-f="business.area"><option value="">Choose area</option>${META.areas.map(a => `<option ${get('business.area') === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>`)}
    ${field('Full address *', `<textarea class="input" data-f="business.address" maxlength="240" rows="3">${esc(get('business.address'))}</textarea>`)}
    ${field('Google Maps link *', input('business.mapsUrl', 'inputmode="url" placeholder="Paste your Google Maps place link"'), `<span id="mapsState">${Number.isFinite(get('business.lat')) ? '✓ Location found' : 'We use this for distance and Rapido rides to your door.'}</span>`)}
    ${field('Public store phone *', `<div class="prefix"><span>+91</span><input class="input" data-f="business.storePhone" value="${esc(get('business.storePhone'))}" inputmode="numeric" maxlength="10"></div>`)}
    ${field('One-line description', input('business.description', 'maxlength="160" placeholder="e.g. Unisex salon for hair, skin and nails"'), 'Shown under your name.')}`,
  owner: () => `<p class="sub" style="margin-top:8px">We'll use this to contact you about approval and payouts. Not shown to customers.</p>
    ${field('Owner name *', input('owner.name', 'maxlength="80" autocomplete="name"'))}
    ${field('Owner mobile', `<div class="input" style="display:flex;justify-content:space-between">${esc(String(data.owner.phone).replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))}<span style="color:var(--green);font-size:13px">✓ Verified</span></div>`, 'You log in with this number.')}
    ${field('Email *', input('owner.email', 'type="email" autocomplete="email" maxlength="120"'))}
    ${swRow('owner.whatsapp', 'Updates on WhatsApp', 'Approval, bookings and payout alerts')}`,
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
    if (data.menuOnly) return `<div class="mintbox" style="margin-top:14px">📄 You chose to upload your menu. Add your menu photos in the next step and our team will add the services for you to confirm.</div>
      <button class="addrow" id="useForm">Add services myself instead</button>`;
    return `<p class="sub" style="margin-top:8px">Add each service with your regular price and the best rate you can offer Rapido customers.</p>
      <div id="svcList">${data.services.map((s, i) => svcCard(s, i)).join('')}</div>
      <button class="addrow" id="addSvc">＋ Add a service</button>
      <button class="addrow" id="bulk" style="border-style:dotted">⚡ Add many at once</button>
      <div class="infobox">📄 Short on time? <button class="linkbtn" id="menuOnly">Upload your menu instead</button> and our team will add the services for you to confirm.</div>`;
  },
  photos: () => {
    const grp = (key, label, req, max, sub) => `${field(`${label} ${req ? '*' : ''} <span class="sub" style="font-size:12px">· ${sub}</span>`, `<div class="ups">${data.photos[key].map((u, i) => `<div class="up"><img src="${esc(u)}" alt="">${key === 'storefront' ? '<span class="cover">COVER</span>' : ''}<button type="button" class="del" data-del="${key}|${i}" aria-label="Remove">✕</button></div>`).join('')}${data.photos[key].length < max ? `<label class="up add" data-up="${key}"><b>＋</b>Add<input type="file" accept="image/*" ${max > 1 ? 'multiple' : ''} hidden data-file="${key}"></label>` : ''}</div>`)}`;
    return `<p class="sub" style="margin-top:8px">Bright, clear photos get more customers. Landscape works best.</p>
      ${grp('storefront', 'Storefront', true, 1, '1 photo, becomes your cover')}
      ${grp('interior', 'Inside your salon', true, 8, 'at least 2, up to 8')}
      ${grp('menu', 'Menu / rate card', data.menuOnly, 6, data.menuOnly ? 'required – we build your services from it' : 'optional')}
      ${grp('logo', 'Logo', false, 1, 'optional')}
      <div class="mintbox">✓ Tips: switch on the lights, shoot from the door, avoid people's faces.</div>`;
  },
  payout: () => {
    const p = data.payout;
    const miss = lastCheck?.missing || [];
    return `${field('How should we pay you? *', `<div class="seg"><button type="button" class="${p.method === 'upi' ? 'on' : ''}" data-o="payout.method|upi">UPI</button><button type="button" class="${p.method === 'bank' ? 'on' : ''}" data-o="payout.method|bank">Bank account</button></div>`)}
      <div id="payFields">${payFields()}</div>
      ${swRow('payout.gstRegistered', 'GST registered', 'Turn off if your business is not registered for GST', true)}
      ${p.gstRegistered ? field('GSTIN', input('payout.gstin', 'maxlength="15" style="text-transform:uppercase" placeholder="29ABCDE1234F1Z5"')) : ''}
      <div class="mintbox" style="margin-top:18px">🪙 How customers pay: a small booking amount to Rapido online, and your rate directly to you at the store. You never wait for a payout.</div>
      <div class="lbl" style="margin-top:22px">Your details</div>
      <div class="boxtext" style="padding:2px 14px">
        ${[['business', `<b>${esc(data.business.name || 'Business name missing')}</b><span class="s">${esc([META.businessTypes.find(t => t.key === data.business.type)?.label.replace(/^\S+\s/, ''), data.business.gender, data.business.area].filter(Boolean).join(' · '))}</span>`],
          ['owner', `<b>${esc(data.owner.name || 'Owner name missing')}</b><span class="s">${esc(String(data.owner.phone).replace(/^\+91(\d{5})(\d{5})$/, '+91 $1 $2'))} · verified</span>`],
          ['hours', `<b>${DAYS.filter(d => !data.hours.days[d].closed).length} open days</b><span class="s">${esc({ walkin: 'Walk-ins welcome', preferred: 'Appointment preferred', required: 'Appointment only' }[data.hours.appointment])}</span>`],
          ['services', `<b>${data.menuOnly ? 'Menu upload' : data.services.length + ' services'}</b><span class="s">${esc(data.services.slice(0, 3).map(s => s.name).join(', '))}${data.services.length > 3 ? ' +' + (data.services.length - 3) : ''}</span>`],
          ['photos', `<b>${data.photos.storefront.length + data.photos.interior.length + data.photos.menu.length} photos</b><span class="s">${data.photos.storefront.length} storefront · ${data.photos.interior.length} inside · ${data.photos.menu.length} menu</span>`],
        ].map(([k, html]) => `<div class="sumrow"><div>${html}</div><button class="linkbtn ${miss.some(m => m.section === k) ? 'red' : ''}" data-goto="${k}">${miss.some(m => m.section === k) ? 'Fix' : 'Edit'}</button></div>`).join('')}
      </div>
      <label class="check"><input type="checkbox" id="agree" ${data.agreed ? 'checked' : ''}> <span>I agree to the <a href="#" id="terms">Rapido Local merchant terms</a> and confirm these rates are valid for at least 90 days.</span></label>`;
  },
};
function payFields() {
  const p = data.payout;
  return p.method === 'upi'
    ? field('UPI ID *', input('payout.upi', 'placeholder="yourname@okaxis" autocomplete="off"'), 'We verify the name with your bank before the first payout.')
    : `${field('Account holder name *', input('payout.holder', 'autocomplete="off"'))}
       ${field('Account number *', `<input class="input" data-f="payout.account" inputmode="numeric" autocomplete="off" placeholder="${p.accountLast4 ? 'Saved •••• ' + esc(p.accountLast4) + ' – type to replace' : ''}">`, 'Stored encrypted. Only the last 4 digits are shown.')}
       ${field('IFSC *', input('payout.ifsc', 'maxlength="11" style="text-transform:uppercase"'))}`;
}

const earnText = s => {
  const v = s.variants[0];
  if (!v?.regularPrice || !s.offer.value) return '';
  if (s.offer.type === 'net') return money(s.offer.value);
  return s.variants.length > 1 ? s.offer.value + '% off' : money(Math.round(v.regularPrice * (100 - s.offer.value) / 100));
};
function svcCard(s, i) {
  if (openSvc !== i) {
    const prices = s.variants.map(v => (v.label ? v.label + ' ' : '') + (v.regularPrice ? money(v.regularPrice) : '₹?')).join(' · ');
    return `<div class="svcard" data-open="${i}"><div class="h"><div><b>${esc(s.name || 'Untitled service')}</b><div class="m">${esc([s.group, s.section].filter(Boolean).join(' · '))}${s.duration ? ' · ' + s.duration + ' min' : ''} · ${esc(prices)}${s.onwards ? ' (from)' : ''}</div></div>
      <div class="earn">${earnText(s) ? 'You earn ' + esc(earnText(s)) : '<span style="color:var(--red)">Add offer</span>'}${s.offer.type === 'discount' && s.offer.value && s.variants.length === 1 ? `<small>${s.offer.value}% off</small>` : ''}</div></div></div>`;
  }
  const multi = s.variants.length > 1;
  return `<div class="svcard open"><div class="h"><b>Service ${i + 1}</b><button class="linkbtn red" data-rm="${i}">🗑 Remove</button></div>
    <div class="grid2">
      <div class="field"><label>Group</label><select class="input" data-sf="group">${META.groups.map(g => `<option ${s.group === g.name ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Section</label><input class="input" data-sf="section" value="${esc(s.section)}" placeholder="e.g. Haircut"></div>
    </div>
    <div class="field"><label>Service name</label><input class="input" data-sf="name" value="${esc(s.name)}" placeholder="e.g. Men's haircut"></div>
    <div class="grid2">
      <div class="field"><label>Duration</label><select class="input" data-sf="duration"><option value="">–</option>${[10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180].map(m => `<option value="${m}" ${s.duration === m ? 'selected' : ''}>${m} min</option>`).join('')}</select></div>
      ${multi ? '<div></div>' : `<div class="field"><label>Regular price</label><div class="prefix"><span>₹</span><input class="input" data-vp="0" inputmode="numeric" value="${s.variants[0].regularPrice ?? ''}"></div></div>`}
    </div>
    <div class="switchrow" id="multiT"><div style="flex:1"><b>Price depends on an option</b><span class="sub" style="font-size:12.5px">e.g. hair length Short / Medium / Long</span></div><span class="switch ${multi ? 'on' : ''}"></span></div>
    ${multi ? s.variants.map((v, j) => `<div class="grid2"><div class="field"><label>Option ${j + 1}</label><input class="input" data-vl="${j}" value="${esc(v.label)}"></div><div class="field"><label>Regular price</label><div class="prefix"><span>₹</span><input class="input" data-vp="${j}" inputmode="numeric" value="${v.regularPrice ?? ''}"></div></div></div>`).join('') : ''}
    <label class="check"><input type="checkbox" data-sc="onwards" ${s.onwards ? 'checked' : ''}> This is a starting price (“from ₹…”)</label>
    <label class="check"><input type="checkbox" data-sc="handsOrToes" ${s.handsOrToes ? 'checked' : ''}> Same price for hands or toes</label>
    <div class="seg"><button type="button" class="${s.offer.type === 'discount' ? 'on' : ''}" data-ot="discount">Discount %</button><button type="button" class="${s.offer.type === 'net' ? 'on' : ''}" data-ot="net" ${multi ? 'disabled title="Use discount % when price has options"' : ''}>Net rate ₹</button></div>
    <div class="field"><label>${s.offer.type === 'net' ? 'What you want to earn per service' : 'Your discount for Rapido customers'}</label><div class="prefix"><span>${s.offer.type === 'net' ? '₹' : '%'}</span><input class="input" data-ov inputmode="numeric" value="${s.offer.value ?? ''}"></div></div>
    <div class="earnbox"><span>You earn per service</span><b id="earn">${esc(earnText(s) || '–')}</b></div>
    <button class="btn y" data-done style="margin-top:12px">Done</button></div>`;
}

const BINDS = {
  business: () => {
    const m = $('[data-f="business.mapsUrl"]');
    m.addEventListener('change', async () => {
      $('#mapsState').textContent = 'Finding location…';
      try {
        const r = await api('/api/reg/maps', { method: 'POST', token, body: { url: m.value } });
        if (r.coords) { set('business.lat', r.coords.lat); set('business.lng', r.coords.lng); $('#mapsState').textContent = '✓ Location found'; }
        else $('#mapsState').textContent = 'Saved. Our team will confirm the exact location.';
      } catch { $('#mapsState').textContent = 'Saved. Our team will confirm the exact location.'; }
    });
  },
  hours: () => {
    $$('[data-time]').forEach(el => el.addEventListener('change', () => {
      const [d, k] = el.dataset.time.split('|');
      (d === 'all' ? DAYS : [d]).forEach(x => { data.hours.days[x][k] = el.value; }); dirty = true;
    }));
    $$('[data-closed]').forEach(el => el.addEventListener('click', () => { const d = el.dataset.closed; data.hours.days[d].closed = !data.hours.days[d].closed; dirty = true; FORMS_RERENDER(); }));
  },
  services: () => {
    $('#useForm')?.addEventListener('click', () => { data.menuOnly = false; dirty = true; FORMS_RERENDER(); });
    $('#menuOnly')?.addEventListener('click', () => { data.menuOnly = true; dirty = true; FORMS_RERENDER(); });
    $('#addSvc')?.addEventListener('click', () => {
      const prev = data.services.at(-1);
      data.services.push({ id: 'n' + Date.now().toString(36), group: prev?.group || 'Hair', section: prev?.section || '', name: '', duration: null, note: '', onwards: false, handsOrToes: false, variants: [{ label: '', regularPrice: null }], offer: { type: 'discount', value: prev?.offer.type === 'discount' ? prev.offer.value : null } });
      openSvc = data.services.length - 1; dirty = true; FORMS_RERENDER();
    });
    $('#bulk')?.addEventListener('click', bulkSheet);
    $$('[data-open]').forEach(el => el.addEventListener('click', () => { openSvc = Number(el.dataset.open); FORMS_RERENDER(); }));
    const card = $('.svcard.open'); if (!card) return;
    const s = data.services[openSvc];
    const refresh = () => { $('#earn').textContent = earnText(s) || '–'; dirty = true; };
    $$('[data-sf]', card).forEach(el => el.addEventListener('input', () => { s[el.dataset.sf] = el.dataset.sf === 'duration' ? (el.value ? Number(el.value) : null) : el.value; dirty = true; }));
    $$('[data-vp]', card).forEach(el => el.addEventListener('input', () => { s.variants[el.dataset.vp].regularPrice = el.value ? Number(el.value.replace(/\D/g, '')) : null; refresh(); }));
    $$('[data-vl]', card).forEach(el => el.addEventListener('input', () => { s.variants[el.dataset.vl].label = el.value; dirty = true; }));
    $$('[data-sc]', card).forEach(el => el.addEventListener('change', () => { s[el.dataset.sc] = el.checked; dirty = true; }));
    $$('[data-ot]', card).forEach(el => el.addEventListener('click', () => { s.offer.type = el.dataset.ot; s.offer.value = null; dirty = true; FORMS_RERENDER(); }));
    $('[data-ov]', card).addEventListener('input', e => { s.offer.value = e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null; refresh(); });
    $('#multiT', card).addEventListener('click', () => {
      s.variants = s.variants.length > 1 ? [{ label: '', regularPrice: s.variants[0].regularPrice }] : [{ label: 'Short', regularPrice: s.variants[0].regularPrice }, { label: 'Medium', regularPrice: null }, { label: 'Long', regularPrice: null }];
      if (s.variants.length > 1) s.offer.type = 'discount';
      dirty = true; FORMS_RERENDER();
    });
    $('[data-rm]', card).addEventListener('click', () => { data.services.splice(openSvc, 1); openSvc = null; dirty = true; FORMS_RERENDER(); });
    $('[data-done]', card).addEventListener('click', () => { openSvc = null; FORMS_RERENDER(); save(true).catch(() => {}); });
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
    $$('[data-o^="payout.method|"]').forEach(b => b.addEventListener('click', () => { $('#payFields').innerHTML = payFields(); bind($('#payFields')); }));
    $('#agree').addEventListener('change', e => { data.agreed = e.target.checked; dirty = true; });
    $('#terms').addEventListener('click', e => { e.preventDefault(); toast('Merchant terms will open here – add the final document link.'); });
    bindGoto($('#form'));
  },
};

function bulkSheet() {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet" style="text-align:left"><h3>Add many at once</h3><p class="sub" style="margin-top:6px">One service per line: <b>name, price</b>. Example:<br>Kids haircut, 699<br>Hair spa, 1999</p>
    <div class="grid2"><div class="field"><label>Group</label><select class="input" id="bg">${META.groups.map(g => `<option>${esc(g.name)}</option>`).join('')}</select></div><div class="field"><label>Section</label><input class="input" id="bs" placeholder="e.g. Haircut"></div></div>
    <div class="field"><label>Services</label><textarea class="input" id="bt" rows="7"></textarea></div>
    <div class="field"><label>Your discount for all of these</label><div class="prefix"><span>%</span><input class="input" id="bd" inputmode="numeric" placeholder="e.g. 40"></div></div>
    <button class="btn y" id="bok">Add services</button><button class="btn" id="bno">Cancel</button></div>`;
  document.body.appendChild(o);
  $('#bno', o).onclick = () => o.remove();
  $('#bok', o).onclick = () => {
    const disc = Number($('#bd', o).value) || null;
    const lines = $('#bt', o).value.split('\n').map(l => l.trim()).filter(Boolean);
    let added = 0;
    for (const l of lines) {
      const m = l.match(/^(.+?)[,–\-|:]\s*₹?\s*([\d,]+)\s*$/);
      if (!m) continue;
      data.services.push({ id: 'n' + Date.now().toString(36) + added, group: $('#bg', o).value, section: $('#bs', o).value, name: m[1].trim(), duration: null, note: '', onwards: false, handsOrToes: false, variants: [{ label: '', regularPrice: Number(m[2].replace(/,/g, '')) }], offer: { type: 'discount', value: disc } });
      added++;
    }
    o.remove(); dirty = true; openSvc = null; FORMS_RERENDER();
    toast(added ? `Added ${added} service${added > 1 ? 's' : ''}` : 'No lines matched “name, price”');
  };
}

/* ───────── status (R7 / R8) ───────── */
function statusView(merchant) {
  const s = reg.status;
  let body = '';
  if (s === 'submitted') {
    body = `<div class="mintbox" style="display:flex;gap:12px;align-items:center;font-size:14px"><span style="width:42px;height:42px;border-radius:50%;background:var(--green);color:#fff;display:grid;place-items:center;font-size:22px;flex:none">✓</span><span><b style="font-size:16px;color:var(--ink)">Submitted for review</b><br>Ref ${esc(reg.ref)} · we'll message you within 48 hours</span></div>
      <div class="tl" style="margin-top:20px">
        <div class="s done"><span class="dot">✓</span><div><b>Registration submitted</b><span>${esc(fmtDateTime(reg.submittedAt))}</span></div></div>
        <div class="s cur"><span class="dot">2</span><div><b>Rapido team review</b><span>Checking details, photos and rates</span></div></div>
        <div class="s"><span class="dot">3</span><div><b>Live on Rapido Local</b><span>Customers can find and book you</span></div></div></div>`;
  } else if (s === 'changes_requested') {
    body = `<h1 style="margin-top:4px">A couple of<br>quick fixes</h1>
      <div class="boxtext" style="background:#F3F0FF;border:2px solid var(--ink);box-shadow:4px 4px 0 var(--ink)"><span class="pill chg">CHANGES REQUESTED</span><p style="margin-top:10px;font-weight:700">“${esc(reg.reviewNote)}”</p></div>
      <div class="lbl" style="margin-top:20px">Sections to update</div>
      <div class="boxtext" style="padding:2px 14px">${STEPS.map(x => `<div class="sumrow"><div><b>${esc(x.title)}</b><span class="s">${reg.flagged.includes(x.key) ? 'Please update' : 'No changes needed'}</span></div>${reg.flagged.includes(x.key) ? `<button class="linkbtn red" data-goto="${x.key}">Fix →</button>` : '<span style="color:var(--green);font-weight:900">✓</span>'}</div>`).join('')}</div>`;
  } else if (s === 'approved') {
    body = `<div class="mintbox" style="font-size:14px"><b style="font-size:17px;color:var(--ink)">🎉 You're live on Rapido Local</b><br>${merchant ? `Merchant ID ${esc(merchant.merchantCode)} · ${merchant.status === 'live' ? 'visible to customers' : 'paused'}` : ''}</div>
      ${merchant?.redeemPin ? `<div class="boxtext" style="text-align:center"><div class="lbl">Your store PIN</div><div style="font-size:40px;font-weight:900;letter-spacing:.3em;margin:8px 0">${esc(merchant.redeemPin)}</div><span class="s" style="font-size:13px">Staff enter this on the customer's voucher to mark it as used. Keep it within your team.</span></div>` : ''}
      ${merchant ? `<a class="btn y" href="/b/${esc(merchant.slug)}">See my listing</a>` : ''}
      <button class="btn" id="update">Update services or photos</button>
      <p class="fine">Updates are reviewed by our team before they go live. Your current listing stays live meanwhile.</p>`;
  } else if (s === 'rejected') {
    body = `<h1 style="margin-top:4px">We couldn't<br>approve this one</h1><div class="boxtext">${esc(reg.reviewNote || '')}</div>
      <button class="btn y" id="restart">Start a new registration</button>`;
  }
  root.innerHTML = `${top()}<div class="pad" style="margin-top:10px"><div class="lbl">${esc(reg.ref)}</div>${body}
    <button class="btn ghost" id="logout">Log out</button></div>
    ${s === 'changes_requested' ? '<div class="footbar"><button class="btn d" id="resub">Review &amp; resubmit</button></div>' : ''}`;
  bindGoto(root);
  $('#resub')?.addEventListener('click', () => { step = STEPS.length - 1; wizard(); });
  $('#update')?.addEventListener('click', async () => {
    const r = await api('/api/reg', { method: 'PUT', token, body: { data, newUpdate: true } });
    reg = r.registration; data = reg.data; step = 3; toast('Started an update – make your changes and resubmit'); wizard();
  });
  $('#restart')?.addEventListener('click', async () => { const r = await api('/api/reg', { method: 'PUT', token, body: { data } }); reg = r.registration; data = reg.data; step = 0; wizard(); });
  $('#logout').onclick = () => { store.set('rl_merchant_token', null); token = null; landing(); };
}

window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); } });
boot().catch(e => { root.innerHTML = `${top()}<div class="pad empty">${esc(e.message)}</div>`; });
