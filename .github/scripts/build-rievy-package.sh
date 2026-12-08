#!/usr/bin/env bash
set -euo pipefail

cd /repo/rievy/source

install_rust() {
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.92.0
  export PATH="/root/.cargo/bin:$PATH"
  rustc --version | grep -q '^rustc 1.92.0 '
  cargo fetch --locked
}

check_window() {
  Xvfb :99 -screen 0 1280x800x24 -nolisten tcp >/tmp/xvfb.log 2>&1 &
  local xvfb_pid=$!
  export DISPLAY=:99 GDK_BACKEND=x11 GTK_A11Y=none
  dbus-run-session -- rievy >/tmp/rievy-ui.log 2>&1 &
  local app_pid=$!
  for attempt in $(seq 1 300); do
    if xdotool search --onlyvisible --name . >/tmp/rievy-windows.txt 2>/dev/null; then
      window_id=$(head -n1 /tmp/rievy-windows.txt)
      echo "Rievy opened its window: $(xdotool getwindowname "$window_id")"
      kill "$app_pid" "$xvfb_pid" 2>/dev/null || true
      wait "$app_pid" 2>/dev/null || true
      return 0
    fi
    if ! kill -0 "$app_pid" 2>/dev/null; then
      cat /tmp/rievy-ui.log
      kill "$xvfb_pid" 2>/dev/null || true
      return 1
    fi
    sleep 0.1
  done
  cat /tmp/rievy-ui.log
  kill "$app_pid" "$xvfb_pid" 2>/dev/null || true
  return 1
}

case "$DISTRO" in
  ubuntu2404|debian13)
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y --no-install-recommends ca-certificates curl build-essential pkg-config libgtk-4-dev libglib2.0-dev dpkg-dev dbus-daemon xvfb xdotool
    install_rust
    CARGO_NET_OFFLINE=true bash packaging/linux/build-deb.sh
    if [ "$DISTRO" = ubuntu2404 ]; then
      package="dist/rievy_0.3.0_ubuntu2404_amd64.deb"
    else
      package="dist/rievy_0.3.0_debian13_amd64.deb"
    fi
    test -s "$package"
    dpkg-deb --info "$package"
    apt-get install -y "./$package"
    dpkg-query -W rievy
    check_window
    ;;
  fedora45)
    dnf install -y ca-certificates cargo curl gcc pkgconf-pkg-config gtk4-devel glib2-devel rpm-build dbus-daemon xorg-x11-server-Xvfb xdotool
    cargo --version
    cargo fetch --locked
    topdir="$(mktemp -d)"
    trap 'rm -rf -- "$topdir"' EXIT
    mkdir -p "$topdir"/{BUILD,BUILDROOT,RPMS,SOURCES,SPECS,SRPMS}
    mkdir -p "$topdir/SOURCES/rievy-0.3.0"
    tar --exclude='./.git' --exclude='./target' --exclude='./dist' --exclude='./.devtools' -cf - . | tar -xf - -C "$topdir/SOURCES/rievy-0.3.0"
    tar -C "$topdir/SOURCES" -czf "$topdir/SOURCES/rievy-0.3.0.tar.gz" rievy-0.3.0
    cp packaging/linux/rievy.spec "$topdir/SPECS/rievy.spec"
    rpmbuild -ba --define "_topdir $topdir" "$topdir/SPECS/rievy.spec"
    mkdir -p dist
    package="dist/rievy-0.3.0-1.fc45.x86_64.rpm"
    install -Dm644 "$topdir/RPMS/x86_64/rievy-0.3.0-1.fc45.x86_64.rpm" "$package"
    dnf install -y "$package"
    rpm -q rievy
    check_window
    ;;
  *)
    echo "Unknown target: $DISTRO" >&2
    exit 2
    ;;
esac
