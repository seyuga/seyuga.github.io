#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
stage=$(mktemp -d)
install -d -m 700 "$stage/runtime"
mkdir "$stage/config" "$stage/cache" "$stage/state" "$stage/data"
export XDG_RUNTIME_DIR="$stage/runtime" XDG_CONFIG_HOME="$stage/config"
export XDG_STATE_HOME="$stage/state" XDG_CACHE_HOME="$stage/cache" XDG_DATA_HOME="$stage/data"
export XDG_CURRENT_DESKTOP=OPENBOX GDK_BACKEND=x11 GDK_DEBUG=no-portals GTK_A11Y=none
export EDITOR_TEST_STAGE="$stage"
Xvfb -displayfd 3 -screen 0 1280x800x24 -nolisten tcp 3>"$stage/display" >"$stage/xvfb.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
for attempt in {1..100}; do
    [[ -s "$stage/display" ]] && break
    sleep .05
done
if [[ ! -s "$stage/display" ]]; then cat "$stage/xvfb.log"; exit 1; fi
export DISPLAY=":$(cat "$stage/display")"
dbus-run-session -- bash -c '
options=(--sm-disable)
if [[ -n "${EDITOR_TEST_OPENBOX_CONFIG:-}" ]]; then options+=(--config-file "$EDITOR_TEST_OPENBOX_CONFIG"); fi
openbox "${options[@]}" >"$EDITOR_TEST_STAGE/openbox.log" 2>&1 &
manager=$!
trap '\''kill "$manager" 2>/dev/null || true'\'' EXIT
for attempt in {1..100}; do
    if xprop -root _NET_SUPPORTING_WM_CHECK | rg -q "window id # 0x[1-9a-f]"; then break; fi
    sleep .05
done
if ! xprop -root _NET_SUPPORTING_WM_CHECK | rg -q "window id # 0x[1-9a-f]"; then
    cat "$EDITOR_TEST_STAGE/openbox.log"
    exit 1
fi
python3 scripts/test-ui.py "$@"
' qa "$@"
