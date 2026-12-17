# Notes for coding agents (Codex, Claude Code) and developers

## Ground rules
- **No new npm dependencies** unless there is no reasonable alternative. No build step.
- **Runs on Cloudflare Workers** (`server/worker.js`, `wrangler.jsonc`, D1 binding `DB`). Server code may only import `node:crypto` and `node:buffer` (via `nodejs_compat`) – no `fs`, `path`, `http`, `process.env` or `node:sqlite` outside `server/index.js` (the local Node runner). Read settings from `config` (filled from the Worker env).
- All database calls are **async** (`await db.one/all/run/batch/next`). D1 has no interactive transactions: use `db.batch([...])` for atomic multi-statement writes and conditional `UPDATE … WHERE` guards for idempotency (see `issueVoucher` and the approve route).
- Rate limits live in the `rate_limits` table (`await rateLimit(db, key, limit, windowMs)`), because many Worker copies run at once.
- Run `npm test` before every commit. Add a test for any change to pricing, payments, vouchers or registration rules.
- Keep the visual design consistent with `public/app.css`. Don't introduce new colours, fonts or component styles without a reason.

## Money and security (never break these)
- Prices are computed **only** in `server/pricing.js` from the stored menu. Never accept a price, total or discount from the browser.
- Online amounts are stored and sent to Razorpay in **paise** (integers). Display with `money()` in `public/common.js` (shows paise only when non-zero).
- Customers pay only the **unlock fee** online (`unlockFee()` in `server/pricing.js`, rules from `config.unlock`); the rest is paid at the store. Don't reintroduce full online payment or bank-detail collection without a settlement plan.
- Razorpay payments are confirmed twice: by the browser (`/api/orders/:id/confirm`) and by the signed webhook (`/api/razorpay/webhook`). `issueVoucher()` is idempotent – keep it that way.
- Customer pages must not link to `/registrations`; there is no My vouchers page (customers download the voucher image).
- Vouchers are marked used with the merchant's store PIN (`POST /api/vouchers/:id/redeem`), rate-limited. Never return `redeemPin` in customer responses.
- A voucher is issued only in `issueVoucher()` after `confirmPayment()` succeeds. Razorpay payments must match the stored order amount exactly.
- Merchant-only fields (`merchantOffer`, net rates, payout details) must never appear in customer responses. `publicView()` in `server/merchants.js` is the customer shape.
- No bank or UPI details are collected from merchants.
- All state-changing API calls go through the same-origin check in `server/api.js`. Admin endpoints call `requireAdmin()`; merchant endpoints call `await requireDraft(req, db)` (token for one unsubmitted draft; no OTP, no merchant login).
- Escape everything rendered into HTML with `esc()`.
- Log admin actions with `audit()`.

## Data model (SQLite, see `server/db.js`)
- `merchants` – live listings. `data` JSON holds profile, hours, brand, photos and `menu.groups[].sections[].services[]`. Each service has `variants[]` (`{id, label, regularPrice}`), optional `onwards`, `handsOrToes`, `priceOnRequest`, `discountPct` (override) and `merchantOffer`.
- `registrations` – merchant submissions; `data` JSON shape is `emptyDraft()` in `server/registrations.js`. Status: draft → submitted → (changes_requested ↔ submitted) → approved | rejected.
- `orders` – paid service vouchers and free Boost passes (`kind`). `quote` keeps the full server quote at purchase time.
- Schema changes: append a new string to `MIGRATIONS` in `server/db.js` (applied automatically on the next cold start). Never edit an existing migration.
- `uploads` – images stored in D1 as base64 when no R2 bucket is bound (`fileStore()` in `server/worker.js`).

## Design system (public/app.css)
- Colours: cream `#FDF6DF`, yellow `#F7CF46`, ink `#1D1A14`, muted `#6E675A`, line `#EADFBF`, green `#1F9D55`, mint `#E3F4E9`.
- Headings weight 900 with tight letter-spacing; labels 12px/900 uppercase. Emojis are part of the voice.
- “Chunky” elements: `border: 2px solid var(--ink); box-shadow: 4px 4px 0 var(--ink)`.
- Home = the vibe reel (`home()` in `public/app.js`): swipe/spin a coverflow reel of category cards; the centred card sets the headline word, page tint (`TINT`) and the drop card (live deals, or the unlock meter for locked categories). Copy per category lives in `MOOD`.
- Mobile first: customer and merchant pages are max 430px wide. Admin is desktop.

## Ideas not built yet
- Admin screen for Boost campaigns (today: SQL insert, see README).
- Automatic refunds and merchant settlement reports.
- Postgres adapter for running more than one instance.
