#!/usr/bin/env bash
# Deploys the images built by "docker compose build" to a temporary k3s cluster in Docker,
# with the same files and scripts as the real server, checks it and removes it again.
set -euo pipefail
cd "$(dirname "$0")/.."
cluster=eticket-k3s-test
domain=eticket.localhost
prefix=eticket.local
work="$(mktemp -d)"
export KUBECONFIG="$work/kubeconfig"

clean_up() {
  local status=$?
  if ((status != 0)); then
    kubectl --request-timeout 5s get pods,events -n eticket 2>/dev/null | tail -40 || true
  fi
  docker rm -fv "$cluster" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean_up EXIT

check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then echo "PASS  $name"; else echo "FAIL  $name"; exit 1; fi; }
fails() { ! "$@"; }

docker build -q -f deploy/migrate/Dockerfile -t "$prefix/migrate:first" . >/dev/null
docker build -q -t "$prefix/migrate:broken" - >/dev/null <<DOCKERFILE
FROM $prefix/migrate:first
USER root
RUN printf -- '-- migrate:up\\nSELECT 1 / 0;\\n' > /migrations/ledger/20990101000000_broken.sql
USER 10001
DOCKERFILE
images=("$prefix/migrate:first" "$prefix/migrate:broken")
for name in ticket-service payment-service ledger-service web; do
  docker tag "eticket-$name" "$prefix/$name:first"
  images+=("$prefix/$name:first")
done

docker run -d --name "$cluster" --privileged --tmpfs /run --tmpfs /var/run \
  -p 127.0.0.1:16443:6443 -p 127.0.0.1:18080:80 -p 127.0.0.1:18443:443 \
  -v "$PWD/deploy/k8s/server/traefik.yaml:/var/lib/rancher/k3s/server/manifests/traefik-config.yaml:ro" \
  rancher/k3s:v1.37.4-k3s1 server --disable metrics-server >/dev/null
until [[ "$(docker exec "$cluster" kubectl get nodes 2>/dev/null)" == *" Ready"* ]]; do sleep 1; done
docker exec "$cluster" cat /etc/rancher/k3s/k3s.yaml | sed 's/:6443/:16443/' > "$KUBECONFIG"
docker save "${images[@]}" postgres:18.7-alpine | docker exec -i "$cluster" ctr -n k8s.io images import - >/dev/null

./deploy/scripts/create-secrets.sh .env
./deploy/scripts/release.sh "$prefix" first "$domain"
until kubectl -n kube-system rollout status deployment/traefik --timeout 120s 2>/dev/null; do sleep 2; done

resolve=(--insecure --connect-to "$domain:443:127.0.0.1:18443" --connect-to "$domain:80:127.0.0.1:18080")
./deploy/scripts/smoke-test.sh "https://$domain" "${resolve[@]}"

# Buys a ticket and finds it in the backoffice, so all services must reach each other.
(cd e2e && BASE_URL="https://$domain:18443" ./node_modules/.bin/playwright test backoffice --project desktop)

kube() { kubectl -n eticket "$@"; }
from_web() { kube exec deploy/web -- wget -qO- -T 3 "$1"; }
check "web cannot reach the ledger inside the cluster" fails from_web http://ledger-service:8080/health/live
check "the ledger is not reachable from another namespace" fails kubectl run probe --rm -i --restart Never \
  --image "$prefix/web:first" --command -- wget -qO- -T 3 http://ledger-service.eticket:8080/health/live
check "a release whose migration fails is refused" fails ./deploy/scripts/release.sh "$prefix" broken "$domain"
check "the first release still runs" ./deploy/scripts/smoke-test.sh "https://$domain" "${resolve[@]}"

sold() { kube exec postgres-0 -- psql -U postgres -d ticket_db -tAc "SELECT sum(sold) FROM ticket_inventory"; }
check "the purchase is in the database" test "$(sold)" -gt 0
check "the demo reset needs the domain as confirmation" fails ./deploy/scripts/reset-demo.sh <<<"no"
check "a refused reset deletes nothing" test "$(sold)" -gt 0
check "the demo reset starts the same version again" ./deploy/scripts/reset-demo.sh <<<"$domain"
check "the demo has full stock again" test "$(sold)" -eq 0
check "the shop works after the reset" ./deploy/scripts/smoke-test.sh "https://$domain" "${resolve[@]}"
kubectl -n eticket get pods
echo "The Kubernetes deployment works."
