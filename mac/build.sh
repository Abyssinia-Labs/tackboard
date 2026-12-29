#!/bin/sh
# Makes Tackboard.app: sh mac/build.sh [folder]. It is signed for this Mac only, unless TACKBOARD_SIGN names a certificate, in the keychain TACKBOARD_KEYCHAIN if that is set.
# It looks for new versions only when TACKBOARD_FEED says where, which is for the copies that are released: see release.sh.
# sh mac/build.sh --practice <folder> makes one to try things with. It has a name, designs, a port and agents' settings of its own, all in that folder.
set -eu
here=$(cd "$(dirname "$0")" && pwd); root=$(dirname "$here"); sign=${TACKBOARD_SIGN:--}
name=Tackboard id=dev.abyssinia.Tackboard.mac agent=dev.abyssinia.tackboard scheme=tackboard near=_tackboard._tcp out="$root/out" env=""
if [ "${1:-}" = --practice ]; then
  mkdir -p "$2"; out=$(cd "$2" && pwd); name="Tackboard Practice" id=dev.abyssinia.Tackboard.practice agent=dev.abyssinia.tackboard.practice scheme=tackboard-practice near=_tackboard-try._tcp
  port=${TACKBOARD_PORT:?"Set TACKBOARD_PORT to a free port for the practice copy."}; mkdir -p "$out/designs" "$out/claude" "$out/codex"
  env="<key>TACKBOARD_HOME</key><string>$out/designs</string><key>TACKBOARD_PORT</key><string>$port</string><key>CLAUDE_CONFIG_DIR</key><string>$out/claude</string><key>CODEX_HOME</key><string>$out/codex</string>"
elif [ -n "${1:-}" ]; then mkdir -p "$1"; out=$(cd "$1" && pwd); fi
app="$out/$name.app"; work=$(mktemp -d); trap 'wait; rm -rf "$work"' EXIT
[ ! -e "$app" ] || [ -x "$app/Contents/Helpers/tackboard" ] || { echo "$app isn't one of these. Move it first." >&2; exit 1; }
rm -rf "$app"; mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$app/Contents/Resources" "$app/Contents/Frameworks"
sparkle=$(sh "$here/sparkle.sh") feed=""
if [ -n "${TACKBOARD_FEED:-}" ]; then
  key=${TACKBOARD_UPDATE_KEY:-$(cat "$here/update-key.pub")}
  # It always asks before it installs. The list of versions has to be signed as well, and a download is checked before it is opened.
  feed="<key>SUFeedURL</key><string>$TACKBOARD_FEED</string><key>SUPublicEDKey</key><string>$key</string><key>SUEnableAutomaticChecks</key><true/><key>SUAllowsAutomaticUpdates</key><false/><key>SUVerifyUpdateBeforeExtraction</key><true/><key>SURequireSignedFeed</key><true/>"
fi

# The build number only ever goes up. It counts the commits, from 100, because builds before the first public one had up to 17.
version=$(sed -n 's/.*"version": "\(.*\)".*/\1/p' "$root/package.json" | head -1)
(cd "$root" && bun scripts/program.ts "$app/Contents/Helpers/tackboard" > "$work/build") & program=$!
swift "$here/icon.swift" "$work/AppIcon.iconset" && iconutil -c icns "$work/AppIcon.iconset" -o "$app/Contents/Resources/AppIcon.icns" & icon=$!
xcrun swiftc -O -swift-version 6 -target "$(uname -m)-apple-macosx15.0" -F "$sparkle" -framework Sparkle -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$app/Contents/MacOS/Tackboard" "$here"/Sources/*.swift
wait $program; wait $icon

# Without what only builders and sandboxed apps need.
ditto "$sparkle/Sparkle.framework" "$app/Contents/Frameworks/Sparkle.framework"; fw="$app/Contents/Frameworks/Sparkle.framework"
for d in Headers PrivateHeaders Modules XPCServices; do rm -rf "$fw/$d" "$fw/Versions/B/$d"; done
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
  <key>NSLocalNetworkUsageDescription</key><string>So your Macs with Tackboard find each other. A code works without it.</string><key>NSBonjourServices</key><array><string>$near</string></array><key>TackboardNear</key><string>$near</string>
  <key>TackboardBuild</key><string>$(cat "$work/build")</string><key>TackboardAgent</key><string>$agent</string><key>TackboardEnvironment</key><dict>$env</dict>$feed
</dict></plist>
P
plutil -lint -s "$app/Contents/Info.plist"
# From the inside out. Signed for one Mac only, an app has no maker, and the stricter rules would then keep it from loading Sparkle.
seal() { codesign --force --sign "$sign" ${TACKBOARD_KEYCHAIN:+--keychain "$TACKBOARD_KEYCHAIN"} "$@"; }
if [ "$sign" = - ]; then stamp=--timestamp=none strict=""; else stamp=--timestamp strict="--options runtime"; fi
for part in "$fw/Versions/B/Autoupdate" "$fw/Versions/B/Updater.app" "$fw"; do seal $stamp $strict "$part"; done
seal $stamp --options runtime --entitlements "$here/program.entitlements" --identifier "$agent" "$app/Contents/Helpers/tackboard"
seal $stamp $strict "$app"
codesign --verify --deep --strict "$app"; echo "$app"
