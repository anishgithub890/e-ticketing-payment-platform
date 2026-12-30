# E-Ticketing & Payment Simulation Platform

Sells three ticket types, simulates card and QR payments, and records every payment in a double-entry ledger.

**Status:** the foundation (Phase 0) and the Ticket Service (Phase 2) are complete. Tickets can be listed, ordered and held, but not paid for yet, because the Payment Service, Ledger Service and web pages have no business features so far. Progress follows the roadmap in the [architecture plan](docs/stage-1-architecture-plan.md#16-phased-implementation-roadmap).

| Part | Stack | Folder |
|---|---|---|
| Ticket Service | C# / .NET 10 | `services/ticket-service` |
| Payment Service | Node.js 24 / TypeScript | `services/payment-service` |
| Ledger Service | Python 3.13 / FastAPI | `services/ledger-service` |
| Web | React / TypeScript | `web` |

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

## Ticket Service API

| Request | Purpose |
|---|---|
| `GET /api/ticket-types` | Prices and available tickets |
| `POST /api/orders` | Hold tickets for 10 minutes. Needs an `Idempotency-Key` header with a UUID |
| `GET /api/orders/{orderId}` | Order status. Needs the checkout token |
| `POST /api/orders/{orderId}/payment` | Start payment. Needs the checkout token. Returns 503 until the Payment Service is built |
| `POST /internal/payment-events` | Payment result, for the Payment Service only |

Amounts are in fils, so 10000 is 100.00 AED. The full description is in [contracts/ticket-service.json](contracts/ticket-service.json).

```bash
curl -s http://localhost:8088/api/orders -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" -d '{"items":[{"code":"GOLD","quantity":2},{"code":"VIP","quantity":1}]}'
```

## Run the tests

The Ticket Service tests start their own PostgreSQL container, so Docker must be running.

| Part | Command, from its folder |
|---|---|
| Ticket Service | `dotnet test`, or `./scripts/test-ticket-service.sh` from the repository root without a .NET SDK |
| Payment Service, Web | `npm ci`, then `npm test` |
| Ledger Service | `uv run pytest` |

## Environment variables

`.env.example` lists every variable. `setup-env.sh` fills the empty ones with random secrets in `.env`, which Git ignores. After an update, run it again to add new variables. Existing values stay unchanged.
