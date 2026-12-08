# tafi 0.4.0 verification

## Package revision 2 · 2026-12-08

- `cargo fmt --all`, `cargo check --locked`, and `cargo build --release --locked` completed for the updated source. The local release binary is 1,838,544 bytes.
- GitHub Actions run [48103585959](https://github.com/seyuga/seyuga.github.io/actions/runs/48103585959) built packages in matching Arch Linux, Ubuntu 24.04, Debian 13, and Fedora 45 containers. All four artifacts were attached to the prerelease [tafi 0.4.0 beta · build 2](https://github.com/seyuga/seyuga.github.io/releases/tag/v0.4.0).
- The release job generated `SHA256SUMS` and checked it. The published package files were downloaded again and all four checksums matched.

| Package | Download size | Installed size |
| --- | ---: | ---: |
| Arch Linux / CachyOS | 787,296 bytes | 1,424.19 KiB, from `pacman -Qip` |
| Ubuntu 24.04 | 795,886 bytes | Not measured separately |
| Debian 13 | 746,480 bytes | Not measured separately |
| Fedora 45 | 771,430 bytes | Not measured separately |

- The language menu retranslates the visible interface immediately. Saved file tabs restore their paths and source encodings; unsaved text in unnamed tabs is not stored. UTF-8 and UTF-16 BOMs are detected automatically; common legacy encodings can be selected and are decoded in chunks through a temporary UTF-8 file. Binary files and UTF-32 are not supported as editable text.
- The packaging workflow builds package artifacts; it does not install or launch the revision 2 packages. No GUI session test or 200 MB / 1 GB file scenario was run for this publication. The local Rust checks above are build and formatting checks, not a test suite.
- Arch package dependency checking is skipped in the container build (`makepkg --nodeps`). The package was built successfully and its metadata was inspected locally. The Fedora build required installing the `cargo` RPM package before invoking the Rust 1.92 toolchain.

## Earlier checks

- Before the session and encoding work, `cargo test --release --locked` passed with `LC_ALL=C` and `LC_ALL=ru_RU.UTF-8`: 7 passed, 0 failed, 1 graphical test ignored in each run. Those runs do not cover the later session and encoding changes.
- The previous Arch package, revision 1, was 584,512 bytes compressed and 1,098.52 KiB installed. Revision 2 is 202,784 bytes larger as a download and 325.67 KiB larger when installed. These figures describe Arch packages only.
- Earlier container smoke tests used X11 and do not replace testing on physical installations. Flatpak is not a supported target while the project license remains undecided.
