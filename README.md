# MAM drop

Digital asset downloader with a lime/black neo-brutalist frontend and a full-featured admin console. Runs immediately in a **local Demo Sandbox** (no Firebase needed) and in **Live Firebase** mode once `public/config.js` is configured.

## 1. Quick preview / உடனே பார்க்க

From this folder run:

```sh
npm run dev -- --port 8080
# or plain Python:
python -m http.server 8080 --directory public
```

Open `http://localhost:8080`:

- **Home page** automatically signs you into a **Demo User** with credits so Paste, Download, Bulk drop and CSV export work immediately.
- Click **Account → Switch to Demo Admin**, then **Admin panel** (or open `admin.html` directly and click **Switch to Demo Admin**).
- Built-in promo codes to try: **`MAM10`** (+5 credits) and **`FESTIVE`** (+3 credits).
- Demo data is stored in your browser's `localStorage` and shared across tabs. Click **Reset data** (bottom-left pill) to restore the seed data.

## 2. What's included

### Frontend (`public/index.html`, `public/app.js`)
- **Brand:** MAM drop throughout.
- **Sign in / Sign up:** Email + password, Google sign-in, password reset, email verification prompt, demo login switcher when Firebase is not configured.
- **Single link drop:** URL validation, Paste, Clear, drag & drop text or `.txt` link files, Ready-to-download ticket button + copy ticket link.
- **Bulk drop:** Up to 25 links at once, processed in order, live per-link status and save buttons, duplicate/credit checks before spending.
- **Credit packs & promo codes:** Dynamic pack cards from Site settings, promo redemption box (home + modal), Telegram link or order message copy, fallback support ticket button.
- **Account modal:** Credit balance, trial status, searchable download history, **CSV export**, support ticket submission and live admin replies, email verification resend, sign out, Admin panel link (admins only).
- **Dynamic site controls:** Announcement banner (dismissible), maintenance mode notice and pause, pricing text, Telegram/support email from `settings/public`.
- **Content sections:** How it works, Pricing, FAQ accordion, Terms and Privacy dialogs.

### Admin console (`public/admin.html`, `public/admin.js`)
- **Overview:** 8 live KPI cards (users, circulating credits, total/today downloads, bans, active promos, open tickets, admins), 7-day download bar chart, top downloaders.
- **Users:** Search, filters (active/admins/banned/with credits/zero credits/unused trial), sort, pagination, per-user credit/trial/ban actions, **bulk add credits / ban / unban**, promote/demote roles (self-change and last-admin protection), user detail modal with per-user downloads, **Users CSV export**.
- **Downloads & refunds:** Global search, status and date filters, pagination, **CSV export**, **Refund 1 credit** (credits the user, clears the duplicate-link lock, marks entry `Refunded`).
- **Promo codes:** Create code with credit amount, max redemptions, optional expiry date, note, active toggle; pause/activate, copy, delete.
- **Support inbox:** Filter by status, reply to tickets (user sees the reply in Account → Support tickets), close/reopen tickets.
- **Site settings:** Announcement text + toggle, maintenance mode, sign-up bonus toggle + credit amount, Pro pack credits/price text, custom text, Telegram URL, support email.
- **Audit log:** Every admin action is logged to `auditLogs` with admin email, target, details and timestamp. Filterable and CSV-exportable.

## 3. Live Firebase setup

1. Create a Firebase project. Enable **Email/Password** and **Google** in Authentication. Add your hosting domain (and `localhost`) under Authorized domains. Create the default **Realtime Database** in `us-central1`. Enable billing for Cloud Functions and set budget alerts.
2. Register a Web App and paste its config into **`public/config.js`** (including exact `databaseURL`). Optional fallback `telegram` and `supportEmail` values can be set there too — Admin → Site settings overrides them in RTDB.
3. Install Node.js 22 and Firebase CLI, then run from this folder:

```sh
npm install -g firebase-tools
firebase login
firebase use --add
npm ci --prefix functions
npm test --prefix functions
firebase functions:secrets:set ASSET_TOKEN --project PROJECT_ID
```

4. Create **`functions/.env`** for your authorized download provider:

```
ASSET_API=https://api.example.org/prepare
ASSET_HOST=files.example.org
```

5. Deploy rules and functions, then publish hosting (or publish `public/` to Cloudflare Pages / Netlify / GitHub Pages):

```sh
firebase deploy --only database,functions,hosting --project PROJECT_ID
```

6. Create your account on the site, verify email, then in Firebase Console → Realtime Database → `users` → **YOUR_UID** set `role` to `"admin"`. Refresh `admin.html`.

## 4. Authorized download API contract

`functions/index.js` `processDownloadLink(url)` POSTs `{"url":"..."}` to `ASSET_API` with `Authorization: Bearer ASSET_TOKEN`. It expects `200 {"downloadUrl":"https://files.example.org/ticket/..."}` within 20s, and requires the returned host to match `ASSET_HOST` exactly (`https:` only). Serve files with `Content-Disposition: attachment` and expiring single-use tickets. If the provider fails or is unconfigured, no credit is spent.

## 5. Data & security notes

- **Client writes are blocked** (`.write: false` everywhere in `firebase-rules.json`). All mutations run inside Cloud Functions with admin-role and ban checks.
- Public config lives in `settings/public` (world-readable): announcement, maintenance, Telegram URL, support email, signup bonus and pricing labels only. Never put API keys or secrets there.
- `promoCodes` and `auditLogs` are admin-read only. `tickets/{uid}` is readable by that user or an admin.
- Promo redemptions enforce active status, expiry, max redemptions and one redemption per user inside an RTDB transaction.
- Maintenance mode blocks new downloads in both `download` (server) and UI; admins can toggle it from Admin → Site settings.
- Firebase Auth sign-ups are not handled by this project. Cloud Functions deployment requires a billing-enabled Firebase project.

## 6. Tests

```sh
npm test --prefix functions
```

Covers credit spend/idempotency, trial lock/unlock, ban/role guards, URL validation, promo normalization/limits/expiry, refunds and settings sanitization.
