#!/bin/bash
# Downloads Google's sign-in library and what it needs (libs.txt: checksum and address) into $LIBS, and checks every file.
set -euo pipefail
: "${LIBS:?}"; mkdir -p "$LIBS"
while read -r sum url; do
  f="$LIBS/$(basename "$url")"
  [ -f "$f" ] || curl -sfL --retry 5 --retry-all-errors -o "$f" "$url"
  echo "$sum  $f" | sha256sum -c --quiet
done < "$(dirname "$0")/libs.txt"
