// Server-side pricing. The browser never sends prices; every amount is computed here
// from the stored merchant menu.
//
// Customer price = regular price × (1 − discount%) rounded to the nearest rupee.
// Order value    = sum of customer prices (before GST).
// Unlock fee     = what the customer pays Rapido online to unlock the deal (pilot rule, configurable):
//                    order value ≤ ₹1,000          → ₹99
//                    order value ₹1,001 – ₹1,999   → 10% of the order value (rounded to the rupee)
//                    order value ≥ ₹2,000          → ₹199
// GST            = gstPct of the order value (GST-registered merchants only), in paise. If the merchant's
//                  prices already include GST (pricesInclGst), nothing is added; the GST inside is shown for info.
// Pay at store   = total − unlock fee ("deduct" mode, default) or the full total ("extra" mode).
// Rapido never holds the merchant's money, so there is nothing to settle and no bank details are needed.

export const DEFAULT_UNLOCK = { pct: 10, min: 99, max: 199, minUpto: 1000, maxFrom: 2000, mode: 'deduct' };

/** Unlock fee in rupees for an order value (rupees, before GST). */
export function unlockFee(value, rules = DEFAULT_UNLOCK) {
  const r = { ...DEFAULT_UNLOCK, ...rules };
  let fee;
  if (value <= r.minUpto) fee = r.min;
  else if (value >= r.maxFrom) fee = r.max;
  else fee = Math.min(r.max, Math.max(r.min, Math.round(value * r.pct / 100)));
  return r.mode === 'deduct' ? Math.min(fee, value) : fee;
}

export function allServices(menu) {
  const out = [];
  for (const g of menu?.groups || []) for (const s of g.sections || []) for (const svc of s.services || []) out.push({ ...svc, group: g.name, section: s.name });
  return out;
}

export function discountFor(merchant, service) {
  const pct = service.discountPct ?? merchant.discountPct;
  return Number.isInteger(pct) && pct >= 0 && pct <= 90 ? pct : null;
}

export const customerPrice = (regular, pct) => Math.round(regular * (100 - pct) / 100);

/** What the merchant earns for one unit, from their own offer (discount % or net rate). */
export function merchantNet(service, variant) {
  const o = service.merchantOffer;
  if (!o || !Number.isFinite(o.value)) return null;
  if (o.type === 'net' && service.variants.length <= 1) return Math.round(o.value);
  if (o.type === 'discount') return Math.round(variant.regularPrice * (100 - o.value) / 100);
  return null;
}

/**
 * @param merchant {discountPct, taxStatus, gstPct, menu}
 * @param items [{serviceId, variantId, quantity}]
 * @param rules unlock-fee rules (see DEFAULT_UNLOCK)
 */
export function quoteOrder(merchant, items, rules = DEFAULT_UNLOCK) {
  if (!merchant?.menu || !Array.isArray(items) || items.length < 1 || items.length > 30) throw new Error('Invalid order');
  const byId = new Map(allServices(merchant.menu).map(s => [s.id, s]));
  const seen = new Set();
  const lines = [];
  let regular = 0, subtotal = 0, hasOnwards = false;

  for (const item of items) {
    if (!item || typeof item !== 'object' || Object.keys(item).some(k => !['serviceId', 'variantId', 'quantity'].includes(k))) throw new Error('Unexpected order fields');
    const svc = byId.get(item.serviceId);
    const variant = svc?.variants?.find(v => v.id === String(item.variantId));
    const key = item.serviceId + '|' + item.variantId;
    if (!svc || svc.priceOnRequest || !variant || seen.has(key)) throw new Error('Invalid line');
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) throw new Error('Invalid quantity');
    if (!Number.isSafeInteger(variant.regularPrice) || variant.regularPrice < 1) throw new Error('Invalid price');
    const pct = discountFor(merchant, svc);
    if (pct === null) throw new Error('Offer not available');
    seen.add(key);
    const unit = customerPrice(variant.regularPrice, pct);
    regular += variant.regularPrice * item.quantity;
    subtotal += unit * item.quantity;
    if (svc.onwards) hasOnwards = true;
    lines.push({
      serviceId: svc.id, name: svc.name, section: svc.section, variantId: variant.id, variantLabel: variant.label || '',
      quantity: item.quantity, regularPrice: variant.regularPrice, unitPrice: unit, discountPct: pct, onwards: !!svc.onwards,
    });
  }
  if (subtotal > 500000) throw new Error('Order exceeds limit');

  if (!['registered', 'unregistered'].includes(merchant.taxStatus)) throw new Error('GST status missing');
  const gstPct = merchant.taxStatus === 'registered' ? merchant.gstPct : 0;
  if (!Number.isInteger(gstPct) || gstPct < 0 || gstPct > 28) throw new Error('GST rate missing');

  const r = { ...DEFAULT_UNLOCK, ...rules };
  const fee = unlockFee(subtotal, r);
  if (!(fee >= 1)) throw new Error('Unlock not available');
  const subtotalPaise = subtotal * 100;
  const incl = !!merchant.pricesInclGst;
  const gstPaise = incl ? Math.round(subtotalPaise * gstPct / (100 + gstPct)) : Math.round(subtotalPaise * gstPct / 100);
  const totalPaise = incl ? subtotalPaise : subtotalPaise + gstPaise;
  const dueNowPaise = fee * 100;
  const atStorePaise = r.mode === 'deduct' ? totalPaise - dueNowPaise : totalPaise;

  return {
    lines, gstPct, showGst: gstPct > 0, gstIncluded: incl && gstPct > 0, hasOnwards, feeMode: r.mode,
    regular, savings: regular - subtotal, subtotal,
    gst: gstPaise / 100, total: totalPaise / 100,
    unlockFee: fee, dueNow: fee, dueAtStore: atStorePaise / 100,
    dueNowPaise,
  };
}

/** Public summary numbers for listing cards. */
export function offerSummary(merchant) {
  const svcs = allServices(merchant.menu);
  const priced = svcs.filter(s => !s.priceOnRequest && s.variants?.length && discountFor(merchant, s) !== null);
  if (!priced.length) return { serviceCount: svcs.length, hasOffers: false };
  const pcts = priced.map(s => discountFor(merchant, s));
  const min = Math.min(...priced.map(s => customerPrice(Math.min(...s.variants.map(v => v.regularPrice)), discountFor(merchant, s))));
  return {
    serviceCount: svcs.length, hasOffers: true,
    maxPct: Math.max(...pcts), flat: pcts.every(p => p === pcts[0]), fromPrice: min,
  };
}
