#!/usr/bin/env bash
set -euo pipefail

if ! command -v pacman >/dev/null 2>&1 || [[ $(uname -m) != x86_64 ]]; then
  printf '%s\n' 'Этот пакет предназначен для CachyOS и Arch Linux на x86-64.' >&2
  exit 1
fi

package=$(mktemp --suffix=.pkg.tar.zst)
trap 'unlink -- "$package" 2>/dev/null || true' EXIT
url='https://seyuga.ru/linva/downloads/experimental/linva-0.2.0-1-x86_64.pkg.tar.zst'
expected='65e7405db1b4b741e1a3ece38e23b9164a9b9a4145e4701d60465b1b0057e340'
printf '%s\n' 'Скачиваю linva 0.2.0…'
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
