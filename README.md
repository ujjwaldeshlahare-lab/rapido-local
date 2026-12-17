# Rapido Local

Hyperlocal deals on Rapido. Customers pick a vibe, find salons and spas near them, add services at a Rapido discount, pay a small unlock fee online (₹99–₹199, Rapido's share) and the rest at the store, and download a voucher with a QR code to show there. Merchants register themselves at `/registrations`; the Rapido team reviews and publishes them at `/admin`.

**No npm dependencies.** One Node.js process serves the site and the API, and stores data in a single SQLite file using Node's built-in `node:sqlite`. It runs on any machine or container with Node 22.13 or newer.

## What's inside

| Page | Who | What it does |
|---|---|---|
| `/` | Customers | “I'm in the mood for…” home: swipe or 🎲 spin the vibe reel; the headline, page colour and drop card change with the vibe (top deals if live, an unlock meter with *I want this here* if not), featured free event |
| `/explore?category=salons` | Customers | Category listing with search, chips and listing cards (“FLAT 40% OFF”, “OFFER SOON”, “ENTRY FREE”) |
| `/b/<slug>` | Customers | Business page: brand hero, deal banner, grouped services with options (Short/Medium/Long), cart |
| `/checkout?m=<slug>` | Customers | Server-priced quote, GST line, unlock fee now + amount at the salon, Razorpay checkout |
| `/v/<id>?t=…` | Customers | Voucher: code, QR, paid online / pay at store, “Show at salon”, “Ride there” |
| `/registrations` | Merchants | Landing → mobile number → 6 steps (business, owner, hours, prices & offer, photos, GST & review) → thank-you, then the page resets |
| `/admin` | Rapido team | Registration queue, review with inline edits, pricing table (customer price vs the merchant's own price, unlock fee), approve & publish, request changes, reject; live businesses (settings, **Edit listing** – name, category, photos, services – and **Delete**); vouchers (search, mark redeemed); store PIN per merchant; notify sign-ups; activity log; CSV exports |

Two listing types are supported:

* **Local Pass** (`type: pass`) – paid service deals. The merchant shares a discount % or net rate per service; Rapido sets the customer discount in admin; the margin is the difference.
* **Local Boost** (`type: boost`) – free passes for a campaign (e.g. an event). Shown as the event card on the home page while active (`boost.startsAt` / `boost.endsAt`). Add one directly in the database for now (see *Adding a Boost campaign*).

CaRE Wellness (214 services, flat 40% off, GST 5%) is seeded as the first live merchant. Its address, map location and hours still need to be filled in from `/admin → Live businesses → Edit`.

## Run it locally

```bash
# Node 22.13+ (check with: node --version)
cp .env.example .env        # optional – defaults work for local use
npm start                   # http://localhost:8080 – same code as Cloudflare, on Node's SQLite
npm test                    # 15 tests: pricing + full API journey
```

Local defaults: payments are **mock** (a test payment sheet, no money moves), admin login is `admin` / `admin`. Data goes to `./var/` (delete it to start fresh).

## How pricing works (server-side only)

The browser never sends prices. `server/pricing.js` computes everything from the stored menu:

* Customer price = regular price × (1 − discount %), rounded to the nearest rupee.
* GST = merchant GST rate × discounted subtotal (only for GST-registered merchants; salon services are 5% without ITC since 22 Sep 2025 – confirm per merchant).
* **Unlock fee (paid online, kept by Rapido)**, worked out on the order value before GST:
  * up to ₹1,000 → **₹99**
  * ₹1,001 – ₹1,999 → **10%** (rounded to the rupee)
  * ₹2,000 and above → **₹199**

  Change it with the `UNLOCK_*` vars in `wrangler.jsonc` (no code change).
* Pay at store = total (incl. GST) − unlock fee (`UNLOCK_FEE_MODE=deduct`, default). With `extra` the fee is paid on top and the whole bill is paid at the store. **GST is collected by the merchant at the store.**
* There is no full-payment option and no payouts, so merchants don't share bank or UPI details.
* A service marked *price on request* (e.g. CaRE's Balayage) can't be ordered.

## Customer location

On the first visit the home page asks for the browser location. The header then shows the nearest area (from `AREA_COORDS` in `server/catalog.js`) and every card shows the distance from the customer. Tapping the area lets people use their location again or pick an area. Without permission, the default area (`DEFAULT_AREA`) is used.

## Vouchers

After paying, the voucher page offers **Download voucher**: a PNG with the QR code, code, services and amounts, made in the browser (share sheet on phones, normal download elsewhere, long-press fallback in in-app browsers). This matters because the page may close when the ride ends. There is no “My vouchers” page.

## Redeeming vouchers (store PIN)

Each live merchant gets a 4-digit **store PIN** (shown to them on `/registrations` after approval and to the team in admin → Live businesses). At the store, the customer opens their voucher, taps **Staff: mark as used** and the staff types the PIN. That marks the voucher used so it can't be shown again. Wrong PINs are limited to 5 tries per 15 minutes per voucher. Admin can reissue a PIN (Edit → *Issue a new store PIN*) and can still mark vouchers redeemed from the Vouchers tab.

## Deploy on Cloudflare (GitHub → Cloudflare, recommended)

The app runs as one Cloudflare Worker: pages, API and uploaded photos on one address. Data is kept in **D1** (Cloudflare's database). Once connected, every commit to GitHub goes live by itself in a minute or two.

**1. Put the code on GitHub.** Create a **private** repository called `rapido-local` and upload everything in this folder (GitHub → Add file → Upload files → drag the files and folders in → Commit). Don't upload `.env` or `var/`.

**2. Create the database.** Cloudflare dashboard → **Storage & Databases → D1 SQL database → Create** → name it `rapido-local` → copy its **Database ID**.

**3. Paste the ID.** On GitHub open `wrangler.jsonc` → pencil icon → replace `PASTE-YOUR-D1-DATABASE-ID-HERE` with the ID → Commit.

**4. Connect the repo.** Cloudflare → **Workers & Pages → Create → Import a repository** → connect GitHub → pick `rapido-local`. Leave the build command empty; the deploy command is `npx wrangler deploy` → **Deploy**. The tables and the CaRE Wellness listing are created on the first visit.

**5. Add the secrets.** Worker `rapido-local` → **Settings → Variables and Secrets → Add** → type **Secret**:

| Name | Value |
|---|---|
| `SESSION_SECRET` | a long random string (40+ characters). Never change it later. |
| `ADMIN_PASSWORD` | the /admin password |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay keys (test `rzp_test_…` first, then live). Set `PAYMENTS_MODE` to `razorpay`. |
| `RAZORPAY_WEBHOOK_SECRET` | the secret you type when adding the Razorpay webhook (see *Razorpay* below) |

Then **Deployments → Retry/Redeploy** (or commit anything). Until the first three are set, the site shows a “setup needed” page listing what's missing.

**6. Test** on the `rapido-local.<you>.workers.dev` link: register a salon at `/registrations`, approve it at `/admin`, book a service, then on the voucher tap *Staff: mark as used* and enter the store PIN.

**7. Go live.** Edit the `vars` in `wrangler.jsonc` on GitHub: `NODE_ENV` → `production`, `PAYMENTS_MODE` → `razorpay` (with live keys in the secrets). Add your domain under Worker → **Settings → Domains & Routes**.

Notes
* Not-secret settings live in `wrangler.jsonc` → `vars`; secrets live only in the dashboard. Don't put secrets in the repo.
* Photos are stored in D1 (up to ~1.4 MB each after the browser resizes them). For bigger files, create an R2 bucket `rapido-local-uploads` and uncomment the `r2_buckets` lines in `wrangler.jsonc`.
* The free Workers plan has daily request and CPU limits; use Workers Paid ($5/month) for real traffic.
* Backups: D1 keeps point-in-time history (**D1 → your database → Time Travel**). For a file copy: `npx wrangler d1 export rapido-local --remote --output backup.sql`.
* Deploy from your laptop instead of GitHub: `npx wrangler login`, then `npm run deploy`.

## Other ways to deploy

Everything below runs the **same code** on plain Node (`server/index.js` provides a local database file and serves `public/`). The app keeps one SQLite file and photos in a persistent folder (`/data` in Docker). Run **one instance**.

### Environment

Set these on the host (see `.env.example` for all options):

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` (or `staging` for a test copy) |
| `SITE_URL` | `https://your-domain` |
| `SESSION_SECRET` | long random string – keep it stable |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | your admin login |
| `PAYMENTS_MODE` | `razorpay` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | test keys on staging, live keys in production |

`NODE_ENV=production` refuses to start if the secrets are defaults, the admin password is empty, or Razorpay keys are missing.

### Option A – Docker anywhere (Rapido infra, a VM, Railway, Fly.io)

```bash
docker build -t rapido-local .
docker run -d --name rapido-local -p 8080:8080 -v rapido-local-data:/data --env-file .env rapido-local
```

* **Rapido infrastructure / Kubernetes**: one replica, a PersistentVolumeClaim mounted at `/data`, readiness probe `GET /healthz`, TLS at the ingress.
* **Railway**: new service from the GitHub repo (it builds the Dockerfile), add a Volume at `/data`, set the variables.
* **Fly.io**: `fly launch` (uses the Dockerfile), `fly volumes create data --size 1`, mount it at `/data` in `fly.toml`, `fly secrets set …`.

### Option B – Render (blueprint included)

Push the repo to GitHub → Render → *New → Blueprint* → pick the repo. `render.yaml` creates the web service with a 1 GB disk at `/data` and asks for the secret values. (Persistent disks need a paid instance.)

### Option C – plain Node on a server

```bash
NODE_ENV=production DATA_DIR=/var/lib/rapido-local PORT=8080 node --disable-warning=ExperimentalWarning server/index.js
```

Run it under systemd or PM2 and put Nginx/Caddy in front for HTTPS.

### Staging copy

Deploy a second instance with `NODE_ENV=staging`, its own `/data` volume, `PAYMENTS_MODE=razorpay` with **test** keys (or `mock`). Do a couple of test bookings there and redeem one with the store PIN before going live.

### Merchant registration

Any local business (salons, cafés, gyms, clothing, eyewear, footwear, pets, jewellery, gaming, clinics, classes) registers at `/registrations` with just a mobile number – no OTP, no login. They type items and prices (or paste a list, or upload rate-card photos) with one discount for everything. The draft is saved on that phone so they can stop and continue; after **Submit** the page resets and the draft is locked. The phone number isn't verified – call to confirm before approving (admin shows possible duplicates). Store PINs are shared by the Rapido team from *Live businesses*.

### Brand logo

The official Rapido pill logo is at `public/assets/brand/rapido-logo.png` and is used in every header and on downloaded vouchers (if the file is missing, a text wordmark shows).

### Razorpay

Customers pay the unlock fee through Razorpay Checkout. **Live mode only works on websites registered in your Razorpay account** (Account & Settings → Website and app details) – add the site's domain there, or payments fail with “website does not match registered website(s)”. The server creates the order for the exact amount, checks the payment signature, then asks Razorpay that the order is paid with a captured payment of exactly that amount before issuing a voucher.

**Webhook (required for live):** Razorpay Dashboard → Account & Settings → Webhooks → Add new webhook
* URL: `https://<your-site>/api/razorpay/webhook`
* Secret: any long random string – add the same value as the `RAZORPAY_WEBHOOK_SECRET` secret in Cloudflare
* Events: `payment.captured` and `order.paid`

The webhook issues the voucher even if the customer's page closes right after paying (e.g. the ride ends). Use test keys (`rzp_test_…`) first; switch to live keys after a test payment works end to end.

### Backups

```bash
DATA_DIR=/data sh scripts/backup.sh /backups   # consistent copy of the database + uploads
```

Run it daily (cron) and copy the folder off the machine.

## Going-live checklist

- [ ] CaRE Wellness: address, Maps link, coordinates, opening hours (admin → Live businesses → Edit)
- [ ] CaRE: confirm 5% GST from an invoice and the real Balayage price (currently “price on request”)
- [ ] Merchant terms link (registration step 6) and customer offer terms text
- [ ] Refund/cancellation process (refunds are done in the Razorpay dashboard for now)
- [ ] Finance: confirm GST treatment of the unlock fee (Rapido's fee) vs the at-store amount
- [ ] Merchant terms: the unlock fee is taken off the customer's bill at the store
- [ ] Set `SUPPORT_PHONE` / `SUPPORT_EMAIL` in `wrangler.jsonc` (shown to customers for help and refunds)
- [ ] Privacy notice for customers (phone number, location) and final merchant terms reviewed by legal
- [ ] Rotate `SESSION_SECRET` if it was ever shared
- [ ] Clear test data: D1 console → `DELETE FROM orders WHERE gateway = 'mock';`
- [ ] Share each merchant's store PIN with the front desk
- [ ] Razorpay live keys + webhook, `NODE_ENV=production`, strong admin password, custom domain
- [ ] Share each salon's store PIN (admin → Live businesses) on WhatsApp
- [ ] Replace `RIDE_LINK_TEMPLATE` with a Rapido deep link when available
- [ ] Backups (D1 Time Travel, or a scheduled `wrangler d1 export`)

## Adding a Boost campaign (free passes)

Insert a merchant with `type = 'boost'` (one-off SQL; an admin screen can come later). On Cloudflare run it in **D1 → rapido-local → Console**:

```sql
INSERT INTO merchants (id, slug, type, status, category, data, part_pct, tax_status, created_at, updated_at)
VALUES ('m_event1', 'my-event', 'boost', 'live', 'education', json('{
  "name": "My Event 2027", "tagline": "Explore your future. All in one place.",
  "lat": 12.998, "lng": 77.592,
  "boost": {"dateText": "10–11 Jan", "dayText": "Saturday & Sunday", "timeText": "9 AM – 5 PM",
            "venue": "Palace Grounds", "venueDetail": "Gate 9, Bengaluru", "audience": "Students & parents",
            "audienceOptions": ["Student", "Parent", "Both"],
            "startsAt": "2026-12-20T00:00:00+05:30", "endsAt": "2027-01-11T18:00:00+05:30"},
  "menu": {"groups": []}
}'), 100, 'unregistered', datetime('now'), datetime('now'));
```

## Project layout

```
wrangler.jsonc     Cloudflare Worker settings (D1 database, vars)
server/            no npm dependencies
  worker.js        Cloudflare Worker entry: pages, /api, /uploads, first-run setup
  index.js         runs worker.js on Node for local use / Docker (SQLite file + public/)
  api.js           all JSON endpoints (public, merchant, admin)
  pricing.js       quotes, GST, part payment – the only place prices are computed
  registrations.js registration draft cleaning, validation, auto-checks, conversion to a merchant
  merchants.js     merchant read models (listing card, public business page)
  payments.js      Razorpay + mock gateway
  db.js            schema + migrations (D1 / SQLite), async query helpers
  catalog.js       categories, service groups, areas
  seed.js          CaRE Wellness seed
public/            front end (plain ES modules, no build step)
  app.css          design system – colours, type, components
  app.js, card.js  customer app
  register.*       /registrations
  admin.*          /admin
  qr.js            QR code generator
data/seed/         CaRE Wellness menu (214 services)
tests/             node:test – pricing and full API journey
```

See `AGENTS.md` for conventions when changing the code (also used by Codex).
