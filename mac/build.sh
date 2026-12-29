#!/bin/sh
# Makes Tackboard.app: sh mac/build.sh [folder]. It is signed for this Mac only, unless TACKBOARD_SIGN names a certificate.
# sh mac/build.sh --practice <folder> makes one to try things with. It has a name, designs, a port and agents' settings of its own, all in that folder.
set -eu
here=$(cd "$(dirname "$0")" && pwd); root=$(dirname "$here"); sign=${TACKBOARD_SIGN:--}
name=Tackboard id=dev.abyssinia.Tackboard.mac agent=dev.abyssinia.tackboard scheme=tackboard out="$root/out" env=""
if [ "${1:-}" = --practice ]; then
  mkdir -p "$2"; out=$(cd "$2" && pwd); name="Tackboard Practice" id=dev.abyssinia.Tackboard.practice agent=dev.abyssinia.tackboard.practice scheme=tackboard-practice
  port=${TACKBOARD_PORT:?"Set TACKBOARD_PORT to a free port for the practice copy."}; mkdir -p "$out/designs" "$out/claude" "$out/codex"
  env="<key>TACKBOARD_HOME</key><string>$out/designs</string><key>TACKBOARD_PORT</key><string>$port</string><key>CLAUDE_CONFIG_DIR</key><string>$out/claude</string><key>CODEX_HOME</key><string>$out/codex</string>"
elif [ -n "${1:-}" ]; then mkdir -p "$1"; out=$(cd "$1" && pwd); fi
app="$out/$name.app"; work=$(mktemp -d); trap 'wait; rm -rf "$work"' EXIT
[ ! -e "$app" ] || [ -x "$app/Contents/Helpers/tackboard" ] || { echo "$app isn't one of these. Move it first." >&2; exit 1; }
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$app/Contents/Resources"

# The build number only ever goes up. It counts the commits, from 100, because builds before the first public one had up to 17.
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$root/package.json" | head -1)
(cd "$root" && bun scripts/program.ts "$app/Contents/Helpers/tackboard" > "$work/build") & program=$!
swift "$here/icon.swift" "$work/AppIcon.iconset" && iconutil -c icns "$work/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns" & icon=$!
xcrun swiftc -O -swift-version 6 -target "$(uname -m)-apple-macosx15.0" -o "$app/Contents/MacOS/Tackboard" "$here"/Sources/*.swift
wait $program; wait $icon

cp "$root/LICENSE" "$root/THIRD-PARTY.md" "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>$id</string><key>CFBundleName</key><string>$name</string><key>CFBundleDisplayName</key><string>$name</string>
  <key>CFBundleExecutable</key><string>Tackboard</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundleShortVersionString</key><string>$version</string><key>CFBundleVersion</key><string>$((100 + $(git -C "$root" rev-list --count HEAD 2>/dev/null || echo 0)))</string>
  <key>NSHumanReadableCopyright</key><string>© 2026 Abyssinia Labs LLC. MIT licence.</string><key>LSMinimumSystemVersion</key><string>15.0</string><key>LSApplicationCategoryType</key><string>public.app-category.developer-tools</string><key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>CFBundleURLTypes</key><array><dict><key>CFBundleURLName</key><string>$id</string><key>CFBundleURLSchemes</key><array><string>$scheme</string></array></dict></array><key>TackboardScheme</key><string>$scheme</string>
  <key>TackboardBuild</key><string>$(cat "$work/build")</string><key>TackboardAgent</key><string>$agent</string><key>TackboardEnvironment</key><dict>$env</dict>
</dict></plist>
P
plutil -lint -s "$app/Contents/Info.plist"
stamp=$([ "$sign" = - ] && echo --timestamp=none || echo --timestamp)
codesign --force --sign "$sign" $stamp --options runtime --entitlements "$here/program.entitlements" --identifier "$agent" "$app/Contents/Helpers/tackboard"
codesign --force --sign "$sign" $stamp --options runtime "$app"
codesign --verify --deep --strict "$app"; echo "$app"
