#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
binary="$root/target/release/rievy"
if [[ ! -x "$binary" ]]; then
    printf '%s\n' 'Сначала собери редактор командой cargo build --release --locked.' >&2
    exit 1
fi
export XDG_DATA_DIRS="$root/packaging${XDG_DATA_DIRS:+:$XDG_DATA_DIRS}:/usr/local/share:/usr/share"
exec "$binary" "$@"
