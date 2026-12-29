#!/bin/bash
# Builds out/cloud.apk, the practice Drive for test/file.js. Same tools as ../../build.sh.
set -euo pipefail
cd "$(dirname "$0")/../.."
W=$(mktemp -d); mkdir -p out "$W/c" "$W/d"
aapt2 link -I "$SDK" --manifest test/cloud/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 -o "$W/a.apk"
javac -Xlint:-options --release 11 -classpath "$SDK" -d "$W/c" test/cloud/src/Files.java
java -cp "$D8" com.android.tools.r8.D8 --min-api 26 --lib "$SDK" --output "$W/d" "$W"/c/app/practicedrive/*.class
(cd "$W/d" && zip -qj ../a.apk classes.dex)
zipalign -f 4 "$W/a.apk" "$W/b.apk"
apksigner sign --ks "$KEYS/release.p12" --ks-type PKCS12 --ks-pass "file:$KEYS/password.txt" --out out/cloud.apk "$W/b.apk"
