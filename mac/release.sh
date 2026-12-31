#!/bin/sh
# Makes the files of a release, and publishes nothing: sh mac/release.sh <notes.md>
#
# It signs the app, has Apple check it, and leaves three files in out/release. People download Tackboard.dmg. Installed copies read appcast.xml from the newest release and update from Tackboard.zip, and so does Homebrew. All three belong in every release.
# The secrets come from Kist, from the collections that TACKBOARD_VAULT names, by these names: MAC_DEVELOPER_ID_P12 (base64), MAC_DEVELOPER_ID_PASSWORD, ASC_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID and MAC_SPARKLE_PRIVATE_KEY.
set -eu
here=$(cd "$(dirname "$0")" && pwd); root=$(dirname "$here"); repo=https://github.com/Abyssinia-Labs/tackboard out="$root/out/release"
notes=$(cd "$(dirname "${1:?Name the file with the release notes.}")" && pwd)/$(basename "$1"); [ -s "$notes" ] || { echo "$notes is empty." >&2; exit 1; }
[ -z "$(git -C "$root" status --porcelain)" ] || { echo "Commit first: a release is made from what is committed." >&2; exit 1; }
[ "$(git -C "$root" rev-parse --is-shallow-repository)" = false ] || { echo "The build number counts the commits, so this needs all of them: git fetch --unshallow" >&2; exit 1; }
secret() { for c in ${TACKBOARD_VAULT:-tackboard}; do kist get "$c/$1" 2>/dev/null && return 0; done; echo "Kist has no $1 in: ${TACKBOARD_VAULT:-tackboard}" >&2; return 1; }

# The keychain and the key files are there only while this runs.
work=$(mktemp -d); chain="$work/release.keychain-db"
trap 'security delete-keychain "$chain" 2>/dev/null || true; rm -rf "$work"' EXIT; trap 'exit 1' INT TERM
for n in MAC_DEVELOPER_ID_P12 MAC_DEVELOPER_ID_PASSWORD ASC_KEY_P8 ASC_KEY_ID ASC_ISSUER_ID MAC_SPARKLE_PRIVATE_KEY; do secret $n > "$work/$n"; done
pass=$(openssl rand -hex 24); security create-keychain -p "$pass" "$chain"; security set-keychain-settings -lut 1800 "$chain"; security unlock-keychain -p "$pass" "$chain"
base64 --decode < "$work/MAC_DEVELOPER_ID_P12" > "$work/id.p12"
security import "$work/id.p12" -k "$chain" -P "$(cat "$work/MAC_DEVELOPER_ID_PASSWORD")" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$pass" "$chain" >/dev/null
sign=$(security find-identity -v -p codesigning "$chain" | sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -1); [ -n "$sign" ] || { echo "There is no valid Developer ID Application certificate in it." >&2; exit 1; }

mkdir -p "$out"; app="$out/Tackboard.app" dmg="$out/Tackboard.dmg" zip="$out/Tackboard.zip" list="$out/appcast.xml"; rm -rf "$dmg" "$zip" "$list"
TACKBOARD_SIGN=$sign TACKBOARD_KEYCHAIN=$chain TACKBOARD_FEED="$repo/releases/latest/download/appcast.xml" sh "$here/build.sh" "$out"
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")

grep -q 'BEGIN PRIVATE KEY' "$work/ASC_KEY_P8" || { base64 --decode < "$work/ASC_KEY_P8" > "$work/p8"; mv "$work/p8" "$work/ASC_KEY_P8"; }
apple() { what=$1; shift; xcrun notarytool "$what" "$@" --key "$work/ASC_KEY_P8" --key-id "$(cat "$work/ASC_KEY_ID")" --issuer "$(cat "$work/ASC_ISSUER_ID")"; }
check() {
  apple submit "$1" --wait --timeout 60m --output-format json > "$work/answer" || true
  id=$(plutil -extract id raw "$work/answer" 2>/dev/null || true) said=$(plutil -extract status raw "$work/answer" 2>/dev/null || true)
  [ "$said" = Accepted ] || { echo "Apple answered about $(basename "$1"): ${said:-nothing}" >&2; [ -z "$id" ] || apple log "$id" >&2 || true; exit 1; }
}
ditto -c -k --keepParent "$app" "$work/Tackboard.zip"; echo "Apple checks the app now, and then the disk image. That usually takes a few minutes."
check "$work/Tackboard.zip"
xcrun stapler staple -q "$app"; spctl --assess --type execute "$app"

# The app in it has Apple's answer with it already, so it opens without a connection. The image gets its own, or macOS would warn about the download.
TACKBOARD_SIGN=$sign TACKBOARD_KEYCHAIN=$chain sh "$here/dmg.sh" "$app" "$dmg"
check "$dmg"; xcrun stapler staple -q "$dmg"; spctl --assess --type open --context context:primary-signature "$dmg"

ditto -c -k --keepParent "$app" "$zip"; chmod 644 "$zip"
sh "$here/feed.sh" "$app" "$zip" "$repo/releases/download/v$version/Tackboard.zip" "$notes" "$list" < "$work/MAC_SPARKLE_PRIVATE_KEY"; chmod 644 "$list"
cat <<X
Tackboard $version is ready in $out. To publish it:
  gh release create v$version "$dmg" "$zip" "$list" --repo Abyssinia-Labs/tackboard --title "Tackboard $version" --notes-file "$notes"
Then the Homebrew entry, Casks/tackboard.rb in Abyssinia-Labs/homebrew-tap:
  version "$version"
  sha256 "$(shasum -a 256 "$zip" | cut -d' ' -f1)"
X
