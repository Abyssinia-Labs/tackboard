#!/bin/sh
# Stands in for T3 Code's command: `show` says what the test wrote down for that thread, `send` keeps what it was given.
at="$(dirname "$T3CODE_HOME/x")"
case "$1 $2" in
  "thread show") echo "$3" >> "$at/looks"; [ -f "$at/$3.json" ] || { echo "Thread $3 is no longer available." >&2; exit 1; }; cat "$at/$3.json" ;;
  "thread send") [ "$4" = - ] && [ -f "$at/$3.json" ] && [ ! -f "$at/refuse" ] || { echo "No." >&2; exit 1; }; { echo "== $3"; cat; echo; } >> "$at/sent"; [ ! -f "$at/slow" ] || sleep 1; [ ! -f "$at/after" ] || exit 1 ;;
  *) exit 2 ;;
esac
