#!/usr/bin/env bash
# Checks a deployed version from outside. Only reads, so it is safe on the public site.
# Usage: smoke-test.sh <base-url> [curl options]
set -euo pipefail
base_url="${1:?Give the address, for example https://tickets.example.com}"
shift
failures=0

fetch() { curl --silent --show-error --max-time 10 "${curl_options[@]}" "$@"; }
curl_options=("$@" --retry 5 --retry-all-errors --retry-delay 3)

check() {
  local name="$1" expected="$2"
  shift 2
  if grep -qiE "$expected" <<<"$(fetch "$@" 2>&1)"; then echo "PASS  $name"; else echo "FAIL  $name"; failures=$((failures + 1)); fi
}

check "the shop is served" '<div id="root">' "$base_url/"
check "the ticket list comes from the database" '"code":"VIP"' "$base_url/api/ticket-types"
check "the Payment Service answers" CHECKOUT_TOKEN_REQUIRED "$base_url/api/payments/00000000-0000-4000-8000-000000000000"
check "the backoffice needs a session" SIGN_IN_REQUIRED "$base_url/api/backoffice/transactions"
check "the API documentation is served" 'API documentation' "$base_url/docs"
check "internal addresses are not reachable" '<div id="root">' "$base_url/internal/events"
check "browsers must keep using HTTPS" '^strict-transport-security: max-age=31536000' --head "$base_url/"
check "HTTP leads to HTTPS" '^location: https://' --head "${base_url/https:/http:}/"

((failures == 0)) || { echo "$failures check(s) failed." >&2; exit 1; }
