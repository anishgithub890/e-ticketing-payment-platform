#!/usr/bin/env bash
# Pushes the images that CI has just tested. Usage: publish-images.sh <image-prefix> <commit>
set -euo pipefail
prefix="${1:?Give the image prefix}"
commit="${2:?Give the commit}"

docker login ghcr.io --username "${GITHUB_ACTOR:?}" --password-stdin <<<"${TOKEN:?}"
docker tag eticket.local/migrate:first eticket-migrate
for name in migrate ticket-service payment-service ledger-service web; do
  docker tag "eticket-$name" "$prefix/$name:$commit"
  docker push --quiet "$prefix/$name:$commit"
done
