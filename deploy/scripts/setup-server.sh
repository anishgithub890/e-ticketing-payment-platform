#!/usr/bin/env bash
# Prepares a new Ubuntu server once: k3s, HTTPS, secrets and the restricted deploy login.
# Run as root. It can be run again and keeps existing secrets.
# Usage: setup-server.sh <domain> <public-key-file-of-CI>
set -euo pipefail

K3S_VERSION="v1.37.4+k3s1"
REPOSITORY="https://github.com/anishgithub890/e-ticketing-payment-platform.git"
MINIMUM_CPUS=2
MINIMUM_MEMORY_MB=3500
MINIMUM_FREE_DISK_MB=10000
IMAGE_PREFIX="ghcr.io/anishgithub890/e-ticketing-payment-platform"
domain="${1:?Give the domain}"
ci_key="$(cat "${2:?Give the file with the public key of CI}")"

[[ $EUID -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }
[[ "$domain" =~ ^[a-z0-9.-]+$ ]] || { echo "This is not a domain name." >&2; exit 1; }
[[ "$ci_key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+ ]] || { echo "This is not an Ed25519 public key." >&2; exit 1; }

require() { (($2 >= $3)) || { echo "Not enough $1: $2, but $3 is needed." >&2; exit 1; }; }
require "CPUs" "$(nproc)" "$MINIMUM_CPUS"
require "memory in MB" "$(free -m | awk '/^Mem:/ { print $2 }')" "$MINIMUM_MEMORY_MB"
[[ -d /opt/eticket ]] || require "free disk in MB" "$(df -m --output=avail / | tail -1)" "$MINIMUM_FREE_DISK_MB"

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get upgrade -y -qq >/dev/null
apt-get install -y -qq git curl openssl >/dev/null
[[ -d /opt/eticket ]] || git clone --quiet "$REPOSITORY" /opt/eticket
cd /opt/eticket

# Before k3s starts, so that Traefik starts with these settings.
install -D -m 600 deploy/k8s/server/traefik.yaml /var/lib/rancher/k3s/server/manifests/traefik-config.yaml
curl -sfL --proto "=https" https://get.k3s.io | INSTALL_K3S_VERSION="$K3S_VERSION" sh -s - --secrets-encryption --write-kubeconfig-mode 600
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
until [[ "$(kubectl get nodes 2>/dev/null)" == *" Ready"* ]]; do sleep 2; done

install -d -m 700 /etc/eticket
printf 'DOMAIN=%s\nIMAGE_PREFIX=%s\n' "$domain" "$IMAGE_PREFIX" > /etc/eticket/deploy.conf
ln -sfn /etc/eticket/env .env
./scripts/setup-env.sh
./deploy/scripts/create-secrets.sh /etc/eticket/env

# The CI key can start exactly one program, and SSH passes on only the text it was given.
install -m 755 deploy/scripts/deploy.sh /usr/local/bin/eticket-deploy
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
echo 'deploy ALL=(root) NOPASSWD: /usr/local/bin/eticket-deploy' > /etc/sudoers.d/eticket-deploy
chmod 440 /etc/sudoers.d/eticket-deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "restrict,command=\"sudo /usr/local/bin/eticket-deploy \\\"\$SSH_ORIGINAL_COMMAND\\\"\" $ci_key" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo "The server is ready. The backoffice sign-in is in /etc/eticket/env."
