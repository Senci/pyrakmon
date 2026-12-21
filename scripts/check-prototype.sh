#!/usr/bin/env bash
# Reproduce the legacy editor's acceptance baseline without touching user files.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
python3 scripts/bundle_prototype.py
node --check prototype/plugin.mjs
node tests/pointer.mjs "$PWD/build/preview.html"
node tests/guide-drag.mjs "$PWD/build/preview.html"

profiles=$(mktemp -d "${TMPDIR:-/tmp}/pyrakmon-prototype.XXXXXX")
trap 'rm -rf -- "$profiles"' EXIT
for name in controls curve-tools laser-prep; do
  chromium --headless --disable-gpu --user-data-dir="$profiles/$name" \
    --allow-file-access-from-files --virtual-time-budget=1200 --dump-dom \
    "file://$PWD/build/test-$name.html" 2>"$profiles/$name.log" >"$profiles/$name.html"
  if ! awk '/<pre id="result">PASS:/{sub(/^.*<pre id="result">/, ""); sub(/<\/pre>.*$/, ""); print; found=1} END{exit !found}' "$profiles/$name.html"; then
    printf 'Missing PASS for legacy %s fixture\n' "$name" >&2
    exit 1
  fi
done
