// Bengaluru localities with PIN codes – for merchant registration and admin only.
import { api, esc } from './common.js';

let LIST = [];
export async function loadLocalities() {
  if (LIST.length) return LIST;
  try { LIST = (await api('/api/reg/areas')).localities || []; } catch { LIST = []; }
  return LIST;
}
export const localities = () => LIST;
export const pinOf = area => LIST.find(([a]) => a === area)?.[1] || '';
// When several areas share a PIN code, suggest the best-known one first.
const MAIN = ['HSR Layout', 'Koramangala', 'BTM Layout', 'Indiranagar', 'Jayanagar', 'JP Nagar', 'Whitefield', 'Electronic City', 'Marathahalli', 'Bellandur', 'Madiwala', 'Hebbal', 'Yelahanka', 'Malleshwaram', 'Rajajinagar', 'Banashankari', 'Basavanagudi', 'MG Road', 'Kalyan Nagar', 'Sarjapur Road', 'Mahadevapura', 'Vijayanagar', 'Uttarahalli', 'Kanakapura Road', 'Ulsoor', 'Frazer Town', 'RT Nagar', 'Sahakara Nagar', 'Rajarajeshwari Nagar', 'Kengeri', 'Peenya', 'Yeshwanthpur'];
export const areaByPin = pin => LIST.filter(([, p]) => p === pin).map(([a]) => a).sort((a, b) => (MAIN.includes(a) ? 0 : 1) - (MAIN.includes(b) ? 0 : 1));
/** Find an area from free text: a locality name, or a 6-digit PIN code. */
export function matchArea(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return null;
  const pin = t.match(/\b(5[0-9]{5})\b/)?.[1];
  return LIST.find(([a]) => a.toLowerCase() === t)?.[0] || (pin ? areaByPin(pin)[0] : null) || null;
}
/** <option>s "Koramangala · 560034". Keeps an older value that's not in the list. */
export function areaOptions(value) {
  const extra = value && !LIST.some(([a]) => a === value) ? `<option value="${esc(value)}" selected>${esc(value)}</option>` : '';
  return `<option value="">Choose area</option>${extra}${LIST.map(([a, p]) => `<option value="${esc(a)}" ${a === value ? 'selected' : ''}>${esc(a)} · ${p}</option>`).join('')}`;
}
