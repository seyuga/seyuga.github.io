# tafi 0.4.0 verification

## Local follow-up · 2026-12-08 · not published

- Added a session file containing saved file paths, their selected text encodings, and the active tab. It does not store unsaved text from unnamed tabs.
- Added BOM detection for UTF-8 and UTF-16, a fallback encoding chooser for common legacy encodings, and an encoding selector for subsequent saves.
- Non-UTF-8 text is decoded in chunks into a temporary UTF-8 file. This keeps whole-file memory use bounded for large logs, at the cost of temporary disk space. Binary files and UTF-32 are rejected.
- The language menu now retranslates the visible interface immediately. Refreshed packages and site files have not been created or published.
- `cargo fmt --all`, `cargo check --locked`, and `cargo build --release --locked` completed. The local binary is 1,838,544 bytes. No test suite or GUI automation was run.

## Language follow-up · 2026-12-08

- Fixed detection so neutral `LC_ALL=C.UTF-8` or `POSIX` does not mask a concrete Russian `LANG`/`LANGUAGE` setting.
- Added persistent **View → Language → System / Russian / English** selection in `~/.config/tafi/preferences.ini`; changing it retranslates the visible interface immediately, without restarting.
- `cargo fmt --all` and `cargo check --locked` passed for that earlier source change. No package had been rebuilt or release published at the time of this note.

## Local checks completed

- `cargo fmt --all -- --check` passed.
- `cargo test --release --locked` passed with `LC_ALL=C` and `LC_ALL=ru_RU.UTF-8`: 7 passed, 0 failed, 1 graphical test ignored in each run.
- `makepkg -f --nodeps` built `tafi 0.4.0-1` and its package check passed before the final translation-only change. The final package was rebuilt with `--nocheck` after both locale test runs; `pacman -Qip` was used to verify its final metadata. Dependency checks were skipped by `--nodeps` because the host is already the build system.
- `pacman -Qip` confirms the package name `tafi`, version `0.4.0-1`, x86-64 architecture, and replacement metadata for the previous package names. Compressed package size: 584,512 bytes; pacman reports an installed size of 1,098.52 KiB.
- `tafi --help` displays English with `LC_ALL=C` and Russian with `LC_ALL=ru_RU.UTF-8`. `tafi --version` prints `tafi 0.4.0` in both environments.
- SHA-256 for the Arch package matches the download manifest.

## Distribution checks completed

GitHub Actions run [47939894436](https://github.com/seyuga/seyuga.github.io/actions/runs/47939894436) built, installed, and launched the Ubuntu 24.04, Debian 13, and Fedora 45 packages in matching images. Each job also ran the English and Russian CLI checks. All three jobs and package publication succeeded.

The [tafi download page](https://seyuga.ru/tafi/) still lists the four x86-64 packages. They were checked against the SHA-256 manifest, but predate the language-menu source fix. The GitHub 0.4.0 beta release and `v0.4.0` tag were removed. The `linva`, `rievy`, and `.github` directories were also removed from the current repository tree; old page URLs no longer redirect.

The container smoke tests use X11 and do not replace testing on physical installations.

## Not included in this release

Flatpak is not a supported target in this release, and its build files are excluded until the project license is selected. Debian Wayland behavior may vary with GTK and compositor versions; the CI smoke test uses X11.
