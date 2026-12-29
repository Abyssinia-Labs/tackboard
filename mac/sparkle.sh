#!/bin/sh
# Prints the folder with Sparkle, which finds and installs new versions of the app. It is fetched once, from its own release, and has to be exactly this file.
set -eu
version=2.11.1 sum=d1ab0b72bb04127d1bc3c530a65521a69399149c772d18937e4b5a18a73ade98
to="$(cd "$(dirname "$0")/.." && pwd)/out/sparkle-$version"
if [ ! -e "$to/Sparkle.framework" ]; then
  work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
  curl -fsSL --retry 3 -o "$work/sparkle.tar.xz" "https://github.com/sparkle-project/Sparkle/releases/download/$version/Sparkle-$version.tar.xz"
  echo "$sum  $work/sparkle.tar.xz" | shasum -a 256 -c - >/dev/null || { echo "Sparkle $version isn't the file it should be." >&2; exit 1; }
  mkdir -p "$work/all" "$(dirname "$to")"; tar -xJf "$work/sparkle.tar.xz" -C "$work/all"; rm -rf "$to"; mv "$work/all" "$to"
fi
echo "$to"
