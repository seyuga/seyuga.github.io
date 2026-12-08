#!/usr/bin/env bash
set -euo pipefail

if ! command -v pacman >/dev/null 2>&1 || [[ $(uname -m) != x86_64 ]]; then
  printf '%s\n' 'Этот пакет предназначен для Arch Linux и CachyOS на x86-64.' >&2
  exit 1
fi

package=$(mktemp --suffix=.pkg.tar.zst)
trap 'rm -f -- "$package"' EXIT
url='https://seyuga.ru/rievy/downloads/experimental/rievy-0.3.0-1-x86_64.pkg.tar.zst'
expected='2caffaeaaf25f1a7a384ea72236b7c1092ab46c22547d353c18dfa24e887821c'
printf '%s\n' 'Скачиваю Rievy 0.3.0…'
curl -fL "$url" -o "$package"
printf '%s  %s\n' "$expected" "$package" | sha256sum --check --status || {
  printf '%s\n' 'Контрольная сумма пакета не совпала. Установка отменена.' >&2
  exit 1
}
if ! { : </dev/tty; } 2>/dev/null; then
  printf '%s\n' 'Не найден терминал для подтверждения. Запусти команду в терминале.' >&2
  exit 1
fi
printf '%s\n' 'Пакет проверен. Для установки может понадобиться пароль.'
sudo pacman -U "$package" </dev/tty
