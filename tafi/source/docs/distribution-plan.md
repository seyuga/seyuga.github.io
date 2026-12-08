# Linux distribution support

## tafi 0.4.0 beta targets

- Arch Linux and CachyOS: native pacman package (`.pkg.tar.zst`).
- Ubuntu 24.04 and Debian 13: native `.deb` packages.
- Fedora 45: native `.rpm` package.
- Other distributions: build from source with Rust 1.92+, Cargo, GTK 4.10+, and a C compiler.

Packages are built for x86-64. The release page lists current download links and SHA-256 checksums.

## Upgrade behavior

Arch replaces the earlier package names. Debian packages declare `Conflicts`, `Breaks`, and `Replaces`; RPM declares `Obsoletes`. The application ID changed to `io.github.seyuga.tafi`, so desktop entries and icon themes refresh on package upgrade. Status-bar preferences are read from the previous configuration path and written to `~/.config/tafi/` after a setting changes.

Flatpak is not a supported target in this release, and its build files are excluded until the project license is selected.

## Test scope

Package builds and install/launch checks are performed in the matching distribution environments by GitHub Actions. Debian Wayland behavior has previously varied with GTK and compositor versions; the CI smoke test uses X11. A successful package build does not prove behavior on every desktop configuration.
