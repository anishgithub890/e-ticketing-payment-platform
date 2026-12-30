#!/bin/sh
set -eu

migrate() {
  echo "Migrating the $1 database"
  dbmate --url "$2" --migrations-dir "/migrations/$1" --no-dump-schema --wait --wait-timeout 60s migrate
}

migrate ticket "${TICKET_DATABASE_URL:?}"
migrate payment "${PAYMENT_DATABASE_URL:?}"
migrate ledger "${LEDGER_DATABASE_URL:?}"
