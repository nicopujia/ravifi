#!/usr/bin/env bash
# Release procedure from .jri/specs/architecture/12-operations-and-deployment.md.
# Idempotent and rerunnable. Migrations run BEFORE the new code serves traffic; the startup
# runner is the safety net, not the plan. A failing health check rolls `current` back.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT="${RAVIFI_DEPLOY_ROOT:-/home/nico/ravifi}"
ENV_FILE="$ROOT/env"
RELEASES="$ROOT/releases"
CURRENT="$ROOT/current"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="$RELEASES/$STAMP"

[ -f "$ENV_FILE" ] || { echo "missing $ENV_FILE" >&2; exit 1; }
set -a; . "$ENV_FILE"; set +a
PORT="${RAVIFI_PORT:-8410}"

PREVIOUS=""
[ -L "$CURRENT" ] && PREVIOUS="$(readlink -f "$CURRENT")"

echo "==> 1/6 build from $REPO"
cd "$REPO"
npm ci --no-audit --no-fund
npm run build

echo "==> 2/6 stage release $STAMP"
mkdir -p "$TARGET/server" "$TARGET/client" "$TARGET/deploy"
cp -r "$REPO/server/dist"      "$TARGET/server/dist"
cp -r "$REPO/client/dist"      "$TARGET/client/dist"
cp -r "$REPO/deploy/."         "$TARGET/deploy/"
cp    "$REPO/package.json" "$REPO/package-lock.json" "$TARGET/"
cp    "$REPO/server/package.json" "$TARGET/server/package.json"
# Native modules (better-sqlite3, sharp, argon2) are built against this host's Node major.
( cd "$TARGET" && npm ci --omit=dev --no-audit --no-fund --workspace @ravifi/server --include-workspace-root )

echo "==> 3/6 migrate $RAVIFI_DATA_DIR"
( cd "$TARGET" && node server/dist/migrate.js )

echo "==> 4/6 repoint current -> $TARGET"
ln -sfn "$TARGET" "$CURRENT.tmp" && mv -Tf "$CURRENT.tmp" "$CURRENT"

echo "==> 5/6 restart"
systemctl --user restart ravifi

echo "==> 6/6 health check"
ok=""
for i in $(seq 1 30); do
  sleep 1
  body="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/api/health" 2>/dev/null || true)"
  case "$body" in *'"ok"'*) ok="$body"; break;; esac
done

if [ -z "$ok" ]; then
  echo "health check FAILED" >&2
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    echo "rolling back to $PREVIOUS" >&2
    ln -sfn "$PREVIOUS" "$CURRENT.tmp" && mv -Tf "$CURRENT.tmp" "$CURRENT"
    systemctl --user restart ravifi
  fi
  systemctl --user status ravifi --no-pager -l | tail -30 >&2
  exit 1
fi

echo "healthy: $ok"
# Keep the five most recent releases.
ls -1dt "$RELEASES"/*/ 2>/dev/null | tail -n +6 | xargs -r rm -rf
echo "deployed $STAMP"
