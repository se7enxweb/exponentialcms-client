#!/usr/bin/env bash
# Starts an Exponential demo site on SQLite in a container for the contract tests (CI), switches the GraphQL API on
# and makes an API key for its administrator. Prints the lines EXPONENTIAL_CONTRACT_URL=... and
# EXPONENTIAL_CONTRACT_KEY=... (for $GITHUB_ENV). Never point the contract tests at a production site.
#
#   scripts/demo-site.sh [image]        (default ghcr.io/se7enxweb/exponential:edge)
set -euo pipefail
image="${1:-ghcr.io/se7enxweb/exponential:edge}"
name="exp-contract-demo"
port="${EXP_PORT:-8080}"
docker rm -f "$name" >/dev/null 2>&1 || true
docker run -d --name "$name" -p "127.0.0.1:$port:8080" \
  -e EXP_DB=sqlite -e EXP_ADMIN_EMAIL=admin@example.com -e EXP_SITE_URL="localhost:$port" "$image" >/dev/null
for _ in $(seq 1 120); do
  state=$(docker inspect -f '{{.State.Health.Status}}' "$name" 2>/dev/null || echo missing)
  [ "$state" = healthy ] && break
  [ "$state" = unhealthy ] && { docker logs --tail 80 "$name" >&2; echo "FAIL: the demo site is unhealthy" >&2; exit 1; }
  sleep 5
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$name")" = healthy ] || { docker logs --tail 80 "$name" >&2; echo "FAIL: the demo site did not start in 10 minutes" >&2; exit 1; }
out=$(docker exec "$name" php bin/php/console exp:graphql:enable --key-for=admin --key-name=contract-tests --apply 2>&1) || { echo "$out" >&2; echo "FAIL: exp:graphql:enable" >&2; exit 1; }
key=$(printf '%s\n' "$out" | grep -o 'expk_[A-Za-z0-9_]*' | head -1 || true)
echo "EXPONENTIAL_CONTRACT_URL=http://localhost:$port"
[ -n "$key" ] && echo "EXPONENTIAL_CONTRACT_KEY=$key"
echo "PASS: demo site on http://localhost:$port" >&2
