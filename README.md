# E-Ticketing & Payment Simulation Platform

Sells three ticket types, simulates card and QR payments, and records every payment in a double-entry ledger.

**Status:** Phase 0 (foundation) is complete. The services start and report their health, but have no business features yet. Progress follows the roadmap in the [architecture plan](docs/stage-1-architecture-plan.md#16-phased-implementation-roadmap).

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

## Run the tests

| Part | Command, from its folder |
|---|---|
| Ticket Service | `dotnet test` |
| Payment Service, Web | `npm ci`, then `npm test` |
| Ledger Service | `uv run pytest` |

## Environment variables

`.env.example` lists every variable. `setup-env.sh` fills the empty ones with random secrets in `.env`, which Git ignores.
