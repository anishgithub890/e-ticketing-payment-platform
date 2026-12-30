#!/usr/bin/env bash
# Runs once, when the database volume is empty.
# Creates one database per service with two logins: an owner (migrations) and an app login (runtime).
set -euo pipefail

create_service_database() {
  local name="$1" owner_password="$2" app_password="$3"

  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
    -v db="${name}_db" -v owner="${name}_owner" -v app="${name}_app" \
    -v owner_password="$owner_password" -v app_password="$app_password" <<'SQL'
CREATE ROLE :"owner" LOGIN PASSWORD :'owner_password';
CREATE ROLE :"app" LOGIN PASSWORD :'app_password';
-- A stuck query or lock wait fails instead of holding a connection forever.
ALTER ROLE :"app" SET statement_timeout = '5s';
CREATE DATABASE :"db" OWNER :"owner";
-- PostgreSQL lets every login connect to every database unless this is revoked.
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"db" TO :"app";
SQL
}

# Service logins have no business in the system databases either.
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
REVOKE ALL ON DATABASE postgres FROM PUBLIC;
REVOKE ALL ON DATABASE template1 FROM PUBLIC;
SQL

create_service_database ticket "${TICKET_OWNER_PASSWORD:?}" "${TICKET_APP_PASSWORD:?}"
create_service_database payment "${PAYMENT_OWNER_PASSWORD:?}" "${PAYMENT_APP_PASSWORD:?}"
create_service_database ledger "${LEDGER_OWNER_PASSWORD:?}" "${LEDGER_APP_PASSWORD:?}"
