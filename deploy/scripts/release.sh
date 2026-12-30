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

revision_of() {
  kube get deployment "$1" --ignore-not-found \
    -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}'
}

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
  local index service
  for index in "${!services[@]}"; do
    service="${services[$index]}"
    # A service that this release did not change must stay as it is.
    # On the very first release there is nothing to go back to.
    [[ -z "${before[$index]}" || "$(revision_of "$service")" == "${before[$index]}" ]] && continue
    kube rollout undo "deployment/$service" --to-revision "${before[$index]}" >&2 || true
  done
}

kubectl apply -k database
kube rollout status statefulset/postgres --timeout 180s
# A new cluster is still installing Traefik, and until then it does not know this resource type.
kubectl wait --for=create crd/middlewares.traefik.io --timeout 180s
kubectl wait --for=condition=established crd/middlewares.traefik.io --timeout 60s
run_migrations

before=()
for service in "${services[@]}"; do before+=("$(revision_of "$service")"); done
kubectl kustomize app | fill_in | kubectl apply -f -
for service in "${services[@]}"; do
  kube rollout status "deployment/$service" --timeout 150s || { undo; exit 1; }
done
echo "Release $release is running."
