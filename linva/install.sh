#!/usr/bin/env bash
set -euo pipefail

if ! command -v pacman >/dev/null 2>&1 || [[ $(uname -m) != x86_64 ]]; then
  printf '%s\n' 'Этот пакет предназначен для CachyOS и Arch Linux на x86-64.' >&2
  exit 1
fi

package=$(mktemp --suffix=.pkg.tar.zst)
trap 'unlink -- "$package" 2>/dev/null || true' EXIT
url='https://seyuga.ru/linva/downloads/linva-0.1.10-1-x86_64.pkg.tar.zst'
expected='ffbbbd5f47d631641d12bacd77f5889b6ab9c958b6c29946689e054fed3cda75'
printf '%s\n' 'Скачиваю linva 0.1.10…'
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
