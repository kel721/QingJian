#!/bin/bash
set -euo pipefail

dir=src-tauri/target/universal-apple-darwin/release/bundle/dmg
images=("$dir"/*.dmg)
[[ ${#images[@]} == 1 && -f "${images[0]}" ]]
version=$(node -p "require('./package.json').version")
image="$dir/QingJian_${version}_macOS_universal.dmg"
if [[ "${images[0]}" != "$image" ]]; then
  mv "${images[0]}" "$image"
fi
hdiutil verify "$image"
shasum -a 256 "$image"

# Exercise an installation copied from the read-only image on the CI runner.
work=$(mktemp -d)
mount="$work/disk"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$image"
trap 'hdiutil detach "$mount"' EXIT
[[ "$mount/Applications" -ef /Applications ]]
app="$work/轻笺.app"
ditto "$mount/轻笺.app" "$app"
hdiutil detach "$mount"
trap - EXIT

plist="$app/Contents/Info.plist"
[[ "$(plutil -extract CFBundleShortVersionString raw "$plist")" == "$version" ]]
[[ "$(plutil -extract CFBundleIdentifier raw "$plist")" == com.qingjian.note ]]
exe="$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw "$plist")"
lipo -archs "$exe"
lipo "$exe" -verify_arch arm64 x86_64
codesign --verify --deep --strict --all-architectures --verbose=2 "$app"

# The main window is shown only after the webview sends main_view_ready.
# Inspect window geometry, without screen capture or Accessibility privileges.
"$exe" &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
swift - "$pid" <<'SWIFT'
import Foundation
import CoreGraphics

let pid = Int(CommandLine.arguments[1])!
for _ in 0..<60 {
    let windows = CGWindowListCopyWindowInfo(.optionOnScreenOnly, kCGNullWindowID)
        as? [[String: Any]] ?? []
    for window in windows where window[kCGWindowOwnerPID as String] as? Int == pid {
        guard let bounds = window[kCGWindowBounds as String] as? [String: NSNumber],
              let width = bounds["Width"], let height = bounds["Height"] else { continue }
        if width.intValue >= 324 && height.intValue >= 420 {
            print("Main window visible, \(width) x \(height) points")
            exit(0)
        }
    }
    Thread.sleep(forTimeInterval: 0.5)
}
fatalError("Main window did not appear")
SWIFT
kill -0 "$pid"
