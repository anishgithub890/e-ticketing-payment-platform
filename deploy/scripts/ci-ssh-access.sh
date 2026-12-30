#!/usr/bin/env bash
# Opens SSH for the address of this GitHub runner, and closes it again after the deployment.
# The group contains no other rules, so closing removes everything an interrupted run left behind.
# Usage: ci-ssh-access.sh <open|close> <security-group-id>
set -euo pipefail
action="${1:?Give open or close}"
group="${2:?Give the security group}"

close() {
  local rules
  rules="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=$group" \
    --query 'SecurityGroupRules[?!IsEgress].SecurityGroupRuleId' --output text)"
  [[ -z "$rules" ]] && return 0
  # shellcheck disable=SC2086 # One argument for each rule.
  aws ec2 revoke-security-group-ingress --group-id "$group" --security-group-rule-ids $rules >/dev/null
}

open() {
  local address
  address="$(curl --silent --fail --max-time 10 --retry 3 https://checkip.amazonaws.com)"
  [[ "$address" =~ ^[0-9]+(\.[0-9]+){3}$ ]] || { echo "The address of this runner is unknown." >&2; exit 1; }
  aws ec2 authorize-security-group-ingress --group-id "$group" --protocol tcp --port 22 --cidr "$address/32" >/dev/null
}

case "$action" in
  open) close; open ;;
  close) close ;;
  *) echo "Give open or close." >&2; exit 2 ;;
esac
