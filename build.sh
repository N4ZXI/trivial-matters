#!/usr/bin/env bash
# Build the Trivial Matters APK without Gradle: aapt2 + javac + d8 + zipalign + apksigner.
#
#   ./build.sh            build dist/TrivialMatters.apk
#   ANDROID_SDK=/path ./build.sh
#
set -euo pipefail

SDK="${ANDROID_SDK:-/tmp/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/app"
OUT="$ROOT/build"
DIST="$ROOT/dist"
KS_DIR="$ROOT/keystore"
KS="$KS_DIR/trivialmatters.jks"
KS_PASS="trivialmatters"
# Version comes from env vars, else from version.json (the same file the app checks for self-updates).
if [ -f "$ROOT/version.json" ] && command -v node >/dev/null 2>&1; then
  VERSION_CODE="${VERSION_CODE:-$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).versionCode||1))' "$ROOT/version.json")}"
  VERSION_NAME="${VERSION_NAME:-$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).versionName||"1.0.0"))' "$ROOT/version.json")}"
fi
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0.0}"
echo "==> version $VERSION_NAME ($VERSION_CODE)"

if [ ! -x "$BT/aapt2" ]; then echo "aapt2 not found in $BT (set ANDROID_SDK)"; exit 1; fi
if [ ! -f "$PLATFORM" ]; then echo "android.jar not found at $PLATFORM (set ANDROID_SDK)"; exit 1; fi

rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$DIST" "$KS_DIR"

if [ -f "$ROOT/data/categories.json" ] && command -v node >/dev/null 2>&1; then
  echo "==> bundle data for offline fallback"
  node "$ROOT/scripts/bundle-data.mjs"
fi

echo "==> compile resources"
"$BT/aapt2" compile --dir "$APP/res" -o "$OUT/res.zip"

echo "==> link resources + assets"
"$BT/aapt2" link -o "$OUT/base.apk" \
  -I "$PLATFORM" \
  --manifest "$APP/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  -A "$APP/assets" \
  --java "$OUT/gen" \
  --min-sdk-version 21 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  --auto-add-overlay

echo "==> compile java"
find "$APP/java" "$OUT/gen" -name "*.java" > "$OUT/sources.txt"
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$PLATFORM" -encoding UTF-8 \
  -d "$OUT/classes" @"$OUT/sources.txt"

echo "==> dex"
find "$OUT/classes" -name "*.class" > "$OUT/classes.txt"
"$BT/d8" --release --lib "$PLATFORM" --min-api 21 --output "$OUT/dex" @"$OUT/classes.txt"

echo "==> package"
python3 - "$OUT/base.apk" "$OUT/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY

"$BT/zipalign" -f 4 "$OUT/base.apk" "$OUT/aligned.apk"

echo "==> sign"
if [ ! -f "$KS" ]; then
  echo "    creating signing key $KS (keep it: updates need the same key)"
  keytool -genkeypair -keystore "$KS" -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -alias trivialmatters -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Trivial Matters, O=Trivial Matters, C=US" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --out "$DIST/TrivialMatters.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$DIST/TrivialMatters.apk"
ls -l "$DIST/TrivialMatters.apk"
echo "==> done: $DIST/TrivialMatters.apk"
