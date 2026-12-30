#!/usr/bin/env bash
# Creates .env from .env.example, filling empty values with random secrets.
# Can be run again after an update: it adds new variables and never changes existing ones.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
touch .env

value_of() { sed -n "s/^$1=//p" .env; }

added=0
while IFS='=' read -r name default; do
  [[ "$name" =~ ^[A-Z0-9_]+$ ]] || continue
  grep -q "^$name=" .env && continue

  if [[ -n "$default" ]]; then
    value="$default"
  elif [[ "$name" == *_SHA256 ]]; then
    value="$(printf '%s' "$(value_of "${name%_SHA256}")" | openssl dgst -sha256 -r | cut -d' ' -f1)"
  else
    # Hex keeps the value safe inside connection URLs.
    value="$(openssl rand -hex 24)"
  fi
  echo "$name=$value" >> .env
  added=$((added + 1))
done < .env.example
echo "Added $added variable(s) to .env. Existing values were not changed."
