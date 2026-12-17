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
    },

    otp: {
      devMode: bool(env.OTP_DEV_MODE, env.NODE_ENV !== 'production'), // shows OTP on screen – never in production
      smsWebhookUrl: env.SMS_WEBHOOK_URL || '',        // POST {phone, message, code}
      smsWebhookSecret: env.SMS_WEBHOOK_SECRET || '',
    },

    defaults: {
      partPct: num(env.DEFAULT_PART_PCT, 25),
      voucherDays: num(env.VOUCHER_VALID_DAYS, 30),
      unlockGoal: num(env.NOTIFY_UNLOCK_GOAL, 100),     // sign-ups shown as the goal to “unlock” a category
      city: env.CITY || 'Bengaluru',
      defaultArea: env.DEFAULT_AREA || 'HSR Layout',
      center: { lat: num(env.CENTER_LAT, 12.9116), lng: num(env.CENTER_LNG, 77.6474) },
    },

    // {lat} {lng} {name} are replaced. Default opens Google Maps directions.
    rideLinkTemplate: env.RIDE_LINK_TEMPLATE || 'https://www.google.com/maps/dir/?api=1&destination={lat},{lng}',
    seedDemo: bool(env.SEED_DEMO, true),
  });
  return config;
}

/** Settings that must be real before the site can run publicly. Returns the list of problems. */
export function configProblems({ hosted = false } = {}) {
  const problems = [];
  const strict = hosted || config.env === 'production';
  if (strict && config.sessionSecret === 'dev-only-change-me') problems.push('SESSION_SECRET');
  if (strict && config.dataKey === 'dev-only-change-me') problems.push('DATA_KEY');
  if (strict && (!config.admin.password || config.admin.password === 'admin')) problems.push('ADMIN_PASSWORD');
  if (config.env === 'production' && config.otp.devMode) problems.push('OTP_DEV_MODE must be false');
  if (config.payments.mode === 'razorpay' && (!config.payments.razorpayKeyId || !config.payments.razorpayKeySecret)) problems.push('RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET');
  return problems;
}

export function assertProductionConfig() {
  const problems = configProblems();
  if (problems.length) throw new Error('Config incomplete: ' + problems.join(', '));
}
