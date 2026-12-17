// Small shared helpers. No external dependencies.
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const nowIso = () => new Date().toISOString();
export const newId = (prefix = '') => prefix + crypto.randomUUID();
export const randomHex = (bytes = 24) => crypto.randomBytes(bytes).toString('hex');

export function json(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

export function text(status, body, type = 'text/plain; charset=utf-8', headers = {}) {
  return new Response(body, { status, headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', ...headers } });
}

/** Read and parse a JSON request body with a size limit. */
export async function readJson(req, limit = 100_000) {
  const type = req.headers.get('content-type') || '';
  if (!type.startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  if (Number(req.headers.get('content-length') || 0) > limit) throw new HttpError(413, 'Request too large.');
  const buf = await req.arrayBuffer();
  if (buf.byteLength > limit) throw new HttpError(413, 'Request too large.');
  if (!buf.byteLength) return {};
  try { return JSON.parse(new TextDecoder().decode(buf)); }
  catch { throw new HttpError(400, 'Invalid JSON.'); }
}

/** Indian mobile number → "+91XXXXXXXXXX" or null. */
export function normPhone(value) {
  let n = String(value || '').replace(/[\s()-]/g, '');
  if (n.startsWith('+91')) n = n.slice(3);
  else if (/^91\d{10}$/.test(n)) n = n.slice(2);
  else if (/^0\d{10}$/.test(n)) n = n.slice(1);
  return /^[6-9]\d{9}$/.test(n) ? '+91' + n : null;
}
export const maskPhone = p => p ? '+91 ••••• ' + String(p).slice(-5) : '';

export const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

const b64u = buf => Buffer.from(buf).toString('base64url');

/** Stateless signed token: base64url(json).hmac */
export function signToken(payload, secret, ttlSeconds) {
  const body = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + mac;
}
export function verifyToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (mac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch { return null; }
}

export function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function bearer(req) {
  const h = req.headers.get('authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').replace(/&/g, 'and')
    .trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'merchant';
}

/** Proper-case a name/address while keeping short connector words lower case. */
export function properCase(s) {
  const small = new Set(['and', 'of', 'the', 'in', 'on', 'at', 'for']);
  return String(s || '').trim().replace(/\s+/g, ' ').split(' ').map((w, i) => {
    if (/^[A-Z0-9&+\-/]{2,}$/.test(w) && w.length <= 4) return w; // keep acronyms like O3+, HSR
    const lw = w.toLowerCase();
    if (i > 0 && small.has(lw)) return lw;
    return lw.charAt(0).toUpperCase() + lw.slice(1);
  }).join(' ');
}

/** Rate limiter shared by every copy of the app: max `limit` hits per `windowMs` per key. */
export async function rateLimit(db, key, limit, windowMs) {
  const t = Date.now();
  const row = await db.one(`INSERT INTO rate_limits (key, count, reset) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = CASE WHEN reset < ? THEN 1 ELSE count + 1 END,
                                   reset = CASE WHEN reset < ? THEN excluded.reset ELSE reset END
    RETURNING count`, key, t + windowMs, t, t);
  if (Math.random() < 0.01) await db.run('DELETE FROM rate_limits WHERE reset < ?', t);
  return row.count <= limit;
}
export function clientIp(req) {
  return req.headers.get('cf-connecting-ip') || String(req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

/** AES-256-GCM encryption for payout details (Web Crypto, works on Cloudflare and Node).
 *  Key = SHA-256(DATA_KEY). Stored as base64url(iv).base64url(tag).base64url(ciphertext). */
const aesKey = keySecret => globalThis.crypto.subtle.importKey('raw', crypto.createHash('sha256').update(keySecret).digest(), 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function encrypt(text, keySecret) {
  const iv = crypto.randomBytes(12);
  const out = Buffer.from(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keySecret), new TextEncoder().encode(String(text))));
  const enc = out.subarray(0, out.length - 16), tag = out.subarray(out.length - 16);
  return [iv, tag, enc].map(b => Buffer.from(b).toString('base64url')).join('.');
}
export async function decrypt(payload, keySecret) {
  const [iv, tag, enc] = String(payload).split('.').map(s => Buffer.from(s, 'base64url'));
  const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(keySecret), Buffer.concat([enc, tag]));
  return new TextDecoder().decode(plain);
}

export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // avoid spreadsheet formula injection
  return '"' + s.replaceAll('"', '""') + '"';
}
export const toCsv = (cols, rows) => [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\r\n');

export function distanceKm(a, b) {
  const ok = p => Number.isFinite(p?.lat) && Number.isFinite(p?.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
  if (!ok(a) || !ok(b)) return null; // a missing location (or 0,0 from an empty field) shows no distance
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const km = Math.round(2 * R * Math.asin(Math.sqrt(h)) * 10) / 10;
  return km > 300 ? null : km; // not a local business for this customer
}
