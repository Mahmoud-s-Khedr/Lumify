#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
exec 9>"$HOME/.lumify-deploy.lock"
flock -n 9 || { echo 'A deployment is already running.' >&2; exit 1; }
for file in .env.production .env.migrate; do
  [[ $(stat -c %a "$file") == 600 ]] || { echo "Check permissions on $file" >&2; exit 1; }
done
unset LUMIFY_NETWORK LUMIFY_PORT LUMIFY_MIGRATION_FILE LUMIFY_ENV_FILE
export LUMIFY_TAG=current
compose() { docker compose --env-file /dev/null -f docker-compose.production.yml "$@"; }
compose --profile ops config -q
docker network inspect lumify-prod_default >/dev/null
previous=$(compose ps -q api)
if [[ -n $previous ]]; then
  docker tag "$(docker inspect --format '{{.Image}}' "$previous")" lumify-production:previous
fi
compose build api
./deploy/backup-postgres.sh
compose run --rm -T migrate </dev/null
sudo -n -u postgres psql -X -1 -v ON_ERROR_STOP=1 -d lumify_prod <deploy/grants.sql
compose up -d --no-build --wait --wait-timeout 90 api
./scripts/smoke-production.sh http://127.0.0.1:3001
./scripts/smoke-production.sh
