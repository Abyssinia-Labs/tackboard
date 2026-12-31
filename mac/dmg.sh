#!/bin/sh
# Packs an app as the download people open, a window with the app beside the Applications folder: sh mac/dmg.sh <Tackboard.app> <Tackboard.dmg>
# It is signed when TACKBOARD_SIGN names a certificate, in the keychain TACKBOARD_KEYCHAIN if that is set.
set -eu
here=$(cd "$(dirname "$0")" && pwd); app=$(cd "${1:?Name the app.}" && pwd) dmg=${2:?Name the disk image to make.}
tools="$here/../out/dmgbuild-1.6.7" work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

# dmgbuild writes down how the window looks without opening it in Finder, which would ask for permission. It is fetched once, and has to be exactly these files.
if [ ! -x "$tools/bin/dmgbuild" ]; then
  for p in python3 python3.14 python3.13 python3.12 python3.11 python3.10; do "$p" -c 'import sys; sys.exit(sys.version_info < (3, 10))' 2>/dev/null && { python=$p; break; }; done
  [ -n "${python:-}" ] || { echo "This needs Python 3.10 or later, and macOS has an older one: brew install python@3.13" >&2; exit 1; }
  cat > "$work/need.txt" <<N
dmgbuild==1.6.7 --hash=sha256:37ee5771c377beb3203d9164aae8046ffed8531c06edf9227f5788b3c599b1bf
ds-store==1.3.4 --hash=sha256:6d8ae662921846c96b03c244a92aab19a5b4fb3d9cada118fc83cace9250f049
mac-alias==2.2.4 --hash=sha256:c20f95f75d7f966dd8ea2f84c317d4ff4abee0db9cc8a13b454891c15aa04226
N
  rm -rf "$tools"; mkdir -p "$(dirname "$tools")"; "$python" -m venv "$tools"
  "$tools/bin/pip" install -q --disable-pip-version-check --only-binary :all: --require-hashes -r "$work/need.txt" || { rm -rf "$tools"; exit 1; }
fi

swift "$here/window.swift" "$work/window.tiff"
"$tools/bin/dmgbuild" -s "$here/window.py" -D app="$app" -D background="$work/window.tiff" Tackboard "$work/Tackboard.dmg" >/dev/null
[ -z "${TACKBOARD_SIGN:-}" ] || codesign --sign "$TACKBOARD_SIGN" ${TACKBOARD_KEYCHAIN:+--keychain "$TACKBOARD_KEYCHAIN"} --timestamp "$work/Tackboard.dmg"

# The app people drag out has to be the one that went in, with its signature whole.
hdiutil attach -quiet -readonly -nobrowse -mountpoint "$work/in" "$work/Tackboard.dmg"; ok=0
codesign --verify --deep --strict "$work/in/$(basename "$app")" || ok=1
hdiutil detach -quiet "$work/in" || { sleep 2; hdiutil detach -quiet -force "$work/in"; }
[ $ok = 0 ] || { echo "The app in the disk image isn't whole." >&2; exit 1; }
mv -f "$work/Tackboard.dmg" "$dmg"; chmod 644 "$dmg"; echo "$dmg"
