# ESB Brand — Internal Operations Platform

The internal system for **ESB Brand** and its branches: Derma Aesthetics & Pharmaceuticals, Skincare Kitchen, Rejuvenating Spa & Aesthetics and Dental Clinic. The Skin Institute is switched off for now; its code and records are kept (see `src/lib/branches.js`). Staff use it every day for the calendar, front desk and POS, clients, WhatsApp inbox, rosters, rooms, inventory, memberships, marketing, reports and settings, plus a page for each branch.

It runs as **desktop software** for Windows and Mac, and in a web browser. Both work **online and offline**.

It is one **Next.js** application (Node.js):

- **Web app** (`app/` + `src/`): one route per screen in `app/`; the screens live in `src/views/`, shared components in `src/components/`. Each person signs in with their own account.
- **API** (`app/api/[...path]/route.js` → `server/`): sign-in, data, permissions, manager PINs and background jobs. It runs as a Next.js route, so it works on **Vercel** as well as on any Node server.
- **Database**: **Postgres** when `DATABASE_URL` is set (Vercel: Neon, Supabase…); otherwise a local SQLite file (`data/spa.db`), so a laptop needs no setup.

Open screens check for changes every 3 seconds, so what one person saves appears on everyone else's screen almost at once.

## Run it

Requires Node 22.13 or newer (locally it uses Node's built-in SQLite).

```bash
npm install
npm run dev        # http://localhost:3000
```

The first start creates the database with sample data (65 days of history and 10 days ahead).

| Command | What it does |
|---|---|
| `npm run dev` | Development with hot reload (`PORT`, default 3000) |
| `npm run build` | Builds for production (into `.next/`) |
| `npm start` | Serves the production build (`PORT`, default 3000) |
| `npm run build-and-start` | Both of the above |
| `npm run desktop` | Opens the desktop app from the code |
| `npm run desktop:mac` / `npm run desktop:win` | Makes the installers in `dist/` |
| `npm run reset-db` | Deletes the local SQLite database; the next start creates fresh sample data |

### Desktop app

Built with Electron (`desktop/`). It carries its own server, so every screen opens without internet. On first start it asks where the data lives:

- **On this computer**: a database file on that computer only. It starts with the sample data. A backup is kept for each of the last 14 days, and **File → Save a backup** makes one anywhere.
- **On the ESB server**: shared with every branch. The server must run this version or newer.

The installers are not signed with an Apple or Microsoft certificate, so both systems warn the first time they are opened.

### Working offline

After someone has signed in once on a device, it keeps an encrypted copy of what they are allowed to see (unlocked by their password, for up to 7 days). Bookings, sales, clients, tasks and clock-ins made offline wait on that device and are sent, in order, when the connection returns. Each change has a key, so the server saves it once even if it is sent twice. If the server refuses one (for example, the time was taken meanwhile), the button at the top turns red and explains why.

Some things need a connection: anything needing a manager PIN, staff accounts, settings, campaigns and closing commissions (`ONLINE_ONLY` in `src/store/offline.js`). Offline support is on in production builds only, not with `npm run dev`.

### Demo accounts

In demo mode (the default) every account uses the password **`spa-demo-2026`**, and the sign-in page lists them. Approval PINs: manager **2468**, owner **1357**.

| Role | Email |
|---|---|
| Owner | adaeze@rejuvenatingspa.ng |
| Spa Manager | funmi@rejuvenatingspa.ng |
| Front Desk | blessing@rejuvenatingspa.ng, joy@rejuvenatingspa.ng |
| Therapist | tolu@ (and ifeoma, daniel, chiamaka, aisha, kemi, grace) |
| Spa Attendant | sade@, musa@ |
| Inventory Officer | emeka@ |
| Accountant | bisi@ |

### Deploy on Vercel

Vercel can't keep files between requests, so the app needs a hosted Postgres database there:

1. Import the GitHub repository in Vercel (framework: Next.js; no other settings needed).
2. In the project, open **Storage → Create Database → Neon (Postgres)** and connect it to the project. This adds `DATABASE_URL` to the environment. Any Postgres works: set `DATABASE_URL` yourself for Supabase or another provider.
3. Redeploy. The first request creates the tables and the sample data (about 2 seconds).

Without a database the app shows “No database is connected” instead of the sign-in page. For real use, also set `DEMO=0`, `OWNER_EMAIL` and `OWNER_PASSWORD` **before the first request** (see below): in demo mode the sign-in page lists every account and its password.

### Going live

Start once with your own owner account and no demo logins:

```bash
npm run build
DEMO=0 OWNER_EMAIL=you@yourspa.ng OWNER_PASSWORD='a-long-password' npm start
```

(On Vercel, add the same three as Environment Variables.)

Then, in **Settings → Users & roles**, add each staff member with a password, and give managers a 4-digit approval PIN. With `DEMO=0` every account except the owner gets a random password until you set one, and the sign-in page shows no demo hints. Serve it over HTTPS (Vercel does this for you); the session cookie is marked `Secure` when the request is HTTPS. Back up the database every day (Neon keeps point-in-time history; locally, copy `data/spa.db`).

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` (or `POSTGRES_URL`) | — | Postgres connection string. Required on Vercel |
| `DB_FILE` | `data/spa.db` | Local SQLite file, used when there is no `DATABASE_URL` |
| `PORT` | 3000 | HTTP port (local) |
| `DEMO` | `1` | `0` turns off sample logins and the reset button |
| `OWNER_EMAIL`, `OWNER_PASSWORD` | — | Owner account on the first start when `DEMO=0` |
| `DEMO_ROLLOVER` | off | `1` rebuilds sample data each new day (demo kiosks only) |
| `CRON_SECRET` | — | Lets Vercel Cron call `/api/cron` at 8 am Lagos time to send the day's follow-ups |
| `TERMII_API_KEY`, `TERMII_SENDER_ID` | — | SMS follow-ups through Termii (sender ID defaults to `ESBBrand`) |
| `RESEND_API_KEY`, `EMAIL_FROM` | — | Email follow-ups through Resend, e.g. `EMAIL_FROM="ESB Brand <hello@esbbrand.ng>"` |

Without SMS or email keys, follow-ups are still worked out every day but are marked **“recorded, not sent”** in Marketing → Outbox and on the client's message history.

## How it works

**Every change is a named action.** `src/store/actions.js` defines every action (`booking.create`, `sale.checkout`, `stock.adjust`, `staff.save` and about 60 more), with the permission it needs and any manager approval. The browser calls `POST /api/actions/:name`. The server then:

1. checks the signed-in user's role against the permission matrix (`src/lib/permissions.js`);
2. asks for a manager PIN when a rule requires one: discounts above the front-desk limit, refunds above ₦10,000, cash-up sign-off. The PIN is checked on the server, never in the browser, and the approver is recorded in the audit log;
3. locks the database, catches up with anything other servers saved, and runs the action against the latest data in one uninterrupted step. Two front-desk screens can never book the same therapist, room or time, even when Vercel sends them to different servers;
4. saves only the records that changed in a single transaction, writes the audit log, and records the change so every open screen picks it up within 3 seconds.

**Prices come from the server.** At checkout the browser shows a preview, but the server re-prices the bill from the catalog, promo codes and stock before it saves. A changed price in the browser has no effect.

**Each role receives only its own data** (`server/redact.js`):
- Password and PIN hashes never leave the server.
- Therapists see full profiles only for their own clients, and only their own sales.
- Only roles with that access receive the audit log, the WhatsApp inbox, expenses and cash-ups.
- Leave and swap requests are visible only to the people involved and to approvers.

**Accounts.** Passwords and PINs are hashed with scrypt. Sessions use an HttpOnly cookie, last 12 hours and extend while in use.
- 6 wrong passwords lock that email for 15 minutes; 5 wrong PINs lock approvals for 10 minutes.
- Disabling a user, or setting them a new password, signs them out on every device at once.
- Anyone can change their own password from the name menu.

**Background jobs** (checked on requests, at most every 20 s):
- Release unpaid online holds after the hold time (default 10 minutes); the slot reopens and the next person on the waitlist is marked “Slot open”.
- Optionally mark no-shows after the grace period (Settings → Business rules).

## What's in it (mapped to the spec)

| Spec section | Where |
|---|---|
| 5.1 Booking & calendar engine | **Calendar** has therapist, room and week views. A booking is accepted only when the therapist is qualified and rostered, a suitable room is free, and so is the clean-up buffer. Also: drag-and-drop with clash blocking, couples bookings, blocked time, the waitlist, deposits with timed payment holds, the status flow, no-show rules. |
| 5.2 CRM | **Clients**: one profile across every branch. Each client's usual gap between visits is learned from their history and puts them in a group: Regular, New, Due or At risk. Also: profile, preferences, role-based health data, visit and purchase history, message log, referrals, duplicate checks, marketing consent per channel, CSV export. |
| Loyalty | Points on every naira in any branch. Silver, Gold and Platinum tiers from 12-month spend (Gold ×1.25 and Platinum ×1.5 points), plus bonuses for every 10th visit, for referrals and for trying a new branch. Points are redeemed at the till and taken back on refunds; each client has a points history. Thresholds and bonuses are in Settings → Business rules. |
| Follow-ups | Every morning: a thank-you the day after a visit, a reminder the day before a booking, a “time for your next visit” when a client is due, a birthday treat (code BDAY15) and a win-back offer (code WELCOMEBACK) when a client goes quiet. They go by SMS and email to clients who agreed. **Marketing → Call list** gives staff the due and at-risk clients to phone, and records how each call went. |
| Clinical records | **Derma** (and each client's Treatments tab): consent forms valid for a year, progress notes with weight and waist for the weight-loss programme, and follow-up dates. A drip or injection can't start without a valid consent form. |
| Client progress | **Client Progress** (and each client's Treatments tab): a treatment plan has a goal, a number of sessions and the days between them. Each note on the plan counts as a session and can carry a severity score (0–10) or weight, which draws the chart. Before/after photos need the client's agreement and a connection, are stored apart from the shared data, and are never kept on the device. Therapists see only clients they treat; front desk, sales and HR see none of it. |
| Equipment | **Rooms & Facilities → Equipment**. Services list the machines they need, and a slot is offered only when one is free. |
| Branches | **Skincare Kitchen**: sales by skin concern. **Skin Institute** (switched off for now): course intakes with start dates and seats, and a full intake can't be overbooked. **Dental Clinic**: patient files and appointment requests taken before opening. On opening, the hired dentist gets a bookable staff account. |
| 5.3 Front desk & POS | **Front Desk** covers arrivals and check-in (locker, robe, intake). The bill takes services, retail, gift cards and tips; payments can be split across cash, card, transfer, online, gift card, credits or points. Also: promo codes, PIN-approved discounts, receipts, the rebook prompt, refunds with reason codes, and cash-up with variances. |
| 5.4 Catalog | **Services & Pricing**: the owner adds and edits services; a manager proposes prices for the owner to approve. Every price change is audited. |
| 5.5 Staff | **Staff & Rosters** covers the roster editor, leave and shift-swap approvals, and the commission engine with payroll export. Users and permissions are under **Settings**. |
| 5.6 Rooms | **Rooms & Facilities** has the live status board, turnover checklist, wet-area logs with alerts, maintenance tickets, and opening and closing checklists. |
| 5.7 Inventory | **Inventory**: one stock count shared by the desk and treatments. Treatment recipes deduct back-bar stock automatically. Also: products, adjustments, cycle counts, auto-drafted purchase orders with manager approval, partial deliveries. |
| 5.8 Packages, memberships, gift cards | **Memberships & Gifts**: plans, credits, pause and resume, failed-payment retry, gift cards and their liability. |
| 5.9 Marketing | **Marketing**: follow-ups with an outbox, the daily call list, campaigns to segments (opt-outs excluded), promo codes, NPS follow-up. |
| 5.10 / 11 Finance & KPIs | **Dashboard** and **Reports**: every Section 11 KPI, revenue breakdowns, a P&L with recorded expenses, CSV export. |
| 5.12 Settings & audit | **Settings**: business rules, users and roles, templates, integrations, the audit log, server-side JSON export. |

## Code map

```
desktop/                    the Windows and Mac app
public/sw.js                keeps the screens on the device for offline use
app/api/[...path]/route.js  the API's Next.js entry point
server/
  api.js          every API route, background jobs, first-run setup
  engine.js       in-memory state, saving with a database lock, catching up between servers
  db.js           Postgres (Vercel) and SQLite (local) storage
  auth.js         password/PIN hashing, sessions, attempt limits (stored in the database)
  redact.js       what each role is allowed to receive
  messaging.js    sends queued follow-ups (Termii SMS, Resend email)
src/
  store/actions.js   every data change, with its permission and approval rules (runs on the server)
  store/store.jsx    sign-in, live state, run(action), the PIN prompt
  store/offline.js   the encrypted copy on the device and the queue of unsent work
  lib/replay.js      keys that make each change save only once
  store/patch.js     applies server patches in the browser
  lib/availability.js booking engine: clashes, equipment, consent warnings, slot finding
  lib/crm.js          visit rhythm, segments, tiers and bonuses, follow-up planner, call list
  data/system1.js     adds CRM, loyalty, clinical, equipment, intake and dental records to any database
  lib/permissions.js  role × capability matrix (Section 4.2)
  lib/selectors.js    KPIs, revenue series, alerts
  data/seed.js        sample data for demo mode
  data/esb.js         ESB Brand: the branches and their records (also upgrades older databases)
  views/, components/ screens
```

## Not yet connected

These are shown in **Settings → Integrations** but are not wired to real services:
- Paystack payments and webhooks;
- the WhatsApp Business Platform. Buttons that say WhatsApp open it with the message typed (`src/lib/whatsapp.js`); staff press send there. SMS and email follow-ups are sent once the Termii and Resend keys are set;
- two-factor sign-in for the owner and managers.
