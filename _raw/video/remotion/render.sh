#!/usr/bin/env bash
# Собрать ролик (#103): кадры уже сняты (`_raw/video/make-bridge.py`, `make-night.py` → `_raw/video/out/`).
#   bash _raw/video/remotion/render.sh          → _raw/video/out/mayak.mp4
# Сборка — в ~/.cache/larp-remotion (node_modules вне репозитория: tsconfig проекта берёт все **/*.js).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BUILD=${BUILD:-$HOME/.cache/larp-remotion}
mkdir -p "$BUILD/src" "$BUILD/out"
cp "$HERE/package.json" "$BUILD/"
cp "$HERE"/src/*.tsx "$BUILD/src/"
if [ ! -d "$BUILD/node_modules/remotion" ]; then
  (cd "$BUILD" && npm install --no-audit --no-fund)
fi
python3 -I "$HERE/prep.py" "$BUILD"
(cd "$BUILD" && npx remotion render src/index.tsx Mayak out/mayak.mp4 --concurrency=4 --log=warn)
cp "$BUILD/out/mayak.mp4" "$HERE/../out/mayak.mp4"
echo "✓ $HERE/../out/mayak.mp4"
