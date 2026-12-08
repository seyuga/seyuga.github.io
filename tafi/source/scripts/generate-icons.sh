#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source_png="$root/packaging/artwork/tafi-logo.png"

if command -v magick >/dev/null 2>&1; then
    imagemagick=(magick)
elif command -v convert >/dev/null 2>&1; then
    imagemagick=(convert)
else
    printf 'ImageMagick is required to generate application icons.\n' >&2
    exit 1
fi

for size in 16 24 32 48 64 128 256 512; do
    output="$root/packaging/icons/hicolor/${size}x${size}/apps/io.github.seyuga.tafi.png"
    mkdir -p "$(dirname -- "$output")"
    "${imagemagick[@]}" "$source_png" \
        -filter Lanczos -resize 120% \
        -gravity center -background none -extent 512x512 \
        -filter Lanczos -resize "${size}x${size}" \
        -channel RGB -unsharp 0x0.55+0.7+0.02 +channel \
        "$output"
done
