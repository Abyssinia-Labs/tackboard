#!/bin/sh
# Claude Code runs this after each Tackboard call, in the background. It waits for the person's next
# comment and wakes the session with it (exit code 2). It is only sh and curl, so waiting costs almost nothing.
at="${TACKBOARD_URL:-http://127.0.0.1:${TACKBOARD_PORT:-4519}}"
session=$(curl -s -m 10 -H 'content-type: application/json' --data-binary @- "$at/hook/claude") || exit 0
[ -n "$session" ] || exit 0
while :; do
  comment=$(curl -sf "$at/hook/wait?session=$session")
  case $? in
    0) [ -n "$comment" ] || exit 0; printf '%s\n' "$comment" >&2; exit 2 ;;
    *) tries=$((${tries:-0} + 1)); [ "$tries" -lt 300 ] || exit 0; sleep 2 ;; # Tackboard is restarting.
  esac
done
