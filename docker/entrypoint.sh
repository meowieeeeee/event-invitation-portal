#!/bin/sh
# Optional privilege drop: set PUID/PGID (output of `id` on the NAS) to run as that DSM user.
# Without PUID the app runs as root, which always works on Synology bind mounts.
set -eu
mkdir -p /app/data /app/images
if [ "$(id -u)" = "0" ] && [ -n "${PUID:-}" ]; then
  PGID="${PGID:-$PUID}"
  # Only fix entries not already owned by that user (fast on restarts, nothing outside the mounts).
  find /app/data /app/images ! -user "$PUID" -exec chown "$PUID:$PGID" {} +
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups "$@"
fi
exec "$@"
