#!/usr/bin/env bash
# Sends all four parts and their test coverage to SonarQube. Needs the .NET SDK, Java and Docker.
# The Node and Python coverage reports must already exist.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${SONAR_TOKEN:?}" "${SONAR_HOST_URL:?}" "${SONAR_PROJECT_KEY:?}"
root="$PWD"
solution="$root/services/ticket-service"

dotnet tool install dotnet-sonarscanner --version 12.2.0 --tool-path .sonar-tools >/dev/null
scanner="$root/.sonar-tools/dotnet-sonarscanner"
begin=(
  "/k:$SONAR_PROJECT_KEY"
  "/d:sonar.token=$SONAR_TOKEN"
  "/d:sonar.host.url=$SONAR_HOST_URL"
  "/d:sonar.projectBaseDir=$root"
  "/d:sonar.exclusions=**/node_modules/**,**/dist/**,**/coverage/**,**/generated/**,**/.venv/**,.sonar-tools/**,contracts/**,**/*.dockerignore"
  "/d:sonar.test.inclusions=**/test/**,**/tests/**,e2e/**"
  "/d:sonar.coverage.exclusions=**/test/**,**/tests/**,e2e/**,scripts/**,web/src/docs/**,**/main.ts,**/main.tsx,**/*.config.ts"
  "/d:sonar.python.version=3.13"
  # The .sql files are for PostgreSQL. Without this they are checked with rules for Oracle.
  "/d:sonar.plsql.file.suffixes=.pks,.pkb"
  # The last step waits for the result and fails if the Quality Gate fails.
  "/d:sonar.qualitygate.wait=true"
  "/d:sonar.qualitygate.timeout=300"
  "/d:sonar.cs.vscoveragexml.reportsPaths=$solution/TestResults/sonar.xml"
  "/d:sonar.javascript.lcov.reportPaths=services/payment-service/coverage/lcov.info,web/coverage/lcov.info"
  "/d:sonar.python.coverage.reportPaths=services/ledger-service/coverage.xml"
)
[[ -z "${SONAR_ORGANIZATION:-}" ]] || begin+=("/o:$SONAR_ORGANIZATION")

# The scanner finds the build only when all steps start in the same folder.
cd "$solution"
"$scanner" begin "${begin[@]}"
dotnet build -c Release --no-incremental
dotnet test --no-build -c Release --coverage --coverage-output-format xml \
  --coverage-output sonar.xml --results-directory TestResults
"$scanner" end "/d:sonar.token=$SONAR_TOKEN"
