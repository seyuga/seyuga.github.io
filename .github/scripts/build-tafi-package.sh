#!/usr/bin/env bash
set -euo pipefail

cd /repo/tafi/source

install_rust() {
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.92.0
  export PATH="/root/.cargo/bin:$PATH"
  rustc --version | grep -q '^rustc 1.92.0 '
  cargo fetch --locked
}

case "$DISTRO" in
  arch)
    pacman -Syu --noconfirm --needed base-devel rust gtk4
    useradd --create-home builder
    mkdir -p /repo/tafi/source/dist
    chown -R builder:builder /repo/tafi/source
    # The project source itself lives under src/. `--cleanbuild` deletes that
    # directory before makepkg starts, so build from the clean GitHub checkout.
    su builder -s /bin/bash -c 'cd /repo/tafi/source && PKGDEST=/repo/tafi/source/dist makepkg --noconfirm --nodeps --nocheck'
    test -s /repo/tafi/source/dist/tafi-0.4.0-2-x86_64.pkg.tar.zst
    ;;
  ubuntu2404|debian13)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y --no-install-recommends ca-certificates curl build-essential pkg-config libgtk-4-dev libglib2.0-dev dpkg-dev
    install_rust
    DISTRO="$DISTRO" bash packaging/linux/build-deb.sh
    package="dist/tafi_0.4.0_$DISTRO"_amd64.deb
    test -s "$package"
    ;;
  fedora45)
    dnf install -y ca-certificates curl cargo gcc pkgconf-pkg-config gtk4-devel glib2-devel rpm-build
    install_rust
    topdir="$(mktemp -d)"
    trap 'rm -rf -- "$topdir"' EXIT
    mkdir -p "$topdir"/{BUILD,BUILDROOT,RPMS,SOURCES,SPECS,SRPMS}
    mkdir -p "$topdir/SOURCES/tafi-0.4.0"
    tar --exclude='./.git' --exclude='./target' --exclude='./dist' --exclude='./.devtools' -cf - . | tar -xf - -C "$topdir/SOURCES/tafi-0.4.0"
    tar -C "$topdir/SOURCES" -czf "$topdir/SOURCES/tafi-0.4.0.tar.gz" tafi-0.4.0
    cp packaging/linux/tafi.spec "$topdir/SPECS/tafi.spec"
    CARGO_NET_OFFLINE=true rpmbuild -ba --define "_topdir $topdir" "$topdir/SPECS/tafi.spec"
    install -Dm644 "$topdir/RPMS/x86_64/tafi-0.4.0-2.fc45.x86_64.rpm" "dist/tafi-0.4.0-2.fc45.x86_64.rpm"
    ;;
  *)
    echo "Unknown target: $DISTRO" >&2
    exit 2
    ;;
esac
