# Configuration of the services

What each container receives. Docker Compose takes the values from `.env`. In Kubernetes, `deploy/scripts/create-secrets.sh` creates the secrets, and the files in `deploy/k8s/app` contain the addresses. A service does not start if a required setting is missing or invalid.

## Ticket Service

| Setting | Purpose | Required or default |
|---|---|---|
| `ConnectionStrings__TicketDb` | Database, with the `ticket_app` login | Required |
| `Checkout__CurrentKeyId` | Which key creates new checkout tokens | Required, `k1` |
| `Checkout__Keys__<id>` | A key of at least 32 characters. After a change, keep the old one for 24 hours | Required, from `CHECKOUT_TOKEN_KEY` |
| `Checkout__ReservationTime` | How long tickets are held | `00:10:00` |
| `Checkout__ViewingTime` | How long an order can be viewed | `24:00:00` |
| `PaymentService__BaseUrl`, `__ClientId`, `__ClientSecret` | Calls to the Payment Service | Required |
| `LedgerService__BaseUrl`, `__ClientId`, `__ClientSecret` | Calls to the Ledger Service | Required |
| `Backoffice__AdminUsername`, `__AdminPassword` | Creates or updates the administrator at start | Required |
| `ServiceClients__payment-service` | SHA-256 hash of the Payment Service's secret | Required |
| `RateLimits__OrdersPerMinute` | New orders from one address | `30` |
| `RateLimits__SignInsPerMinute` | Sign-ins from one address | `10` |

## Payment Service

| Setting | Purpose | Required or default |
|---|---|---|
| `DATABASE_URL` | Database, with the `payment_app` login | Required |
| `PORT` | Port of the service | `8080` |
| `TICKET_SERVICE_URL`, `TICKET_SERVICE_SECRET` | Where and with which secret events are sent | Required |
| `LEDGER_SERVICE_URL`, `LEDGER_SERVICE_SECRET` | The same for the Ledger Service | Required |
| `TICKET_CLIENT_SECRET_SHA256` | Hash of the Ticket Service's secret | Required |
| `CONFIRMS_PER_MINUTE` | Payment attempts from one address | `30` |

## Ledger Service

| Setting | Purpose | Required or default |
|---|---|---|
| `DATABASE_URL` | Database, with the `ledger_app` login | Required |
| `PAYMENT_CLIENT_SECRET_SHA256` | Hash of the Payment Service's secret | Required |
| `TICKET_CLIENT_SECRET_SHA256` | Hash of the Ticket Service's secret | Required |

`docker-compose.yml` sets higher rate limits, because all local browsers and tests share one address. Kubernetes uses the defaults.
