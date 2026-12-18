#!/usr/bin/env bash
# Rebuild docs/demo.gif: render the backdrop, record the terminal, composite.
# Needs Google Chrome, vhs and ffmpeg. Run from the repo root: docs/demo/build.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
npm run build >/dev/null
tmp=$(mktemp -d)
trap 'rm -rf "$tmp" docs/demo/terminal.mp4' EXIT

chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$chrome" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=1280,800 --virtual-time-budget=6000 \
  --screenshot="$tmp/bg.png" "file://$PWD/docs/demo/background.html" 2>/dev/null

vhs docs/demo/terminal.tape

# Terminal goes over the flat area right of the pointer; 12 fps keeps the GIF small.
ffmpeg -v error -y -loop 1 -i "$tmp/bg.png" -i docs/demo/terminal.mp4 \
  -filter_complex "[0][1]overlay=432:28:shortest=1,fps=12,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
  docs/demo.gif
ls -lh docs/demo.gif
