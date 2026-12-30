# E-Ticketing & Payment Simulation Platform

[![CI](https://github.com/anishgithub890/e-ticketing-payment-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/anishgithub890/e-ticketing-payment-platform/actions/workflows/ci.yml) [![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=anishgithub890_e-ticketing-payment-platform&metric=alert_status)](https://sonarcloud.io/project/overview?id=anishgithub890_e-ticketing-payment-platform) [![Coverage](https://sonarcloud.io/api/project_badges/measure?project=anishgithub890_e-ticketing-payment-platform&metric=coverage)](https://sonarcloud.io/project/overview?id=anishgithub890_e-ticketing-payment-platform)

A solution to the *Full-Stack Engineer Code Challenge*: customers buy event tickets, pay by simulated card or QR code, and every payment is recorded in a double-entry ledger.

| Part | Technologies |
|---|---|
| **Frontend** | [![React 19](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react&logoColor=white)](web) [![TypeScript 6.0](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](web) |
| **Ticket Service** | [![C# 14](https://img.shields.io/badge/C%23-14-512BD4?style=flat-square)](services/ticket-service) [![.NET 10](https://img.shields.io/badge/.NET-10-512BD4?style=flat-square&logo=dotnet&logoColor=white)](services/ticket-service) |
| **Payment Service** | [![Node.js 24](https://img.shields.io/badge/Node.js-24-417E38?style=flat-square&logo=nodedotjs&logoColor=white)](services/payment-service) [![TypeScript 6.0](https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white)](services/payment-service) [![Fastify 5](https://img.shields.io/badge/Fastify-5-B45309?style=flat-square&logo=fastify&logoColor=white)](services/payment-service) |
| **Ledger Service** | [![Python 3.13](https://img.shields.io/badge/Python-3.13-3776AB?style=flat-square&logo=python&logoColor=white)](services/ledger-service) [![FastAPI 0.170](https://img.shields.io/badge/FastAPI-0.170-00796B?style=flat-square&logo=fastapi&logoColor=white)](services/ledger-service) |
| **Data and delivery** | [![PostgreSQL 18](https://img.shields.io/badge/PostgreSQL-18-4169E1?style=flat-square&logo=postgresql&logoColor=white)](#5-database-design) [![Docker Compose](https://img.shields.io/badge/Docker-Compose-1D63ED?style=flat-square&logo=docker&logoColor=white)](docker-compose.yml) [![Kubernetes on k3s](https://img.shields.io/badge/Kubernetes-k3s-326CE5?style=flat-square&logo=kubernetes&logoColor=white)](deploy) [![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI/CD-2088FF?style=flat-square&logo=githubactions&logoColor=white)](.github/workflows/ci.yml) [![AWS EC2](https://img.shields.io/badge/AWS-EC2-C2570C?style=flat-square)](docs/deployment.md) |

> **Live demo:** **<https://e-ticketing7.duckdns.org>** · [API documentation](https://e-ticketing7.duckdns.org/docs) · [Backoffice](https://e-ticketing7.duckdns.org/backoffice)
>
> Payments are simulated. Use the test card offered in the form, never a real one. The backoffice sign-in is not published here; please ask for it.

**Topics the challenge requires**

| Topic | Section |
|---|---|
| Architecture diagram | [3. System architecture](#3-system-architecture) |
| Service responsibilities | [Service responsibilities](#service-responsibilities) |
| How to run locally | [7. Local development](#7-local-development) |
| How to deploy | [8. Deployment](#8-deployment) |
| Environment variables | [9. Environment variables](#9-environment-variables) |
| API examples | [10. API documentation](#10-api-documentation) |
| Assumptions and trade-offs | [13. Assumptions and trade-offs](#13-assumptions-and-trade-offs) |

Also: [Workflows](#4-business-workflows) · [Database](#5-database-design) · [Payment modularity](#6-payment-modularity) · [Testing](#11-testing-and-quality) · [Security](#12-security) · [Future improvements](#14-future-improvements)

## 1. Project overview

The challenge asks for a simple e-ticketing system that simulates real payments, ledger recording and microservices, and that is deployable, explainable and production-minded.

| Requirement | What was built |
|---|---|
| Three ticket types: Gold 100, Premium 200 and VIP 500 AED, 100 of each | React shop with live totals and availability. Tickets are held for 10 minutes and cannot be oversold. The demo offers **200 of each** instead of 100, see [assumptions](#13-assumptions-and-trade-offs) |
| Checkout with card or QR | A card succeeds at once. A UPI or QRIS code succeeds after 8 seconds |
| Transaction ID, payment reference, timestamp | Shown on the receipt, which survives a refresh |
| Transaction record and double-entry ledger | One transaction and one balanced journal per payment |
| Backoffice (optional) | Sign-in, transactions, ledger, availability, and a check that all totals agree |
| Pluggable payment methods | One handler and one web definition per method |
| CI/CD and Kubernetes | GitHub Actions and k3s |

One addition to the challenge: each purchased ticket becomes an **admission ticket** with its own QR code, to print or save as PDF.

## 2. Technology stack

| Component | Language and runtime | Framework and main libraries | Tests | Folder |
|---|---|---|---|---|
| **Web** | TypeScript 6.0 | React 19, Vite 8, TanStack Query 5, CSS Modules, jsPDF. Served by nginx | Vitest, Testing Library | [`web`](web) |
| **Ticket Service** | C# 14, .NET 10 | ASP.NET Core minimal APIs, EF Core 10 with Npgsql | xUnit, Testcontainers | [`services/ticket-service`](services/ticket-service) |
| **Payment Service** | TypeScript 6.0, Node.js 24 | Fastify 5, Zod 4, node-postgres | Vitest, Testcontainers | [`services/payment-service`](services/payment-service) |
| **Ledger Service** | Python 3.13 | FastAPI 0.170, Pydantic 2, psycopg 3 | pytest, Testcontainers | [`services/ledger-service`](services/ledger-service) |

| Shared part | Technology | Where |
|---|---|---|
| **Database** | PostgreSQL 18, one database per service, SQL migrations with dbmate | `services/*/db/migrations` |
| **Browser tests** | Playwright, axe for accessibility | [`e2e`](e2e) |
| **Local environment** | Docker Compose, nginx as gateway | [`docker-compose.yml`](docker-compose.yml) |
| **CI/CD** | GitHub Actions, GitHub Container Registry | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |
| **Deployment** | Kubernetes (k3s 1.37), Traefik, Let's Encrypt. AWS EC2, Ubuntu 24.04 | [`deploy`](deploy) |

## 3. System architecture

```mermaid
flowchart LR
    B["Browser"] -->|HTTPS| I["Ingress"]
    I -->|"/"| W["Web<br/>React"]
    I -->|"/api"| T["Ticket Service<br/>C# .NET"]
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
| **Ticket** | Prices, stock, orders, 10-minute holds, admission tickets, backoffice | Handle card details |
| **Payment** | Payments, transactions, delivery of payment events | Change stock or post to the ledger |
| **Ledger** | Accounts and balanced journals that cannot be changed | Decide whether a payment is valid |
| **Web** | Pages only | Decide a price or a result |

### Communication and data ownership

- Services talk over REST. Each caller has its own secret for each receiver.
- Registering and cancelling a payment are direct calls. Payment results are events that are repeated until they are accepted.
- Each service has its own database and login, and cannot open the others.
- `/internal` addresses and the Ledger Service are not reachable from outside.

### Main decisions

| Decision | Reason |
|---|---|
| Three services | Tickets, payments and bookkeeping have different owners of truth, and one can fail without stopping the others |
| Events stored in PostgreSQL (transactional outbox) | The payment and its events are saved together, so none is lost. Two receivers do not justify a message broker |
| Stock reserved by one conditional `UPDATE` | The database decides who gets the last ticket |
| Amounts as whole fils (1 AED = 100 fils) | Exact, without rounding errors |

All decisions with their alternatives are in the [architecture plan](docs/stage-1-architecture-plan.md#5-architecture-decision-records).

## 4. Business workflows

### Ticket purchase and checkout

```mermaid
sequenceDiagram
    autonumber
    actor B as Browser
    participant T as Ticket Service
    participant P as Payment Service
    B->>T: POST /api/orders (tickets, Idempotency-Key)
    Note over T: Prices come from the database<br/>One transaction: save order, hold stock
    T-->>B: orderId, total, checkoutToken
    B->>T: POST /api/orders/{id}/payment
    T->>P: Register payment with amount and deadline
    P-->>T: paymentId
    T-->>B: paymentId
```

If the customer does not pay in 10 minutes, the Ticket Service first has the payment cancelled and only then releases the tickets. A late payment can therefore never pay for tickets that were already released.

### Card and QR payment

```mermaid
sequenceDiagram
    autonumber
    actor B as Browser
    participant P as Payment Service
    participant D as payment_db
    B->>P: POST /api/payments/{id}/confirm (method, Idempotency-Key)
    Note over P: Handler checks the input<br/>Payment row is locked
    alt Card
        P->>D: One transaction: SUCCEEDED, transaction, 2 events
        P-->>B: Transaction ID, reference, time
    else QR
        P->>D: PROCESSING, due in 8 seconds
        P-->>B: QR code
        Note over P: A worker completes it when due,<br/>also after a restart
        P->>D: One transaction: SUCCEEDED, transaction, 2 events
        B->>P: GET /api/payments/{id} every second
        P-->>B: Transaction ID, reference, time
    end
```

### Confirmation, ledger posting and admission tickets

```mermaid
sequenceDiagram
    autonumber
    participant P as Payment Service
    participant T as Ticket Service
    participant L as Ledger Service
    actor B as Browser
    par
        P->>T: payment.succeeded
        Note over T: One transaction: order PAID,<br/>stock sold, one admission ticket per unit
        T-->>P: 200
    and
        P->>L: payment.succeeded
        Note over L: One transaction: journal with<br/>debit 1010 and credit 4000
        L-->>P: 201
    end
    B->>T: GET /api/orders/{id}/tickets
    T-->>B: Tickets with admission codes
```

- Without an answer, the event is sent again after 1, 2, 4 seconds and so on, up to a minute.
- An identical repeat changes nothing. If any fact differs, the receiver answers `409 EVENT_CONFLICT`.
- An order of 700.00 AED is booked like this:

| Account | Debit | Credit |
|---|---|---|
| 1010 Payment Gateway Clearing | 700.00 | |
| 4000 Ticket Sales Revenue | | 700.00 |

## 5. Database design

Solid lines are foreign keys. Dotted lines are IDs shared between services, without a foreign key.

```mermaid
erDiagram
    TICKET_TYPES ||--|| TICKET_INVENTORY : "has stock"
    TICKET_TYPES ||--o{ ORDER_ITEMS : "sold as"
    ORDERS ||--|{ ORDER_ITEMS : contains
    ORDERS ||--o| PAYMENT_EVENTS : "paid by"
    ORDER_ITEMS ||--o{ ISSUED_TICKETS : "admits with"
    ORDERS ||..o| PAYMENTS : "order_id"
    PAYMENTS ||--o| TRANSACTIONS : produces
    PAYMENTS ||--o{ OUTBOX_EVENTS : emits
    TRANSACTIONS ||..o| JOURNAL_ENTRIES : "transaction_id"
    JOURNAL_ENTRIES ||--|{ LEDGER_ENTRIES : contains
    LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : "posted to"
```

| Database | Table | Holds |
|---|---|---|
| `ticket_db` | `ticket_types`, `ticket_inventory` | Prices, quota, reserved and sold |
| | `orders`, `order_items` | Orders with the price at the time of purchase |
| | `payment_events` | The accepted payment event of each order |
| | `issued_tickets` | Admission tickets |
| | `admin_users` | Backoffice account |
| `payment_db` | `payments`, `transactions` | Payment status, and one final record per successful payment |
| | `outbox_events` | Events waiting for delivery, one row per receiver |
| `ledger_db` | `ledger_accounts`, `journal_entries`, `ledger_entries` | Accounts, journals and their debit and credit lines |

**Stock under load.** One statement checks and reserves, so two buyers cannot get the same last ticket:

```sql
UPDATE ticket_inventory SET reserved = reserved + :n
WHERE ticket_type_id = :id AND quota - reserved - sold >= :n
```

A `CHECK (reserved + sold <= quota)` is the second barrier.

**Financial integrity.** These rules are enforced by PostgreSQL itself:

- One payment per order, and one transaction per payment with the same amount.
- Debits, credits and the journal amount must be equal when a journal is saved.
- Transactions, journals, accepted events and admission tickets cannot be changed or deleted.
- A transaction can be posted only once.

**Audit trail:** order → payment → transaction → event → journal → debit and credit lines, linked by order ID and transaction ID.

Columns, constraints and indexes are described in [section 8 of the plan](docs/stage-1-architecture-plan.md#8-database-design).

## 6. Payment modularity

Each payment method is a strategy behind one interface. `HandlerRegistry` picks it by name, so `PaymentService` contains no `if card … else QR`.

```mermaid
flowchart LR
    PS["PaymentService<br/>lock, idempotency, status,<br/>transaction, events"] --> R["HandlerRegistry"]
    R --> C["CardPaymentHandler<br/>CARD"]
    R --> Q["QrPaymentHandler<br/>QR: UPI, QRIS"]
    R -.-> N["A new method"]
```

```ts
interface PaymentMethodHandler {
  readonly method: string;                       // "CARD"
  readonly examples: readonly MethodExample[];   // shown in the API documentation
  validate(details, at): SafeDetails;            // checks input, returns only what may be stored
  start(payment, details): StartResult;          // "succeeded" now, or "pending" with a delay
  complete?(payment, details): { paymentReference: string }; // only for methods that wait
}
```

| Method | State | Behaviour |
|---|---|---|
| Card (`CARD`) | **Implemented** | Checks number (Luhn), brand and expiry. Succeeds at once. Keeps only brand and last four digits |
| QR (`QR`) | **Implemented** | UPI or QRIS. Shows a simulated code and succeeds after 8 seconds |
| Wallet | Example only | Complete example in the guide. The automated tests run one to prove that nothing else must change |
| Bank transfer, crypto | Not implemented | Fit the interface as a simulation. Real ones need webhooks, failure states and refunds |

**To add a method:**

1. Write a handler and add it to the list in [`main.ts`](services/payment-service/src/main.ts):

   ```ts
   const handlers = new HandlerRegistry([new CardPaymentHandler(), new QrPaymentHandler(), new WalletPaymentHandler()]);
   ```

2. Write its form and add it to the list in [`registry.ts`](web/src/checkout/methods/registry.ts).

Idempotency, transactions, events, tickets, ledger and database stay unchanged. The [payment method guide](docs/payment-methods.md) has the full wallet code and explains what real bank transfers and crypto would need.

## 7. Local development

**You need** Git, Docker with Compose, and `openssl`. Nothing else is required to run the application.

```bash
git clone https://github.com/anishgithub890/e-ticketing-payment-platform.git
cd e-ticketing-payment-platform
./scripts/setup-env.sh
docker compose up --build -d
```

`setup-env.sh` creates `.env` with random secrets. On start, Compose creates the three databases, runs all migrations and adds the ticket types and ledger accounts.

| Address | What |
|---|---|
| <http://localhost:8088> | Shop |
| <http://localhost:8088/docs> | Swagger UI for all three services |
| <http://localhost:8088/backoffice> | Backoffice |

To see the backoffice sign-in:

```bash
grep '^BACKOFFICE_' .env
```

To check health, routing, database isolation and data persistence (restarts the local database once):

```bash
./scripts/verify-stack.sh
```

| Task | Command |
|---|---|
| Apply new migrations after an update | `docker compose up --build -d` |
| Read the logs | `docker compose logs -f payment-service` |
| Stop and keep the data | `docker compose down` |
| Stop and **delete all data** | `docker compose down -v` |
| Work on the web pages with live reload | `npm ci` and `npm run dev` in `web`, with the stack running |

Do not enter a real card. The payment form offers a test card.

## 8. Deployment

The demo runs on one AWS EC2 server, paid from the credits of the AWS Free plan. Its configuration, costs, monitoring and clean-up are described in [docs/deployment.md](docs/deployment.md).

```mermaid
flowchart LR
    G["Push to main"] --> CI["GitHub Actions<br/>test, build"]
    CI -->|images| R["GitHub Container Registry"]
    CI -->|"SSH, open only while deploying"| K
    U["Visitors"] -->|"HTTPS 443"| K
    R --> K
    subgraph K["AWS EC2, Ubuntu, k3s"]
        TR["Traefik ingress"] --> S["web, ticket, payment"]
        S --> L["ledger"]
        S --> DB[("PostgreSQL<br/>persistent volume")]
        L --> DB
    end
```

### Set up the server once

1. **Create the server.** An x86 EC2 instance with Ubuntu 24.04, 2 CPUs and 4 GB of memory (for example `c7i-flex.large`), 20 GB of disk and an Elastic IP. Open ports 80 and 443 to everyone. Open port 22 only to your own address. Any similar Ubuntu server also works. **This can cost money:** check your AWS credit and set a budget alert first.

2. **DNS.** Point an `A` record, for example a free name from DuckDNS or No-IP, to the server. It must work before the first deployment, because Let's Encrypt checks it. Traefik then gets and renews the HTTPS certificate and redirects HTTP to HTTPS.

3. **Create a key** that only CI will use:

   ```bash
   ssh-keygen -t ed25519 -N "" -C ci -f eticket-ci
   ```

4. **Prepare the server.** This installs k3s, creates random secrets, and allows the CI key to run only the deploy command:

   ```bash
   scp eticket-ci.pub deploy/scripts/setup-server.sh ubuntu@tickets.example.com:
   ssh ubuntu@tickets.example.com 'sudo bash setup-server.sh tickets.example.com eticket-ci.pub'
   ```

5. **Let GitHub in while it deploys.** Its runners have no fixed addresses. Attach a second, empty firewall group to the server, and create an IAM role that may only change the rules of that group and that trusts only the `production` job of this repository (OpenID Connect). No AWS key is needed.

6. **Connect GitHub.** Create the environment `production`, limited to `main`, and add these settings:

   | Kind | Name | Value |
   |---|---|---|
   | Secret of `production` | `DEPLOY_SSH_KEY` | Content of `eticket-ci` |
   | Variable | `DEPLOY_HOST` | Address of the server |
   | Variable | `DEPLOY_DOMAIN` | `tickets.example.com` |
   | Variable | `AWS_DEPLOY_ROLE`, `AWS_REGION`, `AWS_SSH_GROUP` | The role, the region and the ID of the empty group. Not needed on servers outside AWS |
   | Variable | `DEPLOY_KNOWN_HOSTS` | Output of `ssh-keyscan -t ed25519 <server>`, compared with the key shown on the server |

7. **Deploy.** Push to `main`, or run the CI workflow again. The container images must be public in the GitHub Container Registry, as they are for this repository.

### What CI does

| Step | Content |
|---|---|
| Lint, build, test | All four parts, at least 80% coverage each |
| Scans | Secrets in the Git history, shell scripts |
| Whole system | Docker images, stack checks, browser tests, deployment to a temporary k3s cluster |
| Publish | The tested images, tagged with the commit, only after everything above has passed |
| Deploy | Only from `main` and only if `DEPLOY_HOST` is set. Migrations first, then the services, then a check from outside |
| SonarQube | All four parts with their coverage, after the tests on `main`. The job fails if the Quality Gate fails. Runs if `SONAR_TOKEN`, `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION` are set, and does not block the deployment |

### Operation

- **Data** is on a persistent volume and survives restarts and deployments. There are no automatic backups.
- **Failed deployment:** if a migration fails, the services are not changed. If a new version does not become ready, the changed services go back to the previous one.
- **Manual rollback:** run this on the server with the full ID of an earlier commit on `main`. Migrations are not undone, but they only add things, so earlier versions keep working.

  ```bash
  sudo /usr/local/bin/eticket-deploy <commit-id>
  ```

- **Reset the demo** when tickets are sold out. This deletes all orders, payments and journals, and asks for confirmation first:

  ```bash
  sudo /opt/eticket/deploy/scripts/reset-demo.sh
  ```

- **Pause or clean up:** see [docs/deployment.md](docs/deployment.md#clean-up-after-the-interview).

### Test the deployment locally

With the local stack built, `kubectl` installed and `npm ci` run in `e2e`:

```bash
./scripts/test-kubernetes.sh
```

## 9. Environment variables

`./scripts/setup-env.sh` creates `.env` from [`.env.example`](.env.example), and Git ignores it. All secrets are filled with random values. Running it again adds new variables and keeps existing values.

| Variable | Purpose | Required | Example |
|---|---|---|---|
| `WEB_PORT` | Local port of the application | Optional | `8088` |
| `POSTGRES_PASSWORD` | Creates the databases and logins | Required | generated |
| `TICKET_OWNER_PASSWORD`, `PAYMENT_OWNER_PASSWORD`, `LEDGER_OWNER_PASSWORD` | Migrations | Required | generated |
| `TICKET_APP_PASSWORD`, `PAYMENT_APP_PASSWORD`, `LEDGER_APP_PASSWORD` | Running services. Cannot change tables | Required | generated |
| `CHECKOUT_TOKEN_KEY` | Creates checkout tokens, at least 32 characters | Required | generated |
| `TICKET_TO_PAYMENT_SECRET`, `PAYMENT_TO_TICKET_SECRET`, `PAYMENT_TO_LEDGER_SECRET`, `TICKET_TO_LEDGER_SECRET` | The caller's secret for one receiver | Required | generated |
| The same four names with `_SHA256` | Hash of that secret, for the receiver | Required | generated |
| `BACKOFFICE_USERNAME` | Backoffice sign-in | Required | `admin` |
| `BACKOFFICE_PASSWORD` | At least 12 characters | Required | generated |

The settings that each container receives, including rate limits, are in [docs/configuration.md](docs/configuration.md). A service does not start if a required setting is missing.

## 10. API documentation

- **Swagger UI:** <http://localhost:8088/docs>
- **OpenAPI files:** [ticket-service.json](contracts/ticket-service.json), [payment-service.json](contracts/payment-service.json), [ledger-service.json](contracts/ledger-service.json). Tests fail if they differ from the code, and the web types are generated from them.

Every answer has the shape `{ "success", "data", "error", "meta" }`. Amounts are in fils, so `10000` is 100.00 AED.

### Endpoints

| Service | Request | Purpose | Access |
|---|---|---|---|
| Ticket | `GET /api/ticket-types` | Prices and availability | Public |
| | `POST /api/orders` | Hold tickets for 10 minutes | Public, `Idempotency-Key` |
| | `GET /api/orders/{orderId}` | Order status | Checkout token |
| | `POST /api/orders/{orderId}/payment` | Start payment | Checkout token |
| | `GET /api/orders/{orderId}/tickets` | Admission tickets of a paid order | Checkout token |
| | `POST`, `GET`, `DELETE /api/backoffice/session` | Sign in, who is signed in, sign out | Public, then session |
| | `GET /api/backoffice/inventory`, `/transactions`, `/journal-entries`, `/reconciliation` | Backoffice views | Session |
| | `POST /internal/payment-events` | Payment result | Payment Service |
| Payment | `POST /api/payments/{paymentId}/confirm` | Pay | Checkout token, `Idempotency-Key` |
| | `GET /api/payments/{paymentId}` | Payment status | Checkout token |
| | `PUT /internal/payments/by-order/{orderId}`, `POST /internal/payments/{paymentId}/cancel` | Register, cancel | Ticket Service |
| | `GET /internal/transactions`, `GET /internal/summary` | Reports | Ticket Service |
| Ledger | `POST /internal/events` | Post a payment | Payment Service |
| | `GET /internal/journal-entries`, `GET /internal/trial-balance` | Reports | Ticket Service |

Each service also has `/health/live` and `/health/ready` for Docker and Kubernetes. They are not reachable from outside.

### A purchase with curl

These commands use [`jq`](https://jqlang.org) to keep the IDs. Run them in one terminal.

**1. Hold two Gold tickets and one VIP ticket**

```bash
BASE_URL=http://localhost:8088
ORDER=$(curl -s $BASE_URL/api/orders -H "Content-Type: application/json" -H "Idempotency-Key: $(uuidgen)" -d '{"items":[{"code":"GOLD","quantity":2},{"code":"VIP","quantity":1}]}')
ORDER_ID=$(echo "$ORDER" | jq -r .data.orderId)
TOKEN=$(echo "$ORDER" | jq -r .data.checkoutToken)
echo "$ORDER" | jq
```

```json
{
  "success": true,
  "data": {
    "orderId": "c3162798-c99c-4fe1-9847-c6d3c2367109",
    "status": "PENDING_PAYMENT",
    "canPay": true,
    "items": [
      { "code": "GOLD", "name": "Gold", "quantity": 2, "unitPriceMinor": 10000 },
      { "code": "VIP", "name": "VIP", "quantity": 1, "unitPriceMinor": 50000 }
    ],
    "totalMinor": 70000,
    "currency": "AED",
    "expiresAt": "2026-12-30T15:20:16+00:00",
    "serverTime": "2026-12-30T15:10:16.7912105+00:00",
    "paymentId": null,
    "checkoutToken": "<token>"
  },
  "error": null,
  "meta": null
}
```

**2. Start the payment**

```bash
PAYMENT_ID=$(curl -s -X POST $BASE_URL/api/orders/$ORDER_ID/payment -H "Authorization: Bearer $TOKEN" | jq -r .data.paymentId)
```

**3. Pay by card**

```bash
PAY_KEY=$(uuidgen)
curl -s $BASE_URL/api/payments/$PAYMENT_ID/confirm -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -H "Idempotency-Key: $PAY_KEY" -d '{"method":"CARD","details":{"number":"4242 4242 4242 4242","expiryMonth":12,"expiryYear":2030}}' | jq
```

```json
{
  "success": true,
  "data": {
    "paymentId": "31564ac9-d373-46f0-8294-ca255a13392a",
    "status": "SUCCEEDED",
    "method": "CARD",
    "amountMinor": 70000,
    "currency": "AED",
    "display": { "brand": "VISA", "last4": "4242" },
    "nextAction": null,
    "transaction": {
      "transactionId": "TXN-58R00RD7KS1EEAQ3",
      "paymentReference": "CARD-3H01F7FTJSJDV1YF",
      "completedAt": "2026-12-30T15:10:17.142Z"
    }
  },
  "error": null,
  "meta": null
}
```

To pay by QR instead, send `{"method":"QR","details":{"scheme":"UPI"}}` or `"QRIS"`. The status is `PROCESSING` first. After 8 seconds, `GET /api/payments/{paymentId}` returns `SUCCEEDED` with the transaction.

**4. Get the admission tickets**

They are issued a moment after the payment. Until then the answer is `409 ORDER_NOT_PAID`, so wait a second or repeat the command.

```bash
curl -s $BASE_URL/api/orders/$ORDER_ID/tickets -H "Authorization: Bearer $TOKEN" | jq '.data.tickets[0]'
```

```json
{
  "ticketNo": "TKT-C4ZYMY3NCA4Y",
  "sequenceNo": 1,
  "code": "GOLD",
  "name": "Gold",
  "unitPriceMinor": 10000,
  "status": "VALID",
  "issuedAt": "2026-12-30T15:10:17.321+00:00",
  "admissionCode": "ETICKET-ADMIT:1:<random code>"
}
```

### Payment idempotency

| Second request for the same payment | Answer |
|---|---|
| Same key, same details | `200` with the **same** transaction. Nothing is charged again |
| Same key, other details | `422 IDEMPOTENCY_KEY_REUSED` |
| Other key | `409 PAYMENT_ALREADY_CONFIRMED` |

To try it, run step 3 again without its first line. The transaction ID stays the same.

### Common errors

```json
{
  "success": false,
  "data": null,
  "error": { "code": "INVALID_CARD", "message": "Please check your card details.", "details": ["Check the card number."] },
  "meta": { "correlationId": "72732aa3-d74d-4fda-936e-7a3b50865330" }
}
```

| Status | Codes | Meaning |
|---|---|---|
| `400` | `IDEMPOTENCY_KEY_REQUIRED`, `INVALID_REQUEST` | Malformed request |
| `401` | `CHECKOUT_TOKEN_REQUIRED`, `CHECKOUT_SESSION_ENDED`, `SIGN_IN_REQUIRED` | No access, or it has ended |
| `404` | `ORDER_NOT_FOUND`, `PAYMENT_NOT_FOUND` | Unknown, or the token belongs to another order |
| `409` | `INSUFFICIENT_STOCK`, `ORDER_EXPIRED`, `PAYMENT_EXPIRED`, `ORDER_NOT_PAID` | Not possible in the current state |
| `422` | `VALIDATION_FAILED`, `INVALID_CARD`, `UNSUPPORTED_METHOD` | Understood, but not acceptable |
| `429` | `TOO_MANY_REQUESTS` | Rate limit |
| `503` | `PAYMENT_UNAVAILABLE` | Another service is down. Try again |

## 11. Testing and quality

Results of 30 December 2026. The badges at the top show the current state of CI and SonarQube.

| Part | Tests | Line coverage | Command, from its folder |
|---|---|---|---|
| Ticket Service | 156 | 86.1% | `dotnet test`, or without a .NET SDK `./scripts/test-ticket-service.sh` from the root |
| Payment Service | 145 | 97.9% | `npm ci`, then `npm test` |
| Ledger Service | 90 | 99.3% | `uv run pytest` |
| Web | 95 | 99.1% | `npm ci`, then `npm test` |
| Browser, desktop and phone | 28 | – | In `e2e` with the stack running: `npm ci`, then `npm test`. Uses the installed Chrome |
| Running stack | 48 checks | – | `./scripts/verify-stack.sh` |
| Kubernetes | 18 checks | – | `./scripts/test-kubernetes.sh` |

The service tests run against a real PostgreSQL in Docker, not a replacement. The browser tests make about 18 real purchases, so they use up local tickets.

| Risk | How it is tested |
|---|---|
| Overselling | 250 simultaneous orders for 200 VIP tickets: exactly 200 succeed |
| Paying twice | 20 simultaneous confirmations: one transaction. Confirmation and cancellation racing 100 times: always one winner |
| Repeated or changed events | Simultaneous copies count once. Each changed fact gives `409` |
| Wrong bookkeeping | Unbalanced, empty and edited journals are refused by the database |
| Ledger outage | Tested by hand on 30 December 2026: with the Ledger Service stopped, a purchase finished and its ticket was issued. The missing journal was posted after the restart |
| Admission tickets | One per purchased unit, also after a failure. Codes from downloaded PDFs are scanned |
| Card data | Checked by hand on 30 December 2026: the test card number is in none of the databases or logs |

### SonarQube Cloud

One project covers all four parts: [open the dashboard](https://sonarcloud.io/project/overview?id=anishgithub890_e-ticketing-payment-platform). After the tests on `main`, CI runs [`scripts/sonar.sh`](scripts/sonar.sh), sends the coverage reports and waits for the Quality Gate. If the gate fails, the job fails.

The coverage there differs from the table above, because SonarQube also counts branches and measures the C# code from its own test run.

To connect a copy of this repository, on the free plan for public projects:

1. Create the project in SonarQube Cloud and turn off Automatic Analysis under Administration → Analysis Method.
2. In GitHub, save a SonarQube token as the secret `SONAR_TOKEN`.
3. Add the variables `SONAR_PROJECT_KEY` and `SONAR_ORGANIZATION`. Without them the job is skipped.

## 12. Security

| Topic | Solution |
|---|---|
| **Between services** | Client ID and secret, a different one for each pair. Receivers keep only the hash. In Kubernetes, network policies allow only the needed connections |
| **Checkout** | A token per order, sent as a header. The database keeps only its hash. Paying ends at the deadline, viewing after 24 hours |
| **Backoffice** | Hashed password, `HttpOnly` and `SameSite=Strict` cookie, 8 hours, rate-limited sign-in, read-only |
| **Input** | Checked in every service. Unknown fields, such as a price in an order, are refused. SQL uses parameters only |
| **Card data** | Checked in memory, never stored, logged or passed on. Only brand and last four digits are kept |
| **QR codes** | Payment codes are marked as simulations. Admission codes contain only a random value |
| **Secrets** | None in the repository, and CI scans for them. Kubernetes Secrets on the server |
| **Containers and web** | No root user, security headers, HTTPS only |

## 13. Assumptions and trade-offs

**Assumptions**

- Every card with a valid number and expiry date succeeds, and every QR code is paid after 8 seconds, as the challenge asks. So there are no declined payments and no refunds.
- The challenge sets a quota of 100 per type. The demo deliberately offers 200, so that it does not sell out while several people review it. The quota is one value in the database, set by migration `20261230000006_quota_200.sql`. It is for one event. An order can have up to 10 tickets of each type.
- Customers have no account. The checkout token lives in the browser tab, so closing the tab loses access to the order and its tickets. The page asks customers to save them.
- Revenue is booked at payment, as in the challenge's example. Strict accounting might defer it until the event.
- UPI and QRIS are simulated in AED. The real systems use INR and IDR.

**Trade-offs**

| Decision | Gain | Cost |
|---|---|---|
| Three services and databases | Clear ownership, independent failure | More to run. Totals agree only after a short delay, which the backoffice shows |
| Three languages | Shows the range the challenge suggests | More tools than a real team would choose |
| Outbox instead of a broker | No event lost, nothing more to operate | Regular database queries. A broker suits many more events |
| One small k3s server | Real Kubernetes at low cost | If the server fails, the site is down |
| PDFs created in the browser | No load on the server, sharp codes | Tickets cannot be sent by email |
| Admission codes stored readable | The same code on every visit | Someone who can read the database could copy tickets |

**Known limitations**

- No automatic backups, and one copy of each service.
- Rate limits and backoffice sessions are kept in memory. Everyone signs in again after a deployment.
- Someone who starts many orders can hold all tickets for 10 minutes. Rate limits only reduce this.
- Nothing marks an admission ticket as used, so a copy cannot be recognised.
- Traffic inside the cluster is not encrypted.

## 14. Future improvements

None of these is implemented:

1. **A real payment provider:** signed webhooks, declined payments, refunds with reversing journals, daily comparison.
2. **More payment methods:** wallet and bank transfer first.
3. **Reliability:** managed database with backups, several copies of each service, shared store for limits and sessions.
4. **Monitoring:** metrics and alerts, first for undelivered events and differing totals.
5. **Customer access:** accounts or a link by email, so tickets can be opened later and on another device.
6. **Entrance check:** a scanner that marks each ticket as used.
7. **Bot protection** for popular events.

## Use of AI

This project was built with AI assistance. Claude Code wrote code, tests and documentation under my direction, and OpenAI Codex was used for an independent audit. I set the requirements, chose and approved the architecture, and am responsible for the result.

**More documentation:** [Architecture plan](docs/stage-1-architecture-plan.md) · [Payment method guide](docs/payment-methods.md) · [Configuration](docs/configuration.md) · [Live server](docs/deployment.md)
