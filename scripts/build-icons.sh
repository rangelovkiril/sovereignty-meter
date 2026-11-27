#!/bin/sh
# Renders public/icon/{16,32,48,128}.png from docs/brand/icon.svg.
# Needs resvg (https://github.com/linebender/resvg), a system tool, not an npm
# dependency: run it only when the icon changes; the PNGs are committed.
set -e
cd "$(dirname "$0")/.."
for size in 16 32 48 128; do
  resvg --width "$size" --height "$size" docs/brand/icon.svg "public/icon/$size.png"
done
echo "Rendered public/icon/{16,32,48,128}.png"
