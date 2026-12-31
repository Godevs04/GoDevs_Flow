#!/usr/bin/env bash
# Proves that the production images build and work together, on a throw-away stack with made-up passwords:
# build, migrate twice, a missing database step, start, /readyz and /health, first setup, encrypted backup, restore into a second database.
# CI runs it for every change. It needs Docker and removes everything it made. It never reads /etc/godevsflow or .env.
set -euo pipefail
cd "$(dirname "$0")/../.."

work=$(mktemp -d)
export COMPOSE_PROJECT_NAME="gdf-smoke-$$"
export GDF_VERSION=smoke REDIS_PASSWORD=smoke-redis PG_OWNER_PASSWORD=smoke-owner GDF_APP_PASSWORD=smoke-app
export GDF_API_ENV_FILE="$work/api.env" GDF_OPS_ENV_FILE="$work/ops.env"
compose() { docker compose --env-file /dev/null -f docker-compose.prod.yml -f docker-compose.prod-db.yml "$@"; }
step() { printf '\n== %s\n' "$*"; }
finish() {
  code=$?
  if [ "$code" -ne 0 ]; then compose logs --tail 80 || true; fi
  compose --profile tools down --volumes --remove-orphans || true
  rm -rf "$work"
  exit "$code"
}
trap finish EXIT

secret() { openssl rand -hex 32; }
cat > "$GDF_API_ENV_FILE" <<ENV
DATABASE_URL=postgresql://gdf_app:$GDF_APP_PASSWORD@postgres:5432/godevsflow
JWT_SECRET=$(secret)
PLATFORM_JWT_SECRET=$(secret)
MFA_ENCRYPTION_KEY=$(secret)
CORS_ORIGINS=https://app.example.test
APP_PUBLIC_URL=https://app.example.test
DOCUMENT_STORAGE=local
ENV
echo "DATABASE_MIGRATE_URL=postgresql://godevsflow:$PG_OWNER_PASSWORD@postgres:5432/godevsflow" > "$GDF_OPS_ENV_FILE"

step "Build the API and the backup image"
compose --profile tools build api ops

step "A missing setting stops the API and is named"
if out=$(docker run --rm godevsflow-api:smoke 2>&1); then echo "started without settings"; exit 1; fi
grep -q "TRUST_PROXY must be set" <<< "$out"

step "Migrate twice"
compose up -d --wait postgres redis
compose run --rm -T migrate
compose run --rm -T migrate

step "An API whose database step is missing stops, and names it"
rename() { compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U godevsflow -d godevsflow -c "ALTER TABLE purchase_receipts RENAME COLUMN \"$1\" TO \"$2\""; }
rename taxUse kept
# `timeout` inside the container: an API that starts anyway must fail this step, not hang.
if out=$(compose run --rm --no-deps -T api timeout 60 node dist/server.js 2>&1); then echo "started without its database step"; exit 1; fi
grep -q "purchase_receipts.taxUse" <<< "$out" || { echo "$out"; exit 1; }
rename kept taxUse

step "Start the API"
compose up -d --wait api
curl --fail --silent --show-error http://127.0.0.1:4000/readyz; echo
health=$(curl --fail --silent --show-error http://127.0.0.1:4000/health); echo "$health"
grep -q '"redis":"up"' <<< "$health"
grep -q '"jobs":"redis"' <<< "$health"
# The folder for uploads can be written by the user the API runs as.
compose exec -T api sh -c 'echo kept > /var/lib/godevsflow/documents/smoke.txt'

step "The list of closed businesses works"
compose run --rm -T purge-closed

step "Encrypted backup, and restore into a second database"
mkdir "$work/copies" "$work/files"
chmod 777 "$work/copies" "$work/files"
compose run --rm -T --entrypoint age-keygen ops > "$work/key.txt" 2>/dev/null
chmod 644 "$work/key.txt"
{
  echo "BACKUP_AGE_RECIPIENT=$(sed -n 's/^# public key: //p' "$work/key.txt")"
  echo "BACKUP_REMOTE=/copies"
  echo "BACKUP_KEEP_DAYS=30"
} >> "$GDF_OPS_ENV_FILE"
compose run --rm -T -v "$work/copies:/copies" ops backup
name=$(cd "$work/copies" && ls)
[ "$(head -c 21 "$work/copies/$name")" = "age-encryption.org/v1" ]
compose exec -T postgres createdb -U godevsflow restored
compose run --rm -T -v "$work/copies:/copies:ro" -v "$work/key.txt:/key.txt:ro" -v "$work/files:/restored" \
  -e BACKUP_AGE_IDENTITY_FILE=/key.txt -e RESTORE_FILES_DIR=/restored -e GDF_ALLOW_REMOTE_RESTORE=yes \
  -e RESTORE_DATABASE_URL="postgresql://godevsflow:$PG_OWNER_PASSWORD@postgres:5432/restored" ops restore "$name"
grep -q kept "$work/files/smoke.txt"

step "Stop"
compose stop api
[ "$(docker inspect -f '{{.State.ExitCode}}' "$(compose ps -aq api)")" = 0 ]
echo "All steps passed."
