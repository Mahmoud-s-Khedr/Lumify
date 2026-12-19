#!/usr/bin/env bash
set -euo pipefail
# Refuse to overwrite an existing database. Restore as the schema owner.
archive=${1:?Specify a custom-format PostgreSQL archive}
target=${2:?Specify lumify_prod or lumify_rehearsal}
[[ $target == lumify_prod || $target == lumify_rehearsal ]]
pg_restore -f /dev/null "$archive"
sudo -n -u postgres createdb --locale=en_US.utf8 -T template0 -O lumify_migrator "$target"
sudo -n -u postgres pg_restore --single-transaction --no-owner --no-acl \
  --role=lumify_migrator -d "$target" <"$archive"
sed "s/lumify_prod/$target/g" "$(dirname "$0")/grants.sql" |
  sudo -n -u postgres psql -X -1 -v ON_ERROR_STOP=1 -d "$target"
