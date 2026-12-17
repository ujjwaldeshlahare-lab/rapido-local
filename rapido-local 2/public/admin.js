// /admin – Rapido team: review registrations, publish merchants, manage vouchers.
import { $, $$, esc, money, api, toast, fmtDateTime, fmtDate } from './common.js';
import { listingCard } from './card.js';

const root = $('#app');
let META, USER;
const NAV = [['regs', 'Registrations'], ['merchants', 'Live businesses'], ['vouchers', 'Vouchers'], ['notify', 'Notify sign-ups'], ['audit', 'Activity']];
const STATUS_TABS = [['submitted', 'Pending'], ['changes_requested', 'Changes requested'], ['draft', 'Drafts'], ['approved', 'Approved'], ['rejected', 'Rejected']];
const statusLabel = { submitted: 'PENDING', changes_requested: 'CHANGES REQUESTED', draft: 'DRAFT', approved: 'APPROVED', rejected: 'REJECTED' };

async function boot() {
  META = await api('/api/meta');
  USER = (await api('/api/admin/me')).user;
  if (!USER) return login();
  window.addEventListener('hashchange', route);
  route();
}

function login() {
  root.innerHTML = `<div class="login"><a class="logo" href="/">rapido<em>local</em></a><h1 style="margin:24px 0 6px;font-size:32px">Admin sign-in</h1><p class="sub">Rapido Local team only.</p>
    <form id="f"><div class="field"><label for="u">Username</label><input class="input" id="u" autocomplete="username" required></div>
    <div class="field"><label for="p">Password</label><input class="input" id="p" type="password" autocomplete="current-password" required></div>
    <p class="errmsg" id="err" hidden></p><button class="btn d">Sign in</button></form></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    try { USER = (await api('/api/admin/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } })).user; window.addEventListener('hashchange', route); route(); }
    catch (err) { $('#err').textContent = err.message; $('#err').hidden = false; }
  };
}

function shell(active, inner) {
  root.innerHTML = `<div class="abar"><a class="logo" href="/" target="_blank">rapido<em>local</em></a><span class="tag">ADMIN</span>
    <nav>${NAV.map(([k, l]) => `<a href="#${k}" class="${active === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <div class="me">${esc(USER)} <button class="btn sm" id="logout">Log out</button></div></div><div class="amain">${inner}</div>`;
  $('#logout').onclick = async () => { await api('/api/admin/logout', { method: 'POST' }); location.hash = ''; location.reload(); };
}

async function route() {
  const [view, id] = (location.hash.slice(1) || 'regs').split('/');
  try {
    if (view === 'reg' && id) return await review(id);
    if (view === 'merchants') return await merchants();
    if (view === 'vouchers') return await vouchers();
    if (view === 'notify') return await notify();
    if (view === 'audit') return await audit();
    return await queue(id || 'submitted');
  } catch (e) {
    if (e.status === 401) return login();
    shell(view, `<div class="empty">${esc(e.message)}</div>`);
  }
}

/* ───────── A1 queue ───────── */
async function queue(status) {
  const [s, list] = await Promise.all([api('/api/admin/summary'), api('/api/admin/registrations?status=' + status)]);
  shell('regs', `<h1>Registrations</h1>
    <div class="kpis"><div class="kpi hot"><b>${s.pending}</b><span>Waiting for review</span></div><div class="kpi"><b>${s.changes}</b><span>Changes requested</span></div>
      <div class="kpi"><b>${s.live}</b><span>Live businesses</span></div><div class="kpi"><b>${s.avgHoursToApprove ?? '–'}${s.avgHoursToApprove !== null ? ' h' : ''}</b><span>Avg. time to approve</span></div>
      <div class="kpi"><b>${s.vouchers}</b><span>Paid vouchers · ${money(s.collected)}</span></div><div class="kpi"><b>${s.drafts}</b><span>Drafts in progress</span></div></div>
    <div class="tabs">${STATUS_TABS.map(([k, l]) => `<a class="tab ${k === status ? 'on' : ''}" href="#regs/${k}" style="text-decoration:none">${l}${k === 'submitted' && s.pending ? `<i>${s.pending}</i>` : k === 'changes_requested' && s.changes ? `<i>${s.changes}</i>` : ''}</a>`).join('')}
      <a class="btn sm" href="/api/admin/export/registrations.csv" style="margin-left:auto">⬇ CSV</a></div>
    ${list.registrations.length ? `<table class="at"><tr><th>Business</th><th>Type</th><th>Area</th><th>${status === 'draft' ? 'Last saved' : 'Submitted'}</th><th>Services</th><th>Photos</th><th>Complete</th><th>Auto-checks</th><th>Status</th></tr>
      ${list.registrations.map(r => `<tr class="click" data-id="${r.id}"><td><div class="nm"><i style="${r.cover ? `background-image:url('${esc(r.cover)}')` : ''}"></i><div><b>${esc(r.name)}</b><span>${esc(r.ref)} · ${esc(r.owner || '')} · ${esc(r.phone)}</span></div></div></td>
        <td>${esc(META.businessTypes.find(t => t.key === r.type)?.label.replace(/^\S+\s/, '') || '')} · ${esc(r.gender)}</td><td>${esc(r.area)}</td><td>${esc(fmtDateTime(r.submittedAt || r.updatedAt))}</td><td>${esc(r.services)}</td><td>${r.photos}</td>
        <td><div class="meter"><span class="b"><i style="width:${r.complete}%"></i></span>${r.complete}%</div></td>
        <td>${r.flags.length ? `<span class="flag">⚠ ${esc(r.flags[0])}${r.flags.length > 1 ? ` +${r.flags.length - 1}` : ''}</span>` : '<span style="color:var(--green)">✓ All clear</span>'}</td><td><span class="pill ${r.status}">${statusLabel[r.status]}</span></td></tr>`).join('')}</table>`
    : `<div class="empty">Nothing here.</div>`}`);
  $$('tr[data-id]').forEach(tr => tr.onclick = () => { location.hash = 'reg/' + tr.dataset.id; });
}

/* ───────── A2 review ───────── */
const parsePrices = txt => {
  const parts = String(txt).split('|').map(x => x.trim()).filter(Boolean);
  return parts.map(p => { const m = p.match(/^(.*?)\s*₹?\s*([\d,]+)$/); return m ? { label: m[1].trim(), regularPrice: Number(m[2].replace(/,/g, '')) } : { label: p, regularPrice: null }; });
};
const pricesText = vs => vs.map(v => (v.label ? v.label + ' ' : '') + (v.regularPrice ?? '')).join(' | ');
const offerText = o => o.value ? (o.type === 'net' ? '₹' + o.value : o.value + '%') : '';
const parseOffer = t => { const s = String(t).trim(); if (!s) return { type: 'discount', value: null }; if (/^₹|^rs/i.test(s) || (!s.includes('%') && Number(s.replace(/\D/g, '')) > 90)) return { type: 'net', value: Number(s.replace(/\D/g, '')) || null }; return { type: 'discount', value: Number(s.replace(/\D/g, '')) || null }; };
const netOf = (s, v) => !s.offer.value || !v.regularPrice ? null : s.offer.type === 'net' ? s.offer.value : Math.round(v.regularPrice * (100 - s.offer.value) / 100);
const custPrice = (reg, pct) => Math.round(reg * (100 - pct) / 100);

async function review(id) {
  const r = await api('/api/admin/registrations/' + id);
  const d = structuredClone(r.data), orig = JSON.stringify(r.data);
  const decision = { discountPct: 40, overrides: {}, taxStatus: d.payout.gstRegistered === false ? 'unregistered' : 'registered', gstPct: 5, partPct: META.partPct, goLive: true };
  const editable = ['submitted', 'changes_requested', 'draft'].includes(r.status);
  const b = d.business;
  const inp = (path, val, attrs = '') => `<input class="input" data-p="${path}" value="${esc(val ?? '')}" ${editable ? '' : 'disabled'} ${attrs}>`;

  const draw = () => {
    shell('regs', `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap"><a class="btn sm" href="#regs/${r.status}">← Queue</a>
      <div><div class="lbl">${esc(r.ref)} · ${r.submittedAt ? 'submitted ' + esc(fmtDateTime(r.submittedAt)) : 'not submitted'}</div><h1 style="font-size:28px">${esc(b.name || '(no name)')}</h1></div>
      <span class="pill ${r.status}">${statusLabel[r.status]}</span>${r.merchantId ? '<span class="pill pend">UPDATE TO LIVE BUSINESS</span>' : ''}</div>
    ${r.reviewNote ? `<div class="boxtext" style="margin-top:12px"><b>Last note to merchant:</b> ${esc(r.reviewNote)}</div>` : ''}
    <div class="cols"><div>
      <div class="sec"><div class="sh"><b>🏪 Business</b><span class="small">Edits are highlighted and logged</span></div>
        <div class="f2"><div class="field"><label>Name</label>${inp('business.name', b.name)}</div><div class="field"><label>Area</label>${inp('business.area', b.area)}</div></div>
        <div class="field"><label>Address</label>${inp('business.address', b.address)}</div>
        <div class="f3"><div class="field"><label>Maps link</label>${inp('business.mapsUrl', b.mapsUrl)}</div><div class="field"><label>Latitude</label>${inp('business.lat', b.lat, 'inputmode="decimal"')}</div><div class="field"><label>Longitude</label>${inp('business.lng', b.lng, 'inputmode="decimal"')}</div></div>
        <div class="f3"><div class="field"><label>Store phone</label>${inp('business.storePhone', b.storePhone)}</div><div class="field"><label>Type · serves</label><div class="input" style="background:#F6EFD8">${esc(b.type)} · ${esc(b.gender)}</div></div><div class="field"><label>Description</label>${inp('business.description', b.description)}</div></div>
      </div>
      <div class="sec"><div class="sh"><b>👤 Owner · 🕒 Hours · 🏦 Payout</b></div>
        <dl class="small" style="display:grid;grid-template-columns:130px 1fr;gap:6px 12px;font-size:13.5px;color:var(--ink)">
          <dt class="small">Owner</dt><dd>${esc(d.owner.name)} · ${esc(r.phone)} ✓ · ${esc(d.owner.email)}${d.owner.whatsapp ? ' · WhatsApp ✓' : ''}</dd>
          <dt class="small">Hours</dt><dd>${['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(x => `${x[0].toUpperCase() + x.slice(1)} ${d.hours.days[x].closed ? 'closed' : d.hours.days[x].open + '–' + d.hours.days[x].close}`).join(' · ')}</dd>
          <dt class="small">Appointment</dt><dd>${esc(META.appointment[d.hours.appointment])}</dd>
          <dt class="small">Payout</dt><dd>${d.payout.method === 'upi' ? 'UPI ' + esc(d.payout.upi) : `Bank · ${esc(d.payout.holder)} · ${esc(r.accountMasked || '')} · ${esc(d.payout.ifsc)} <button class="btn sm" id="showAcct">Show full</button>`}</dd>
          <dt class="small">GST</dt><dd>${d.payout.gstRegistered ? 'Registered · ' + esc(d.payout.gstin || 'GSTIN not given') : 'Not registered'}</dd>
          <dt class="small">Payments</dt><dd>${d.payments.full ? 'Full ✓' : 'Full ✕'} · ${d.payments.partial ? 'Partial ✓' : 'Partial ✕'}</dd>
        </dl></div>
    </div>
    <div style="position:sticky;top:70px">
      <div class="lbl">Live preview · customer listing card</div>
      <div id="preview" style="max-width:400px"></div>
      <div class="sec" style="margin-top:16px"><div class="sh"><b>Auto-checks</b></div>${r.checks.map(c => `<div class="chk"><i>${c.ok ? '✅' : '⚠️'}</i>${esc(c.text)}</div>`).join('')}
        ${r.missing.length ? `<div class="chk"><i>⛔</i><span>Missing: ${esc(r.missing.map(m => m.message).join(', '))}</span></div>` : ''}</div>
      ${editable && r.status !== 'draft' ? `<div class="sec"><div class="sh"><b>Decision</b></div>
        <div class="f3"><div class="field"><label>Customer discount</label><div class="prefix"><span>%</span><input class="input" id="disc" value="${decision.discountPct}" inputmode="numeric"></div></div>
          <div class="field"><label>Fallback booking % <span class="small">(services without a merchant rate)</span></label><div class="prefix"><span>%</span><input class="input" id="part" value="${decision.partPct}" inputmode="numeric"></div></div>
          <div class="field"><label>GST rate</label><div class="prefix"><span>%</span><input class="input" id="gst" value="${decision.taxStatus === 'registered' ? decision.gstPct : ''}" ${decision.taxStatus === 'registered' ? '' : 'disabled'} inputmode="numeric"></div></div></div>
        <div class="field"><label>GST status</label><div class="opts"><button class="optc ${decision.taxStatus === 'registered' ? 'on' : ''}" data-tax="registered">Registered</button><button class="optc ${decision.taxStatus === 'unregistered' ? 'on' : ''}" data-tax="unregistered">Not registered (no GST line)</button></div></div>
        ${r.merchantId ? '' : `<div class="field"><label>Go live</label><div class="opts"><button class="optc ${decision.goLive ? 'on' : ''}" data-live="1">Immediately</button><button class="optc ${decision.goLive ? '' : 'on'}" data-live="0">Approve but keep paused</button></div></div>`}
        <div class="actions"><button class="btn" id="save">Save edits</button><button class="btn g" id="approve">✓ Approve &amp; publish</button>
          ${r.status === 'submitted' ? '<button class="btn" id="changes">✎ Request changes</button>' : ''}<button class="btn r" id="reject">✕ Reject</button></div></div>`
      : r.status === 'draft' ? '<div class="sec small">This registration is still a draft. The merchant hasn’t submitted it yet.</div>' : ''}
      <p class="small">Reviewed by ${esc(r.reviewedBy || '–')} ${r.reviewedAt ? '· ' + esc(fmtDateTime(r.reviewedAt)) : ''}</p>
    </div></div>
      <div class="sec"><div class="sh"><b>💰 Services · set customer price</b>${editable ? '<button class="btn sm" id="addRow">+ Add service</button>' : ''}</div>
        ${d.menuOnly ? '<div class="boxtext" style="margin:0 0 10px;background:var(--amber)">📄 Merchant uploaded a menu instead of services. Add the services from the menu photos below.</div>' : ''}
        <div style="overflow:auto"><table class="pt"><tr><th>Group</th><th>Section</th><th>Service</th><th>Prices (Short 1499 | Long 1999)</th><th>From</th><th>Merchant offer</th><th class="num">Merchant earns</th><th>Cust. %</th><th class="num">Customer pays</th><th class="num">Booking (Rapido)</th><th></th></tr>
          ${d.services.map((s, i) => svcRow(s, i)).join('')}</table></div>
        <p class="small" style="margin-top:8px">Customer % defaults to the discount in “Decision”. Override per service if needed. Booking = what the customer pays Rapido online = customer price − merchant earns. It must be above ₹0; the merchant collects their rate (+GST) at the store.</p></div>
      <div class="sec"><div class="sh"><b>📸 Photos</b><span class="small">★ = cover</span></div><div class="thumbs">
        ${['storefront', 'interior', 'menu', 'logo'].flatMap(k => d.photos[k].map((u, i) => `<div class="t"><a href="${esc(u)}" target="_blank"><img src="${esc(u)}" alt=""></a><span>${k === 'storefront' ? '★ Storefront' : k[0].toUpperCase() + k.slice(1)}</span>${editable ? `<span class="x">${k === 'interior' ? `<button data-cover="${i}">★</button>` : ''}<button data-rmph="${k}|${i}">✕</button></span>` : ''}</div>`)).join('') || '<span class="small">No photos</span>'}</div></div>
`);
    bindReview();
    drawPreview();
  };

  const svcRow = (s, i) => {
    const pct = decision.overrides[s.id] ?? decision.discountPct;
    const cells = s.variants.map(v => {
      const net = netOf(s, v), cp = v.regularPrice ? custPrice(v.regularPrice, pct) : null, mg = cp !== null && net !== null ? cp - net : null;
      return { net, cp, mg };
    });
    const show = (arr, f) => arr.map(f).join('<br>');
    return `<tr data-i="${i}">
      <td><select data-s="group" ${editable ? '' : 'disabled'}>${META.groups.map(g => `<option ${g.name === s.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></td>
      <td><input data-s="section" value="${esc(s.section)}" ${editable ? '' : 'disabled'}></td>
      <td><input data-s="name" value="${esc(s.name)}" ${editable ? '' : 'disabled'}></td>
      <td><input data-s="prices" value="${esc(pricesText(s.variants))}" ${editable ? '' : 'disabled'}></td>
      <td><input type="checkbox" data-s="onwards" ${s.onwards ? 'checked' : ''} ${editable ? '' : 'disabled'}></td>
      <td><input class="sm" data-s="offer" value="${esc(offerText(s.offer))}" ${editable ? '' : 'disabled'}></td>
      <td class="num">${show(cells, c => c.net !== null ? money(c.net) : '–')}</td>
      <td><input class="sm" data-ov="${esc(s.id)}" placeholder="${decision.discountPct}" value="${decision.overrides[s.id] ?? ''}" ${editable ? '' : 'disabled'}></td>
      <td class="num">${show(cells, c => c.cp !== null ? money(c.cp) : '–')}</td>
      <td class="num">${show(cells, c => c.mg === null ? '–' : `<span class="${c.mg < 0 ? 'neg' : 'pos'}">${money(c.mg)}</span>`)}</td>
      <td>${editable ? `<button class="btn sm" data-rm="${i}" title="Remove">✕</button>` : ''}</td></tr>`;
  };

  const drawPreview = () => {
    const priced = d.services.filter(s => s.variants.every(v => v.regularPrice));
    const pcts = priced.map(s => decision.overrides[s.id] ?? decision.discountPct);
    const from = priced.length ? Math.min(...priced.map(s => custPrice(Math.min(...s.variants.map(v => v.regularPrice)), decision.overrides[s.id] ?? decision.discountPct))) : null;
    $('#preview').innerHTML = listingCard({
      slug: '#', type: 'pass', name: d.business.name || 'Business name', area: d.business.area, tagline: d.business.description,
      brand: d.photos.logo[0] ? { logo: d.photos.logo[0], bg: '#fff' } : null, cover: d.photos.storefront[0] || null, distanceKm: null,
      summary: priced.length ? { hasOffers: true, maxPct: Math.max(...pcts), flat: pcts.every(p => p === pcts[0]), fromPrice: from, serviceCount: d.services.length } : { hasOffers: false, serviceCount: d.services.length },
    }).replace('href="/b/#"', 'href="#" onclick="return false"');
  };

  const markDirty = el => { el.classList.add('edited'); };
  const bindReview = () => {
    $$('[data-p]').forEach(el => el.addEventListener('input', () => {
      const [a, k] = el.dataset.p.split('.');
      d[a][k] = ['lat', 'lng'].includes(k) ? (el.value === '' ? null : Number(el.value)) : el.value; markDirty(el);
    }));
    $$('tr[data-i]').forEach(tr => {
      const s = d.services[Number(tr.dataset.i)];
      $$('[data-s]', tr).forEach(el => el.addEventListener('change', () => {
        const k = el.dataset.s;
        if (k === 'prices') s.variants = parsePrices(el.value);
        else if (k === 'offer') s.offer = parseOffer(el.value);
        else if (k === 'onwards') s.onwards = el.checked;
        else s[k] = el.value;
        draw();
      }));
      $('[data-ov]', tr)?.addEventListener('change', e => { const v = e.target.value.trim(); if (v === '') delete decision.overrides[s.id]; else decision.overrides[s.id] = Number(v); draw(); });
      $('[data-rm]', tr)?.addEventListener('click', () => { if (confirm('Remove ' + (s.name || 'this service') + '?')) { d.services.splice(Number(tr.dataset.i), 1); draw(); } });
    });
    $('#addRow')?.addEventListener('click', () => { d.services.push({ id: 'a' + Date.now().toString(36), group: d.services.at(-1)?.group || 'Hair', section: d.services.at(-1)?.section || '', name: '', duration: null, note: '', onwards: false, handsOrToes: false, variants: [{ label: '', regularPrice: null }], offer: { type: 'discount', value: null } }); draw(); });
    $$('[data-cover]').forEach(bt => bt.onclick = () => { const i = Number(bt.dataset.cover); const old = d.photos.storefront[0]; d.photos.storefront = [d.photos.interior[i]]; d.photos.interior.splice(i, 1, ...(old ? [old] : [])); draw(); });
    $$('[data-rmph]').forEach(bt => bt.onclick = () => { const [k, i] = bt.dataset.rmph.split('|'); d.photos[k].splice(Number(i), 1); draw(); });
    $('#showAcct')?.addEventListener('click', async () => { try { const a = await api('/api/admin/payout/' + id); alert('Account number: ' + a.account + '\n(This view is logged.)'); } catch (e) { toast(e.message); } });
    $('#disc')?.addEventListener('change', e => { decision.discountPct = Number(e.target.value); draw(); });
    $('#part')?.addEventListener('change', e => { decision.partPct = Number(e.target.value); });
    $('#gst')?.addEventListener('change', e => { decision.gstPct = Number(e.target.value); });
    $$('[data-tax]').forEach(bt => bt.onclick = () => { decision.taxStatus = bt.dataset.tax; draw(); });
    $$('[data-live]').forEach(bt => bt.onclick = () => { decision.goLive = bt.dataset.live === '1'; draw(); });
    const saveEdits = async () => {
      if (JSON.stringify(d) === orig) return;
      const res = await api('/api/admin/registrations/' + id, { method: 'PUT', body: { data: d } });
      Object.assign(r, res); toast('Edits saved');
    };
    $('#save')?.addEventListener('click', async () => { try { await saveEdits(); draw(); } catch (e) { toast(e.message); } });
    $('#approve')?.addEventListener('click', async () => {
      try {
        await saveEdits();
        const res = await api(`/api/admin/registrations/${id}/approve`, { method: 'POST', body: decision });
        toast(`✅ ${res.merchant.name} is ${res.merchant.status} · ${res.merchant.merchantCode}`);
        setTimeout(() => { location.hash = 'regs/approved'; }, 900);
      } catch (e) { toast(e.message); }
    });
    $('#changes')?.addEventListener('click', () => changesModal(id));
    $('#reject')?.addEventListener('click', () => rejectModal(id));
  };
  draw();
}

function modal(html, onMount) {
  const o = document.createElement('div');
  o.className = 'modalbg';
  o.innerHTML = `<div class="modal">${html}</div>`;
  o.addEventListener('click', e => { if (e.target === o) o.remove(); });
  document.body.appendChild(o);
  onMount(o.firstElementChild, () => o.remove());
}
function changesModal(id) {
  const secs = [['business', '🏪 Business'], ['owner', '👤 Owner'], ['hours', '🕒 Hours'], ['services', '💰 Services'], ['photos', '📸 Photos'], ['payout', '🏦 Payout']];
  modal(`<h2>Request changes</h2><p class="sub" style="margin-top:6px">The merchant can fix only these sections and resubmit. Share the note with them on WhatsApp/SMS.</p>
    <div class="field"><label>Sections to fix</label><div class="opts">${secs.map(([k, l]) => `<button class="optc" data-sec="${k}">${l}</button>`).join('')}</div></div>
    <div class="field"><label>Note to merchant</label><textarea class="input" id="note" rows="4" style="font-size:14px;font-weight:600"></textarea></div>
    <p class="errmsg" id="err" hidden></p><div style="display:flex;gap:10px"><button class="btn" id="c">Cancel</button><button class="btn d" id="ok">Send request</button></div>`,
  (el, close) => {
    $$('[data-sec]', el).forEach(b => b.onclick = () => b.classList.toggle('on'));
    $('#c', el).onclick = close;
    $('#ok', el).onclick = async () => {
      try {
        await api(`/api/admin/registrations/${id}/changes`, { method: 'POST', body: { sections: $$('[data-sec].on', el).map(b => b.dataset.sec), note: $('#note', el).value } });
        close(); toast('Sent back to merchant'); location.hash = 'regs/changes_requested';
      } catch (e) { $('#err', el).textContent = e.message; $('#err', el).hidden = false; }
    };
  });
}
function rejectModal(id) {
  modal(`<h2>Reject registration</h2><div class="field"><label>Reason (shown to merchant)</label><textarea class="input" id="note" rows="4" style="font-size:14px;font-weight:600"></textarea></div>
    <p class="errmsg" id="err" hidden></p><div style="display:flex;gap:10px"><button class="btn" id="c">Cancel</button><button class="btn r" id="ok">Reject</button></div>`,
  (el, close) => {
    $('#c', el).onclick = close;
    $('#ok', el).onclick = async () => {
      try { await api(`/api/admin/registrations/${id}/reject`, { method: 'POST', body: { reason: $('#note', el).value } }); close(); toast('Rejected'); location.hash = 'regs/rejected'; }
      catch (e) { $('#err', el).textContent = e.message; $('#err', el).hidden = false; }
    };
  });
}

/* ───────── live businesses ───────── */
async function merchants() {
  const { merchants: list } = await api('/api/admin/merchants');
  shell('merchants', `<h1>Live businesses</h1>
    <table class="at"><tr><th>Business</th><th>Status</th><th>Offer</th><th>Booking</th><th>GST</th><th>Store PIN</th><th>Location</th><th>Vouchers</th><th>To do</th><th></th></tr>
    ${list.map(m => `<tr><td><div class="nm"><div><b><a href="/b/${esc(m.slug)}" target="_blank">${esc(m.name)}</a></b><span>${esc(m.merchantCode || '')} · ${m.serviceCount} services</span></div></div></td>
      <td><span class="pill ${m.status}">${m.status.toUpperCase()}</span></td>
      <td>${m.summary?.hasOffers ? `${m.summary.flat ? 'Flat' : 'Up to'} ${m.summary.maxPct}%` : 'No offers'}</td>
      <td>${m.bookingBasis === 'rate' ? 'Price − merchant rate' : `<span class="flag">${m.partPct}% fallback</span>`}</td>
      <td>${m.taxStatus === 'registered' ? m.gstPct + '%' : 'None'}</td><td><b style="letter-spacing:.15em">${esc(m.redeemPin || '–')}</b></td>
      <td>${m.lat ? '✓ ' + esc(m.area || '') : '<span class="flag">⚠ missing</span>'}</td><td>${m.vouchers}</td>
      <td class="small">${esc((m.setupTodo || []).join(' · '))}</td>
      <td><button class="btn sm" data-edit="${m.id}">Edit</button></td></tr>`).join('')}</table>`);
  $$('[data-edit]').forEach(b => b.onclick = () => editMerchant(list.find(m => m.id === b.dataset.edit)));
}
function editMerchant(m) {
  modal(`<h2>${esc(m.name)}</h2>
    <div class="field"><label>Status</label><div class="opts"><button class="optc ${m.status === 'live' ? 'on' : ''}" data-st="live">Live</button><button class="optc ${m.status === 'paused' ? 'on' : ''}" data-st="paused">Paused (hidden; sold vouchers stay valid)</button></div></div>
    <div class="f3"><div class="field"><label>Discount %</label><input class="input" id="disc" value="${m.discountPct ?? ''}"></div><div class="field"><label>Fallback booking %</label><input class="input" id="part" value="${m.partPct}"></div><div class="field"><label>GST % (blank = none)</label><input class="input" id="gst" value="${m.taxStatus === 'registered' ? m.gstPct ?? '' : ''}"></div></div>
    <div class="f2"><div class="field"><label>Area</label><input class="input" id="area" value="${esc(m.area || '')}"></div><div class="field"><label>Maps link</label><input class="input" id="maps" value="${esc(m.mapsUrl || '')}"></div></div>
    <div class="field"><label>Address</label><input class="input" id="addr" value="${esc(m.address || '')}"></div>
    <div class="f2"><div class="field"><label>Latitude</label><input class="input" id="lat" value="${m.lat ?? ''}"></div><div class="field"><label>Longitude</label><input class="input" id="lng" value="${m.lng ?? ''}"></div></div>
    <div class="field"><label>Set-up to-do (one per line)</label><textarea class="input" id="todo" rows="3" style="font-size:14px">${esc((m.setupTodo || []).join('\n'))}</textarea></div>
    <label class="check"><input type="checkbox" id="feat" ${m.featured ? 'checked' : ''}> Featured (shown first)</label>
    <label class="check"><input type="checkbox" id="newpin"> Issue a new store PIN (current: ${esc(m.redeemPin || 'none')})</label>
    <p class="errmsg" id="err" hidden></p><div style="display:flex;gap:10px"><button class="btn" id="c">Cancel</button><button class="btn d" id="ok">Save</button></div>`,
  (el, close) => {
    let st = m.status;
    $$('[data-st]', el).forEach(b => b.onclick = () => { st = b.dataset.st; $$('[data-st]', el).forEach(x => x.classList.toggle('on', x === b)); });
    $('#c', el).onclick = close;
    $('#ok', el).onclick = async () => {
      const num = id => { const v = $(id, el).value.trim(); return v === '' ? null : Number(v); };
      const gst = num('#gst');
      try {
        await api('/api/admin/merchants/' + m.id, { method: 'PATCH', body: {
          status: st, discountPct: num('#disc'), partPct: num('#part'), taxStatus: gst === null ? 'unregistered' : 'registered', gstPct: gst,
          area: $('#area', el).value, mapsUrl: $('#maps', el).value, address: $('#addr', el).value, lat: num('#lat'), lng: num('#lng'),
          setupTodo: $('#todo', el).value.split('\n').map(s => s.trim()).filter(Boolean), featured: $('#feat', el).checked, newPin: $('#newpin', el).checked,
        } });
        close(); toast('Saved'); merchants();
      } catch (e) { $('#err', el).textContent = e.message; $('#err', el).hidden = false; }
    };
  });
}

/* ───────── vouchers ───────── */
async function vouchers(q = '') {
  const { orders } = await api('/api/admin/orders' + (q ? '?q=' + encodeURIComponent(q) : ''));
  shell('vouchers', `<h1>Vouchers</h1>
    <div class="toolbar"><div class="search">🔍 <input id="q" value="${esc(q)}" placeholder="Voucher code (RL 123456) or customer mobile"></div><button class="btn sm d" id="find">Find</button><a class="btn sm" href="/api/admin/export/orders.csv">⬇ CSV</a></div>
    <table class="at"><tr><th>Code</th><th>Business</th><th>Customer</th><th>Services</th><th>Booking paid</th><th>At store</th><th>Bought</th><th>Status</th><th></th></tr>
    ${orders.map(o => {
      const st = o.status === 'redeemed' ? 'redeemed' : (o.expiresAt && Date.parse(o.expiresAt) < Date.now() ? 'expired' : 'issued');
      return `<tr><td><b>${esc(o.code.replace(/^RL(\d+)/, 'RL $1'))}</b></td><td>${esc(o.merchantName)}</td><td>${esc(o.phone)}${o.name ? '<br><span class="small">' + esc(o.name) + '</span>' : ''}</td>
      <td class="small">${o.kind === 'boost' ? 'Free pass' : o.quote.lines.map(l => esc(l.name + (l.variantLabel ? ' (' + l.variantLabel + ')' : '') + (l.quantity > 1 ? ' ×' + l.quantity : ''))).join(', ')}</td>
      <td>${money(o.quote.dueNow)}</td><td>${money(o.quote.dueAtStore)}</td><td class="small">${esc(fmtDateTime(o.paidAt))}<br>valid till ${esc(fmtDate(o.expiresAt))}</td>
      <td><span class="pill ${st}">${st.toUpperCase()}</span></td><td>${st === 'issued' ? `<button class="btn sm g" data-redeem="${o.id}">Mark redeemed</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="9">No vouchers found.</td></tr>'}</table>`);
  const find = () => vouchers($('#q').value.trim());
  $('#find').onclick = find; $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') find(); });
  $$('[data-redeem]').forEach(b => b.onclick = async () => { if (!confirm('Mark this voucher as redeemed? This can’t be undone.')) return; try { await api(`/api/admin/orders/${b.dataset.redeem}/redeem`, { method: 'POST' }); toast('Redeemed'); vouchers(q); } catch (e) { toast(e.message); } });
}

/* ───────── notify + audit ───────── */
async function notify() {
  const { counts } = await api('/api/admin/notify');
  shell('notify', `<h1>Notify sign-ups</h1><p class="sub">Demand for categories that aren't live yet – use it when onboarding merchants.</p>
    <div class="toolbar"><a class="btn sm" href="/api/admin/export/notify.csv">⬇ CSV</a></div>
    <table class="at"><tr><th>Category</th><th>People waiting</th></tr>${counts.sort((a, b) => b.waiting - a.waiting).map(c => `<tr><td>${esc(c.emoji)} ${esc(c.name)}</td><td><b>${c.waiting}</b></td></tr>`).join('')}</table>`);
}
async function audit() {
  const { entries } = await api('/api/admin/audit');
  shell('audit', `<h1>Activity</h1><table class="at"><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr>
    ${entries.map(e => `<tr><td class="small">${esc(fmtDateTime(e.created_at))}</td><td>${esc(e.actor)}</td><td>${esc(e.action)}</td><td>${esc(e.target || '')}</td><td class="small" style="max-width:420px;word-break:break-word">${esc(e.detail || '')}</td></tr>`).join('') || '<tr><td colspan="5">No activity yet.</td></tr>'}</table>`);
}

boot().catch(e => { root.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
