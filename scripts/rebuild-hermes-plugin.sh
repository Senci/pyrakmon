#!/usr/bin/env bash
# Write the committed Hermes bundle from source. --check fails when it is stale.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
fresh=build/pyrakmon/hermes/plugin.js
committed=hermes-plugin/desktop/plugin.js
bun run build
if [[ "${1:-}" == --check ]]; then
  cmp "$fresh" "$committed" || { printf 'Stale bundle: run scripts/rebuild-hermes-plugin.sh and commit it.\n' >&2; exit 1; }
  version=$(node -p 'require("./package.json").version')
  grep -qxF "version: \"$version\"" hermes-plugin/plugin.yaml || { printf 'plugin.yaml and package.json versions differ.\n' >&2; exit 1; }
else
  cp "$fresh" "$committed"
fi
