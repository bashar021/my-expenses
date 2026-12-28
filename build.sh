#!/bin/bash
# Builds and signs out/my-expenses.apk without Gradle. Needs aapt2, zipalign and apksigner (Android build-tools) on PATH, a JDK,
# D8 = r8 jar (storage.googleapis.com/r8-releases), SDK = android.jar (platform 34), KEYS = folder with the signing key.
# Raise the number in VERSION for every release. TEST=1 builds out/test.apk, which talks to test/server.js on this computer instead.
set -euo pipefail
cd "$(dirname "$0")"
: "${D8:?}" "${SDK:?}" "${KEYS:?}"
rm -rf build && mkdir -p build/classes build/dex out
cp -r app build/app; NAME=my-expenses
if [ -n "${TEST:-}" ]; then
  NAME=test
  sed -i -e 's#https://script\\\\.google\\\\.com/#http://10\\\\.0\\\\.2\\\\.2:8099/#; s#https://script.google.com/#http://10.0.2.2:8099/#; s#equals("script.google.com")#equals("10.0.2.2")#; s#equals("https")#equals("http")#' build/app/src/app/myexpenses/Sync.java
  sed -i 's/usesCleartextTraffic="false"/usesCleartextTraffic="true" android:debuggable="true"/' build/app/AndroidManifest.xml
fi
aapt2 compile --dir build/app/res -o build/res.zip
aapt2 link -I "$SDK" --manifest build/app/AndroidManifest.xml -A build/app/assets --min-sdk-version 26 --target-sdk-version 34 \
  --version-code "$(cat VERSION)" --version-name "1.$(cat VERSION)" -o build/a.apk build/res.zip
javac -Xlint:-options --release 11 -classpath "$SDK" -d build/classes $(find build/app/src -name '*.java')
java -cp "$D8" com.android.tools.r8.D8 --release --min-api 26 --lib "$SDK" --lib "${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64}" --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -qj ../a.apk classes.dex)
zipalign -f 4 build/a.apk build/b.apk
apksigner sign --ks "$KEYS/release.p12" --ks-type PKCS12 --ks-pass "file:$KEYS/password.txt" --out out/$NAME.apk build/b.apk
apksigner verify --min-sdk-version 26 --verbose out/$NAME.apk | head -4
