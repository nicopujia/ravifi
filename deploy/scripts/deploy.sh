#!/usr/bin/env bash
# Release procedure from .jri/specs/architecture/12-operations-and-deployment.md.
# Idempotent and rerunnable. Migrations run BEFORE the new code serves traffic; the startup
# runner is the safety net, not the plan. A failing health check rolls `current` back.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT="${RAVIFI_DEPLOY_ROOT:-/home/nico/services/ravifi}"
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

# The build below compiles the WORKING TREE, not a git ref. Uncommitted edits would therefore
# ship silently and there would be no commit to reproduce the release from, so refuse a dirty
# tree unless the operator says otherwise. Commit first; that is the whole guard.
cd "$REPO"
GIT_SHA="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
GIT_BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
GIT_DIRTY="$(git status --porcelain 2>/dev/null | head -c 1)"
if [ -n "$GIT_DIRTY" ]; then
  if [ "${RAVIFI_ALLOW_DIRTY:-0}" = "1" ]; then
    echo "WARNING: deploying a dirty working tree; $GIT_SHA does not describe this release" >&2
    GIT_SHA="$GIT_SHA-dirty"
  else
    echo "refusing to deploy: the working tree has uncommitted changes" >&2
    git status --short >&2
    echo "commit them, or set RAVIFI_ALLOW_DIRTY=1 to override" >&2
    exit 1
  fi
fi

echo "==> 1/6 build from $REPO ($GIT_BRANCH @ $GIT_SHA)"
npm ci --no-audit --no-fund
npm run build

echo "==> 2/6 stage release $STAMP"
mkdir -p "$TARGET"
# @ravifi/shared is a workspace symlink, so the server's compiled `import '@ravifi/shared'`
# resolves through node_modules -> ../shared -> shared/dist at runtime. The release therefore
# has to carry shared's package.json and dist, and every workspace package.json has to exist
# or `npm ci` refuses to resolve the workspace graph at all.
mkdir -p "$TARGET/server" "$TARGET/shared" "$TARGET/client"
cp -r "$REPO/server/dist"  "$TARGET/server/dist"
cp -r "$REPO/shared/dist"  "$TARGET/shared/dist"
cp -r "$REPO/client/dist"  "$TARGET/client/dist"
cp -r "$REPO/deploy"       "$TARGET/deploy"
cp    "$REPO/package.json" "$REPO/package-lock.json" "$TARGET/"
cp    "$REPO/server/package.json" "$TARGET/server/package.json"
cp    "$REPO/shared/package.json" "$TARGET/shared/package.json"
cp    "$REPO/client/package.json" "$TARGET/client/package.json"
# Production dependencies only. Native modules (better-sqlite3, sharp, argon2) are rebuilt
# against this host's Node major, which is why the release is installed here rather than copied
# from the build tree.
( cd "$TARGET" && npm ci --omit=dev --no-audit --no-fund )
# Prove the runtime resolution actually works before this release is allowed to serve traffic.
( cd "$TARGET" && /home/linuxbrew/.linuxbrew/bin/node -e "import('@ravifi/shared').then(m => { if (typeof m.addDays !== 'function') { throw new Error('@ravifi/shared did not resolve to the built module'); } console.log('shared resolves ok'); })" )

# Provenance, so `cat /home/nico/services/ravifi/current/RELEASE` answers "what is actually running".
# Read by the systemd unit as a second EnvironmentFile, so `GET /api/health` reports the commit
# instead of the `dev` fallback in server/src/build-info.ts.
printf 'RAVIFI_BUILD_ID=%s\n' "$GIT_SHA" > "$TARGET/release.env"

cat > "$TARGET/RELEASE" <<RELEASE_EOF
stamp=$STAMP
commit=$GIT_SHA
branch=$GIT_BRANCH
built_by=$(id -un)@$(hostname)
RELEASE_EOF

echo "==> 3/6 migrate $RAVIFI_DATA_DIR"
( cd "$TARGET" && /home/linuxbrew/.linuxbrew/bin/node server/dist/migrate.js )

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
echo "deployed $STAMP ($GIT_BRANCH @ $GIT_SHA)"
