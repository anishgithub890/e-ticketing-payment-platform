#!/usr/bin/env bash
# Runs the Ticket Service checks inside the .NET SDK container, so no local .NET SDK is needed.
# Extra arguments go to "dotnet test". The tests start their own PostgreSQL container.
set -euo pipefail
cd "$(dirname "$0")/.."

docker run --rm \
  -v "$PWD:/repo" -v eticket-nuget:/root/.nuget -w /repo/services/ticket-service \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal \
  -e UPDATE_CONTRACTS="${UPDATE_CONTRACTS:-0}" \
  --add-host host.docker.internal:host-gateway \
  mcr.microsoft.com/dotnet/sdk:10.0.405 sh -euc '
    dotnet restore ${RESTORE_ARGS:-}
    dotnet format --no-restore --verify-no-changes
    dotnet build --no-restore -c Release
    dotnet test --no-build -c Release --coverage --coverage-output-format cobertura \
      --coverage-output coverage.cobertura.xml --results-directory TestResults "$@"
  ' sh "$@"
