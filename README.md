# E-Ticketing & Payment Simulation Platform

Sells three ticket types, simulates card and QR payments, issues an admission ticket with its own QR code for each purchased ticket, and records every payment in a double-entry ledger.

[![CI](https://github.com/anishgithub890/e-ticketing-payment-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/anishgithub890/e-ticketing-payment-platform/actions/workflows/ci.yml)

Contents: [Architecture](#architecture) · [Run locally](#run-locally) · [Deploy](#deploy) · [API examples](#api-examples) · [Tests](#run-the-tests) · [Environment variables](#environment-variables) · [Assumptions and trade-offs](#assumptions-and-trade-offs)

| Part | Stack | Folder |
|---|---|---|
| Ticket Service | C# / .NET 10 | `services/ticket-service` |
| Payment Service | Node.js 24 / TypeScript | `services/payment-service` |
| Ledger Service | Python 3.13 / FastAPI | `services/ledger-service` |
| Web | React / TypeScript | `web` |
| Browser tests | Playwright | `e2e` |
| Deployment | Docker, Kubernetes (k3s) | `docker-compose.yml`, `deploy` |

## Architecture

```mermaid
flowchart LR
    B["Browser"] -->|HTTPS| I["Ingress"]
    I -->|"/"| W["Web<br/>React"]
    I -->|"/api"| T["Ticket Service<br/>.NET"]
    I -->|"/api/payments"| P["Payment Service<br/>Node.js"]
    T -->|"register, cancel, reports"| P
    P -->|"payment event"| T
    P -->|"payment event"| L["Ledger Service<br/>Python"]
    T -->|"reports"| L
    T --> TD[("ticket_db")]
    P --> PD[("payment_db")]
    L --> LD[("ledger_db")]
```

### Service responsibilities

| Service | Owns | Never does |
|---|---|---|
| Ticket | Prices, stock, orders, 10-minute holds, admission tickets, backoffice sign-in and views | Handle card details |
| Payment | Payments, transactions, delivery of payment events | Change stock or post to the ledger |
| Ledger | Accounts and balanced journals that cannot be changed | Decide whether a payment is valid |

Each service has its own database and login, and cannot open the others. Services talk over REST, each with its own secret. `/internal` addresses are not routed from outside.

### How a purchase works

1. The Ticket Service sets the price from its own data and holds the tickets in one database statement, so they cannot be oversold.
2. The browser pays at the Payment Service. A repeated request returns the first result instead of charging again.
3. The Payment Service saves the transaction and one event for each receiver together, then sends the events until they are accepted (transactional outbox).
4. The Ticket Service marks the order as paid and issues one admission ticket per purchased ticket, in one database transaction. The Ledger Service posts one journal. Both accept an identical repeat without doing anything, and refuse one in which any fact has changed.

If a service is down, payments continue and the events arrive later. The reasoning behind each decision is in the [architecture plan](docs/stage-1-architecture-plan.md).

### Admission tickets

- Two Gold and one VIP ticket become three admission tickets, each with its own number and QR code. Customers can print them, or save one or all as PDF.
- **Never too few or too many:** tickets are added in the same transaction that marks the order as paid. Only one event can do that, and the database allows each position in an order once. If anything fails, the order stays unpaid and the event is sent again.
- **Older orders:** the Ticket Service issues tickets for paid orders without any at startup and every 30 seconds.
- **The QR code** contains only a random code such as `ETICKET-ADMIT:1:…`, never order or payment data. It is not a payment code. The codes of the payment page are separate.
- **PDFs** are created in the browser with [jsPDF](https://github.com/parallax/jsPDF), which loads only when someone downloads. This needs nothing on the server and keeps the codes sharp.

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

To sign in to the backoffice, use `BACKOFFICE_USERNAME` and `BACKOFFICE_PASSWORD` from your `.env` file.

## Deploy

Every push to `main` runs CI: lint, build, tests with coverage, secret scan, the whole stack in Docker, browser tests, and a deployment to a temporary Kubernetes cluster. When everything has passed, CI publishes the tested images to the GitHub Container Registry, tagged with the commit. If a server is configured, it deploys them there.

You need one x86 Ubuntu server with at least 4 GB of memory, ports 22, 80 and 443 open, and a domain name that points to it.

1. Create a key that only CI will use:

   ```bash
   ssh-keygen -t ed25519 -N "" -C ci -f eticket-ci
   ```

2. Copy `eticket-ci.pub` and [`deploy/scripts/setup-server.sh`](deploy/scripts/setup-server.sh) to the server and run this there as root. It installs k3s, creates random secrets and allows the CI key to run only the deploy command.

   ```bash
   bash setup-server.sh tickets.example.com eticket-ci.pub
   ```

3. In the GitHub repository settings, under "Secrets and variables", add:

   | Kind | Name | Value |
   |---|---|---|
   | Secret | `DEPLOY_SSH_KEY` | Content of `eticket-ci` |
   | Variable | `DEPLOY_HOST` | Address of the server |
   | Variable | `DEPLOY_DOMAIN` | The domain name |
   | Variable | `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <server>`, compared with the key shown on the server |

4. Push to `main`, or run the CI workflow again.

A deployment runs the database migrations first. If they fail, or a new version does not become ready, the previous version keeps running. To roll back, run CI again for an earlier commit. Traefik gets and renews the HTTPS certificate from Let's Encrypt.

**Reset the demo:** when the tickets are sold out, run this on the server as root. It deletes all orders, payments and journals, and asks for confirmation first.

```bash
/opt/eticket/deploy/scripts/reset-demo.sh
```

To test the same deployment files on your computer, start the stack with Docker Compose, run `npm ci` in `e2e`, and then:

```bash
./scripts/test-kubernetes.sh
```

**SonarQube (optional):** create a project, turn off its automatic analysis, then add the secret `SONAR_TOKEN` and the variables `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION`. For your own SonarQube server, also add `SONAR_HOST_URL`.

## Web pages

| Page | Purpose |
|---|---|
| `/` | Choose tickets |
| `/checkout/{orderId}` | Pay by card or QR before the hold ends |
| `/confirmation/{orderId}` | Receipt with transaction ID, reference and time, and the admission tickets to print or save as PDF |
| `/backoffice` | Ticket availability, and whether orders, payments and ledger agree. Needs sign-in |
| `/backoffice/transactions`, `/backoffice/ledger` | All transactions and journal entries. Need sign-in |
| `/docs` | API documentation of all three services (Swagger UI) |

Every shop page survives a refresh in the same browser tab. Do not enter a real card: the form offers a test card.

The API types in `web/src/api/generated` come from `contracts/`. After an API change, run `npm run types` in `web`. For work on the pages, `npm run dev` uses the services of the running stack.

## API examples

Try the APIs in the browser at <http://localhost:8088/docs>, or follow the examples below. Every answer has the same shape: `{ "success", "data", "error", "meta" }`.

### Ticket Service

| Request | Purpose |
|---|---|
| `GET /api/ticket-types` | Prices and available tickets |
| `POST /api/orders` | Hold tickets for 10 minutes. Needs an `Idempotency-Key` header with a UUID |
| `GET /api/orders/{orderId}` | Order status. Needs the checkout token |
| `GET /api/orders/{orderId}/tickets` | Admission tickets of a paid order. Needs the checkout token |
| `POST /api/orders/{orderId}/payment` | Start payment. Needs the checkout token. |
| `POST /internal/payment-events` | Payment result, for the Payment Service only |
| `POST`, `GET`, `DELETE /api/backoffice/session` | Sign in, see who is signed in, sign out |
| `GET /api/backoffice/inventory`, `/transactions`, `/journal-entries`, `/reconciliation` | Backoffice views. Need a session |

Amounts are in fils, so 10000 is 100.00 AED. The full description is in [contracts/ticket-service.json](contracts/ticket-service.json).

```bash
curl -s http://localhost:8088/api/orders -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" -d '{"items":[{"code":"GOLD","quantity":2},{"code":"VIP","quantity":1}]}'
```

The answer contains `orderId` and `checkoutToken`. Start the payment with them:

```bash
curl -s -X POST http://localhost:8088/api/orders/$ORDER_ID/payment -H "Authorization: Bearer $CHECKOUT_TOKEN"
```

After payment, get the admission tickets:

```bash
curl -s http://localhost:8088/api/orders/$ORDER_ID/tickets -H "Authorization: Bearer $CHECKOUT_TOKEN"
```

### Payment Service

| Request | Purpose |
|---|---|
| `POST /api/payments/{paymentId}/confirm` | Pay. Needs the checkout token and an `Idempotency-Key` header with a UUID |
| `GET /api/payments/{paymentId}` | Payment status. Needs the checkout token |
| `PUT /internal/payments/by-order/{orderId}`, `POST /internal/payments/{paymentId}/cancel` | Register and cancel, for the Ticket Service only |
| `GET /internal/transactions`, `GET /internal/summary` | For the backoffice, through the Ticket Service |

```bash
curl -s http://localhost:8088/api/payments/$PAYMENT_ID/confirm -H "Authorization: Bearer $CHECKOUT_TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" -d '{"method":"QR","details":{"scheme":"QRIS"}}'
```

The body of `confirm` is one of these:

```json
{ "method": "CARD", "details": { "number": "4242 4242 4242 4242", "expiryMonth": 12, "expiryYear": 2030 } }
```

```json
{ "method": "QR", "details": { "scheme": "UPI" } }
```

A card succeeds at once. A QR payment succeeds after 8 seconds. Card numbers are checked in memory and never stored or logged. The full description is in [contracts/payment-service.json](contracts/payment-service.json).

Payment results are saved together with the payment and then sent to the other services until they accept them.

**To add a payment method,** write one handler for the Payment Service and one definition for the web pages. Each is added to one list. The [payment method guide](docs/payment-methods.md) shows both with a complete wallet example, and explains what a real bank transfer or cryptocurrency payment would need in addition.

### Ledger Service

This service is internal only. The gateway does not expose it.

| Request | Purpose |
|---|---|
| `POST /internal/events` | Post a payment, for the Payment Service only. An identical repeat changes nothing, and one with any changed fact gets `409 EVENT_CONFLICT` |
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

CI shows the coverage of each service on the summary page of the run and keeps the full reports. CI fails when a service is below 80%.

The browser tests make about 18 real purchases of demo tickets in the local stack, so they use up stock.

## Environment variables

`.env.example` lists every variable for running locally. `setup-env.sh` fills the empty ones with random secrets in `.env`, which Git ignores. After an update, run it again to add new variables. Existing values stay unchanged.

| Variables | Used for |
|---|---|
| `WEB_PORT` | Local port of the application |
| `POSTGRES_PASSWORD` | Creating the databases and logins |
| `*_OWNER_PASSWORD`, `*_APP_PASSWORD` | Migrations and the running services. The app logins cannot change tables |
| `CHECKOUT_TOKEN_KEY` | Signing checkout tokens |
| `*_TO_*_SECRET`, `*_SECRET_SHA256` | Calls between services. The receiver only has the hash |
| `BACKOFFICE_USERNAME`, `BACKOFFICE_PASSWORD` | Backoffice sign-in, at least 12 characters for the password |

Services refuse to start when a setting is missing.

The services also limit the requests per minute from one address: `RateLimits__OrdersPerMinute` (30) and `RateLimits__SignInsPerMinute` (10) in the Ticket Service, `CONFIRMS_PER_MINUTE` (30) in the Payment Service. Kubernetes uses these defaults. `docker-compose.yml` sets higher values, because all local tests share one address.

## Assumptions and trade-offs

**Assumptions**

- Every valid card succeeds and every QR code is paid after 8 seconds, as the challenge asks. There are no refunds, because it does not ask for them.
- Customers do not need an account. A token in the browser tab protects each order, so closing the tab loses access to the order and its tickets. The page asks customers to save them.
- An order can have up to 10 tickets of each type and holds them for 10 minutes.
- There is one administrator, who can only read.
- Admission tickets are always valid. There is no scanner that marks them as used, so a copy cannot be told apart.

**Trade-offs**

| Decision | Gain | Cost |
|---|---|---|
| Three services with separate databases | Clear ownership; one can fail or change without the others | More to run, and totals agree only after a short delay. The backoffice shows whether they do |
| Outbox in PostgreSQL instead of a message broker | No event is lost, and nothing more to operate | Checks the database twice a second. A broker would suit many more events or receivers |
| One small k3s server | Real Kubernetes at low cost | If the server fails, the site is down. There are no automatic database backups |
| Rate limits in the memory of each service | Simple | Would need a shared store with more than one copy of a service |
| Backoffice sessions kept in memory | No session table | Everyone signs in again after a deployment |

Someone who starts many orders can hold all tickets for 10 minutes. A real shop would add accounts or a bot check.

**Use of AI:** this project was built with Claude Code, which wrote code, tests and documentation under my direction. I chose and approved the architecture.
