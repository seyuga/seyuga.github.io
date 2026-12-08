#!/usr/bin/env bash
set -euo pipefail

language="${LC_ALL:-${LC_MESSAGES:-${LANG:-C}}}"
language="${language,,}"
if [[ "$language" == ru || "$language" == ru_* || "$language" == ru-* ]]; then
  russian=true
else
  russian=false
fi

fail() {
  if $russian; then printf '%s\n' "$1" >&2; else printf '%s\n' "$2" >&2; fi
  exit 1
}

if ! command -v pacman >/dev/null 2>&1 || [[ $(uname -m) != x86_64 ]]; then
  fail 'Этот пакет предназначен для Arch Linux и CachyOS на x86-64.' 'This package is for Arch Linux and CachyOS on x86-64.'
fi

filename='tafi-0.4.0-2-x86_64.pkg.tar.zst'
package=$(mktemp --suffix=.pkg.tar.zst)
checksums=$(mktemp)
trap 'rm -f -- "$package" "$checksums"' EXIT
base='https://github.com/seyuga/seyuga.github.io/releases/download/v0.4.0'
if $russian; then printf '%s\n' 'Скачиваю tafi 0.4.0…'; else printf '%s\n' 'Downloading tafi 0.4.0…'; fi
curl -fL "$base/$filename" -o "$package"
curl -fsSL "$base/SHA256SUMS" -o "$checksums"
expected=$(awk -v name="$filename" '$2 == name { print $1 }' "$checksums")
[[ "$expected" =~ ^[[:xdigit:]]{64}$ ]] || fail 'В списке нет контрольной суммы пакета.' 'The package checksum is missing.'
printf '%s  %s\n' "$expected" "$package" | sha256sum --check --status || fail 'Контрольная сумма пакета не совпала. Установка отменена.' 'Package checksum mismatch. Installation cancelled.'
if ! { : </dev/tty; } 2>/dev/null; then
  fail 'Открой терминал и повтори установку.' 'Open a terminal and run the installer again.'
fi
if $russian; then printf '%s\n' 'Пакет проверен. Для установки может понадобиться пароль.'; else printf '%s\n' 'Package verified. Installation may ask for your password.'; fi
sudo pacman -U "$package" </dev/tty
