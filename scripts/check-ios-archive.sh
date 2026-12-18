#!/bin/bash
# Validate a local Release archive before choosing Distribute App in Organizer.
set -euo pipefail
cd "$(dirname "$0")/.."
archive=${1:?Provide an absolute path to TieZ.xcarchive}
app="$archive/Products/Applications/TieZ.app"
keyboard="$app/PlugIns/TieZKeyboard.appex"
read_key() { /usr/libexec/PlistBuddy -c "Print :$2" "$1"; }
require_value() {
  local actual
  actual=$(read_key "$1" "$2")
  if [[ "$actual" != "$3" ]]; then
    printf 'Unexpected %s in %s (got %s, expected %s)\n' "$2" "$1" "$actual" "$3" >&2
    exit 1
  fi
}

version=$(node -p "require('./versions.json').stable.ios")
identifier=$(node -p "require('./app.json').expo.ios.bundleIdentifier")
group=$(node -p "require('./app.json').expo.ios.entitlements['com.apple.security.application-groups'][0]")
build=$(read_key "$app/Info.plist" CFBundleVersion)
[[ "$build" =~ ^[1-9][0-9]*$ ]]
require_value "$app/Info.plist" CFBundleIdentifier "$identifier"
require_value "$keyboard/Info.plist" CFBundleIdentifier "$identifier.keyboard"
require_value "$keyboard/Info.plist" NSExtension:NSExtensionPointIdentifier com.apple.keyboard-service
for bundle in "$app" "$keyboard"; do
  codesign --verify --strict "$bundle"
  # Current Xcode signs iOS entitlements in DER, without a legacy XML blob.
  codesign -d --entitlements - "$bundle" | awk -v group="$group" '
    $1 == "[Key]" { in_groups = ($2 == "com.apple.security.application-groups") }
    in_groups && $1 == "[String]" && $2 == group { found = 1 }
    END { exit !found }
  ' || { echo "Missing signed App Group $group in $bundle" >&2; exit 1; }
  require_value "$bundle/Info.plist" TieZKeyboardAppGroup "$group"
  require_value "$bundle/Info.plist" CFBundleShortVersionString "$version"
  require_value "$bundle/Info.plist" CFBundleVersion "$build"
  require_value "$bundle/Info.plist" DTPlatformName iphoneos
done
for permission in Camera Microphone PhotoLibrary PhotoLibraryAdd LocalNetwork; do
  [[ -n "$(read_key "$app/Info.plist" "NS${permission}UsageDescription")" ]]
done
[[ -s "$app/main.jsbundle" ]]
plutil -lint "$app/PrivacyInfo.xcprivacy"
printf 'TieZ %s (%s) · %s · %s\n' "$version" "$build" "$(read_key "$app/Info.plist" DTSDKName)" "$(read_key "$archive/Info.plist" ApplicationProperties:SigningIdentity)"
echo 'Local checks passed. App Store distribution signing and Apple validation are separate steps.'
