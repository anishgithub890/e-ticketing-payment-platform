#!/usr/bin/env bash
# Pushes the images that CI has just tested. Usage: publish-images.sh <image-prefix> <commit>
set -euo pipefail
prefix="${1:?Give the image prefix}"
commit="${2:?Give the commit}"

# The registry sometimes refuses an upload for a moment. Uploading the same image again is safe.
push() {
  local attempt
  for attempt in 1 2 3; do
    docker push --quiet "$1" && return 0
    echo "Upload $attempt of $1 failed." >&2
    sleep $((attempt * 5))
  done
  return 1
}

docker login ghcr.io --username "${GITHUB_ACTOR:?}" --password-stdin <<<"${TOKEN:?}"
docker tag eticket.local/migrate:first eticket-migrate
for name in migrate ticket-service payment-service ledger-service web; do
  docker tag "eticket-$name" "$prefix/$name:$commit"
  push "$prefix/$name:$commit"
done
