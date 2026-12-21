#!/usr/bin/env bash
# Saves a copy of the whole database to a compressed file.
#
#   sudo /opt/pcbb/app/infra/prod/backup.sh
#
# setup-server.sh schedules this to run once a day. The newest 7 copies stay
# on the server in /opt/pcbb/backups. If BACKUP_BUCKET is set in
# /opt/pcbb/server.conf, each copy is also uploaded to that S3 bucket, so the
# data survives even if the server itself is lost.
#
# To restore a copy (this replaces the current data):
#   gunzip -c /opt/pcbb/backups/<file>.sql.gz | \
#     sudo docker exec -i pcbb-db-1 psql -U pcbb -d pcbb

set -euo pipefail

root="${PCBB_ROOT:-/opt/pcbb}"
# shellcheck disable=SC1091
[[ -f "$root/server.conf" ]] && source "$root/server.conf"

mkdir -p "$root/backups"
chmod 700 "$root/backups"
file="$root/backups/pcbb-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"

# pcbb-db-1 is the database container. pg_dump writes plain SQL, which gzip
# then compresses. pipefail makes the script stop if either of them fails.
docker exec pcbb-db-1 pg_dump -U pcbb --clean --if-exists pcbb | gzip >"$file"

# A real dump is never this small. Guards against uploading an empty file.
if [[ "$(stat -c %s "$file")" -lt 200 ]]; then
  echo "Backup looks empty: $file" >&2
  exit 1
fi
echo "Saved $file ($(du -h "$file" | cut -f1))"

# Keep only the newest 7 on the server. The date in each name sorts correctly.
find "$root/backups" -name 'pcbb-*.sql.gz' | sort -r | tail -n +8 | xargs -r rm --

if [[ -n "${BACKUP_BUCKET:-}" ]]; then
  aws s3 cp --only-show-errors ${AWS_REGION:+--region "$AWS_REGION"} \
    "$file" "s3://$BACKUP_BUCKET/db/$(basename "$file")"
  echo "Uploaded to s3://$BACKUP_BUCKET/db/$(basename "$file")"
fi
