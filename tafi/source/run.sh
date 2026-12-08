#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
binary="$root/target/release/tafi"
if [[ ! -x "$binary" ]]; then
    language="${LC_ALL:-${LC_MESSAGES:-${LANG:-C}}}"
    language="${language,,}"
    if [[ "$language" == ru || "$language" == ru_* || "$language" == ru-* ]]; then
        printf '%s\n' 'Сначала собери редактор командой cargo build --release --locked.' >&2
    else
        printf '%s\n' 'Build the editor first with cargo build --release --locked.' >&2
    fi
    exit 1
fi
export XDG_DATA_DIRS="$root/packaging${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}:/usr/local/share:/usr/share"
exec "$binary" "$@"
