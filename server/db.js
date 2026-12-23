// Database layer. Production: Cloudflare D1 (binding DB). Local `npm start` and tests: the same API
// on top of Node's built-in SQLite (server/local.js). All calls are async.

export const MIGRATIONS = [
  // 1 · initial schema
  `
  CREATE TABLE merchants (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL DEFAULT 'pass',            -- 'pass' (paid service deals) | 'boost' (free campaign pass)
    status TEXT NOT NULL DEFAULT 'live',          -- 'live' | 'paused'
    category TEXT NOT NULL,                       -- key from CATEGORIES (e.g. 'salons')
    merchant_code TEXT UNIQUE,                    -- e.g. RLM-0001
    registration_id TEXT,
    data TEXT NOT NULL,                           -- JSON: profile, hours, photos, brand, menu, boost details
    discount_pct INTEGER,                         -- customer discount applied to every service unless overridden
    part_pct INTEGER NOT NULL DEFAULT 25,
    tax_status TEXT NOT NULL DEFAULT 'registered', -- 'registered' | 'unregistered'
    gst_pct INTEGER,
    featured INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE registrations (
    id TEXT PRIMARY KEY,
    ref TEXT UNIQUE NOT NULL,                     -- REG-2026-0001
    phone TEXT NOT NULL,                          -- verified owner mobile (+91…)
    status TEXT NOT NULL DEFAULT 'draft',         -- draft | submitted | changes_requested | approved | rejected
    data TEXT NOT NULL,
    flagged TEXT NOT NULL DEFAULT '[]',
    review_note TEXT,
    merchant_id TEXT,
    submitted_at TEXT,
    reviewed_at TEXT,
    reviewed_by TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX registrations_phone ON registrations(phone);
  CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    request_id TEXT UNIQUE NOT NULL,              -- client idempotency key
    kind TEXT NOT NULL,                           -- 'service' | 'boost'
    merchant_id TEXT NOT NULL,
    phone TEXT NOT NULL,
    customer_name TEXT,
    payment_option TEXT,                          -- 'full' | 'partial' | 'free'
    quote TEXT NOT NULL,                          -- full server quote snapshot (JSON)
    amount_paise INTEGER NOT NULL,                -- charged online now
    gateway TEXT NOT NULL,                        -- 'razorpay' | 'mock' | 'free'
    gateway_order_id TEXT,
    payment_id TEXT,
    access_token TEXT NOT NULL,
    state TEXT NOT NULL,                          -- created | paid | failed
    voucher_code TEXT UNIQUE,
    voucher_status TEXT,                          -- issued | redeemed | expired | cancelled
    created_at TEXT NOT NULL,
    paid_at TEXT,
    expires_at TEXT,
    redeemed_at TEXT,
    redeemed_by TEXT,
    attribution TEXT
  );
  CREATE INDEX orders_phone ON orders(phone);
  CREATE TABLE otps (
    phone TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (phone, purpose)
  );
  CREATE TABLE notify_signups (
    category TEXT NOT NULL,
    contact TEXT NOT NULL,                        -- device id or phone
    created_at TEXT NOT NULL,
    PRIMARY KEY (category, contact)
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
  `,
  // 2 · shared rate limits (Workers run many copies, so limits live in the database) and uploaded images
  `
  CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset INTEGER NOT NULL);
  CREATE TABLE uploads (name TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
  `,
  // 3 · merchant sign-in without OTP: the browser that started a registration keeps a secret key (hash stored here)
  `
  ALTER TABLE registrations ADD COLUMN access_hash TEXT;
  `,
  // Spas got their own category: move businesses registered as a spa out of Salons.
  `
  UPDATE merchants SET category = 'spas' WHERE category = 'salons' AND json_extract(data, '$.businessType') = 'spa';
  `,
  // Salons and spas are one category again; services are split by chips (Hair, Nails, Massage & body…).
  `
  UPDATE merchants SET category = 'salons' WHERE category = 'spas';
  `,
];


/** Split a migration into single statements (D1 runs one statement per prepare). */
const statements = sql => sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean);
const clean = p => p.map(v => v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

export function wrap(d1) {
  const st = (sql, p) => d1.prepare(sql).bind(...clean(p));
  const db = {
    one: async (sql, ...p) => (await st(sql, p).first()) ?? null,
    all: async (sql, ...p) => (await st(sql, p).all()).results || [],
    run: (sql, ...p) => st(sql, p).run(),
    /** Run several writes atomically: db.batch([[sql, ...params], ...]). */
    batch: list => d1.batch(list.map(([sql, ...p]) => st(sql, p))),
    /** Atomic counter for human-readable refs. */
    next: async name => (await st('INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value', [name]).first()).value,
  };
  return db;
}

/** Bring the schema up to date. Safe to call on every cold start; concurrent callers are fine. */
export async function migrate(d1) {
  await d1.prepare('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)').run();
  const read = async () => (await d1.prepare('SELECT version FROM schema_version').first())?.version;
  let version = await read();
  if (version === undefined) {
    await d1.prepare('INSERT INTO schema_version (version) SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM schema_version)').run();
    version = await read();
  }
  for (let i = version; i < MIGRATIONS.length; i++) {
    try {
      await d1.batch([
        ...statements(MIGRATIONS[i]).map(s => d1.prepare(s)),
        d1.prepare('UPDATE schema_version SET version = ? WHERE version = ?').bind(i + 1, i),
      ]);
    } catch (e) {
      // Another copy of the app may have just applied it. If so, carry on; otherwise it's a real error.
      if ((await read()) <= i) throw e;
    }
  }
}
