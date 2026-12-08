# tafi 0.4.0 beta

**tafi** is a lightweight Rust and GTK text editor for Linux. It supports notes, settings files, and large logs.

[Website and downloads](https://seyuga.ru/tafi/) · [Source](source/) · [Changelog](source/CHANGELOG.md) · [Verification](source/docs/verification.md) · [GitHub release and checksums](https://github.com/seyuga/seyuga.github.io/releases/tag/v0.4.0)

Prebuilt x86-64 packages are provided for Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not included while the project license is undecided. Other Linux distributions can build from source with Rust 1.92+, Cargo, GTK 4.10+ development files, and a C compiler.

The app follows the system language by default. Change it in **View → Language → System / Russian / English**; the choice is stored in `~/.config/tafi/preferences.ini` and takes effect immediately, without restarting. Neutral `C`/`POSIX` locale values do not hide a specific system language.

Open tabs with saved file paths and their source encodings are restored on the next launch. Unsaved text in unnamed tabs is not backed up yet. UTF-8 is detected automatically; files with a UTF-8, UTF-16LE, or UTF-16BE byte-order mark open automatically. If bytes cannot be decoded, choose from common text encodings. **View → Encoding** selects the save encoding. Legacy text is decoded in chunks through a temporary UTF-8 cache on disk, keeping large files from being loaded entirely into RAM. Binary files and UTF-32 are not supported as editable text.

---

# tafi 0.4.0 beta · Русский

**tafi** — лёгкий текстовый редактор на Rust и GTK для Linux: заметки, настройки и большие логи.

[Сайт и загрузки](https://seyuga.ru/tafi/) · [Исходники](source/) · [Список изменений](source/CHANGELOG.md) · [Проверки](source/docs/verification.md) · [Релиз и контрольные суммы](https://github.com/seyuga/seyuga.github.io/releases/tag/v0.4.0)

Пакеты x86-64 доступны для Arch Linux/CachyOS, Ubuntu 24.04, Debian 13 и Fedora 45. Flatpak пока не включён, пока не выбрана лицензия проекта. На других Linux-системах можно собрать приложение из исходников с Rust 1.92+, Cargo, GTK 4.10+ и C-компилятором.

По умолчанию язык следует системной настройке. Его можно изменить через **Вид → Язык → Система / Русский / English**; выбор сохраняется в `~/.config/tafi/preferences.ini` и применяется сразу, без перезапуска. Нейтральная локаль `C`/`POSIX` больше не перекрывает конкретный язык системы.

Открытые вкладки с сохранёнными путями и кодировками восстанавливаются при следующем запуске. Несохранённый текст безымянных вкладок пока не сохраняется. UTF-8 определяется автоматически; BOM UTF-8, UTF-16LE и UTF-16BE обрабатываются автоматически. Если байты не декодируются, можно выбрать распространённую текстовую кодировку. **Вид → Кодировка** задаёт формат сохранения. Старые кодировки преобразуются потоком во временную UTF-8-копию на диске, поэтому большие файлы не загружаются целиком в оперативную память. Двоичные файлы и UTF-32 как текст не поддерживаются.

Пакеты заменяют прежние Arch, Debian и RPM-пакеты. Настройки нижней панели мигрируют при первом использовании.
