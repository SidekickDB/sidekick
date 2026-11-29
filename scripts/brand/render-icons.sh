#!/bin/sh
# Renders the PNG icons in client/www/public/img/icon/ from brand/mark.svg.
# Needs rsvg-convert (librsvg) and magick (ImageMagick 7). Run from anywhere:
#   sh scripts/brand/render-icons.sh
#
# - favicon-*: brand/mark.svg as drawn (rounded tile, transparent corners).
# - apple-touch-icon-*, android-chrome-*, mstile-* (square): the same tile with
#   square corners (rx removed), because iOS, Android launchers and Windows
#   tiles apply their own shape or none, and iOS fills transparency with black.
# - mstile-310x150: the rounded tile at 94 px, centred on a transparent wide
#   tile, where upstream's wide tile had its mark.
set -eu
cd "$(dirname "$0")/../.."
SRC=brand/mark.svg
OUT=client/www/public/img/icon
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
sed 's/ rx="14"//' "$SRC" > "$TMP/square.svg"

render() { # <svg> <size> <file>
  rsvg-convert -w "$2" -h "$2" "$1" -o "$TMP/r.png"
  magick "$TMP/r.png" -strip "PNG32:$OUT/$3"
}

for s in 16 32 128 196; do render "$SRC" "$s" "favicon-${s}x${s}.png"; done
for s in 57 60 72 76 114 120 144 152 167 180; do
  render "$TMP/square.svg" "$s" "apple-touch-icon-${s}x${s}.png"
done
for s in 192 512; do render "$TMP/square.svg" "$s" "android-chrome-${s}x${s}.png"; done
for s in 70 144 150 310; do render "$TMP/square.svg" "$s" "mstile-${s}x${s}.png"; done
rsvg-convert -w 94 -h 94 "$SRC" -o "$TMP/r.png"
magick "$TMP/r.png" -background none -gravity center -extent 310x150 -strip \
  "PNG32:$OUT/mstile-310x150.png"
