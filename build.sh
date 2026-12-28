#!/bin/bash
# Builds and signs out/my-expenses.apk without Gradle. Needs aapt2, zipalign and apksigner (Android build-tools) on PATH, a JDK,
# D8 = r8 jar (storage.googleapis.com/r8-releases), SDK = android.jar (platform 34), KEYS = folder with the signing key,
# LIBS = folder for Google's sign-in library (libs.sh downloads it). R8 drops every part of the library that the app does not use.
# Raise the number in VERSION for every release. TEST=1 builds out/test.apk, which talks to test/server.js on this computer instead.
set -euo pipefail
cd "$(dirname "$0")"
: "${D8:?}" "${SDK:?}" "${KEYS:?}" "${LIBS:?}"
./libs.sh
rm -rf build && mkdir -p build/classes build/dex build/lib build/gen out
cp -r app build/app; NAME=my-expenses
if [ -n "${TEST:-}" ]; then
  NAME=test
  sed -i -e 's#https://script\\\\.google\\\\.com/#http://10\\\\.0\\\\.2\\\\.2:8099/#; s#https://script.google.com/#http://10.0.2.2:8099/#; s#equals("script.google.com")#equals("10.0.2.2")#; s#equals("https")#equals("http")#' build/app/src/app/myexpenses/Sync.java
  sed -i 's#https://www.googleapis.com/#http://10.0.2.2:8099/#; s#https://sheets.googleapis.com/#http://10.0.2.2:8099/#' build/app/src/app/myexpenses/Google.java
  [ -n "${REAL_SIGNIN:-}" ] || cp test/SignIn.java build/app/src/app/myexpenses/SignIn.java # no Google account on the practice phone
  sed -i 's/usesCleartextTraffic="false"/usesCleartextTraffic="true" android:debuggable="true"/' build/app/AndroidManifest.xml
fi
for a in "$LIBS"/*.aar; do
  n=$(basename "$a" .aar); unzip -p "$a" classes.jar > "build/lib/$n.jar"
  unzip -p "$a" proguard.txt > "build/lib/$n.txt" 2>/dev/null || rm "build/lib/$n.txt"
done
cp "$LIBS"/*.jar build/lib/
for n in base basement; do mkdir -p "build/res-$n"; unzip -qo "$LIBS"/play-services-$n-[0-9]*.aar 'res/values/*' 'res/drawable/*' 'res/drawable-xhdpi*/*' 'res/color/*' -d "build/res-$n" 2>/dev/null || [ -d "build/res-$n/res" ]; done
aapt2 compile --dir build/app/res -o build/res.zip
aapt2 compile --dir build/res-base/res -o build/res1.zip; aapt2 compile --dir build/res-basement/res -o build/res2.zip
aapt2 link -I "$SDK" --manifest build/app/AndroidManifest.xml -A build/app/assets --min-sdk-version 26 --target-sdk-version 34 --auto-add-overlay \
  --java build/gen --extra-packages com.google.android.gms.base:com.google.android.gms.common --proguard build/keep.txt \
  --version-code "$(cat VERSION)" --version-name "1.$(cat VERSION)" -o build/a.apk build/res1.zip build/res2.zip build/res.zip
CP=$(echo build/lib/*.jar | tr ' ' ':')
javac -Xlint:-options --release 11 -classpath "$SDK:$CP" -d build/classes $(find build/app/src build/gen -name '*.java')
(cd build/classes && zip -qr ../app.jar .)
CONF=(); for f in rules.txt build/keep.txt build/lib/*.txt; do CONF+=(--pg-conf "$f"); done
java -cp "$D8" com.android.tools.r8.R8 --release --min-api 26 --lib "$SDK" "${CONF[@]}" --output build/dex build/app.jar build/lib/*.jar
(cd build/dex && zip -qj ../a.apk classes*.dex)
zipalign -f 4 build/a.apk build/b.apk
apksigner sign --ks "$KEYS/release.p12" --ks-type PKCS12 --ks-pass "file:$KEYS/password.txt" --out out/$NAME.apk build/b.apk
apksigner verify --min-sdk-version 26 --verbose out/$NAME.apk | head -4
