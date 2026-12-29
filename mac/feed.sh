#!/bin/sh
# Writes the list that installed copies read to find a new version, and signs it and the download: sh mac/feed.sh <Tackboard.app> <zip> <address of the zip> <notes.md> <list.xml>
# The private key comes in on stdin, in one line. It has to belong to the public key inside the app, or nobody could install what this describes.
set -eu
app=$1 zip=$2 url=$3 notes=$4 list=$5; here=$(cd "$(dirname "$0")" && pwd); bin="$(sh "$here/sparkle.sh")/bin"
IFS= read -r private || [ -n "$private" ] || { echo "The private key is missing." >&2; exit 1; }
get() { /usr/libexec/PlistBuddy -c "Print :$1" "$app/Contents/Info.plist"; }
[ "$(printf '%s\n' "$private" | swift "$here/key.swift" public)" = "$(get SUPublicEDKey)" ] || { echo "This key isn't the one that $app trusts." >&2; exit 1; }
! grep -q ']]>' "$notes" || { echo "The notes can't contain ]]>." >&2; exit 1; }
seal=$(printf '%s' "$private" | "$bin/sign_update" --ed-key-file - -p "$zip")
cat > "$list" <<X
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Tackboard</title>
    <item>
      <title>Tackboard $(get CFBundleShortVersionString)</title>
      <pubDate>$(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
      <sparkle:version>$(get CFBundleVersion)</sparkle:version>
      <sparkle:shortVersionString>$(get CFBundleShortVersionString)</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>$(get LSMinimumSystemVersion)</sparkle:minimumSystemVersion>
      <sparkle:hardwareRequirements>arm64</sparkle:hardwareRequirements>
      <description sparkle:format="markdown"><![CDATA[$(cat "$notes")]]></description>
      <enclosure url="$url" length="$(stat -f %z "$zip")" type="application/octet-stream" sparkle:edSignature="$seal"/>
    </item>
  </channel>
</rss>
X
printf '%s' "$private" | "$bin/sign_update" --ed-key-file - "$list"
xmllint --noout "$list"; echo "$list"
