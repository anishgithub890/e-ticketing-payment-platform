#!/usr/bin/env bash
# Deletes ALL orders, payments and journals and starts the running version again with full stock.
# Run on the server as root, for example when the demo is sold out. The site is down for about a minute.
# Posted records cannot be deleted one by one, so all three databases are created again.
set -euo pipefail
cd "$(dirname "$0")"
export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"

kube() { kubectl --namespace eticket "$@"; }

image="$(kube get deployment web -o jsonpath='{.spec.template.spec.containers[0].image}')"
domain="$(kube get ingress -o jsonpath='{.items[0].spec.rules[0].host}')"
[[ "$image" == */web:* && -n "$domain" ]] || { echo "No running version was found. Nothing was changed." >&2; exit 1; }

read -r -p "This deletes all data of $domain and cannot be undone. Type the domain to continue: " answer
[[ "$answer" == "$domain" ]] || { echo "Nothing was changed." >&2; exit 1; }

kube delete deployment --all --wait
kube delete statefulset postgres --cascade=foreground --wait
kube delete persistentvolumeclaim --all --wait
./release.sh "${image%/web:*}" "${image##*:}" "$domain"
