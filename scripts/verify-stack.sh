#!/usr/bin/env bash
# Checks a running local stack: health, routing, database isolation and data persistence.
# Restarts the database container once.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a

base_url="http://127.0.0.1:${WEB_PORT:-8088}"
failures=0

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; failures=$((failures + 1)); }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then pass "$name"; else fail "$name"; fi; }
status_is() { [[ "$(curl -s -o /dev/null -w '%{http_code}' "$2")" == "$1" ]]; }

# Runs SQL with a password, exactly as a service would. The host must be "postgres":
# the image trusts 127.0.0.1 without checking any password.
sql_as() {
  local login="$1" password="$2" database="$3" statement="$4"
  docker compose exec -T -e PGPASSWORD="$password" postgres \
    psql -w -h postgres -U "$login" -d "$database" -v ON_ERROR_STOP=1 -tAc "$statement" 2>&1
}

# Succeeds only for the expected error, so an unrelated failure cannot look like a pass.
refused_with() { local expected="$1"; shift; local output; output="$(sql_as "$@")" && return 1; [[ "$output" == *"$expected"* ]]; }

service_ready() {
  docker compose exec -T gateway wget -qO- -T 5 "http://$1:8080/health/ready"
}
wait_ready() { for _ in $(seq 1 20); do service_ready "$1" && return 0; sleep 1; done; return 1; }

# Waits for all services at the same time. $1 describes the moment being checked.
check_all_ready() {
  local service pids=() services=(ticket-service payment-service ledger-service)
  for service in "${services[@]}"; do wait_ready "$service" >/dev/null 2>&1 & pids+=($!); done
  for i in "${!services[@]}"; do check "${services[$i]} is ready $1" wait "${pids[$i]}"; done
}

check_all_ready "after startup"
if ((failures > 0)); then
  echo "The stack is not running, so the other checks would mean nothing. See: docker compose logs" >&2
  exit 1
fi
check "web page is served" status_is 200 "$base_url/"
check "page addresses inside the app are served" status_is 200 "$base_url/checkout/example"
check "missing asset returns 404" status_is 404 "$base_url/assets/missing.js"
check "/api reaches the Ticket Service" bash -c "curl -s '$base_url/api/ticket-types' | grep -q '\"code\":\"VIP\"'"
check "/api/payments reaches the Payment Service" bash -c "curl -s '$base_url/api/payments/00000000-0000-4000-8000-000000000000' | grep -q CHECKOUT_TOKEN_REQUIRED"
check "/internal is not routed to a service" bash -c "curl -s '$base_url/internal/events' | grep -q '<div id=\"root\">'"

check "/docs shows the API documentation" bash -c "curl -s '$base_url/docs' | grep -q 'API documentation'"
check "pages carry a content security policy" bash -c "curl -sI '$base_url/' | grep -qi '^content-security-policy: default-src'"
check "assets keep that policy too" bash -c "curl -sI '$base_url/assets/missing.js' | grep -qi '^content-security-policy: default-src'"
for report in session inventory transactions journal-entries reconciliation; do
  check "backoffice $report needs a session" status_is 401 "$base_url/api/backoffice/$report"
done

for own in ticket payment ledger; do
  upper="$(echo "$own" | tr '[:lower:]' '[:upper:]')"
  for role in owner app; do
    secret="${upper}_$(echo "$role" | tr '[:lower:]' '[:upper:]')_PASSWORD"
    check "${own}_$role can open ${own}_db" sql_as "${own}_$role" "${!secret}" "${own}_db" "SELECT 1"
    for other in ticket payment ledger; do
      [[ "$other" == "$own" ]] && continue
      check "${own}_$role cannot open ${other}_db" \
        refused_with "permission denied for database" "${own}_$role" "${!secret}" "${other}_db" "SELECT 1"
    done
  done
  check "${own}_app is refused with a wrong password" \
    refused_with "password authentication failed" "${own}_app" wrong "${own}_db" "SELECT 1"
  secret="${upper}_APP_PASSWORD"
  check "${own}_app cannot open the postgres system database" \
    refused_with "permission denied for database" "${own}_app" "${!secret}" postgres "SELECT 1"
  check "${own}_app cannot create tables" \
    refused_with "permission denied for schema" "${own}_app" "${!secret}" "${own}_db" "CREATE TABLE forbidden (id int)"
done

count_migrations() { sql_as ledger_owner "$LEDGER_OWNER_PASSWORD" ledger_db "SELECT count(*) FROM schema_migrations" || true; }
before="$(count_migrations)"
# --renew-anon-volumes: only data in the named volume may survive.
docker compose up -d --force-recreate --renew-anon-volumes --no-deps --wait postgres >/dev/null 2>&1 \
  || fail "database container was replaced"
after="$(count_migrations)"
check "data survives a replaced database container ($before migration rows)" test "$before" -gt 0 -a "$before" = "$after"
check_all_ready "after the database restart"

echo
if ((failures > 0)); then echo "$failures check(s) failed."; exit 1; fi
echo "All checks passed."
