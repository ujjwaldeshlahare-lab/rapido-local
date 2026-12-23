// All settings come from environment variables: Cloudflare Worker vars/secrets in production,
// or .env / process.env when running locally with `npm start`. See .env.example and wrangler.jsonc.
// `config` is filled by loadConfig(env) before the first request is handled.

const bool = (v, d = false) => v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v))) ? d : Number(v);

export const config = {};

export function loadConfig(env = {}) {
  Object.assign(config, {
    env: env.NODE_ENV || 'development',
    siteUrl: env.SITE_URL || '',                      // e.g. https://local.example.com (used for same-origin checks)
    sessionSecret: env.SESSION_SECRET || 'dev-only-change-me',
    dataKey: env.DATA_KEY || env.SESSION_SECRET || 'dev-only-change-me',

    admin: {
      username: env.ADMIN_USERNAME || 'admin',
      password: env.ADMIN_PASSWORD || (env.NODE_ENV === 'production' ? '' : 'admin'),
    },

    payments: {
      mode: env.PAYMENTS_MODE || 'mock',              // 'mock' | 'razorpay'
      serviceCheckoutEnabled: bool(env.SERVICE_CHECKOUT_ENABLED, true),
      razorpayKeyId: env.RAZORPAY_KEY_ID || '',
      razorpayKeySecret: env.RAZORPAY_KEY_SECRET || '',
      razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '', // Razorpay → Webhooks; issues the voucher even if the customer closes the page
    },

    defaults: {
      voucherHours: num(env.VOUCHER_VALID_HOURS, 48),   // a pass is valid this many hours after payment
      unlockGoal: num(env.NOTIFY_UNLOCK_GOAL, 100),     // sign-ups shown as the goal to “unlock” a category
      city: env.CITY || 'Bengaluru',
      defaultArea: env.DEFAULT_AREA || 'HSR Layout',
      center: { lat: num(env.CENTER_LAT, 12.9116), lng: num(env.CENTER_LNG, 77.6474) },
    },

    // Unlock fee the customer pays online (see server/pricing.js). Pilot: ₹99 up to ₹1,000, 10% up to ₹1,999, ₹199 above.
    unlock: {
      pct: num(env.UNLOCK_PCT, 10), min: num(env.UNLOCK_MIN, 99), max: num(env.UNLOCK_MAX, 199),
      minUpto: num(env.UNLOCK_MIN_UPTO, 1000), maxFrom: num(env.UNLOCK_MAX_FROM, 2000),
      mode: env.UNLOCK_FEE_MODE === 'extra' ? 'extra' : 'deduct', // deduct: taken off the bill at the store · extra: on top
    },

    // {lat} {lng} {name} are replaced. Default opens Google Maps directions.
    // Opens a Rapido ride with the store as the drop (works inside the Rapido app).
    rideLinkTemplate: env.RIDE_LINK_TEMPLATE || 'rapido://navigate?dropLat={lat}&dropLng={lng}',
    seedDemo: bool(env.SEED_DEMO, true),
    // Shown to customers on checkout and vouchers for cancellations and help. Set at least one before launch.
    support: { phone: env.SUPPORT_PHONE || '', email: env.SUPPORT_EMAIL || '' },
  });
  return config;
}

/** Settings that must be real before the site can run publicly. Returns the list of problems. */
export function configProblems({ hosted = false } = {}) {
  const problems = [];
  const strict = hosted || config.env === 'production';
  if (strict && config.sessionSecret === 'dev-only-change-me') problems.push('SESSION_SECRET');
  if (strict && (!config.admin.password || config.admin.password === 'admin')) problems.push('ADMIN_PASSWORD');
  if (config.payments.mode === 'razorpay' && (!config.payments.razorpayKeyId || !config.payments.razorpayKeySecret)) problems.push('RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET');
  return problems;
}

export function assertProductionConfig() {
  const problems = configProblems();
  if (problems.length) throw new Error('Config incomplete: ' + problems.join(', '));
}
