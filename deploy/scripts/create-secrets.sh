#!/usr/bin/env bash
# Creates the Kubernetes secrets from an environment file made by scripts/setup-env.sh.
# Each service receives only its own values. Usage: create-secrets.sh <env-file>
set -euo pipefail
# shellcheck source=/dev/null
source "${1:?Give the environment file}"

# Reads NAME=value lines, so no value appears in the process list.
secret() {
  kubectl create secret generic "$1" --namespace eticket --from-env-file=/dev/stdin --dry-run=client -o yaml |
    kubectl apply -f - >/dev/null
  echo "secret $1 is ready"
}

owner_url() { echo "postgres://$1_owner:$2@postgres:5432/$1_db?sslmode=disable"; }

kubectl create namespace eticket --dry-run=client -o yaml | kubectl apply -f - >/dev/null

secret postgres <<VALUES
POSTGRES_PASSWORD=${POSTGRES_PASSWORD:?}
TICKET_OWNER_PASSWORD=${TICKET_OWNER_PASSWORD:?}
TICKET_APP_PASSWORD=${TICKET_APP_PASSWORD:?}
PAYMENT_OWNER_PASSWORD=${PAYMENT_OWNER_PASSWORD:?}
PAYMENT_APP_PASSWORD=${PAYMENT_APP_PASSWORD:?}
LEDGER_OWNER_PASSWORD=${LEDGER_OWNER_PASSWORD:?}
LEDGER_APP_PASSWORD=${LEDGER_APP_PASSWORD:?}
VALUES

secret migrate <<VALUES
TICKET_DATABASE_URL=$(owner_url ticket "$TICKET_OWNER_PASSWORD")
PAYMENT_DATABASE_URL=$(owner_url payment "$PAYMENT_OWNER_PASSWORD")
LEDGER_DATABASE_URL=$(owner_url ledger "$LEDGER_OWNER_PASSWORD")
VALUES

secret ticket-service <<VALUES
ConnectionStrings__TicketDb=Host=postgres;Database=ticket_db;Username=ticket_app;Password=$TICKET_APP_PASSWORD;Maximum Pool Size=10;Timeout=3;Command Timeout=5;Gss Encryption Mode=Disable
Checkout__CurrentKeyId=k1
Checkout__Keys__k1=${CHECKOUT_TOKEN_KEY:?}
PaymentService__ClientSecret=${TICKET_TO_PAYMENT_SECRET:?}
LedgerService__ClientSecret=${TICKET_TO_LEDGER_SECRET:?}
Backoffice__AdminUsername=${BACKOFFICE_USERNAME:?}
Backoffice__AdminPassword=${BACKOFFICE_PASSWORD:?}
ServiceClients__payment-service=${PAYMENT_TO_TICKET_SECRET_SHA256:?}
VALUES

secret payment-service <<VALUES
DATABASE_URL=postgres://payment_app:$PAYMENT_APP_PASSWORD@postgres:5432/payment_db
TICKET_SERVICE_SECRET=${PAYMENT_TO_TICKET_SECRET:?}
LEDGER_SERVICE_SECRET=${PAYMENT_TO_LEDGER_SECRET:?}
TICKET_CLIENT_SECRET_SHA256=${TICKET_TO_PAYMENT_SECRET_SHA256:?}
VALUES

secret ledger-service <<VALUES
DATABASE_URL=postgres://ledger_app:$LEDGER_APP_PASSWORD@postgres:5432/ledger_db
PAYMENT_CLIENT_SECRET_SHA256=${PAYMENT_TO_LEDGER_SECRET_SHA256:?}
TICKET_CLIENT_SECRET_SHA256=${TICKET_TO_LEDGER_SECRET_SHA256:?}
VALUES
