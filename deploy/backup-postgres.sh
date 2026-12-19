#!/usr/bin/env bash
set -euo pipefail
umask 077
dir=${BACKUP_DIR:-"$HOME/lumify-backups"}
days=${BACKUP_RETENTION_DAYS:-14}
[[ $days =~ ^[1-9][0-9]*$ ]]
mkdir -p "$dir"
target="$dir/lumify_prod-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
trap 'rm -f "$target.partial"' EXIT
sudo -n -u postgres pg_dump -Fc -d lumify_prod >"$target.partial"
pg_restore -f /dev/null "$target.partial"
mv "$target.partial" "$target"
find "$dir" -maxdepth 1 -type f -name 'lumify_prod-*.dump' -mtime "+$days" -delete
echo "$target"
