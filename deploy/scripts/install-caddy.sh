#!/usr/bin/env bash
# Install (or refresh) the Ravifi site block inside this host's shared Caddyfile.
#
# The host serves many sites from one Caddyfile, so this script edits only the region between
# the "# BEGIN ravifi" and "# END ravifi" markers and leaves everything else byte-identical.
# It is idempotent: running it twice produces the same file.
set -euo pipefail

CADDYFILE="${CADDYFILE:-/home/linuxbrew/.linuxbrew/etc/Caddyfile}"
CADDY_BIN="${CADDY_BIN:-/home/linuxbrew/.linuxbrew/bin/caddy}"
SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/caddy/ravifi.caddy"

[ -f "$SOURCE" ] || { echo "missing $SOURCE" >&2; exit 1; }
[ -f "$CADDYFILE" ] || { echo "missing $CADDYFILE" >&2; exit 1; }

BLOCK="$(awk '/^# BEGIN ravifi$/,/^# END ravifi$/' "$SOURCE")"
[ -n "$BLOCK" ] || { echo "no BEGIN/END ravifi markers in $SOURCE" >&2; exit 1; }

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
sudo cp "$CADDYFILE" "$CADDYFILE.bak-ravifi-$STAMP"

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

# Drop any existing ravifi block, then append the current one.
awk '/^# BEGIN ravifi$/{skip=1} !skip{print} /^# END ravifi$/{skip=0}' "$CADDYFILE" \
  | awk 'BEGIN{blank=0} /^$/{blank++; next} {while(blank>0){print ""; blank--}; print} END{print ""}' > "$TMP"
printf '%s\n' "$BLOCK" >> "$TMP"

sudo cp "$TMP" "$CADDYFILE"

if sudo "$CADDY_BIN" validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1; then
  sudo systemctl reload homebrew-caddy.service
  echo "caddy: ravifi block installed and reloaded (backup: $CADDYFILE.bak-ravifi-$STAMP)"
else
  echo "caddy: validation FAILED, restoring backup" >&2
  sudo "$CADDY_BIN" validate --config "$CADDYFILE" --adapter caddyfile 2>&1 | tail -5 >&2
  sudo cp "$CADDYFILE.bak-ravifi-$STAMP" "$CADDYFILE"
  exit 1
fi
