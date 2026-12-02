# Dragon PRO: Database structure

* **Engine:** SQLite 3 compiled to WebAssembly (`sql.js`). It needs no native modules, so one build works on every Windows machine.
* **At rest:** the entire database image is encrypted with **AES‑256‑GCM** (`DRGN1 | iv(12) | tag(16) | ciphertext`). The 256‑bit key is random per installation and is stored in `dragon.key`, protected by **Windows DPAPI** (Electron `safeStorage`).
* **Writes:** writes are debounced (250 ms) and atomic: the app writes `dragon.db.enc.tmp` and then renames it.
* **Schema version:** `meta.schema_version` (currently `1`). Migrations run in `AppDatabase.migrate()` (`src/main/db.ts`).

## Tables

### `users`: local login
| column | type | notes |
|---|---|---|
| id | INTEGER PK | |
| username | TEXT UNIQUE | |
| pass_hash | TEXT | scrypt(64) hex |
| salt | TEXT | 16 random bytes hex |
| created_at, last_login | TEXT | |

### `tickets`: saved ticket configurations (Book Tickets)
| column | type | notes |
|---|---|---|
| id | INTEGER PK | |
| ticket_name, from_stn, to_stn, journey_date, train, cls, quota | TEXT | indexed copies of key fields for listing |
| config_json | TEXT | full `TicketConfig`: passengers, gateways, toggles, environment, engine, mode |
| status | TEXT | `SAVED` · `RUNNING` · `BOOKED` · `FAILED` |
| created_at, updated_at | TEXT | |

### `passengers_master`: remembered passengers (the "Add saved passenger" picker)
`id, name, age, gender, berth, food, used_count`, with UNIQUE(name, age, gender).

### `provider_accounts`: IRCTC ID screen (no passwords)
| column | notes |
|---|---|
| account_ref UNIQUE | user ID / account reference |
| display_name | optional label |
| environment | `SANDBOX` / `AUTHORIZED_API` |
| status | `ACTIVE` / `INACTIVE` |
| authorization | `NOT_AUTHORIZED` / `AUTHORIZED` / `EXPIRED` |
| last_check, health | latest health check result |

### `payment_methods`
`id, gateway, backup, active` (only one row is active at a time).

### `payments`: payment transactions (kept separate from railway status)
| column | notes |
|---|---|
| gateway | `SANDBOX`, `RAZORPAY_*` |
| txn_ref | gateway order id, replaced by the payment id after capture |
| booking_ref | provider booking request id |
| amount | INR |
| status | `CREATED` · `AUTHORIZED` · `CAPTURED` · `FAILED` · `CANCELLED` |
| refund_status | `NONE` · `PENDING` · `REFUNDED` |

### `bookings`: History
| column | notes |
|---|---|
| booking_id UNIQUE | provider booking id |
| ticket_name, account_ref, from_stn, to_stn, train, journey_date, passengers | |
| pnr | **only the value returned by the provider's status lookup**; NULL on failure |
| fare, gateway | |
| booking_status | `CONFIRMED` · `RAC` · `WAITLISTED` · `FAILED` |
| payment_status | `PAID`, `REFUNDED`, `REFUND PENDING`… |
| environment | `SANDBOX` rows are labelled "TEST · NOT VALID" in the UI and on the PDF |
| ticket_json | berth allocation, fare breakdown and passengers, used to render the PDF ticket |

### `runs`: launch run logs
`run_id UNIQUE, ticket_name, status, log_json, started_at, finished_at`. Removed by **Clear runs** (completed/failed/cancelled only).

### `kv`: settings, secrets, licence
| key | value |
|---|---|
| `settings` | `AppSettings` JSON |
| `secret.authorizedApiKey`, `secret.razorpaySecret` | never sent to the renderer or exported |
| `license`, `license.used` | signed licence and consumed credits |

### `cache`: short‑lived provider responses (train search, 10 min TTL). Removed by **Clear cache**.
### `drafts`: unsaved New Ticket form autosave. Removed by **Clear forms**.

## Export format (Settings → Export)
A JSON object `{ app: "Dragon PRO", format: 1, tickets, passengers, accounts, paymentMethods, bookings, payments, settings }`. Secrets are never included. The export does contain passenger names and ages, so store export files safely.
