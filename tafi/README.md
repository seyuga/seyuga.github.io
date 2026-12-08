# tafi 0.4.0 beta

**tafi** is a lightweight Rust and GTK text editor for Linux. It supports notes, settings files, and large logs.

[Website and downloads](https://seyuga.ru/tafi/) · [Source](source/) · [Changelog](source/CHANGELOG.md) · [Verification](source/docs/verification.md) · [Checksums](downloads/SHA256SUMS) · [Package sizes](downloads/PACKAGE-SIZES.txt)

Prebuilt x86-64 packages are provided for Arch Linux/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45. Flatpak is not included while the project license is undecided. Other Linux distributions can build from source with Rust 1.92+, Cargo, GTK 4.10+ development files, and a C compiler.

The app follows the system language by default. Change it in **View → Language → System / Russian / English**; the choice is stored in `~/.config/tafi/preferences.ini` and applies after restarting. Neutral `C`/`POSIX` locale values do not hide a specific system language.

The linked 0.4.0 packages predate this language-menu fix. Updated source is on GitHub; refreshed packages have not been published.

---

# tafi 0.4.0 beta · Русский

**tafi** — лёгкий текстовый редактор на Rust и GTK для Linux: заметки, настройки и большие логи.

[Сайт и загрузки](https://seyuga.ru/tafi/) · [Исходники](source/) · [Список изменений](source/CHANGELOG.md) · [Проверки](source/docs/verification.md) · [Контрольные суммы](downloads/SHA256SUMS) · [Размеры пакетов](downloads/PACKAGE-SIZES.txt)

Пакеты x86-64 доступны для Arch Linux/CachyOS, Ubuntu 24.04, Debian 13 и Fedora 45. Flatpak пока не включён, пока не выбрана лицензия проекта. На других Linux-системах можно собрать приложение из исходников с Rust 1.92+, Cargo, GTK 4.10+ и C-компилятором.

По умолчанию язык следует системной настройке. Его можно изменить через **Вид → Язык → Система / Русский / English**; выбор сохраняется в `~/.config/tafi/preferences.ini` и применяется после перезапуска. Нейтральная локаль `C`/`POSIX` больше не перекрывает конкретный язык системы.

Связанные пакеты 0.4.0 собраны до этого исправления. Обновлённый исходный код есть на GitHub, новые пакеты не выпускались. Пакеты заменяют прежние Arch, Debian и RPM-пакеты. Настройки нижней панели мигрируют при первом использовании.
