# Dragon PRO

Windows desktop railway‑booking assistant. Electron · React · TypeScript · Tailwind CSS · SQLite (sql.js, encrypted at rest).

The interface follows the reference OCEAN layout: a bottom dock of rounded buttons (DRAGON menu, **New Ticket**, **Book Tickets**, **Tokens**, **Settings ▾**, **IRCTC ID**, **Payment**, **History**, plus a clock), and dark translucent navy panels with cyan section headings and bright blue action buttons.

| New Ticket | Run: payment approval | Book Tickets |
|---|---|---|
| ![](docs/screenshots/03-new-ticket.png) | ![](docs/screenshots/10-run-payment.png) | ![](docs/screenshots/04-book-tickets.png) |

## What it does

* **New Ticket**: the journey (From/To with autocomplete, swap, date, Search, Train picker, Class, Quota, Availability), up to 6 passengers, contact/bank/options, booking preferences and ticket configuration, with **CANCEL / SAVE / LAUNCH**.
* **Book Tickets**: every saved configuration. You can Open (launch), Edit, Copy, Delete, Delete All, or Open All.
* **LAUNCH workflow** (12 steps): validate fields → validate journey → availability → passengers → prepare → **human verification (you type it)** → fare summary → **explicit payment approval** → submit → retrieve confirmation from the provider → save → PNR & PDF ticket. Railway status and payment status are tracked separately. If the provider fails after payment, the app requests a refund automatically.
* **Tokens**: a signed (Ed25519) offline licence and application credits, with Check/Refresh/Export/Import and the cleanup actions.
* **Settings ▾**: manual login, network configuration, export/import, clear cache/forms/runs, and application preferences (authorized API, Razorpay keys, backups, updates, password).
* **IRCTC ID**: provider account references only. No passwords or OTPs are stored. Shows connection, health and authorization status, and supports bulk add.
* **Payment**: saved gateway plus backup, and a transactions table with payment status and refund status.
* **History**: search, journey‑date filters, CSV export and PDF ticket download.
* **Countdowns & alerts**: each saved ticket shows when its booking window opens (Tatkal 10:00 IST for AC and 11:00 for non‑AC, the day before the journey; other quotas 08:00 IST, 60 days before). A dock pill counts down to the next one. Dragon raises a reminder a few minutes before opening and again when it opens, and alerts you whenever a run is waiting for verification or payment approval. Alerts use a sound, a Windows notification and a taskbar flash, all configurable in Settings ▾ → Application preferences. Reminders never start a booking.
* **App**: login screen, encrypted local DB, automatic backups, auto‑update from your own website, error logs and version display.

## Compliance by design

Dragon PRO **does not** scrape or automate the IRCTC website. It **never** solves CAPTCHAs and does not use proxies, IP rotation or any anti‑bot evasion. Bookings go through a `RailwayProvider`:

* `SANDBOX` (default) is a full local simulation. Its PNRs start with `SBX`, and they are labelled and watermarked **"not valid for travel"**.
* `AUTHORIZED_API` is a REST client for an API you are authorized to use. See [docs/API_INTEGRATION.md](docs/API_INTEGRATION.md).

## Quick start (developers)

```bash
cd dragon
npm install
npm run dev          # hot-reload renderer + Electron
npm test             # unit tests (vitest)
npm run e2e          # drives the real app with Playwright (Linux: prefix with xvfb-run -a)
npm run dist:win     # Windows installer (on Windows, or Linux with wine)
npm run dist:win:nowine  # Windows installer from Linux/macOS without wine (makensis)
```

Docs: [Setup guide](docs/SETUP.md) · [Database](docs/DATABASE.md) · [API integration](docs/API_INTEGRATION.md) · [Testing report](docs/TESTING.md)
