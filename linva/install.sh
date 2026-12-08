#!/usr/bin/env bash
set -euo pipefail

if ! command -v pacman >/dev/null 2>&1 || [[ $(uname -m) != x86_64 ]]; then
  printf '%s\n' 'Этот пакет предназначен для CachyOS и Arch Linux на x86-64.' >&2
  exit 1
fi

package=$(mktemp --suffix=.pkg.tar.zst)
trap 'unlink -- "$package" 2>/dev/null || true' EXIT
url='https://seyuga.ru/linva/linva-0.1.8-1-x86_64.pkg.tar.zst'
expected='6611d2b7b73d2598c8f45c4b00136512affd46a9a9741e53a3d440351ddaed75'
printf '%s\n' 'Скачиваю linva 0.1.8…'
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
