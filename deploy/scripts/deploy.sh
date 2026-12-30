#!/usr/bin/env bash
# Installed on the server as /usr/local/bin/eticket-deploy. It is the only command the CI key can run.
# Accepts one commit ID, which must be on the main branch. An earlier commit rolls back.
set -euo pipefail

main() {
  local commit="${1:-}"
  [[ "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "Give one full commit ID." >&2; exit 2; }

  # Two deployments at once would mix versions.
  exec 9>/run/lock/eticket-deploy
  flock --wait 600 9

  source /etc/eticket/deploy.conf # DOMAIN and IMAGE_PREFIX
  export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
  cd /opt/eticket
  git fetch --quiet origin main
  git merge-base --is-ancestor "$commit" origin/main || { echo "This commit is not on main." >&2; exit 2; }
  git checkout --quiet --detach "$commit"
  ./deploy/scripts/release.sh "$IMAGE_PREFIX" "$commit" "$DOMAIN"
}

main "$@"
