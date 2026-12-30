# E-Ticketing & Payment Simulation Platform

Sells three ticket types, simulates card and QR payments, and records every payment in a double-entry ledger.

**Status:** the foundation (Phase 0), the three services (Phases 2 to 4) and the shop (Phase 5) are complete. Customers can choose tickets, pay by card or QR and get a receipt, and every payment is recorded in the ledger. The backoffice and the public deployment do not exist yet. Progress follows the roadmap in the [architecture plan](docs/stage-1-architecture-plan.md#16-phased-implementation-roadmap).

| Part | Stack | Folder |
|---|---|---|
| Ticket Service | C# / .NET 10 | `services/ticket-service` |
| Payment Service | Node.js 24 / TypeScript | `services/payment-service` |
| Ledger Service | Python 3.13 / FastAPI | `services/ledger-service` |
| Web | React / TypeScript | `web` |
| Browser tests | Playwright | `e2e` |

## Run locally

You need Docker, and `openssl` for generating secrets.

```bash
./scripts/setup-env.sh
```

```bash
docker compose up --build -d
```

Open <http://localhost:8088>. To check that everything works:

```bash
./scripts/verify-stack.sh
```

This tests health, routing, database isolation and data persistence. It restarts the local database container once.

## Web pages

| Page | Purpose |
|---|---|
| `/` | Choose tickets |
| `/checkout/{orderId}` | Pay by card or QR before the hold ends |
| `/confirmation/{orderId}` | Receipt with transaction ID, reference and time |

Every page survives a refresh in the same browser tab. Do not enter a real card: the form offers a test card.

The API types in `web/src/api/generated` come from `contracts/`. After an API change, run `npm run types` in `web`. For work on the pages, `npm run dev` uses the services of the running stack.

## Ticket Service API

| Request | Purpose |
|---|---|
| `GET /api/ticket-types` | Prices and available tickets |
| `POST /api/orders` | Hold tickets for 10 minutes. Needs an `Idempotency-Key` header with a UUID |
| `GET /api/orders/{orderId}` | Order status. Needs the checkout token |
| `POST /api/orders/{orderId}/payment` | Start payment. Needs the checkout token. |
| `POST /internal/payment-events` | Payment result, for the Payment Service only |

Amounts are in fils, so 10000 is 100.00 AED. The full description is in [contracts/ticket-service.json](contracts/ticket-service.json).

```bash
curl -s http://localhost:8088/api/orders -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" -d '{"items":[{"code":"GOLD","quantity":2},{"code":"VIP","quantity":1}]}'
```

## Payment Service API

| Request | Purpose |
|---|---|
| `POST /api/payments/{paymentId}/confirm` | Pay. Needs the checkout token and an `Idempotency-Key` header with a UUID |
| `GET /api/payments/{paymentId}` | Payment status. Needs the checkout token |
| `PUT /internal/payments/by-order/{orderId}`, `POST /internal/payments/{paymentId}/cancel` | Register and cancel, for the Ticket Service only |
| `GET /internal/transactions`, `GET /internal/summary` | For the backoffice, through the Ticket Service |

The body of `confirm` is one of these:

```json
{ "method": "CARD", "details": { "number": "4242 4242 4242 4242", "expiryMonth": 12, "expiryYear": 2030 } }
```

```json
{ "method": "QR", "details": { "scheme": "UPI" } }
```

A card succeeds at once. A QR payment succeeds after 8 seconds. Card numbers are checked in memory and never stored or logged. The full description is in [contracts/payment-service.json](contracts/payment-service.json).

Payment results are saved together with the payment and then sent to the other services until they accept them.

**To add a payment method,** write one class that implements `PaymentMethodHandler` and add it to the list in `services/payment-service/src/main.ts`.

## Ledger Service API

This service is internal only. The gateway does not expose it.

| Request | Purpose |
|---|---|
| `POST /internal/events` | Post a payment, for the Payment Service only. A repeated event changes nothing |
| `GET /internal/journal-entries` | Journals with their lines, for the Ticket Service only |
| `GET /internal/trial-balance?before=...` | Debit and credit totals up to a time, for the Ticket Service only |

Each payment becomes one journal. An order of 700.00 AED looks like this:

| Account | Debit | Credit |
|---|---|---|
| 1010 Payment Gateway Clearing | 700.00 | |
| 4000 Ticket Sales Revenue | | 700.00 |

PostgreSQL itself refuses unbalanced journals and any change to a posted one. The full description is in [contracts/ledger-service.json](contracts/ledger-service.json).

## Run the tests

The service tests start their own PostgreSQL container, so Docker must be running.

| Part | Command, from its folder |
|---|---|
| Ticket Service | `dotnet test`, or `./scripts/test-ticket-service.sh` from the repository root without a .NET SDK |
| Payment Service, Web | `npm ci`, then `npm test` |
| Ledger Service | `uv run pytest` |
| Browser tests | Start the stack, then `npm ci` and `npm test`. Uses your installed Chrome |

The browser tests make about 12 real purchases of demo tickets in the local stack, so they use up stock.

## Environment variables

`.env.example` lists every variable. `setup-env.sh` fills the empty ones with random secrets in `.env`, which Git ignores. After an update, run it again to add new variables. Existing values stay unchanged.
