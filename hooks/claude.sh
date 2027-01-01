#!/bin/sh
# Claude Code runs this after each Tackboard call, in the background. It waits for the person's next
# comment and wakes the session with it (exit code 2). It is only sh and curl, so waiting costs almost nothing.
at="${TACKBOARD_URL:-http://127.0.0.1:${TACKBOARD_PORT:-4519}}"
claude="${CLAUDE_PID:-$PPID}"
# T3 Code stops Claude Code between two turns. It says which thread this is, so that a comment can go there then. Who started it
# tells T3 Code's own from one that was started in its terminal.
[ -z "$T3CODE_THREAD_ID" ] || by=$(ps -o ppid= -p "$claude" | tr -d ' ')
session=$(curl -s -m 10 -H 'content-type: application/json' ${by:+-H "x-t3-thread: $T3CODE_THREAD_ID" -H "x-t3-by: $by"} --data-binary @- "$at/hook/claude") || exit 0
[ -n "$session" ] || exit 0
while :; do
  comment=$(curl -sf "$at/hook/wait?session=$session&claude=$claude")
  case $? in
    0) [ -n "$comment" ] || exit 0; printf '%s\n' "$comment" >&2; exit 2 ;;
    *) tries=$((${tries:-0} + 1)); [ "$tries" -lt 300 ] || exit 0; sleep 2 ;; # Tackboard is restarting.
  esac
done
