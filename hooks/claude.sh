#!/bin/sh
# Claude Code runs this after each Tackboard call, in the background. It waits for the person's next
# comment and wakes the session with it (exit code 2). It is only sh and curl, so waiting costs almost nothing.
at="${TACKBOARD_URL:-http://127.0.0.1:${TACKBOARD_PORT:-4519}}"
# T3 Code stops Claude Code between two turns, so there nothing waits: a comment goes to its thread. Who started this one, and when,
# tells T3 Code's own from one that was started in its terminal, and the newest from the ones before.
[ -z "$T3CODE_THREAD_ID" ] || by=$(LC_ALL=C TZ=UTC0 ps -o pid=,ppid=,lstart= -p "${CLAUDE_PID:-$PPID}")
session=$(curl -s -m 70 -H 'content-type: application/json' -H "x-t3-thread: ${T3CODE_THREAD_ID:-none}" -H "x-t3-by: ${by:-none}" --data-binary @- "$at/hook/claude") || exit 0
[ -n "$session" ] || exit 0
while :; do
  comment=$(curl -sf "$at/hook/wait?session=$session")
  case $? in
    0) [ -n "$comment" ] || exit 0; printf '%s\n' "$comment" >&2; exit 2 ;;
    *) tries=$((${tries:-0} + 1)); [ "$tries" -lt 300 ] || exit 0; sleep 2 ;; # Tackboard is restarting.
  esac
done
