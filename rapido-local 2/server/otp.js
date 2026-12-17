// One-time passwords for merchant login (/registrations) and "My vouchers".
// Delivery: SMS_WEBHOOK_URL (any SMS provider behind a small webhook). In OTP_DEV_MODE the code is
// returned to the browser so the flow can be tested without SMS — never enable that in production.
import crypto from 'node:crypto';
import { config } from './config.js';
import { sha256, HttpError } from './util.js';

const TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export async function sendOtp(db, phone, purpose) {
  const code = String(crypto.randomInt(100000, 1000000));
  await db.run(`INSERT INTO otps (phone, purpose, code_hash, expires_at, attempts) VALUES (?, ?, ?, ?, 0)
          ON CONFLICT(phone, purpose) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
  phone, purpose, sha256(phone + ':' + code + ':' + config.sessionSecret), Date.now() + TTL_MS);
  const message = `${code} is your Rapido Local code. It expires in 5 minutes. Do not share it.`;
  if (config.otp.smsWebhookUrl) {
    const res = await fetch(config.otp.smsWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': config.otp.smsWebhookSecret },
      body: JSON.stringify({ phone, message, code }),
      signal: AbortSignal.timeout(10000),
    }).catch(() => null);
    if (!res?.ok && !config.otp.devMode) throw new HttpError(502, 'Could not send the code. Please try again.');
  } else if (!config.otp.devMode) {
    throw new HttpError(503, 'SMS is not configured.');
  }
  return config.otp.devMode ? { devCode: code } : {};
}

export async function checkOtp(db, phone, purpose, code) {
  const row = await db.one('SELECT * FROM otps WHERE phone = ? AND purpose = ?', phone, purpose);
  if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'Code expired. Request a new one.');
  if (row.attempts >= MAX_ATTEMPTS) throw new HttpError(429, 'Too many attempts. Request a new code.');
  if (row.code_hash !== sha256(phone + ':' + String(code).trim() + ':' + config.sessionSecret)) {
    await db.run('UPDATE otps SET attempts = attempts + 1 WHERE phone = ? AND purpose = ?', phone, purpose);
    throw new HttpError(400, 'Incorrect code.');
  }
  await db.run('DELETE FROM otps WHERE phone = ? AND purpose = ?', phone, purpose);
  return true;
}
