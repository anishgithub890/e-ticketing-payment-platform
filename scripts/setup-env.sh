#!/usr/bin/env bash
# Creates .env from .env.example and fills every empty value with a random secret.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -e .env ]]; then
  echo ".env already exists. Remove it yourself first if you want new secrets." >&2
  exit 1
fi

umask 077
while IFS= read -r line; do
  if [[ "$line" =~ ^[A-Z_]+=$ ]]; then
    # Hex keeps the value safe inside connection URLs.
    echo "${line}$(openssl rand -hex 24)"
  else
    echo "$line"
  fi
done < .env.example > .env
echo "Created .env with random secrets."
