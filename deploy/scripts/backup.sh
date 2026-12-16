#!/usr/bin/env bash
# Daily backup: .jri/specs/architecture/12-operations-and-deployment.md § Backups and retention.
# Retention (14 daily / 8 weekly / 6 monthly) is the schedule published at /docs/data-retention,
# so changing it here means changing docs/data-retention.md in the same commit.
set -euo pipefail

ROOT="${RAVIFI_DEPLOY_ROOT:-/home/nico/services/ravifi}"
DATA="${RAVIFI_DATA_DIR:-$ROOT/data}"
BACKUPS="$ROOT/backups"
OFFHOST="${RAVIFI_BACKUP_OFFHOST_DIR:-}"
DATE="$(date -u +%Y-%m-%d)"
DOW="$(date -u +%u)"      # 7 = Sunday
DOM="$(date -u +%d)"

mkdir -p "$BACKUPS/db" "$BACKUPS/photos" "$BACKUPS/config"

echo "==> database"
/home/linuxbrew/.linuxbrew/bin/node "$(dirname "${BASH_SOURCE[0]}")/vacuum-into.mjs" "$DATA/db/ravifi.db" "$BACKUPS/db/ravifi-$DATE.db"
gzip -f "$BACKUPS/db/ravifi-$DATE.db"

echo "==> photos (hard-linked incremental)"
PREV="$(ls -1d "$BACKUPS"/photos/*/ 2>/dev/null | sort | tail -1 || true)"
if [ -n "$PREV" ]; then
  rsync -a --delete --link-dest="$PREV" "$DATA/photos/" "$BACKUPS/photos/$DATE/"
else
  rsync -a "$DATA/photos/" "$BACKUPS/photos/$DATE/"
fi

echo "==> config"
# The environment file carries settings and secrets that exist nowhere else, so it is part of the
# backup set.
tar -czf "$BACKUPS/config/config-$DATE.tar.gz" -C "$ROOT" env -C "$ROOT/current" deploy 2>/dev/null || \
  tar -czf "$BACKUPS/config/config-$DATE.tar.gz" -C "$ROOT" env

if [ -n "$OFFHOST" ]; then
  echo "==> copy off-host -> $OFFHOST"
  mkdir -p "$OFFHOST"
  rsync -a "$BACKUPS/" "$OFFHOST/"
else
  echo "!! RAVIFI_BACKUP_OFFHOST_DIR is unset: today's artifacts exist only on this disk."
  echo "!! A backup that only exists on the same disk does not count (architecture/12)."
fi

echo "==> prune (14 daily, 8 weekly, 6 monthly)"
prune() {
  local dir="$1" pattern="$2"
  # Keep: the 14 most recent, plus Sunday copies for 8 weeks, plus 1st-of-month for 6 months.
  # `ls -1d` is load-bearing: the photo backups are per-day DIRECTORIES, and without -d ls prints
  # their contents instead of their paths, so nothing in backups/photos would ever be pruned and
  # a deleted account's photos would outlive the retention published at /docs/data-retention.
  local keep; keep="$(mktemp)"
  ls -1d "$dir"/$pattern 2>/dev/null | sort | tail -14 >> "$keep" || true
  ls -1d "$dir"/$pattern 2>/dev/null | while read -r f; do
    local d; d="$(basename "$f" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' || true)"
    [ -n "$d" ] || continue
    local dw; dw="$(date -u -d "$d" +%u)"; local dm; dm="$(date -u -d "$d" +%d)"
    local age; age=$(( ( $(date -u +%s) - $(date -u -d "$d" +%s) ) / 86400 ))
    if [ "$dw" = "7" ] && [ "$age" -le 56 ]; then echo "$f" >> "$keep"; fi
    if [ "$dm" = "01" ] && [ "$age" -le 186 ]; then echo "$f" >> "$keep"; fi
  done
  sort -u "$keep" -o "$keep"
  ls -1d "$dir"/$pattern 2>/dev/null | while read -r f; do
    grep -qxF "$f" "$keep" || { echo "prune $f"; rm -rf "$f"; }
  done
  rm -f "$keep"
}
prune "$BACKUPS/db" "ravifi-*.db.gz"
prune "$BACKUPS/photos" "*"
prune "$BACKUPS/config" "config-*.tar.gz"

echo "==> weekly restore verification"
if [ "$DOW" = "7" ]; then
  SCRATCH="$(mktemp -d)"
  trap 'rm -rf "$SCRATCH"' EXIT
  NEWEST="$(ls -1 "$BACKUPS"/db/ravifi-*.db.gz | sort | tail -1)"
  gunzip -c "$NEWEST" > "$SCRATCH/ravifi.db"
  /home/linuxbrew/.linuxbrew/bin/node "$(dirname "${BASH_SOURCE[0]}")/verify-restore.mjs" "$SCRATCH/ravifi.db" "$BACKUPS/photos/$DATE"
fi

echo "backup $DATE complete"
