#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$root"
command -v dpkg-deb >/dev/null
command -v dpkg-shlibdeps >/dev/null
command -v cargo >/dev/null
pkg-config --atleast-version=4.10 gtk4
arch=$(dpkg --print-architecture)
source /etc/os-release
platform="${ID}${VERSION_ID//./}"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
chmod 755 "$stage"

cargo build --release --locked
install -Dm755 "${CARGO_TARGET_DIR:-target}/release/linva" "$stage/usr/bin/linva"
install -Dm644 packaging/io.github.seyuga.linva.desktop "$stage/usr/share/applications/io.github.seyuga.linva.desktop"
for icon in packaging/icons/hicolor/*/apps/io.github.seyuga.linva.png; do
    install -Dm644 "$icon" "$stage/usr/share/${icon#packaging/}"
done
mkdir -p "$stage/DEBIAN"
mkdir -p "$stage/debian"
printf 'Source: linva\nPackage: linva\nArchitecture: any\nDescription: Linva\n' > "$stage/debian/control"
deps=$(cd "$stage" && dpkg-shlibdeps -O -e"$stage/usr/bin/linva" | sed -n 's/^shlibs:Depends=//p')
[[ -n "$deps" ]]
rm -rf -- "$stage/debian"
cat > "$stage/DEBIAN/control" <<CONTROL
Package: linva
Version: 0.2.0
Architecture: $arch
Maintainer: Linva <seyuga1337@gmail.com>
Depends: $deps, libgtk-4-1 (>= 4.10)
Section: editors
Priority: optional
Description: Lightweight text editor for Linux
 Text editor for notes, settings and logs.
CONTROL
mkdir -p dist
dpkg-deb --build --root-owner-group "$stage" "dist/linva_0.2.0_${platform}_${arch}.deb"
