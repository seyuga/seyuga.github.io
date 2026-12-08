#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
output="$root/packaging/linux/flatpak/rievy-0.3.0-vendor.tar.gz"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/source/.cargo"
cp -- "$root/Cargo.toml" "$root/Cargo.lock" "$stage/source/"
cp -a -- "$root/src" "$root/packaging" "$stage/source/"
rm -rf -- "$stage/source/packaging/linux/flatpak"
(cd "$root" && cargo vendor --locked "$stage/source/vendor" > "$stage/vendor-config")
sed 's|directory = ".*"|directory = "vendor"|' "$stage/vendor-config" > "$stage/source/.cargo/config.toml"
tar -C "$stage/source" -czf "$output" .
printf 'Архив исходников готов: %s\n' "$output"
