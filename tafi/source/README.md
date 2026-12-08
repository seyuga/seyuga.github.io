# tafi 0.4.0 beta

**tafi** is a lightweight Rust and GTK text editor for Linux. It focuses on notes, settings files, and large logs. By default, the interface follows the system language. Change it in **View → Language → System / Russian / English**; the choice is stored in `~/.config/tafi/preferences.ini` and takes effect immediately. Neutral `C`/`POSIX` locale values do not hide a specific system language.

Open tabs with saved file paths and their source encodings are restored on the next launch. Unsaved text in unnamed tabs is not backed up yet. UTF-8 is detected automatically; files with a UTF-8, UTF-16LE, or UTF-16BE byte-order mark open automatically. If the bytes cannot be decoded, choose from a broad set of common text encodings. The **View → Encoding** menu changes the encoding used when saving. Decoding uses a temporary UTF-8 cache on disk, so large legacy-encoded files do not need to be held entirely in RAM. Binary files and UTF-32 are not supported as editable text.

Release `v0.4.0` contains package revision 2 for the current source. It adds immediate language switching, restoration of saved file tabs, and encoding selection for legacy text files. See the [verification notes](docs/verification.md) for the exact build scope and checks.

[Website and downloads](https://seyuga.ru/tafi/) · [GitHub source](https://github.com/seyuga/seyuga.github.io/tree/main/tafi/source) · [Changelog](CHANGELOG.md) · [Verification notes](docs/verification.md)

## Supported packages

Prebuilt x86-64 packages are provided for Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not part of this release while the project license remains undecided. Other Linux distributions can build from source if GTK 4.10 or later is available.

Install instructions and checksums are listed on the [tafi website](https://seyuga.ru/tafi/#install). On Arch-based systems, download the package and run `sudo pacman -U ./tafi-0.4.0-2-x86_64.pkg.tar.zst`. Debian-family and Fedora packages can be installed with their package managers.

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

**tafi** is a lightweight Rust and GTK text editor for Linux, designed for notes, settings files, and large logs. By default, the interface follows the system language. Change it in **Вид → Язык → Система / Русский / English**; the choice is stored in `~/.config/tafi/preferences.ini` and takes effect immediately. Neutral `C`/`POSIX` locale values do not hide a specific system language.

Вкладки с путями к сохранённым файлам и их исходными кодировками восстановятся при следующем запуске. Незакреплённый текст в безымянных вкладках пока не сохраняется. UTF-8 определяется автоматически; файлы с BOM UTF-8, UTF-16LE или UTF-16BE открываются без выбора. Если байты не удаётся декодировать, редактор предложит выбрать одну из распространённых текстовых кодировок. Меню **Вид → Кодировка** задаёт формат при сохранении. Для старых кодировок редактор создаёт временную UTF-8-копию на диске, поэтому большой файл не загружается целиком в оперативную память. Двоичные файлы и UTF-32 как текст не поддерживаются.

В релизе `v0.4.0` размещена ревизия пакетов 2 для актуального исходного кода. В неё вошли немедленная смена языка, восстановление сохранённых файловых вкладок и выбор кодировки для старых текстовых файлов. Точные сборки и проверки описаны в [заметках о проверке](docs/verification.md).

[Website and downloads](https://seyuga.ru/tafi/) · [Source on GitHub](https://github.com/seyuga/seyuga.github.io/tree/main/tafi/source) · [Changelog](CHANGELOG.md) · [Verification notes](docs/verification.md)

Prebuilt x86-64 packages target Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not included while the project license is undecided. See the [installation page](https://seyuga.ru/tafi/#install) for packages and checksums.

Build with Rust 1.92+, Cargo, GTK 4.10+ development files, and a C compiler:

```sh
cargo build --release --locked
./target/release/tafi [file ...]
```

The Arch, Debian, and RPM packages declare the previous package names as replacements. Preferences for the status bar are migrated from the old configuration directory on first use. The project license has not been selected yet.
