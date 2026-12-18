#!/usr/bin/env bash
# Install the Ravifi systemd *user* units. Idempotent.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNITS="$HOME/.config/systemd/user"
mkdir -p "$UNITS"
install -m 644 "$HERE/systemd/ravifi.service"        "$UNITS/ravifi.service"
install -m 644 "$HERE/systemd/ravifi-backup.service" "$UNITS/ravifi-backup.service"
install -m 644 "$HERE/systemd/ravifi-backup.timer"   "$UNITS/ravifi-backup.timer"
install -m 644 "$HERE/systemd/ravifi-bounce-cleanup.service" "$UNITS/ravifi-bounce-cleanup.service"
install -m 644 "$HERE/systemd/ravifi-bounce-cleanup.timer"   "$UNITS/ravifi-bounce-cleanup.timer"
loginctl enable-linger "$USER" >/dev/null 2>&1 || true
systemctl --user daemon-reload
systemctl --user enable ravifi.service ravifi-backup.timer ravifi-bounce-cleanup.timer
systemctl --user start ravifi-backup.timer ravifi-bounce-cleanup.timer
echo "systemd user units installed and enabled"
