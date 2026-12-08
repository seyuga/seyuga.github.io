# Changelog

## 0.4.0 beta · исправление после публикации

- Исправлено определение языка: нейтральная `C`/`POSIX` не перекрывает русскую локаль из `LANG`.
- Добавлен выбор **Система / Русский / English** в меню **Вид → Язык**. Он хранится отдельно от настроек нижней панели и применяется после перезапуска.
- Эти правки пока только в исходном коде; обновлённые пакеты не выпускались.

## 0.4.0 beta

- Renamed the application and command to **tafi** (lowercase), including its application ID, desktop entry, icons, source paths, and Linux package names.
- Added English UI and CLI localization. Russian is selected for `ru` system locales; all other locales use English.
- Added package upgrade metadata for previous Arch, Debian, and RPM package names. Existing status-bar settings migrate from the old configuration directory.
- Added installation targets for Arch/CachyOS, Ubuntu 24.04, Debian 13, and Fedora 45.
- Updated the website, README, build workflow, and release documentation.

## Previous release

The prior release was 0.3.0. Old `linva` and `rievy` site directories have since been removed from the current repository tree; package metadata still supports in-place upgrades.
