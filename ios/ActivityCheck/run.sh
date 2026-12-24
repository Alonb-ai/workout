#!/bin/bash
# Live Activity check, in an iPhone simulator (needs a Mac with Xcode):
#   1. rules behind the buttons, 2. pictures of every state,
#   3. the real app's Dynamic Island, when given a simulator build of it.
# Usage: ios/ActivityCheck/run.sh <output dir> [path to App.app]
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=$1; APP=${2:-}
mkdir -p "$OUT"
BUNDLE="$OUT/ActivityCheck.app"; ID=com.alonb.irontrack.activitycheck
rm -rf "$BUNDLE"; mkdir -p "$BUNDLE"

xcrun -sdk iphonesimulator swiftc -swift-version 5 -target "$(uname -m)-apple-ios17.0-simulator" \
  -module-name ActivityCheck -o "$BUNDLE/ActivityCheck" \
  App/Shared/WorkoutActivityModel.swift App/Shared/WorkoutActivityIntents.swift \
  App/RestTimerWidget/WorkoutActivityViews.swift ActivityCheck/main.swift
cat > "$BUNDLE/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>ActivityCheck</string>
<key>CFBundleIdentifier</key><string>$ID</string>
<key>CFBundleName</key><string>ActivityCheck</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>UILaunchScreen</key><dict/>
</dict></plist>
EOF
codesign --force --sign - "$BUNDLE"

UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
phones = [(rt, d["name"], d["udid"]) for rt, ds in json.load(sys.stdin)["devices"].items() if "iOS" in rt for d in ds
          if d["name"].startswith("iPhone") and "Pro" in d["name"] and "Max" not in d["name"]]
print(sorted(phones)[-1][2])')
xcrun simctl list devices | grep "$UDID"
xcrun simctl boot "$UDID" 2>/dev/null || true
xcrun simctl bootstatus "$UDID" -b >/dev/null
xcrun simctl install "$UDID" "$BUNDLE"

for page in banner island music late both; do
  xcrun simctl launch --terminate-running-process --stdout="$OUT/$page.log" "$UDID" "$ID" "$page"
  for _ in $(seq 30); do grep -q ACTIVITY-CHECK "$OUT/$page.log" 2>/dev/null && break; sleep 1; done
  sleep 1; [ "$page" != late ] || sleep 3
  xcrun simctl io "$UDID" screenshot "$OUT/activity-$page.png"
done
cat "$OUT/banner.log"; grep -h "fits 160" "$OUT/island.log" "$OUT/music.log" "$OUT/late.log" "$OUT/both.log" || true

if [ -n "$APP" ]; then
  xcrun simctl install "$UDID" "$APP"
  MARK="$(xcrun simctl get_app_container "$UDID" com.alonb.irontrack data)/tmp/activity-demo-end"
  rm -f "$MARK"
  xcrun simctl launch "$UDID" com.alonb.irontrack -activityDemo
  # The demo starts a 75 s rest and writes down when it ends.
  for _ in $(seq 90); do [ -s "$MARK" ] && break; sleep 1; done
  END=$(cat "$MARK")
  # Another app in front moves the activity into the island.
  xcrun simctl launch "$UDID" com.apple.Preferences
  # shot <name> <seconds relative to the end of the rest>
  shot() {
    while [ "$(date +%s)" -lt $((END + $2)) ]; do sleep 0.3; done
    echo "$1 at $(($(date +%s) - END))s"
    xcrun simctl io "$UDID" screenshot "$OUT/activity-real-$1.png"
  }
  shot rest -35
  shot last1 -8
  shot last2 -5
  shot last3 -3
  # iOS redraws a stale activity 40-75 s late. Until then `RestSwitch` has to
  # show the next set by itself; at 90 s it is iOS's own redraw.
  shot go 4
  shot go2 20
  shot go3 90
fi

grep -q 'ACTIVITY-CHECK PASSED' "$OUT/banner.log"
grep -q 'ACTIVITY-CHECK PASSED' "$OUT/island.log"
grep -q 'ACTIVITY-CHECK PASSED' "$OUT/music.log"
grep -q 'ACTIVITY-CHECK PASSED' "$OUT/late.log"
grep -q 'ACTIVITY-CHECK PASSED' "$OUT/both.log"
