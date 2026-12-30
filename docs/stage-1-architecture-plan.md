# E-Ticketing & Payment Simulation Platform: Architecture and Implementation Plan

**Approved for implementation.** Revision 3: corrected after an architecture review (section 19) and three final design details (section 19.6). Source of truth: `Full-Stack Engineer Code Challenge.docx`. Written 30 December 2026.

---

## 1. Executive summary

Build three small services, each owning its own database, behind one public address:

| Service | Stack | Owns |
|---|---|---|
| **Ticket Service** | C# / ASP.NET Core (.NET 10) | Ticket types, inventory, orders, backoffice login |
| **Payment Service** | Node.js 24 / TypeScript / Fastify | Payments, transactions, payment methods |
| **Ledger Service** | Python 3.13 / FastAPI | Accounts, double-entry journal |
| **Web** | React + TypeScript (Vite) | Shop, checkout, backoffice screens |

The five decisions that matter most:

1. **Overselling is prevented by one atomic SQL update** plus a database `CHECK`, not by application locks.
2. **The browser never states a price.** The Ticket Service calculates the total and registers the payment amount with the Payment Service, server to server.
3. **Card data goes from the browser to the Payment Service only.** Only the number and expiry are requested. They are validated in memory, and only brand and last four digits are stored.
4. **A payment, its transaction record and its outgoing events commit together** (transactional outbox). If the Ledger is down, the event waits and is retried. It is never lost and never posted twice.
5. **Reserved stock is released only after the Payment Service confirms the payment is cancelled.** A customer therefore cannot pay for tickets that were already given away.

Deployment is k3s on a single VM with HTTPS, built and deployed by GitHub Actions. There is no message broker, API gateway product, service mesh or Redis: nothing in the brief needs them.

---

## 2. Requirements traceability matrix

**M** mandatory · **P** preferred · **O** optional · **B** bonus

| ID | Requirement | Class | Design | Measurable acceptance criterion |
|---|---|---|---|---|
| F1 | React single-page app | M | React + Vite | Navigation works without full page reloads |
| F2 | Gold 100 / Premium 200 / VIP 500 AED, quota 100 each | M | Seed migration | API returns exactly these prices and quotas on a fresh database. Later raised to 200 each for the demo |
| F3 | Total calculated | M | Server calculates, UI previews | 2 Gold + 1 VIP gives 700.00 AED. A price sent by the client is rejected |
| F4 | Move to checkout through an API | P | `POST /api/orders` | Checkout loads from an order ID and survives refresh |
| F5 | Credit card, any valid number succeeds | M | Card handler, Luhn check | `4242 4242 4242 4242` succeeds. An invalid number gets a field error and creates no transaction |
| F6 | QR (UPI/QRIS), success after 8 s | M | QR handler, stored due time | Success between 8.0 and 9.5 s after the QR appears. After a restart mid-wait: never before 8 s, and within 2 s of the service being ready |
| F7 | Payment always succeeds | M | No decline path | Every accepted payment ends `SUCCEEDED` |
| F8 | Transaction ID, payment reference, timestamp | M | `transactions` table | All three appear on the confirmation page and in the API |
| F9 | Transaction record per successful payment | M | Same DB transaction as success | Successful payments = transaction rows, with equal amounts |
| F10 | Ledger entries per successful payment | M | Outbox to Ledger | Exactly one journal per transaction |
| F11 | Double-entry style | P | Balanced journal, DB-enforced | An unbalanced journal is rejected by PostgreSQL itself |
| F12 | Backoffice authentication | O (valued) | Cookie session | Without a session every backoffice API returns 401 |
| F13 | Backoffice: transactions, ledger, availability | O (valued) | Three views + reconciliation | A new purchase appears in all three |
| T1 | Microservices | M | Three services | Each builds, runs and migrates independently |
| T2 | Ticket: .NET, Payment: Node/Go, Ledger: Python | M for .NET, P for the rest | As suggested | - |
| T3 | REST communication | M | JSON over HTTP | - |
| T4 | MySQL or PostgreSQL, schema, indexes, constraints | M | PostgreSQL 18 | Constraint tests pass |
| T5 | API key or client ID/secret | M | Client ID + secret per caller | Missing or wrong secret returns 401, wrong scope 403 |
| T6 | Input validation | M | Schema validation at each edge | Malformed input returns 400/422, never 500 |
| T7 | Payment idempotency | M | Key + unique constraints + row lock | 20 simultaneous confirms produce 1 transaction |
| T8 | No secrets committed | M | `.env.example` only, secret scan | gitleaks passes over full history |
| T9 | Clean UX, simple CSS | M | CSS Modules | Usable at 375 px and by keyboard |
| T10 | API-driven, Swagger, no mock data | M / P | OpenAPI per service, generated client types | `/docs` shows all three APIs online |
| T11 | Tickets, orders and ledger separated, with integrity | M | Three databases | A service's DB user cannot connect to another's database |
| T12 | Clear financial audit trail | M | Append-only tables | `UPDATE`/`DELETE` on ledger rows fails |
| T13 | Pluggable payment methods | M | Handler interface + registry | A test-only wallet handler works without editing core payment code |
| D1 | Deployed online | M | k3s on a VM | Public HTTPS address passes a smoke test |
| D2 | Kubernetes (k3s/k0s/Minikube) | P | k3s | - |
| D3 | Domain | M (free is fine) | DuckDNS or owned | Valid certificate |
| D4 | CI: lint, build, test, image build | M | GitHub Actions | All four run on every pull request |
| D5 | SonarQube, coverage reports | B | SonarQube Cloud, coverage artifacts | Reports visible |
| D6 | Unit tests for payment and ledger | B | Treated as mandatory here | ≥ 80% coverage per service |
| R1 | README with all 7 listed topics | M | `README.md` | Someone else can run it from the README alone |
| R2 | Demo and explain everything | M | Interview guide | You can answer the guide without notes |

---

## 3. Assumptions and clarifying questions

### Where the brief is ambiguous

| Topic | Assumption |
|---|---|
| "Always success" vs "any valid CC number" | Invalid cards fail **validation** and the user corrects them. They are not failed payments, so there is no decline state |
| Card brands | Any Luhn-valid number is accepted. The brand is detected for display |
| UPI/QRIS with AED prices | UPI is Indian (INR) and QRIS Indonesian (IDR). The QR is a simulated payload in AED, labelled as a simulation |
| Quota | Total for one event, not per user or per day |
| VAT | Prices are final. UAE VAT is not split out |
| Revenue timing | The brief says credit Ticket Sales Revenue at payment, so we do. Strict accounting would often defer it until the event. Worth mentioning in the interview |
| Customer accounts | None. No personal data is collected |
| Reservation length | 10 minutes (configurable) |
| Order limit | 10 per ticket type per order. This limits mistakes, not abuse: with no accounts, one visitor can place many orders |
| Refunds, settlement, fees | Out of scope. The ledger supports them later as new journals |

### Questions that change the plan

Each has a default, used unless you say otherwise.

| # | Question | Default | Why it matters |
|---|---|---|---|
| Q1 | Do you have a hosting account, ideally AWS with free credits left? | AWS EC2 | Decides the VM and cost (ADR-11). Needed on Day 1 |
| Q2 | Are you more comfortable defending Node.js or Go? | Node.js | You must explain this service line by line |
| Q3 | Do you own a domain? | DuckDNS | Affects links and certificates |
| Q4 | Can the repository be public? | Public | Affects free Sonar analysis, image pulls and how deploy fetches manifests |
| Q5 | When is the submission due, and how long must the site stay up? | 5 working days, then 4 weeks online | Decides the cut line and whether hosting credit lasts |

---

## 4. Recommended technology stack

| Layer | Choice | Why |
|---|---|---|
| Ticket Service | .NET 10 LTS, EF Core + Npgsql | C# is mandatory. .NET 10 is supported to November 2028, the same date as .NET 11, and has had a year more patching |
| Payment Service | Node.js 24, Fastify, `pg` | Same language as the frontend, so one less to defend. Supported to April 2028 and already installed |
| Ledger Service | Python 3.13, FastAPI, `psycopg` | Suggested by the brief. Generates OpenAPI from typed models |
| Database | PostgreSQL 18, one server, three databases | Deferred constraint triggers and `SKIP LOCKED` do real work here |
| Migrations | dbmate, plain SQL | One tool for three languages |
| Frontend | React, TypeScript, Vite, React Router, TanStack Query | Query handles polling, caching and errors |
| Tests | xUnit, Vitest, pytest, Testcontainers, Playwright | Real PostgreSQL in integration tests |
| Runtime | Docker Compose locally, k3s online | - |
| CI/CD | GitHub Actions, GitHub Container Registry | Next to the code |

Exact patch versions get pinned in Phase 0.

**Your machine today:** Node 24.2, Go 1.27, Python 3.13, Docker CLI, `kubectl` and `gh` are present. The **.NET SDK is not installed**, the **Docker daemon is not running**, and `pnpm` crashes on launch (we use `npm`).

---

## 5. Architecture decision records

Complexity is shown as *build / operate*.

### ADR-1: Three services, using the brief's languages
- **Alternatives:** modular monolith; two services; a separate auth or gateway service.
- **Rationale:** the brief asks for this split, and each service has a distinct reason to change: selling, taking money, accounting.
- **Trade-off:** a monolith would be simpler and could use one database transaction. We accept eventual consistency to meet the requirement. Say this openly in the interview.
- **Complexity:** medium / medium.

### ADR-2: PostgreSQL, one server with three isolated databases
- **Alternatives:** MySQL; three servers; one shared database with schemas.
- **Rationale:** each service has its own database and login, so ownership is enforced without running three servers. PostgreSQL can check that a journal balances at commit. MySQL has no deferred constraint triggers.
- **Trade-off:** the server is a shared point of failure. Splitting later means changing a connection string.
- **Complexity:** low / low.

### ADR-3: Atomic conditional update for inventory
- **Alternatives:** `SELECT … FOR UPDATE`; optimistic version column; Redis; one row per ticket.
- **Rationale:** `UPDATE … SET reserved = reserved + n WHERE quota - reserved - sold >= n` checks and reserves in one statement. A waiting request re-checks the condition after the first commits.
- **Trade-off:** buyers of one ticket type queue briefly on one row. Irrelevant for 100 tickets, a bottleneck for a stadium sale. No seat numbers.
- **Complexity:** low / low.

### ADR-4: Transactional outbox over HTTP
- **Alternatives:** compared in section 10.
- **Rationale:** survives crashes and outages using only PostgreSQL and REST.
- **Trade-off:** we write a small dispatcher, and ledger entries appear moments after payment.
- **Complexity:** medium / low.

### ADR-5: Payment registered by the server, confirmed by the browser
- **Alternatives:** browser sends amount and card to the Payment Service; Ticket Service proxies card data.
- **Rationale:** the first trusts the browser with the price, the second spreads card data to another service. Registering first avoids both. Stripe's PaymentIntent has the same shape.
- **Trade-off:** one extra call before payment.
- **Complexity:** medium / low.

### ADR-6: The Ticket Service fronts the backoffice
- **Alternatives:** every service validates admin tokens; a dedicated gateway or BFF service.
- **Rationale:** one place for admin login. The Ledger needs no public data endpoint, and service secrets never reach a browser.
- **Trade-off:** the Ticket Service gains read-only proxy code, kept in its own `Backoffice` module so it can be moved out.
- **Complexity:** low / low.

### ADR-7: Cookie session for administrators
- **Alternatives:** JWT in browser storage; external identity provider.
- **Rationale:** an `HttpOnly`, `Secure`, `SameSite=Strict` cookie cannot be read by JavaScript and works because everything is on one origin.
- **Trade-off:** admins sign in again after a redeploy, because session keys are not persisted. Fine for one demo admin.
- **Complexity:** low / low.

### ADR-8: Money as whole fils in `BIGINT`
- **Alternatives:** `NUMERIC(12,2)`; floating point.
- **Rationale:** 100.00 AED is `10000`. Integers behave identically in C#, JavaScript, Python, JSON and SQL. JavaScript has no built-in decimal type.
- **Trade-off:** convert for display, in one shared formatting function. Node's PostgreSQL driver returns `BIGINT` as text, so the Payment Service converts it once at the database edge and rejects anything that is not a safe integer.
- **Complexity:** low / low.

### ADR-9: SQL-first migrations with dbmate
- **Alternatives:** EF migrations + node-pg-migrate + Alembic.
- **Rationale:** the triggers and constraints are the financial guarantees, and you must explain the schema. Plain SQL shows both.
- **Trade-off:** EF mappings are maintained by hand. Integration tests catch drift.
- **Complexity:** low / low.

### ADR-10: k3s on one VM
- **Alternatives:** Docker Compose on a VM; managed Kubernetes; Render/Fly-style platforms.
- **Rationale:** the brief names k3s as preferred, and it includes ingress and storage. Compose stays as the local setup and the fallback.
- **Trade-off:** more to learn, and a single node is not highly available.
- **Complexity:** medium / medium. This is the choice most likely to cost time, so we deploy an empty skeleton on Day 1, before building features.

### ADR-11: AWS EC2, 4 GB instance

k3s needs [at least 2 cores and 2 GB](https://docs.k3s.io/installation/requirements) before our workloads, so 2 GB is too tight. We need 4 GB.

| Option | Facts checked today | Verdict |
|---|---|---|
| **AWS EC2 `c7i-flex.large`** (2 vCPU, 4 GB) | [Free-tier eligible](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html). New accounts get [up to $200 credit for up to 6 months](https://aws.amazon.com/free/faqs/) | **Recommended** if the account qualifies. About [$62/month](https://aws-pricing.com/c7i-flex.large.html) for the machine, roughly $68 with disk and public address |
| DigitalOcean Basic (2 vCPU, 4 GB) | About [$24/month](https://www.digitalocean.com/pricing/droplets), from third-party price lists | **Fallback.** Predictable and quick to set up |
| Hetzner CX23 (2 vCPU, 4 GB) | About €6/month, but [listed as unavailable](https://vpsgrade.com/hetzner-cx23-entry-plan-sold-out/) in late December, with short restocks | Only if you happen to find one |
| Oracle Always Free (Arm) | Reported [cut to 2 OCPU / 12 GB](https://www.linuxtoday.com/blog/oracle-quietly-cuts-free-tier-ampere-a1-resources-in-half/), often out of capacity | Free, but unreliable before a deadline |

- **How long credit lasts:** sign-up gives $100, about **6 weeks**. The other $100 needs extra onboarding tasks and extends it to about 12 weeks. Set a budget alert.
- **Memory estimate:** k3s up to 1.6 GB ([its own measurement](https://docs.k3s.io/reference/resource-profiling), which includes monitoring we don't run), database 0.4 GB, three services 0.6 GB, operating system 0.3 GB. That is about 2.9 GB of 4 GB. Phase 1 measures the real figure.
- **Trade-off:** credits expire. Accounts created before 15 July 2025 follow older rules, so check yours (Q1).
- **Complexity:** low / low.

### ADR-12: Consistent response envelope
- **Alternatives:** bare resources with RFC 9457 errors.
- **Rationale:** follows your global engineering rules: `{ success, data, error, meta }`.
- **Trade-off:** less standard than RFC 9457, but predictable across three languages.
- **Complexity:** low / low.

### ADR-13: Admission tickets issued with the paid order, PDFs made in the browser
- **Decision:** the Ticket Service issues one ticket per purchased unit in the transaction that marks the order `PAID`. The browser creates PDFs with jsPDF.
- **Alternatives:** a separate ticket service, issuing in a later job, or PDFs on the server.
- **Rationale:** in one transaction there is no paid order without tickets and no ticket without payment. jsPDF loads only on download (130 KB compressed), and draws the code as vectors that stay sharp. A server library would add load to a small server.
- **Trade-off:** the admission token is stored readable, so the code is the same on every visit. Someone who can read the database could copy tickets. Deriving tokens from a key would avoid that, but losing the key would invalidate every ticket.
- **Complexity:** low / low.

---

## 6. System architecture and diagrams

### 6.1 High-level architecture

```mermaid
flowchart TB
    B["Browser: React SPA"]
    subgraph EDGE["One public HTTPS origin"]
        I["Traefik ingress"]
    end
    W["Web: static files"]
    T["Ticket Service: C# .NET"]
    P["Payment Service: Node.js"]
    L["Ledger Service: Python"]
    TD[("ticket_db")]
    PD[("payment_db")]
    LD[("ledger_db")]

    B --> I
    I -->|"/"| W
    I -->|"/api"| T
    I -->|"/api/payments"| P
    T -->|"register, cancel, read"| P
    P -->|"payment succeeded"| T
    P -->|"payment succeeded"| L
    T -->|"read only"| L
    T --- TD
    P --- PD
    L --- LD
```

`/internal/*` is never routed by the ingress.

### 6.2 Service interactions

```mermaid
flowchart LR
    subgraph Sync["Synchronous: caller waits"]
        T1["Ticket"] -->|"PUT payment for order"| P1["Payment"]
        T1 -->|"POST cancel"| P1
        T1 -->|"GET transactions"| P1
        T1 -->|"GET journals, trial balance"| L1["Ledger"]
    end
    subgraph Async["Asynchronous: outbox with retry"]
        O["Payment outbox"] -->|"POST payment event"| T2["Ticket: mark PAID"]
        O -->|"POST payment event"| L2["Ledger: post journal"]
    end
```

### 6.3 Checkout and payment

```mermaid
sequenceDiagram
    autonumber
    actor U as Browser
    participant T as Ticket Service
    participant P as Payment Service
    participant L as Ledger Service

    U->>T: POST /api/orders with items and Idempotency-Key
    Note over T: One DB transaction<br/>price, create order, reserve stock
    T-->>U: orderId, total, expiresAt, checkoutToken

    U->>T: POST /api/orders/{id}/payment
    T->>P: PUT /internal/payments/by-order/{orderId} with amount
    P-->>T: paymentId
    T-->>U: paymentId

    alt Credit card
        U->>P: POST /api/payments/{id}/confirm with card
        Note over P: Validate card in memory<br/>Lock payment, check status then deadline<br/>One DB transaction<br/>SUCCEEDED, transaction, outbox
        P-->>U: transactionId, reference, timestamp
    else QR
        U->>P: POST /api/payments/{id}/confirm with QR
        Note over P: Store PROCESSING and due time
        P-->>U: QR payload, completesAt
        Note over P: Worker checks every 250 ms, finds it due after 8 s<br/>One DB transaction<br/>SUCCEEDED, transaction, outbox
        loop Every second
            U->>P: GET /api/payments/{id}
            P-->>U: status
        end
    end

    par Outbox to Ticket
        P->>T: payment.succeeded
        Note over T: One DB transaction<br/>order PAID, event stored, reserved becomes sold,<br/>one admission ticket per purchased unit
        T-->>P: 200
    and Outbox to Ledger
        P->>L: payment.succeeded
        Note over L: Debit gateway, credit revenue
        L-->>P: 200 or 201
    end
```

**From payment to tickets:**

```mermaid
sequenceDiagram
    autonumber
    actor U as Browser
    participant P as Payment Service
    participant T as Ticket Service
    participant D as ticket_db

    P->>T: payment.succeeded
    T->>D: BEGIN, order PENDING_PAYMENT to PAID
    alt This event changed the order
        T->>D: Store event, move stock, insert tickets 1..n, COMMIT
        T-->>P: 200
    else Already paid by the identical event
        T->>D: ROLLBACK
        T-->>P: 200, nothing issued
    else Anything fails
        T->>D: ROLLBACK
        T-->>P: error, the outbox sends the event again
    end
    loop Every second until tickets are there
        U->>T: GET /api/orders/{id}, then /tickets
        T-->>U: tickets with admission codes
    end
    Note over U: Show, print or save as PDF
```

Every 30 seconds and at startup, the Ticket Service also issues tickets for paid orders that have none. These are orders paid before this feature, or by an older version during an update.

### 6.4 Reservation expiry

```mermaid
sequenceDiagram
    autonumber
    participant S as Ticket expiry worker
    participant P as Payment Service

    S->>P: PUT /internal/payments/by-order/{orderId}
    Note over P: Returns the payment, creating it if missing<br/>Accepted even after the deadline
    S->>P: POST /internal/payments/{id}/cancel
    alt Cancelled now or earlier
        P-->>S: CANCELLED
        Note over S: One DB transaction<br/>order EXPIRED, stock released
    else Processing or succeeded
        P-->>S: 409 with status
        Note over S: Keep stock, event will mark PAID
    else Payment Service unreachable
        Note over S: Keep stock, try again later
    end
```

**Orders whose payment was never registered** follow the same path. The first call creates the payment, already past its deadline, so nobody can pay it. The second cancels it. The cancelled row stays, so a delayed registration that arrives later finds it and cannot create a payable one. Stock is released only after that.

### 6.5 Database relationships

Solid lines are foreign keys. Dotted lines are references across services, which hold an ID without a foreign key.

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

    ADMIN_USERS {
        uuid id PK
        text username UK
        text password_hash
    }
    TICKET_TYPES {
        smallint id PK
        text code UK
        bigint price_minor
    }
    TICKET_INVENTORY {
        smallint ticket_type_id PK, FK
        int quota
        int reserved
        int sold
    }
    ORDERS {
        uuid id PK
        text status
        bigint total_minor
        uuid idempotency_key UK
        timestamptz expires_at
    }
    ORDER_ITEMS {
        uuid order_id PK, FK
        smallint ticket_type_id PK, FK
        int quantity
        bigint unit_price_minor
    }
    PAYMENT_EVENTS {
        uuid event_id PK
        uuid order_id FK, UK
        uuid transaction_id UK
        text transaction_no UK
    }
    ISSUED_TICKETS {
        uuid id PK
        text ticket_no UK
        uuid order_id FK, UK
        smallint ticket_type_id FK
        int sequence_no UK
        bigint unit_price_minor
        text status
        text admission_token UK
        timestamptz issued_at
    }
    PAYMENTS {
        uuid id PK
        uuid order_id UK
        text status
        bigint amount_minor
        text method
        timestamptz process_after
    }
    TRANSACTIONS {
        uuid id PK
        uuid payment_id FK, UK
        text transaction_no UK
        text payment_reference UK
        bigint amount_minor
    }
    OUTBOX_EVENTS {
        bigint id PK
        uuid event_id
        text destination
        timestamptz delivered_at
    }
    LEDGER_ACCOUNTS {
        smallint id PK
        text code UK
        text type
    }
    JOURNAL_ENTRIES {
        uuid id PK
        uuid event_id UK
        uuid transaction_id UK
        text event_type UK
        bigint amount_minor
        char currency
    }
    LEDGER_ENTRIES {
        bigint id PK
        uuid journal_id FK
        smallint account_id FK
        text direction
        bigint amount_minor
    }
```

### 6.6 Order and payment states

```mermaid
stateDiagram-v2
    direction LR
    state "Order" as O {
        [*] --> PENDING_PAYMENT
        PENDING_PAYMENT --> PAID: payment event
        PENDING_PAYMENT --> EXPIRED: payment confirmed cancelled
        PAID --> [*]
        EXPIRED --> [*]
    }
    state "Payment" as P {
        [*] --> CREATED
        CREATED --> SUCCEEDED: card confirmed
        CREATED --> PROCESSING: QR shown
        PROCESSING --> SUCCEEDED: 8 seconds elapsed
        CREATED --> CANCELLED: order expired
        SUCCEEDED --> [*]
        CANCELLED --> [*]
    }
```

There is no `FAILED` state because the brief says payments always succeed. Real declines would add one state and one handler result.

### 6.7 Deployment

```mermaid
flowchart TB
    DEV["Push to main"] --> GA["GitHub Actions<br/>lint, test, build, scan"]
    GA -->|"images tagged by commit"| REG["GitHub Container Registry"]
    GA -->|"SSH, deploy command only"| K
    U["Users"] -->|"HTTPS 443"| TR
    LE["Let's Encrypt"] -.->|"certificate"| TR
    subgraph VM["One VM: 2 vCPU, 4 GB"]
        subgraph K["k3s"]
            TR["Traefik"]
            MJ["Migration job"]
            WEB["web"]
            TK["ticket-service"]
            PY["payment-service"]
            LG["ledger-service"]
            PG[("PostgreSQL + persistent volume")]
            TR --> WEB
            TR --> TK
            TR --> PY
            TK --> PG
            PY --> PG
            LG --> PG
            MJ --> PG
        end
    end
    REG --> K
```

---

## 7. Service responsibilities and boundaries

| Service | Does | Does not |
|---|---|---|
| **Ticket** | Prices, totals, reservations, order lifecycle, expiry worker, admin login, backoffice reads | See card data. Decide whether a payment succeeded. Know account codes |
| **Payment** | Payment lifecycle, method handlers, transaction record, QR worker, outbox worker | Know ticket types or stock. Choose debit and credit accounts |
| **Ledger** | Chart of accounts, posting rules, balanced journals, trial balance | Call other services. Edit or delete history |
| **Web** | Presentation, previews, form checks | Decide prices, availability or payment results |

**Why the Ledger picks the accounts:** the Payment Service reports a business fact ("this payment succeeded"). The Ledger decides what it means in accounting terms, so accounting changes stay in one service.

### Pluggable payment methods

```
PaymentService
├── PaymentMethodHandler    interface: method, validate(details), start(payment, details), complete(payment, details) for pending methods
├── HandlerRegistry         method name → handler
├── CardPaymentHandler      start → succeeded
└── QrPaymentHandler        start → pending until T+8 s; complete → succeeded
```

`start` returns either `succeeded` (with reference and safe display details) or `pending` (with due time and what to show the user). State changes, transactions and events belong to `PaymentService`, so a new handler cannot get them wrong.

`CardPaymentHandler` is the brief's `VisaMasterCardHandler`. The name is broader because the brief also says *any* valid card succeeds.

**Adding a method that finishes immediately or after a known delay** (a wallet, for example) means one handler, one registry line and one UI component. No migration or ledger change is needed.

**Adding a method that waits for an outside callback** (bank transfer, crypto) also needs a callback endpoint and a small migration, because a pending payment must currently have a due time. The transaction, outbox and ledger parts stay the same.

---

## 8. Database design

### Conventions
- Money: `BIGINT` fils plus `CHAR(3)` currency. Times: `TIMESTAMPTZ` in UTC.
- Public IDs: random UUIDs. Statuses: `TEXT` + `CHECK`, easier to extend than enums.
- Each database has an **owner** login (migrations) and a restricted **app** login (runtime). `CONNECT` is revoked from `PUBLIC`, because PostgreSQL grants it by default.

### 8.1 `ticket_db` (Ticket Service)

| Table | Columns | Constraints and indexes |
|---|---|---|
| `ticket_types` | `id SMALLINT`, `code TEXT`, `name TEXT`, `price_minor BIGINT`, `currency CHAR(3)` | PK `id`; UNIQUE `code`; CHECK price > 0 |
| `ticket_inventory` | `ticket_type_id SMALLINT`, `quota INT`, `reserved INT`, `sold INT` | PK/FK → `ticket_types`; CHECK all ≥ 0; **CHECK `reserved + sold <= quota`** |
| `orders` | `id UUID`, `status TEXT`, `total_minor BIGINT`, `currency CHAR(3)`, `idempotency_key UUID`, `request_hash BYTEA`, `checkout_token_hash BYTEA`, `token_key_id TEXT`, `payment_id UUID NULL`, `expires_at`, `created_at`, `paid_at NULL` | PK `id`; UNIQUE `idempotency_key`; UNIQUE `payment_id`; CHECK status; CHECK `(status = 'PAID') = (paid_at IS NOT NULL)`; CHECK paid ⇒ `payment_id` set; partial index on `expires_at` where pending |
| `order_items` | `order_id UUID`, `ticket_type_id SMALLINT`, `quantity INT`, `unit_price_minor BIGINT` | PK (`order_id`, `ticket_type_id`); FKs to both parents; CHECK quantity 1-10; index on `ticket_type_id` |
| `payment_events` | `event_id UUID`, `event_type TEXT`, `order_id UUID`, `payment_id UUID`, `transaction_id UUID`, `transaction_no TEXT`, `amount_minor BIGINT`, `currency CHAR(3)`, `method TEXT`, `occurred_at`, `received_at` | PK `event_id`; FK `order_id`; UNIQUE `order_id`, `payment_id`, `transaction_id`, `transaction_no`; append-only |
| `issued_tickets` | `id UUID`, `ticket_no TEXT`, `order_id UUID`, `ticket_type_id SMALLINT`, `sequence_no INT`, `unit_price_minor BIGINT`, `status TEXT`, `admission_token TEXT`, `issued_at` | PK `id`; UNIQUE `ticket_no`; UNIQUE `admission_token`; **UNIQUE (`order_id`, `sequence_no`)**; composite FK (`order_id`, `ticket_type_id`) → `order_items`; append-only |
| `admin_users` | `id UUID`, `username TEXT`, `password_hash TEXT`, `created_at` | PK `id`; unique index on `lower(username)` |

`unit_price_minor` is a snapshot, so a later price change never rewrites an old order. `paid_at` is the time the payment completed, copied from the event.

### 8.2 `payment_db` (Payment Service)

| Table | Columns | Constraints and indexes |
|---|---|---|
| `payments` | `id UUID`, `order_id UUID`, `status TEXT`, `amount_minor BIGINT`, `currency CHAR(3)`, `checkout_token_hash BYTEA`, `method TEXT NULL`, `method_details JSONB`, `confirm_key UUID NULL`, `confirm_fingerprint BYTEA NULL`, `process_after NULL`, `expires_at`, `created_at`, `updated_at` | PK `id`; **UNIQUE `order_id`**; CHECK amount > 0; CHECK status; CHECK processing ⇒ `process_after` set; CHECK processing or succeeded ⇒ `method` and `confirm_key` set; UNIQUE (`id`, `order_id`, `amount_minor`, `currency`) as the target for `transactions`; partial index on `process_after` where processing |
| `transactions` | `id UUID`, `transaction_no TEXT`, `payment_id UUID`, `order_id UUID`, `payment_reference TEXT`, `method TEXT`, `amount_minor BIGINT`, `currency CHAR(3)`, `completed_at` | PK `id`; **composite FK (`payment_id`, `order_id`, `amount_minor`, `currency`) → `payments`**; **UNIQUE `payment_id`**; UNIQUE `transaction_no`; UNIQUE `payment_reference`; index on `completed_at DESC`; append-only |
| `outbox_events` | `id BIGINT`, `event_id UUID`, `payment_id UUID`, `event_type TEXT`, `destination TEXT`, `payload JSONB`, `attempts INT`, `next_attempt_at`, `last_error TEXT NULL`, `delivered_at NULL` | PK `id`; FK `payment_id`; UNIQUE (`event_id`, `destination`); partial index on `next_attempt_at` where undelivered |

- **A registered payment cannot be altered.** The app login may update only `status`, `method`, `method_details`, `confirm_key`, `confirm_fingerprint`, `process_after` and `updated_at`. PostgreSQL refuses changes to order, amount, currency, token hash or expiry.
- The composite foreign key means a transaction can never differ in amount from its payment.
- `expires_at` is stored in whole seconds, so every language compares it identically.
- `method_details` holds only an allow-listed shape such as `{brand, last4}`.
- `method` has no fixed list of values in the database, so new methods need no migration.
- There is one outbox row **per destination**, so a Ledger outage never delays the order becoming `PAID`.

### 8.3 `ledger_db` (Ledger Service)

| Table | Columns | Constraints and indexes |
|---|---|---|
| `ledger_accounts` | `id SMALLINT`, `code TEXT`, `name TEXT`, `type TEXT`, `normal_side TEXT` | PK `id`; UNIQUE `code`; CHECK type and side |
| `journal_entries` | `id UUID`, `event_id UUID`, `event_type TEXT`, `transaction_id UUID`, `transaction_no TEXT`, `order_id UUID`, `description TEXT`, `amount_minor BIGINT`, `currency CHAR(3)`, `payment_id UUID NULL`, `method TEXT NULL`, `occurred_at`, `posted_at` | PK `id`; **UNIQUE `event_id`**; **UNIQUE (`transaction_id`, `event_type`)**, also for `transaction_no` and `payment_id`; CHECK amount > 0; index on `posted_at DESC` |
| `ledger_entries` | `id BIGINT`, `journal_id UUID`, `account_id SMALLINT`, `direction TEXT`, `amount_minor BIGINT` | PK `id`; FKs to journal and account; CHECK amount > 0; CHECK direction is DEBIT or CREDIT; indexes on `journal_id` and `account_id` |

Seed accounts: `1010 Payment Gateway Clearing` (asset, debit) and `4000 Ticket Sales Revenue` (revenue, credit).

Example, an order of 700.00 AED:

| Account | Debit | Credit |
|---|---|---|
| 1010 Payment Gateway Clearing | 70000 | |
| 4000 Ticket Sales Revenue | | 70000 |

**Guarantees enforced by PostgreSQL, not only by code:**
- A deferred constraint trigger, on inserts to **both** journal tables, checks at commit that each journal has at least two lines and that debits = credits = the journal's `amount_minor`. This rejects empty journals and lines added to a posted journal.
- Triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on journals, ledger entries and transactions. The app login lacks those permissions too.
- Currency sits on the journal, so one journal cannot mix currencies.
- The app login can only read `ledger_accounts`, so an account cannot be changed under existing entries.
- Corrections are new reversing journals with their own `event_type`. One transaction can therefore have one posting and one reversal, but never two postings.

**What the database cannot check:** that the *right* accounts were used. Debiting revenue and crediting the gateway also balances. A unit test on the posting rule covers this. A database superuser can still bypass any trigger.

### 8.4 Transaction boundaries

All use PostgreSQL's default `READ COMMITTED`. Safety comes from row locks and constraints.

| Boundary | Commits together |
|---|---|
| Create order | Order, items, stock reservation |
| Confirm card / complete QR | Payment `SUCCEEDED`, transaction row, two outbox rows |
| Start QR | Payment `PROCESSING`, due time |
| Apply payment to order | Order `PAID` and `payment_id`, accepted event, `reserved - n`, `sold + n`, one ticket per unit (only if still pending) |
| Expire order | Order `EXPIRED`, `reserved - n` (only if still pending) |
| Post journal | Journal and all its lines |

Stock rows are always updated in ascending `ticket_type_id`, so two mixed orders cannot deadlock.

**Two ordering rules protect these transactions:**
- **Create order** inserts the order row *first*, then reserves stock. A simultaneous retry with the same key waits on the unique key and gets the original order back, never a false "sold out". If stock is short, the order insert rolls back too.
- **Paid and expired** both start with `UPDATE orders SET status = … WHERE id = … AND status = 'PENDING_PAYMENT'`. Stock changes only if that updated one row, so a duplicate event or a second worker can never move stock twice.

---

## 9. API contracts

### Common rules

```json
{ "success": true, "data": {}, "error": null, "meta": null }
```
```json
{ "success": false, "data": null,
  "error": { "code": "INSUFFICIENT_STOCK", "message": "Only 3 VIP tickets are left.", "details": [] },
  "meta": { "correlationId": "…" } }
```

- Amounts are integers in fils. Times are ISO 8601 UTC. Unknown fields are rejected.
- Lists take `page` and `limit` (max 100) and return `meta: { total, page, limit }`.
- Services call each other with `X-Client-Id` and `X-Client-Secret`.
- Common errors: `400` malformed, `401` unauthenticated, `403` wrong scope, `404` not found, `422` failed validation, `429` rate limited, `500` generic message, `503` dependency unavailable.

### 9.1 Ticket Service

| Method and path | Auth | Request | Success | Specific errors |
|---|---|---|---|---|
| `GET /api/ticket-types` | Public | - | `[{code, name, priceMinor, currency, quota, available}]` | - |
| `POST /api/orders` | Public + `Idempotency-Key` (UUID) | `{items:[{code, quantity}]}` | `201` new, `200` replay: `{orderId, status, canPay, items, totalMinor, currency, expiresAt, serverTime, checkoutToken}` | `409 INSUFFICIENT_STOCK`, `409 CHECKOUT_SESSION_ENDED`, `422 IDEMPOTENCY_KEY_REUSED` |
| `GET /api/orders/{id}` | Checkout token | - | Order as above without the token, plus `paymentId` (null until registered) | `404` |
| `GET /api/orders/{id}/tickets` | Checkout token | - | `{orderId, transactionNo, currency, tickets:[{ticketNo, sequenceNo, code, name, unitPriceMinor, status, issuedAt, admissionCode}]}`. Empty list while a paid order waits for its tickets | `404`, `409 ORDER_NOT_PAID` |
| `POST /api/orders/{id}/payment` | Checkout token | - | `{paymentId}`, same result every time, also once `PAID` or when a payment started in time passes the deadline | `409 ORDER_EXPIRED`, `503 PAYMENT_UNAVAILABLE` |
| `POST /internal/payment-events` | Client: payment | Event below | `200`, also for duplicates | `409 EVENT_CONFLICT` if any fact differs from the order or from the accepted event, `409 ORDER_STATE_CONFLICT` if expired |
| `POST /api/backoffice/session` | Public, rate limited | `{username, password}` | `200` + cookie | `401` (same message for unknown user) |
| `GET` / `DELETE /api/backoffice/session` | Admin | - | Current user / signed out | `401` |
| `GET /api/backoffice/inventory` | Admin | - | `[{code, quota, reserved, sold, available}]` | `401` |
| `GET /api/backoffice/transactions` | Admin | `page, limit` | Transaction list | `503` |
| `GET /api/backoffice/journal-entries` | Admin | `page, limit` | Journals with lines | `503` |
| `GET /api/backoffice/reconciliation` | Admin | - | Paid orders, transaction and ledger totals, undelivered events, difference | A service that is down shows as unavailable |

Order validation: 1-3 items, unique known codes, whole quantities 1-10.

- Items are sorted before hashing, so the same order listed differently is still a replay.
- A replay returns the order's **current** status, which may be `PAID` or `EXPIRED`. A failed request such as "sold out" is not remembered, so its key can be used again.
- `canPay` is true only while the order is pending and before its deadline.
- **Payment event with no stored payment ID:** the event is trusted because only the Payment Service can send it, and it allows one payment per order. The receiver matches on order, amount and currency, and saves the payment ID in the same update. A *different* stored ID is a conflict.
- **Repeated payment event:** the accepted event is stored in `payment_events` together with the paid order. A repeat must equal it in event ID, type, payment, order, transaction ID and reference, amount, currency, method and time (in milliseconds). Only the correlation ID may differ. Orders paid before this table existed are compared by order, payment, amount, currency and time.
- **Admission code:** `ETICKET-ADMIT:1:` followed by 256 random bits. It contains no order or payment data, and is neither a web link nor a UPI or QRIS code, so no payment app can act on it.
- Responses containing the token are sent with `Cache-Control: no-store`.

### 9.2 Payment Service

| Method and path | Auth | Request | Success | Specific errors |
|---|---|---|---|---|
| `POST /api/payments/{id}/confirm` | Checkout token + `Idempotency-Key` | `{method:"CARD", details:{number, expiryMonth, expiryYear}}` or `{method:"QR", details:{scheme:"UPI" or "QRIS"}}` | `200`: payment below | `409 PAYMENT_ALREADY_CONFIRMED`, `409 PAYMENT_EXPIRED`, `422 INVALID_CARD`, `422 UNSUPPORTED_METHOD`, `422 IDEMPOTENCY_KEY_REUSED` |
| `GET /api/payments/{id}` | Checkout token | - | Payment below | `404` |
| `PUT /internal/payments/by-order/{orderId}` | Client: ticket | `{amountMinor, currency, expiresAt, checkoutTokenHash}` | `201` new, `200` if every field matches | `409 REGISTRATION_CONFLICT` if any field differs |
| `POST /internal/payments/{id}/cancel` | Client: ticket | - | `200 CANCELLED`, repeatable | `409` with current status |
| `GET /internal/transactions` | Client: ticket | `page, limit` | Transaction list | - |
| `GET /internal/summary` | Client: ticket | `before` (cutoff time) | Count and total up to the cutoff, undelivered events, oldest age | - |

```json
{ "paymentId": "…", "status": "SUCCEEDED", "method": "CARD",
  "amountMinor": 70000, "currency": "AED",
  "display": { "brand": "VISA", "last4": "4242" },
  "nextAction": null,
  "transaction": { "transactionId": "TXN-…", "paymentReference": "CARD-…", "completedAt": "2026-12-30T12:00:00Z" } }
```

While a QR is pending, `transaction` is `null` and `nextAction` is `{type:"SHOW_QR", payload, completesAt}`.

Card validation: 12-19 digits, Luhn check, not expired. Error messages never repeat the card number. A rejected card saves nothing, so the same key can be used with a corrected card.

**CVV and cardholder name are deliberately not collected.** A simulation cannot verify them, so asking would add risk without benefit.

**Registration ignores the deadline.** The internal `PUT` accepts an `expiresAt` in the past, because the expiry worker needs it. The deadline is enforced when confirming.

**Registration is immutable.** The Ticket Service sends the values stored on its order, including the token hash. The expiry worker's repeat is therefore always identical, even after a secret is rotated.

### 9.3 Ledger Service (internal only)

| Method and path | Auth | Request | Success | Specific errors |
|---|---|---|---|---|
| `POST /internal/events` | Client: payment | Event below | `201` posted, `200` identical duplicate | `409 EVENT_CONFLICT`; `422` unsupported event |
| `GET /internal/journal-entries` | Client: ticket (read) | `page, limit` | Journals with lines | - |
| `GET /internal/trial-balance` | Client: ticket (read) | `before` (cutoff time) | Journal count, debit and credit totals per account | - |

```json
{ "eventId": "…", "type": "payment.succeeded", "occurredAt": "…", "correlationId": "…",
  "data": { "paymentId": "…", "orderId": "…", "transactionId": "…", "transactionNo": "TXN-…",
            "amountMinor": 70000, "currency": "AED", "method": "CARD" } }
```

**Duplicate or conflict?** The Ledger inserts with `ON CONFLICT DO NOTHING`. If nothing was inserted, it loads the existing journal and compares event ID, type, payment, order, transaction ID and reference, amount, currency, method and time (in milliseconds). All equal: `200`. Any difference: `409`, nothing is written, and an error is logged. A payment, transaction or reference can be posted only once per event type. Journals from before payment ID and method were stored have no value there, so those two are not compared for them.

Every service has `GET /health/live` and `GET /health/ready`. One Swagger UI page at `/docs`, served by Web from the files in `contracts/`, documents all three. The Ledger itself stays private.

---

## 10. Financial transaction and consistency strategy

### 10.1 Comparing strategies

| Strategy | Strength | Problem here | Verdict |
|---|---|---|---|
| One shared database transaction | Simplest, immediate | Removes service ownership | No |
| Two-phase commit | Strong consistency | Blocks when a participant is down, poor support over REST | No |
| Direct calls, no outbox | Little code | A crash between "paid" and "post to ledger" loses the entry silently | No |
| **Outbox + HTTP + idempotent receivers** | No lost events, only PostgreSQL needed | Slight delay, small dispatcher | **Yes** |
| Outbox + RabbitMQ/Kafka | Scales to many consumers | Another system to run for two consumers. The outbox is still needed | Later |
| Orchestrated saga engine | Good for long workflows | Payment always succeeds, and the only undo step is releasing stock | No |

**What this guarantees:** each database is strongly consistent on its own. Across services, delivery is *at least once* and receivers ignore duplicates, so each effect happens *once*.

### 10.2 Duplicate payment protection

| Layer | Stops |
|---|---|
| Pay button disabled while sending | Accidental double click |
| Unique `idempotency_key` on orders | A retried checkout reserving twice |
| Unique `order_id` on payments | Two payments for one order |
| Row lock + status check on confirm | Simultaneous confirms |
| `Idempotency-Key` on confirm | A network retry: the original result is returned |
| Unique `payment_id` on transactions | Any bug that gets past the above |
| Unique `event_id` and (`transaction_id`, `event_type`) in the ledger | Repeated event delivery |

Confirm behaviour: same key and content returns the original result. Same key with different content returns `422`. A new key on an already confirmed payment returns `409`.

**The fingerprint never includes the card number.** Card numbers have so little variety that a stored hash can be reversed by brute force. We compare method, brand and last four digits instead.

### 10.3 Why a customer cannot pay for released stock

Suppose a hold expires at the moment the customer presses Pay.

- Confirm and cancel both lock the same payment row, so one happens first.
- **Confirm first:** cancel returns `409` and stock stays held. The event then marks the order `PAID`.
- **Cancel first:** confirm returns `409 PAYMENT_EXPIRED`. No money is taken and stock is released.
- **Payment Service down:** stock stays held. We prefer briefly unsellable tickets to overselling.

Correctness depends on the row lock, not on server clocks agreeing.

#### When the deadline passes before the expiry worker runs

**The deadline ends the right to start paying. The worker only returns stock.** The payment database's clock decides, read *after* the row lock is held.

Confirm checks in this order: valid token → valid input → lock the row → **status** → **deadline**.

| Situation after the deadline | Behaviour |
|---|---|
| Payment `CREATED`, worker has not run | Confirm returns `409 PAYMENT_EXPIRED`. Stock stays held |
| Payment `SUCCEEDED` earlier, reply lost | The same key returns the original success, **never** "expired" |
| QR started before the deadline, ends after it | Completes normally. The order becomes `PAID` |
| Payment was never registered, customer asks to pay | The **public** `POST /api/orders/{id}/payment` returns `409 ORDER_EXPIRED` without calling the Payment Service |
| Payment was never registered, expiry worker runs | The **internal** `PUT` still accepts it, then the worker cancels it and releases stock (6.4) |
| Order is read | Status `PENDING_PAYMENT`, `canPay: false` |
| Worker is stopped for hours | Stock is held too long, but never oversold or paid for late |
| Ticket Service clock runs fast | Cancel may come early. The customer must start again, but no money is taken |

### 10.4 What happens when each step fails

| Failure | Result | Recovery |
|---|---|---|
| Crash while creating an order | Rolled back, nothing reserved | Browser retries with the same key |
| Response lost after the order was created | Order exists | Same key returns the same order |
| Payment Service down at registration | `503`, order still held | User retries until expiry |
| Payment created, response lost | Payment exists, order has no payment ID | The repeated `PUT` returns it |
| Payment succeeds while the order still has no payment ID | Event is accepted: order, amount and currency match | The same update stores the payment ID and marks the order `PAID` |
| Crash during card confirm | Rolled back, payment still `CREATED` | Retry with the same key |
| Confirmed, response lost | Payment `SUCCEEDED` | Retry or refresh shows the result |
| Payment Service restarts during the 8 s wait | Due time is in the database | Worker completes it after restart |
| Crash after commit, before sending events | Outbox rows undelivered | Worker sends them after restart |
| Ledger down | Customer sees success, order `PAID` | Outbox retries, backoffice shows the backlog |
| Ledger posted, reply lost | Event sent again | Contents match: returns `200`, posts nothing |
| Same event ID, different contents | Refused with `409` | Highlighted at once. A person investigates |
| Ticket Service down after payment | Payment is safe, stock still held | Outbox retries, then order becomes `PAID` |
| Crash between cancelling and releasing stock | Payment cancelled, stock held | Next run cancels again harmlessly, then releases |
| Event for an already expired order | Should be impossible | Rejected and logged as critical, stays visible as undelivered |

#### Every state transition

| Transition | Guard | Commits with | If repeated |
|---|---|---|---|
| Order → `PENDING_PAYMENT` | Unique key, stock available | Items, reservation | Returns the same order |
| Payment → `CREATED` | Unique order | - | Same fields: same payment. Different: `409` |
| `CREATED` → `SUCCEEDED` (card) | Row lock, status, deadline | Transaction, two outbox rows | Same key returns the result |
| `CREATED` → `PROCESSING` (QR) | Row lock, status, deadline | Due time | Same key returns the same QR and due time |
| `PROCESSING` → `SUCCEEDED` | Row lock, due time reached | Transaction, two outbox rows | No longer `PROCESSING`, so skipped |
| `CREATED` → `CANCELLED` | Row lock, status | - | `200` again |
| Order → `PAID` | Still pending, amount and currency match, stored payment ID is empty or the same | Reserved becomes sold | Identical: `200`. Different: `409` |
| Order → `EXPIRED` | Still pending, payment confirmed `CANCELLED` | Reservation released | No row changes |

Every other transition is refused. The expiry worker holds no database transaction while it calls the Payment Service.

### 10.5 Retry rules
- Each destination has its own sender, so a slow Ledger cannot delay the Ticket Service. A sender claims at most 5 events at a time, so its claim cannot run out midway.
- The worker claims a row by moving `next_attempt_at` 30 seconds ahead, commits, then sends. No database lock is held during a network call, and the claim outlasts the 3-second timeout. The backoff is set only after a failure.
- Backoff is exponential with jitter: 1 s, 2 s, 4 s and so on, up to 60 seconds. **Financial events are never dropped.**
- After 10 attempts, or at once for a `409` or `422`, an error is logged and the backoffice highlights the event. Retries continue, so a fixed receiver recovers by itself.
- Service calls time out after 3 seconds.

### 10.6 Audit trail
`order → payment → transaction → journal → ledger lines` can be followed by ID in both directions.

**Reconciliation** compares the count and total of paid orders, transactions and ledger revenue. All three services store the same completion time (whole milliseconds) and count only up to one shared cutoff, 30 seconds in the past. A payment still in flight is therefore not reported as missing.

| Result | Meaning |
|---|---|
| `MATCHED` | Counts and totals agree |
| `IN_PROGRESS` | They differ, and undelivered events exist |
| `MISMATCH` | They differ with nothing undelivered. Investigate |

It compares totals, not individual rows. Two errors that cancel out exactly would be missed.

**Limit to state honestly:** the simulated card handler runs in-process, inside the database transaction. A real gateway call must not. It would save `PROCESSING` first, call the gateway with its own idempotency key, then record the result. The QR flow already works this way.

---

## 11. Frontend architecture

### Pages

| Route | Purpose | Main components |
|---|---|---|
| `/` | Choose tickets | `TicketCard`, `QuantityStepper`, `OrderSummary` |
| `/checkout/:orderId` | Pay | `HoldCountdown`, `PaymentMethodPicker`, `CardForm`, `QrPanel` |
| `/confirmation/:orderId` | Receipt and admission tickets | `Receipt`, `IssuedTickets`, `TicketPass`: show, print, save as PDF |
| `/backoffice/login` | Sign in | `LoginForm` |
| `/backoffice` | Availability and reconciliation | `StockTable`, `ReconciliationPanel` |
| `/backoffice/transactions` | History | `DataTable`, `Pagination` |
| `/backoffice/ledger` | Journals | `JournalTable` |

### State

| State | Lives in |
|---|---|
| Server data | TanStack Query |
| Selected quantities, form fields | Component state |
| Order ID | URL |
| Checkout token, idempotency keys | `sessionStorage`, so refresh works |
| Card number and expiry | Component memory only, cleared after submit. Browser autofill is off, so saved real cards are not offered |

**Order key rule:** a new key is created when the selection changes and is cleared once the server answers with an order. It is reused only to retry a request that got no answer or a 5xx. Buying the same tickets again is therefore a new order.

**Payment key rule:** one key per payment. If the result is unknown (timeout or lost connection), the UI first reads the payment. If it succeeded, the receipt is shown. Only if it is still `CREATED` can the customer try again.

No Redux: there is almost no shared client state. API types are generated from OpenAPI, so a contract change breaks the build instead of the user.

### Journeys
1. **Card:** choose → checkout → enter card → receipt.
2. **QR:** choose → checkout → QR with countdown → automatic receipt. Refreshing resumes the same QR.
3. **Sold out while choosing:** a message says what is left. The selection is kept.
4. **Hold expired:** the countdown uses the server's time. At zero the Pay button is disabled and the reason explained, with a button to start again.
5. **Admin:** sign in → availability → transaction → its journal.

### Loading and error states
- Skeletons on first load, and visible empty states.
- Field errors appear beside the field. Service errors have a Retry button that reuses the same idempotency key.
- The receipt appears as soon as payment succeeds. If the order is not yet `PAID`, it says "Finalising your tickets". The ticket section shows a placeholder until the tickets are issued.
- The site is public, so the card form says **"Demo: do not enter a real card"** and offers a test number.
- Labels, keyboard use, visible focus and live announcements for payment status are included.

---

## 12. Security strategy

| Area | Approach |
|---|---|
| **Service to service** | A separate client ID and secret for each caller-receiver pair. Receivers store a SHA-256 hash and compare in constant time. Scopes: only Payment may post to the Ledger, Ticket may only read |
| **Checkout** | A checkout token derived by HMAC from the order ID. Both services store only its hash. It travels in the `Authorization` header, never in a URL, and is never logged. **Paying** ends at the order deadline and **viewing** ends 24 hours after creation. It gives access to one order only |
| **Backoffice** | Hashed passwords (ASP.NET Core `PasswordHasher`), strict cookie, 8-hour limit, login rate limit. The admin is created or updated at startup from secrets, and the service refuses to start without them. One role, read-only. Every backoffice route **denies access by default**, and a test calls each one without a session |
| **Input** | Schema validation at every edge, body size limit, parameterised SQL only |
| **Card data** | Never stored, logged or sent to another service. Request bodies are never logged. A test searches the database and logs for the test card number |
| **Admission tickets** | Opened only with the checkout token of the same order. Codes are random and cannot be guessed. A copied code looks valid, so a real entrance would mark codes as used |
| **Secrets** | `.env` locally (git-ignored), Kubernetes Secrets online, GitHub Secrets in CI. Services refuse to start if one is missing |
| **Network** | Only 80, 443 and SSH are open. `/internal` is not routed, and still requires credentials. NetworkPolicy is optional hardening |
| **Browser** | HTTPS, HSTS, Content Security Policy, no cross-origin access |
| **Containers** | Non-root, pinned base images, resource limits |
| **Logs** | JSON with service, correlation ID, order ID and payment ID. The correlation ID also travels inside outbox events |
| **Health** | `live` = process is up. `ready` = own database reachable. Other services are not checked, so one outage does not spread |

### Checkout token and key rotation

`token = HMAC-SHA256(key, "checkout-v1:" + orderId)`. Each order stores the token's hash and the ID of the key that made it. The Ticket Service is configured with one **current** key and any number of **previous** keys.

| Situation | Behaviour |
|---|---|
| New order | Uses the current key |
| Existing token after rotation | Still works. Both services compare against the stored hash, not the current key |
| Order request retried after rotation | The token is derived again with the **order's own** key, so it is identical to the first |
| Expiry worker after rotation | Sends the stored hash, so registration still matches |
| Planned rotation | Add the new key, keep the old one for 24 hours, then remove it |
| Retry after the old key was removed | `409 CHECKOUT_SESSION_ENDED`. The customer starts a new order. A token that would not work is never returned |
| Leaked key | Remove it at once. The Ticket Service then rejects its tokens. The Payment Service keeps accepting them until the deadline (paying) or 24 hours (viewing). At worst someone pays another person's order or sees a card's last four digits |

**Known limits:** traffic inside the cluster is plain HTTP, and secrets are rotated by hand. mTLS and a secret manager are the production next steps.

---

## 13. Testing strategy

Tests are written first for business rules. Target: at least 80% coverage per service. The financial tests below must pass regardless of the percentage.

| Level | Covers |
|---|---|
| Unit | Totals, Luhn and expiry, handlers, state changes, posting rules, backoff |
| Integration (real PostgreSQL) | Constraints, triggers, permissions, API behaviour, auth |
| End to end (Playwright on Compose) | Card, QR, sold out, admin |
| Failure tests (Compose) | Services stopped mid-flow |
| Live smoke test | Health, ticket list and `/docs`. Read-only, so deploys never use up stock |

### Tests that must pass

| # | Test | Expected |
|---|---|---|
| 1 | 250 simultaneous orders for 1 VIP each | Exactly 200 succeed, 50 get `409`, reserved = 200 |
| 2 | Simultaneous mixed orders listing types in opposite order | No deadlock, correct counts |
| 3 | 20 simultaneous confirms on one payment | 1 transaction, 2 outbox rows |
| 4 | Confirm racing cancel, 100 rounds | Always one winner, stock always consistent |
| 5 | Same event sent 10 times to the Ledger | 1 journal |
| 6 | Raw SQL: an unbalanced journal, an empty journal, extra lines on a posted journal | PostgreSQL rejects each commit |
| 7 | Ledger stopped, purchase made, Ledger restarted | Purchase succeeds, one journal appears afterwards |
| 8 | Payment Service restarted during the QR wait | Payment still completes |
| 9 | Search all tables and logs for the test card number | No match |
| 10 | Order request containing a price | Rejected |
| 11 | Simultaneous duplicate payment events, and two expiry workers on one order | Stock moves exactly once |
| 12 | Two simultaneous requests with one key for the last ticket | Both return the same order |
| 13 | Accepted event sent again with each single fact changed, also simultaneously, to the Ledger and the Ticket Service | `409` from both, nothing changes |
| 14 | Confirm after the deadline with the expiry worker stopped, then start it | `409`, stock held, then released once |
| 15 | Retry a successful confirm after the deadline | Original success returned |
| 16 | Repeat registration unchanged, then with each field changed | `200`, then `409` each time |
| 17 | Reverse a journal, then post the original again as a new event | Reversal accepted, second posting rejected |
| 18 | Order expires with no payment ever registered, then a delayed registration arrives | Stock released once, payment is `CANCELLED` and cannot be paid |
| 19 | Payment event for an order with no stored payment ID, and one with a different stored ID | First marks it `PAID` and stores the ID, second returns `409` |
| 20 | Rotate the token key, then use an old token and retry the original order request | Old token works, retry returns the same token. After key removal: `409` |
| 21 | 20 simultaneous copies of the event for 2 Gold and 1 VIP | Exactly 3 different tickets, the same after a restart |
| 22 | Ticket insert fails during the payment event, then the event is repeated | Order stays unpaid with stock held, then is paid with all tickets |
| 23 | Tickets requested with another order's token, for an unpaid and for an expired order | `404`, then `409` twice |
| 24 | Browser: buy by card and by QR, download single and combined PDFs, scan the codes | Same codes as on the page |

---

## 14. CI/CD and deployment

### Pipeline

| Stage | Runs on | Steps |
|---|---|---|
| Check | Every PR and `main` | Lint, type check, build, unit and integration tests with coverage, secret scan |
| Package | Every PR and `main` | Build four images. Push only from `main`, tagged with the commit |
| End to end | Every PR and `main` | Start Compose, run Playwright |
| Deploy | `main`, after all pass | Migrate, roll out, smoke test |
| Sonar | `main` (bonus) | Quality and coverage |

### Deployment details
- **Ingress:** `/api/payments` → Payment, other `/api` → Ticket, everything else → Web.
- **Deploy access:** the CI SSH key can run only one script, which accepts a commit ID. The Kubernetes API is not exposed.
- **Migrations:** a Kubernetes Job runs before the rollout. If it fails, the old version stays up. Changes are add-only so the previous version keeps working.
- **Rollback:** deploy the previous commit ID. Migrations roll forward only.
- **HTTPS:** Traefik obtains Let's Encrypt certificates itself, so cert-manager is not needed.
- **Architecture:** your Mac is Arm and the VM is x86. Release images are built only in CI.
- **Rate limiting:** per client address on order creation, payment confirm and admin login. k3s can hide visitor addresses, which would make everyone share one limit. We set `externalTrafficPolicy: Local` on Traefik, leave [`node-external-ip` unset](https://docs.k3s.io/networking/networking-services), and check the logs on Day 1.
- **Database volume:** mounted at `/var/lib/postgresql`. PostgreSQL 18 images no longer use the older `/data` path.
- **CI deploys only commits that are on `main`.**

### Local development
`docker compose up` starts everything, including migrations and seed data. One script generates a local `.env` with random secrets. Admin credentials come from `.env`.

---

## 15. Proposed repository structure

```
/
├── README.md                 The brief's seven mandatory topics
├── docker-compose.yml        Full local system
├── .env.example              Variable names, no real values
├── .github/workflows/        CI and deploy
├── services/
│   ├── ticket-service/       C#: Catalog, Orders, Payments client, Backoffice
│   │   ├── src/  tests/  Dockerfile
│   │   └── db/migrations/    ticket_db SQL
│   ├── payment-service/      TypeScript: payments, handlers, workers
│   │   ├── src/handlers/     One file per payment method
│   │   ├── src/workers/      QR completion, outbox delivery
│   │   ├── test/  Dockerfile
│   │   └── db/migrations/    payment_db SQL
│   └── ledger-service/       Python: posting rules, journals, queries
│       ├── app/  tests/  Dockerfile
│       └── db/migrations/    ledger_db SQL
├── web/                      React app, by feature: tickets, checkout, backoffice
├── contracts/                Generated OpenAPI files
├── e2e/                      Playwright and failure tests
├── deploy/
│   ├── k8s/                  Manifests (Kustomize)
│   ├── postgres/             Creates databases and logins
│   └── scripts/              Server setup, deploy, smoke test
└── docs/                     This plan, decisions, interview guide
```

One repository keeps cross-service changes and the reviewer's experience simple. Services share no code, only contracts.

---

## 16. Phased implementation roadmap

*Revised after the architecture review: hosting is proven on Day 1 instead of Day 3, and every later phase deploys as it finishes.*

I write the code and run the tests. The calendar is set mainly by your review and learning time, account setup and CI runs. "My time" is a rough estimate covering writing, builds and tests, not waiting for you.

| Phase | Day | My time | Your time |
|---|---|---|---|
| 0 Foundation | 1 | 20-30 min | 1 h |
| 1 Deployment skeleton | 1 | 45-90 min | 2 h |
| 2 Ticket Service | 2 | 35-50 min | 2-3 h |
| 3 Payment Service | 2-3 | 40-55 min | 2-3 h |
| 4 Ledger Service | 3 | 25-35 min | 1-2 h |
| 5 Shop and checkout UI | 3-4 | 30-45 min | 1-2 h |
| 6 Backoffice | 4 | 20-40 min | 1 h |
| 7 Failure tests, hardening | 4 | 45-60 min | 1-2 h |
| 8 Documentation, live validation, interview prep | 5 | 30-45 min | 4 h or more |

### Phase 0: Foundation
- **Objective:** a repository where everything builds and starts.
- **Depends on:** plan approval, .NET 10 SDK, Docker running, Q2 and Q4.
- **Tasks:** search for reusable patterns and pin versions; create the structure; set up databases and logins; add health endpoints; create the CI workflow.
- **Deliverables:** running Compose stack, green CI.
- **Accept when:** a clean clone starts with one command, data survives a database container restart, and no service login can open another service's database.
- **Verify:** `docker compose up`, health checks, cross-database login attempt.

### Phase 1: Deployment skeleton
- **Objective:** remove the biggest schedule risk before writing features.
- **Depends on:** Phase 0, Q1, Q3, and your cloud account.
- **Tasks:** VM, k3s, HTTPS, database, secrets, deploy workflow, the three empty services and a placeholder page.
- **Deliverables:** a public HTTPS address that updates on every push to `main`.
- **Accept when:** the certificate is valid, `/internal` is unreachable from outside, Traefik logs show real visitor addresses, rollback works, and measured memory use leaves at least 500 MB free.
- **Verify:** smoke script against the public address.
- **Checkpoint:** if k3s is not stable by the end of Day 2, switch to Compose on the same VM, with your approval.

### Phase 2: Ticket Service
- **Objective:** sell without overselling.
- **Depends on:** Phase 0.
- **Tasks:** schema and seed, ticket list, order creation, idempotency, checkout token, payment event receiver, expiry worker (against a stub Payment API).
- **Deliverables:** service, tests, OpenAPI file.
- **Accept when:** F2, F3, F4, tests 1, 2, 10, 11, 12, 19, 20 and the Ticket half of 13 pass.
- **Verify:** `dotnet test`, example `curl` calls.

### Phase 3: Payment Service
- **Objective:** take each payment exactly once.
- **Depends on:** Phase 0 and the Phase 2 contract.
- **Tasks:** schema, immutable registration, handler interface, card and QR handlers, confirm and cancel, QR worker, outbox workers.
- **Deliverables:** service, tests, OpenAPI file.
- **Accept when:** F5-F9, T7, T13 and tests 3, 4, 8, 9, 14, 15, 16, 18 pass.
- **Verify:** `npm test`, a timed QR payment.

### Phase 4: Ledger Service
- **Objective:** a balanced, permanent record of every payment.
- **Depends on:** the Phase 3 event format.
- **Tasks:** schema and triggers, posting rule, duplicate and conflict handling, journal list, trial balance.
- **Deliverables:** service, tests, complete backend flow live.
- **Accept when:** F10, F11, T12 and tests 5, 6, 13, 17 pass.
- **Verify:** `pytest`, one purchase traced through all three databases.

### Phase 5: Shop and checkout UI
- **Objective:** the complete customer journey.
- **Depends on:** Phases 2-4.
- **Tasks:** generated types, three pages, card and QR components, all loading and error states, responsive styling.
- **Deliverables:** customer application, Playwright tests.
- **Accept when:** F1, F5, F6, F8, T9 pass and refresh works on every page.
- **Verify:** Playwright, manual check at phone and desktop widths.
- **Milestone:** every mandatory feature is now live. Everything after this improves the score but is not required to submit, except the README.

### Phase 6: Backoffice
- **Objective:** make the money trail visible.
- **Depends on:** Phases 4 and 5.
- **Tasks:** login, inventory, transactions, ledger, reconciliation.
- **Deliverables:** backoffice screens and APIs.
- **Accept when:** F12 and F13 pass and totals reconcile after a purchase.
- **Verify:** Playwright admin test, requests without a session.

### Phase 7: Failure tests and hardening
- **Objective:** prove the claims in section 10.
- **Depends on:** Phases 2-6.
- **Tasks:** test 7 and other outage tests, rate limits, security headers, security review, coverage.
- **Deliverables:** failure test suite, coverage reports.
- **Accept when:** all twenty key tests pass, and no critical or high review findings remain.
- **Verify:** full CI run.

### Phase 8: Documentation and interview preparation
- **Objective:** a submission you can defend.
- **Depends on:** everything above.
- **Tasks:** README (including an honest note on AI use), interview guide with likely questions, demo script, final live check, reset demo data.
- **Deliverables:** submission package.
- **Accept when:** the section 18 checklist is complete, and you have rehearsed the demo once.
- **Verify:** follow the README from a clean clone.

### Priorities

| Tier | Items |
|---|---|
| **Must have** | All mandatory requirements, the twenty key tests, HTTPS, README, your preparation time |
| **High value** | Backoffice login and three views, reconciliation, k3s, coverage reports |
| **Only if time remains** | SonarQube, NetworkPolicy, container image scanning, automated OpenAPI drift check, individual ticket codes |

**If time runs short, cut from the bottom tier first, then:** reconciliation screen (keep the API), then k3s (replaced by Compose on the VM).

### Deliberately left out
Refunds, email, customer accounts, Prometheus/Grafana, automatic scaling.

---

## 17. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| k3s setup takes too long | Medium | High | Skeleton on Day 1, Compose fallback decided by the end of Day 2 |
| Three languages are hard to defend | Medium | High | Small services, same internal layout, review after each phase, interview guide |
| Hosting credit runs out or the account is ineligible | Medium | High | Confirm on Day 1, budget alert, DigitalOcean fallback |
| Demo is sold out when reviewed | Medium | Medium | Tested reset script: stop services, recreate all three databases, migrate and seed. Append-only tables rule out simple deletes. Run it before submitting |
| Someone enters a real card | Low | High | Clear warning, test number button, nothing stored |
| Someone buys or holds all stock | Medium | Medium | Per-address rate limits on creating orders and confirming payments, plus the reset script. Reduced, not eliminated |
| 4 GB memory is tight | Low | Medium | Measured on Day 1. Memory limits, one copy of each service, no monitoring stack |
| VM failure loses data | Low | Medium | Acceptable for a demo. Setup is scripted. Managed database in production |
| EF mappings drift from SQL | Low | Medium | Integration tests run the real migrations |
| Free domain has problems on demo day | Low | High | Test beforehand, keep a recorded demo |

---

## 18. Final acceptance checklist

**Functionality**
- [ ] Three ticket types with correct price, quota and total
- [ ] Card payment succeeds, invalid card explained
- [ ] QR payment succeeds after 8 seconds
- [ ] Receipt shows transaction ID, reference and time
- [ ] Backoffice requires sign-in and shows transactions, ledger and availability

**Financial integrity**
- [ ] All twenty key tests in section 13 pass
- [ ] Orders, transactions and ledger totals match on the live site
- [ ] Ledger rows cannot be changed or deleted
- [ ] No card number in any table or log

**Engineering**
- [ ] CI runs lint, build, test and image build
- [ ] At least 80% coverage per service
- [ ] No secrets in repository history
- [ ] Adding a payment method demonstrated by a test
- [ ] Swagger available for all services

**Delivery**
- [ ] Public HTTPS address works from another network
- [ ] README covers all seven required topics, states how AI was used, and works from a clean clone
- [ ] Reviewer credentials sent privately, not committed
- [ ] You can explain every service, the schema, the ledger flow and each decision

---

## 19. Architecture review record

Review date: 30 December 2026. Scope: this plan against the original brief. **All corrections below are already applied to the sections above.** Effort is my time to build and test the correction: **XS** under 10 min, **S** 10-30 min, **M** 30-90 min.

### 19.1 Findings

No Critical findings: no path was found that oversells, charges twice, or loses a ledger entry.

| # | Severity | Failure scenario | Correction | Effort |
|---|---|---|---|---|
| 1 | High | An event arrives twice with the same ID but amounts of 700 and 999. The Ledger called any repeat a duplicate and answered `200`, hiding the disagreement | Receivers compare the stored values. Identical: `200`. Different: `409 EVENT_CONFLICT`, shown in the backoffice (8.3, 9, 10.5) | S |
| 2 | High | A posting must be corrected. `UNIQUE(transaction_id)` allowed one journal per transaction, so the reversing journal this plan promised would be rejected | `UNIQUE(transaction_id, event_type)` (8.3) | XS |
| 3 | High | A card payment succeeds but the reply is lost. The customer retries after the deadline and is told "expired", although they paid. Behaviour before the expiry worker runs was undefined | Check status first and the deadline second. Every case is now defined (10.3) | S |
| 4 | High | Registration compared only the amount. A repeat with a different token or expiry was silently accepted | All registered fields are immutable, enforced by column permissions. Expiry is stored in whole seconds: JavaScript dates drop microseconds, so an exact comparison would fail and leave stock held forever (8.2, 9.2) | S |
| 5 | High | The AWS account does not qualify. The fallback, Hetzner CX23, is [listed as unavailable](https://vpsgrade.com/hetzner-cx23-entry-plan-sold-out/) and returns only briefly | Fallback is now DigitalOcean, about $24 a month. Hosting is confirmed before any code (ADR-11) | XS |
| 6 | Medium | k3s fails on Day 3, after half the schedule is spent | Deploy an empty skeleton on Day 1 (16) | None extra |
| 7 | Medium | A visitor's browser autofills a real card, including its CVV and name, on a public demo | Ask only for number and expiry. No CVV, no name, autofill off (9.2, 11) | XS |
| 8 | Medium | A leaked checkout token works forever | Sent only in a header, never in a URL. Paying ends at the deadline, viewing after 24 hours (12) | S |
| 9 | Medium | Payment times out, the customer edits the card and submits again, and sees a confusing `409` after having paid | After an unknown result, the UI reads the payment before allowing another attempt (11) | S |
| 10 | Medium | A payment lands between two reconciliation queries and the screen reports missing money | All three services count up to the same cutoff time (10.6) | S |
| 11 | Medium | The Ledger is down. One shared sender waits on it, so orders are slow to become `PAID` | One independent sender per destination, small batches (10.5) | XS |
| 12 | Medium | A bug writes a transaction for a different amount from its payment | A composite foreign key makes this impossible, plus extra status checks (8.2) | XS |
| 13 | Medium | The PostgreSQL driver returns `BIGINT` as text in Node, so `"100" + 50` becomes `"10050"` | Convert to integers once, at the database edge, with a test (ADR-8) | XS |
| 14 | Medium | [PostgreSQL 18 images moved the data folder](https://hub.docker.com/_/postgres). A volume on the old path stops the database starting | Mount `/var/lib/postgresql` and test a restart (14) | XS |
| 15 | Medium | Nothing said how the first admin is created. The likely shortcut is a password in a migration | Created at startup from secrets. Backoffice routes deny access by default (12) | S |
| 16 | Medium | k3s hides visitor addresses, so the rate limit treats everyone as one person and blocks real users | Set `externalTrafficPolicy: Local` and verify on Day 1 (14) | XS |
| 17 | Medium | You claim in the interview that any payment method needs no migration. Bank transfer waits days for an outside callback, which this schema does not cover | Claim corrected, extension described (7) | None |
| 18 | Low | The Ledger recovers during your demo and the entry takes up to 5 minutes to appear | Maximum retry delay is now 60 seconds (10.5) | None |
| 19 | Low | A retry lists the same tickets in another order and is rejected as different | Items are sorted before hashing (9.1) | XS |
| 20 | Low | The visitor's clock is wrong, so the countdown is wrong | The API returns `serverTime` (9.1) | XS |
| 21 | Low | The brief scores understanding above AI output, and the README said nothing about AI | An honest AI-use note (16) | XS |
| 22 | Low | Optional security and quality extras compete with mandatory work | Moved to "only if time remains" (16) | Saves M |

### 19.2 Requirements compliance

Every item in the brief maps to a row in section 2. **No mandatory requirement is missing.** Two were tightened: the AI-use note, and honest wording on pluggable methods. Beyond the brief we add only reconciliation and failure tests, because both directly prove financial correctness.

### 19.3 Were the major decisions challenged?

| Decision | Simpler option | Verdict |
|---|---|---|
| Three services | Monolith | **Keep.** Required |
| PostgreSQL | MySQL | **Keep.** The balance check at commit depends on it |
| Transactional outbox | Direct calls | **Keep.** Direct calls lose entries on a crash |
| Atomic reservation | Reserve only at payment | **Keep.** Otherwise a paid customer may get no ticket |
| Separate registration step | Combine with order creation | **Keep.** A Payment outage would otherwise block ordering |
| Three languages | C# and TypeScript only | **Keep**, because the brief suggests it. This is your largest interview burden |
| EF Core | Dapper | **Keep.** It is what .NET reviewers expect. Critical statements stay visible |
| k3s | Compose on the VM | **Keep with a checkpoint.** Preferred by the brief, not required |
| Traefik certificates | cert-manager | **Already the simpler option** |
| NetworkPolicy, Sonar, image scan, drift check | Leave out | **Demoted** |

### 19.4 What was tested and what was not

I ran a reduced version of the proposed schema on a real PostgreSQL engine in a browser (PGlite, PostgreSQL 19). Nothing was installed.

| Rule | Result |
|---|---|
| Balanced journal | Accepted |
| Unbalanced journal, empty journal, lines added to a posted journal | Rejected at commit |
| Reversing journal for the same transaction | Accepted |
| Second posting of the same transaction | Rejected |
| Changing a journal, as the app login or the owner | Rejected |
| App login changing a payment's amount | Rejected |
| App login changing a payment's status | Accepted, as needed |
| Transaction amount different from the payment | Rejected |
| Reserving more than remains | No row updated |
| Repeated event with a different amount, using `ON CONFLICT DO NOTHING` alone | **Silently ignored**, which confirms finding 1 |
| Timestamp passed through a JavaScript date | **No longer equal**, which confirms finding 4 |

**Not tested yet:** anything needing simultaneous connections (this engine has only one), PostgreSQL 18 itself, k3s memory use and your AWS eligibility. The concurrency design follows documented PostgreSQL locking rules, and tests 1-4, 11 and 12 must prove it.

### 19.5 Recommendation

**Approve, with two conditions to settle before or during Day 1:**
1. A hosting account that can run a 4 GB machine is confirmed.
2. The Phase 1 skeleton is live over HTTPS by the end of Day 2. Otherwise we use the Compose fallback.

### 19.6 Final details resolved before implementation

| Detail | Resolution | Where |
|---|---|---|
| Expired order with no registered payment | Public registration refuses after the deadline. Internal registration accepts, so the worker can create, cancel, then release | 6.4, 9.2, 10.3 |
| Payment succeeds before the Ticket Service stored its ID | Match on order, amount and currency, and store the ID in the same update | 9.1, 10.4 |
| Token key rotation and order retries | Each order remembers its key. Old keys are kept for 24 hours | 8.1, 12 |
