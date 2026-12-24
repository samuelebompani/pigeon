#!/usr/bin/env bash
# On the VPS: runs a deploy or a rollback that a lost connection cannot stop, and shows its log until it ends.
# Usage: run-detached.sh /opt/pigeon deploy|rollback command [args...]
# Exit code: the command's own. 75 means that another deploy or rollback is running and nothing was started.
set -euo pipefail
DIR="$1" NAME="$2"
shift 2
LOGS="$DIR/backups/logs"
mkdir -p "$LOGS" && chmod 700 "$DIR/backups"

# The kernel frees this lock when the process ends, however it ends: it cannot stay stuck after a crash or a reboot.
# The version 1 scripts use the same file.
exec 9>>/tmp/pigeon-deploy.lock
if ! flock -n 9; then
  echo "REFUSED: another deploy or rollback is running. Nothing was started. Wait until it ends, then try again." >&2
  echo "Its log: $LOGS/latest.log" >&2
  exit 75
fi

LOG="$LOGS/$NAME-$(date +%Y%m%d-%H%M%S).log"
: > "$LOG"
ln -sfn "$(basename "$LOG")" "$LOGS/latest.log"
rm -f "$LOGS"/*.exit # left by callers that went away
{ ls -1t "$LOGS"/*-*.log | tail -n +21 | xargs -r rm --; } || true

# A session of its own, with no terminal and no pipe to the caller: SSH can go away. It keeps the lock (descriptor 9).
setsid bash -c '
  name="$1" log="$2"; shift 2
  code=0; "$@" || code=$?
  if [ "$code" = 0 ]; then echo "RESULT: $name OK"; else echo "RESULT: $name FAILED (code $code)"; fi
  echo "$code" > "$log.exit"
' _ "$NAME" "$LOG" "$@" < /dev/null >> "$LOG" 2>&1 &
PID=$!
exec 9>&-

echo "==> Running on the server. If the connection drops it goes on. Log: $LOGS/latest.log"
tail -n +1 --pid="$PID" -f "$LOG"
CODE="$(cat "$LOG.exit" 2>/dev/null || true)"
rm -f "$LOG.exit"
[ -n "$CODE" ] || { echo "The $NAME was killed before it ended. Log: $LOG" >&2; exit 1; }
exit "$CODE"
