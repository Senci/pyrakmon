#!/usr/bin/env bash
# Run native UI smoke tests without opening a window on the user's display.
set -euo pipefail
[[ $# -gt 0 ]] || { printf 'Usage: %s COMMAND [ARG…]\n' "$0" >&2; exit 2; }
xvfb=${XVFB:-Xvfb}
command -v "$xvfb" >/dev/null || { printf 'Xvfb required (or set XVFB to its absolute path).\n' >&2; exit 127; }
dir=$(mktemp -d "${TMPDIR:-/tmp}/pyrakmon-display.XXXXXX")
pid=
cleanup() {
  if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  rm -f -- "$dir/display" "$dir/log"; rmdir -- "$dir"
}
trap cleanup EXIT
"$xvfb" -displayfd 3 -screen 0 1280x800x24 -nolisten tcp 3>"$dir/display" >"$dir/log" 2>&1 &
pid=$!
for ((i=0; i<80; i++)); do
  [[ -s "$dir/display" ]] && break
  kill -0 "$pid" 2>/dev/null || break
  sleep .05
done
if ! read -r display <"$dir/display" || [[ ! "$display" =~ ^[0-9]+$ ]]; then
  printf 'Private display failed to start.\n' >&2; cat "$dir/log" >&2; exit 1
fi
env -u WAYLAND_DISPLAY -u WAYLAND_SOCKET -u XAUTHORITY DISPLAY=":$display" XDG_SESSION_TYPE=x11 PYRAKMON_PRIVATE_DISPLAY=1 "$@"