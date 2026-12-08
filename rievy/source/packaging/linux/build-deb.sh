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
install -Dm755 "${CARGO_TARGET_DIR:-target}/release/rievy" "$stage/usr/bin/rievy"
install -Dm644 packaging/io.github.seyuga.rievy.desktop "$stage/usr/share/applications/io.github.seyuga.rievy.desktop"
for icon in packaging/icons/hicolor/*/apps/io.github.seyuga.rievy.png; do
    install -Dm644 "$icon" "$stage/usr/share/${icon#packaging/}"
done
mkdir -p "$stage/DEBIAN"
mkdir -p "$stage/debian"
printf 'Source: rievy\nPackage: rievy\nArchitecture: any\nDescription: Rievy\n' > "$stage/debian/control"
deps=$(cd "$stage" && dpkg-shlibdeps -O -e"$stage/usr/bin/rievy" | sed -n 's/^shlibs:Depends=//p')
[[ -n "$deps" ]]
rm -rf -- "$stage/debian"
cat > "$stage/DEBIAN/control" <<CONTROL
Package: rievy
Version: 0.3.0
Architecture: $arch
Maintainer: Rievy <seyuga1337@gmail.com>
Depends: $deps, libgtk-4-1 (>= 4.10)
Section: editors
Priority: optional
Description: Lightweight text editor for Linux
 Text editor for notes, settings and logs.
CONTROL
mkdir -p dist
dpkg-deb --build --root-owner-group "$stage" "dist/rievy_0.3.0_${platform}_${arch}.deb"
