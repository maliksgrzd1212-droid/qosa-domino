#!/bin/sh
# Demo APK: ./scripts/apk.sh  (Node 24, JDK 21, Android SDK 37)
set -e
cd "$(dirname "$0")/.."
npm run build
DEMO=1 "${NODE24:-node}" node_modules/@capacitor/cli/bin/capacitor sync android
cd android && "${GRADLE:-./gradlew}" assembleDebug
mkdir -p ../artifacts && cp app/build/outputs/apk/debug/app-debug.apk ../artifacts/qosa-domino-demo.apk
