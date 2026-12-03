#!/bin/bash
# Builds "Progress Float.app" next to this script (no download, Apple's swiftc only).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
APP="$DIR/Progress Float.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O -o "$APP/Contents/MacOS/ProgressFloat" "$DIR/ProgressFloat.swift" -framework Cocoa -framework WebKit
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Progress Float</string>
  <key>CFBundleIdentifier</key><string>local.progresstracker.float</string>
  <key>CFBundleExecutable</key><string>ProgressFloat</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.9.0</string>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
# A stable signing identity keeps the Accessibility permission across rebuilds (an ad-hoc
# signature changes every build, so macOS would ask again). Falls back to ad-hoc.
ID="${PROGRESS_FLOAT_SIGN:-Progress Float Local Signing}"
codesign --force --sign "$ID" "$APP" >/dev/null 2>&1 || codesign --force --sign - "$APP" >/dev/null 2>&1 || true
echo "built: $APP"
