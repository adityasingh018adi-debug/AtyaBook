# Dragon PRO: Testing report

**Build:** v1.0.0 · Electron 33.2.1 · Node 22 · tested 2026‑12‑01 on Linux x64 (Xvfb). The Windows installer was built with `dist:win:nowine`.

## Summary
| Suite | Result |
|---|---|
| TypeScript typecheck (main + renderer) | ✅ 0 errors |
| Unit / integration tests (`npm test`, vitest) | ✅ **23 / 23 passed** |
| End‑to‑end UI tests (`npm run e2e`, Playwright driving the real Electron app) | ✅ **14 / 14 passed** |
| Windows packaging | ✅ `Dragon-PRO-Setup-1.0.0.exe` (85 MB NSIS, x64), `latest.yml`, exe icon and version info stamped |

## Unit / integration tests (`tests/unit/core.test.ts`)
| Area | What is verified |
|---|---|
| Encryption | AES‑GCM round trip; a wrong key is rejected |
| Database | encrypted file has no plaintext passenger names; reopens; backup rotation keeps N files; wrong key fails |
| Login | create, verify, wrong password, change password, single admin |
| Tickets | save, update, duplicate, delete, delete all, passenger memory |
| Accounts / secrets | no password field; duplicate rejected; API key never appears in export |
| Export / import | round trip into a fresh DB; foreign files rejected |
| Cleanup | cache (TTL), drafts, completed runs only |
| Settings | rejects non‑HTTPS API and malformed proxy |
| Validation | stations, date window (past / >60 days), mobile, names, ages, Tatkal ≤4, Senior Citizen age, launch‑only fields |
| Licence | signed install, tamper rejected, credits consumed to zero, expired licence |
| Payments | Razorpay HMAC signature verification; secrets redacted in logs |
| **Workflow** | full run: wrong answer → new challenge → correct → fare → approval → `SBX` PNR, CONFIRMED/PAID, history and payment rows |
| | payment declined → nothing charged, nothing booked |
| | provider failure after payment → FAILED, **automatic refund**, PNR null |
| | gateway decline → retry → success |
| | confirm‑only and waitlist → stops **before** payment |
| | fare > max permitted fare → stops before payment |
| | unknown account / train not on route → fails at journey validation |
| | cancel during verification → NOT CHARGED |
| | live (non‑sandbox) run without a licence → blocked |

## End‑to‑end tests (`tests/e2e/smoke.mjs`)
| Check | Result |
|---|---|
| First run: create administrator | PASS |
| IRCTC ID: add and authorize sandbox account | PASS |
| Payment: save method | PASS |
| New Ticket: search, swap, select train, availability, 2 passengers, save | PASS |
| New Ticket: validation blocks bad input | PASS |
| Book Tickets: list, duplicate, delete | PASS |
| Launch: full workflow (verification → payment needs the checkbox → PNR) | PASS |
| History: booking saved, search works | PASS |
| Payment: transaction recorded with separate refund status | PASS |
| Tokens screen | PASS |
| Settings dropdown, Clear cache, Preferences save, Network | PASS |
| DRAGON menu: About/version, Error logs, Backups | PASS |
| Lock, wrong password rejected, log back in | PASS |
| Restart: data persisted encrypted (no plaintext) and reloads | PASS |

Screenshots from the run are in `docs/screenshots/`.

## Not covered by automated tests (manual follow‑up)
* **Installer on real Windows.** It was built on Linux and could not be executed there because there is no working wine. Check installation, the desktop/start‑menu shortcuts, uninstall, and DPAPI key protection on Windows 10/11.
* **Auto‑update.** This needs a published GitHub Release, and a public repo or a generic update server (see SETUP §3).
* **Razorpay live/test checkout.** This needs your Razorpay keys. Signature verification is unit‑tested.
* **AuthorizedApiProvider.** This needs a real authorized API. The REST contract is documented in API_INTEGRATION.md.
* **PDF ticket save dialog.** The native dialog cannot be automated. The rendering code path is shared with the History screen.

## How to rerun
```bash
npm run typecheck
npm test
xvfb-run -a npm run e2e     # Linux; on Windows: npm run e2e
```
