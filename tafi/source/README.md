# tafi 0.4.0 beta

**tafi** is a lightweight Rust and GTK text editor for Linux. It focuses on notes, settings files, and large logs. By default, the interface follows the system language. Change it in **View → Language → System / Russian / English**; the choice is stored in `~/.config/tafi/preferences.ini` and applies after restarting. Neutral `C`/`POSIX` locale values do not hide a specific system language.

The 0.4.0 packages currently linked from the website predate this language-menu fix. The updated source has been checked, but refreshed packages have not been published.

[Website and downloads](https://seyuga.ru/tafi/) · [GitHub source](https://github.com/seyuga/seyuga.github.io/tree/main/tafi/source) · [Changelog](CHANGELOG.md) · [Verification notes](docs/verification.md)

## Supported packages

Prebuilt x86-64 packages are provided for Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not part of this release while the project license remains undecided. Other Linux distributions can build from source if GTK 4.10 or later is available.

Install instructions and checksums are listed on the [tafi website](https://seyuga.ru/tafi/#install). On Arch-based systems, download the package and run `sudo pacman -U ./tafi-0.4.0-1-x86_64.pkg.tar.zst`. Debian-family and Fedora packages can be installed with their package managers.

## Build from source

Requirements: Rust 1.92+, Cargo, GTK 4.10+ development files, and a C compiler.

```sh
cargo build --release --locked
./target/release/tafi [file ...]
```

The binary accepts multiple paths. `tafi --help` shows command-line options and `tafi --version` prints the release version.

## Upgrade and settings migration

The Arch, Debian, and RPM packages declare the previous package names as replacements. When upgrading manually from the old Flatpak or from a custom installation, remove that old installation yourself. Existing status-bar preferences are read from the previous configuration directory and saved under `~/.config/tafi/` after the next change.

## License

The project license has not been selected yet. Do not redistribute modified builds as if they were under a particular open-source license.

---

# tafi 0.4.0 beta

**tafi** is a lightweight Rust and GTK text editor for Linux, designed for notes, settings files, and large logs. By default, the interface follows the system language. Change it in **Вид → Язык → Система / Русский / English**; the choice is stored in `~/.config/tafi/preferences.ini` and applies after restarting. Neutral `C`/`POSIX` locale values do not hide a specific system language.

The 0.4.0 packages currently linked from the website predate this language-menu fix. The updated source has been checked, but refreshed packages have not been published.

[Website and downloads](https://seyuga.ru/tafi/) · [Source on GitHub](https://github.com/seyuga/seyuga.github.io/tree/main/tafi/source) · [Changelog](CHANGELOG.md) · [Verification notes](docs/verification.md)

Prebuilt x86-64 packages target Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not included while the project license is undecided. See the [installation page](https://seyuga.ru/tafi/#install) for packages and checksums.

Build with Rust 1.92+, Cargo, GTK 4.10+ development files, and a C compiler:

```sh
cargo build --release --locked
./target/release/tafi [file ...]
```

The Arch, Debian, and RPM packages declare the previous package names as replacements. Preferences for the status bar are migrated from the old configuration directory on first use. The project license has not been selected yet.
