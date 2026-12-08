#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
stage=$(mktemp -d)
install -d -m 700 "$stage/runtime"
mkdir "$stage/config" "$stage/cache" "$stage/state"
cat > "$stage/report.js" <<'EOF'
workspace.windowAdded.connect(function (window) {
    function report() {
        console.log("EDITOR_QA|" + window.pid + "|" + Date.now() + "|" + window.caption);
    }
    report();
    window.captionChanged.connect(report);
});
console.log("EDITOR_QA_READY");
EOF

qa_env=(
    XDG_RUNTIME_DIR="$stage/runtime" XDG_CONFIG_HOME="$stage/config"
    XDG_STATE_HOME="$stage/state" XDG_CACHE_HOME="$stage/cache"
    XDG_CURRENT_DESKTOP=KDE GDK_BACKEND=wayland QT_QPA_PLATFORM=wayland GTK_A11Y=none
    EDITOR_QA_KWIN_LOG="$stage/kwin.log" EDITOR_QA_STAGE="$stage"
    QT_FORCE_STDERR_LOGGING=1 QT_LOGGING_RULES="kwin*.debug=true;js.debug=true"
)
env -u DISPLAY -u WAYLAND_DISPLAY "${qa_env[@]}" dbus-run-session -- bash -c '
kwin_wayland --virtual --width 1440 --height 900 --socket editor-qa --no-lockscreen --no-kactivities --no-global-shortcuts >"$EDITOR_QA_KWIN_LOG" 2>&1 &
server=$!
trap '\''kill "$server" 2>/dev/null || true'\'' EXIT
for attempt in {1..100}; do
  if [[ -S "$XDG_RUNTIME_DIR/editor-qa" ]] && gdbus introspect --session --dest org.kde.KWin --object-path /Scripting >/dev/null 2>&1; then
    break
  fi
  sleep .05
done
if [[ ! -S "$XDG_RUNTIME_DIR/editor-qa" ]]; then cat "$EDITOR_QA_KWIN_LOG"; exit 1; fi
export WAYLAND_DISPLAY=editor-qa
dbus-update-activation-environment WAYLAND_DISPLAY
gdbus call --session --timeout 5 --dest org.freedesktop.portal.Desktop --object-path /org/freedesktop/portal/desktop --method org.freedesktop.portal.Settings.Read org.freedesktop.appearance color-scheme >/dev/null 2>&1 || true
gdbus call --session --dest org.kde.KWin --object-path /Scripting --method org.kde.kwin.Scripting.loadScript "$EDITOR_QA_STAGE/report.js" editor-qa
gdbus call --session --dest org.kde.KWin --object-path /Scripting --method org.kde.kwin.Scripting.start
for attempt in {1..100}; do
  if rg -q "EDITOR_QA_READY" "$EDITOR_QA_KWIN_LOG"; then break; fi
  sleep .05
done
if ! rg -q "EDITOR_QA_READY" "$EDITOR_QA_KWIN_LOG"; then cat "$EDITOR_QA_KWIN_LOG"; exit 1; fi
if (($# > 0)); then "$@"; else python3 scripts/compare-kate.py; fi
' qa "$@"
