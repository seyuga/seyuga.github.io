# tafi 0.4.0 verification

## Local checks completed

- `cargo fmt --all -- --check` passed.
- `cargo test --release --locked` passed with `LC_ALL=C` and `LC_ALL=ru_RU.UTF-8`: 7 passed, 0 failed, 1 graphical test ignored in each run.
- `makepkg -f --nodeps` built `tafi 0.4.0-1` and its package check passed before the final translation-only change. The final package was rebuilt with `--nocheck` after both locale test runs; `pacman -Qip` was used to verify its final metadata. Dependency checks were skipped by `--nodeps` because the host is already the build system.
- `pacman -Qip` confirms the package name `tafi`, version `0.4.0-1`, x86-64 architecture, and replacement metadata for the previous package names. Compressed package size: 584,512 bytes; pacman reports an installed size of 1,098.52 KiB.
- `tafi --help` displays English with `LC_ALL=C` and Russian with `LC_ALL=ru_RU.UTF-8`. `tafi --version` prints `tafi 0.4.0` in both environments.
- SHA-256 for the Arch package matches the download manifest.

## Distribution checks still running

Ubuntu 24.04, Debian 13, and Fedora 45 packages are built, installed, and launched by the GitHub Actions workflow in matching images. The release page and website download list are updated after those jobs complete. These container checks use X11 and do not replace testing on physical installations.

## Not included in this release

Flatpak is intentionally not shipped because the project license has not been selected. Debian Wayland behavior may vary with GTK and compositor versions; the CI smoke test uses X11.
