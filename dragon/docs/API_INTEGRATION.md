# Dragon PRO: API integration

Dragon PRO talks to railways and payment gateways only through two interfaces in `src/main/providers/`. To go live you need an **authorized** railway API, such as an IRCTC‑approved partner/agent API or a licensed aggregator. Until then, use `SANDBOX`.

> Dragon PRO never automates the IRCTC website, never solves CAPTCHAs, and does not rotate IPs or evade rate‑limits. Do not add such code: it violates the IRCTC terms of use and Indian Railways rules.

## 1. Railway provider (`RailwayProvider`, `providers/railway.ts`)

| Method | Purpose |
|---|---|
| `health()` | provider reachability, shown on the IRCTC ID screen |
| `checkAccount(accountRef)` | whether the account is authorized for bookings |
| `searchTrains(from, to, date)` | list of `TrainInfo` |
| `availability(train, from, to, date, cls, quota)` | status string and base fare |
| `prepare(req)` | creates a booking request; may require **human verification** |
| `verifyHuman(requestId, answer)` | passes on what the user typed; returns `{ ok, newChallenge? }` |
| `fare(requestId)` | full fare breakdown |
| `submit(requestId, payment)` | submits after payment; returns status/PNR |
| `bookingStatus(providerBookingId)` | **authoritative** confirmation lookup |

The workflow treats a booking as confirmed only if `bookingStatus()` returns the same PNR as `submit()`.

### Default REST contract (`AuthorizedApiProvider`)
All requests use `Authorization: Bearer <API key>` and JSON bodies. The base URL must use HTTPS.

```
GET  /v1/health                                  → { status: "ok" }
GET  /v1/accounts/{ref}/status                   → { reachable, authorization: "AUTHORIZED"|"NOT_AUTHORIZED"|"EXPIRED", health }
GET  /v1/accounts/{ref}/authorize?redirect_uri=dragon-auth://done
                                                 → provider's own login page; on success redirect to dragon-auth://done?status=ok
GET  /v1/trains?from=&to=&date=                  → TrainInfo[]  { number, name, from, to, departs, arrives, classes[] }
GET  /v1/availability?train=&from=&to=&date=&class=&quota=
                                                 → { train, cls, quota, date, status: "AVAILABLE-0042"|"RAC 3"|"GNWL 12/WL 5"|"NOT AVAILABLE", fare }
POST /v1/bookings/prepare        BookingRequest  → { requestId, humanVerificationRequired, challengeImage? (data URL) }
POST /v1/bookings/{id}/verify    { answer }      → { ok, newChallenge? }
GET  /v1/bookings/{id}/fare                      → { base, reservation, superfast, tatkal, gst, convenience, insurance, total, perPassenger, passengers }
POST /v1/bookings/{id}/submit    { payment: { gateway, paymentId, amount } }
                                                 → { providerBookingId, status: "CONFIRMED"|"RAC"|"WAITLISTED"|"FAILED", pnr, berths[], message? }
GET  /v1/bookings/status/{providerBookingId}     → same shape as submit
```

If your provider's API looks different, change only the `call()` paths and mappers in `AuthorizedApiProvider`. Nothing else in the app needs to change. To use a different provider class, return it from `railwayProvider()` in `src/main/main.ts`.

### Configure
1. Go to **Settings ▾ → Application preferences → Authorized railway API** and enter the base URL and API key.
2. In **IRCTC ID**, add the account with environment `AUTHORIZED_API` and click **Manual login**. The provider's page opens in an isolated window, and Dragon never sees the password or OTP. The window's cookies are cleared when it closes.
3. Install a licence (**Tokens → Import**). Live runs consume 1 credit each.
4. In **New Ticket**, set **Environment** to `AUTHORIZED_API`.

## 2. Payment gateway (`PaymentGateway`, `providers/payment.ts`)

| Method | Purpose |
|---|---|
| `createOrder(amount, receipt)` | creates a gateway order |
| `authorize(order, meta)` | runs only after the user ticks *I authorize a payment* and clicks **Approve & pay** |
| `refund(paymentId, amount)` | called automatically if the booking fails after payment |

### Razorpay (built in)
* `RAZORPAY_UPI`, `RAZORPAY_CARD` and `RAZORPAY_NETBANKING` all use Razorpay Standard Checkout.
* Orders are created with `POST https://api.razorpay.com/v1/orders` (Basic auth, key id plus secret).
* Checkout runs in a sandboxed modal window that loads `checkout.razorpay.com/v1/checkout.js`.
* The response is verified with `HMAC_SHA256(order_id|payment_id, key_secret)` before the payment counts as captured.
* Refunds use `POST /v1/payments/{id}/refund`.
* Use `rzp_test_…` keys first. With live keys, real money moves, and in a typical setup the railway fare is then settled by your authorized provider.

Note: under many authorized agent APIs the provider collects payment itself, for example from an agent wallet. In that case, implement a `PaymentGateway` whose `authorize()` calls the provider's payment endpoint, and keep the explicit approval step.

### Adding a gateway
Implement `PaymentGateway`, add its name to `GATEWAYS` in `src/shared/types.ts`, and return it from `paymentGateway()` in `src/main/main.ts`.

## 3. Sandbox
`SandboxRailwayProvider` produces deterministic trains and availability for any station pair. It generates a human‑readable challenge, computes realistic fares, and simulates a 5 % failure after payment so the refund path is exercised. Sandbox PNRs look like `SBX1234567`. They can never be mistaken for real 10‑digit PNRs, and the PDF is watermarked.
