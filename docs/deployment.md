# The live server: costs, monitoring and clean-up

The README explains how to deploy. This page describes the server behind <https://e-ticketing7.duckdns.org>.

## What runs where

| Part | Configuration |
|---|---|
| Account | AWS Free plan, created on 30 December 2026. Region `eu-north-1` (Stockholm), the only one this account can use |
| Server | One EC2 `c7i-flex.large`: 2 CPUs, 4 GB of memory, Ubuntu 24.04, k3s |
| Disk | 20 GB gp3, encrypted. PostgreSQL uses a persistent volume on it |
| Address | One Elastic IP. The free DuckDNS name points to it |
| Certificate | Let's Encrypt, for 90 days. Traefik renews it |
| Firewall group `eticket-web` | 80 and 443 for everyone, 22 only for the administrator's address |
| Firewall group `eticket-ci` | Empty. Allows port 22 for one GitHub runner while it deploys |
| Role `eticket-github-deploy` | Can only change the rules of `eticket-ci`, and only from the `production` job of this repository. No AWS key is stored |
| Budget `eticket-credits` | Tracks the monthly use before credits are deducted |

PostgreSQL, the Ledger Service, all `/internal` addresses and the Kubernetes API cannot be reached from the internet.

## Costs

Everything is paid from the Free plan's credits. Prices of 29 December 2026 for Stockholm, without tax and data transfer:

| Resource | Per day | Per month |
|---|---|---|
| Server | $2.18 | $66.26 |
| Public address | $0.12 | $3.65 |
| Disk | $0.06 | $1.67 |
| **Total** | **$2.35** | **$71.58** |

- $100 lasts about **42 days**, until about 10 February 2027. AWS offers $20 more for the first server and $20 for the first budget. With both, it is about 59 days.
- The Free plan ends when the credits are used, or on 30 June 2027. The site then goes offline, and nothing is charged. **Do not upgrade the account to the Paid plan.**
- A stopped server still uses about $0.18 a day for the disk and the address.

## Monitoring

These commands need the AWS CLI and a sign-in with `aws login --profile eticket`.

Remaining credits, updated by AWS with some delay:

```bash
aws freetier get-account-plan-state --profile eticket --region us-east-1
```

Server load, from the administrator's computer:

```bash
ssh -i ~/.ssh/eticket-admin ubuntu@e-ticketing7.duckdns.org 'sudo k3s kubectl top pods -n eticket; free -m; df -h /'
```

A budget only informs. It does not stop the server.

## Pause and continue

The address, the data and the certificate stay.

```bash
aws ec2 stop-instances --profile eticket --instance-ids "$(aws ec2 describe-instances --profile eticket --filters Name=tag:project,Values=eticket --query 'Reservations[0].Instances[0].InstanceId' --output text)"
```

```bash
aws ec2 start-instances --profile eticket --instance-ids "$(aws ec2 describe-instances --profile eticket --filters Name=tag:project,Values=eticket --query 'Reservations[0].Instances[0].InstanceId' --output text)"
```

## Clean up after the interview

**This deletes the site and all its data.** In the AWS console, in Stockholm:

1. EC2 → Instances: turn off termination protection for `eticket`, then terminate it. Its disk is deleted with it.
2. EC2 → Elastic IPs: release the address. An unused address also costs credits.
3. EC2 → Security Groups: delete `eticket-web` and `eticket-ci`. Key Pairs: delete `eticket-admin`.
4. IAM: delete the role `eticket-github-deploy` and the identity provider for GitHub.
5. Billing → Budgets: delete `eticket-credits`.
6. EC2 → Volumes: check that nothing is left.
7. GitHub: delete the variable `DEPLOY_HOST`, so that CI stops deploying, and the environment `production`.
8. DuckDNS: delete the name.
