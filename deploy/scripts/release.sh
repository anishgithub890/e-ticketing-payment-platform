#!/usr/bin/env bash
# Puts one version into the cluster: database, migrations, then the services.
# When a step fails, the version that was running keeps serving.
# Usage: release.sh <image-prefix> <release> <domain>
set -euo pipefail
cd "$(dirname "$0")/../k8s"
prefix="${1:?Give the image prefix}"
release="${2:?Give the release}"
domain="${3:?Give the domain}"
services=(ticket-service payment-service ledger-service web)

fill_in() { sed -e "s|IMAGE_PREFIX|$prefix|g" -e "s|RELEASE|$release|g" -e "s|DOMAIN|$domain|g"; }
kube() { kubectl --namespace eticket "$@"; }

run_migrations() {
  local state
  kube delete job migrate --ignore-not-found --wait >/dev/null
  fill_in < migrate.yaml | kubectl apply -f -
  for _ in $(seq 1 100); do
    state="$(kube get job migrate -o jsonpath='{.status.conditions[*].type}')"
    [[ "$state" == *Complete* ]] && return 0
    [[ "$state" == *Failed* ]] && break
    sleep 2
  done
  kube logs job/migrate --tail 30 >&2 || true
  echo "The migrations did not succeed. The services were not changed." >&2
  return 1
}

undo() {
  echo "The new version did not become ready. Going back to the previous one." >&2
  kube get pods >&2
  # On the very first release there is nothing to go back to.
  for service in "${services[@]}"; do kube rollout undo "deployment/$service" >&2 || true; done
}

kubectl apply -k database
kube rollout status statefulset/postgres --timeout 180s
run_migrations

kubectl kustomize app | fill_in | kubectl apply -f -
for service in "${services[@]}"; do
  kube rollout status "deployment/$service" --timeout 150s || { undo; exit 1; }
done
echo "Release $release is running."
