// Server-side pricing. The browser never sends prices; every amount is computed here
// from the stored merchant menu.
//
// Customer price  = regular price × (1 − discount%) rounded to the nearest rupee.
// Booking amount  = what the customer pays Rapido online to book = Rapido's share per service:
//                   customer price − merchant rate (when the merchant shared a rate), otherwise
//                   partPct% of the customer price (rounded up to the rupee) as a fallback.
// GST             = gstPct of the discounted subtotal (registered merchants only), in paise.
// Pay at store    = total − booking amount (the merchant's rate + GST), paid directly to the merchant.
// There is no "pay in full" option: Rapido never holds the merchant's money, so nothing needs settling.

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
 * @param merchant {discountPct, partPct, taxStatus, gstPct, menu}
 * @param items [{serviceId, variantId, quantity}]
 */
export function quoteOrder(merchant, items) {
  if (!merchant?.menu || !Array.isArray(items) || items.length < 1 || items.length > 30) throw new Error('Invalid order');
  const byId = new Map(allServices(merchant.menu).map(s => [s.id, s]));
  const partPct = merchant.partPct ?? 25;
  if (!Number.isInteger(partPct) || partPct < 5 || partPct > 100) throw new Error('Invalid booking share');
  const seen = new Set();
  const lines = [];
  let regular = 0, subtotal = 0, booking = 0, hasOnwards = false, usedFallback = false;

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
    const net = merchantNet(svc, variant);
    let fee;
    if (net !== null) fee = unit - net;
    else { fee = Math.ceil(unit * partPct / 100); usedFallback = true; }
    if (!(fee >= 1) || fee > unit) throw new Error('Booking not available for ' + svc.name);
    regular += variant.regularPrice * item.quantity;
    subtotal += unit * item.quantity;
    booking += fee * item.quantity;
    if (svc.onwards) hasOnwards = true;
    lines.push({
      serviceId: svc.id, name: svc.name, section: svc.section, variantId: variant.id, variantLabel: variant.label || '',
      quantity: item.quantity, regularPrice: variant.regularPrice, unitPrice: unit, discountPct: pct, onwards: !!svc.onwards,
      bookingFee: fee,
    });
  }
  if (subtotal > 500000) throw new Error('Order exceeds limit');

  if (!['registered', 'unregistered'].includes(merchant.taxStatus)) throw new Error('GST status missing');
  const gstPct = merchant.taxStatus === 'registered' ? merchant.gstPct : 0;
  if (!Number.isInteger(gstPct) || gstPct < 0 || gstPct > 28) throw new Error('GST rate missing');

  const subtotalPaise = subtotal * 100;
  const gstPaise = Math.round(subtotalPaise * gstPct / 100);
  const totalPaise = subtotalPaise + gstPaise;
  const dueNowPaise = booking * 100;

  return {
    lines, gstPct, showGst: gstPct > 0, hasOnwards, bookingBasis: usedFallback ? 'percent' : 'rate', partPct,
    regular, savings: regular - subtotal, subtotal,
    gst: gstPaise / 100, total: totalPaise / 100,
    dueNow: dueNowPaise / 100, dueAtStore: (totalPaise - dueNowPaise) / 100,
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
