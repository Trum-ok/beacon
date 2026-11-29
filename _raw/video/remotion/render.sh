#!/usr/bin/env bash
# Собрать ролик (#103): кадры уже сняты (`_raw/video/make-bridge.py`, `make-night.py` → `_raw/video/out/`).
#   bash _raw/video/remotion/render.sh                  → _raw/video/out/mayak.mp4
#   STILLS=300,420 bash _raw/video/remotion/render.sh   → только кадры ролика 300 и 420: out/still-0300.png …
#   DRAFT=1 bash _raw/video/remotion/render.sh          → черновик вдвое меньше (960×540, jpeg), в 3–4 раза быстрее
# Сборка — в ~/.cache/larp-remotion (node_modules вне репозитория: tsconfig проекта берёт все **/*.js).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
OUT="$HERE/../out"
BUILD=${BUILD:-$HOME/.cache/larp-remotion}
mkdir -p "$BUILD/src" "$BUILD/out"
cp "$HERE/package.json" "$BUILD/"
cp "$HERE"/src/*.tsx "$BUILD/src/"
if [ ! -d "$BUILD/node_modules/remotion" ]; then
  (cd "$BUILD" && npm install --no-audit --no-fund)
fi
python3 -I "$HERE/prep.py" "$BUILD"
if [ -n "${STILLS:-}" ]; then
  for f in ${STILLS//,/ }; do
    name=$(printf "still-%04d.png" "$f")
    (cd "$BUILD" && npx remotion still src/index.tsx Mayak "out/$name" --frame="$f" --log=warn)
    cp "$BUILD/out/$name" "$OUT/$name"
    echo "✓ $OUT/$name"
  done
  exit 0
fi
if [ -n "${DRAFT:-}" ]; then
  (cd "$BUILD" && npx remotion render src/index.tsx Mayak out/mayak-draft.mp4 --scale=0.5 --image-format=jpeg --jpeg-quality=70 --concurrency=6 --log=warn)
  cp "$BUILD/out/mayak-draft.mp4" "$OUT/mayak-draft.mp4"
  echo "✓ $OUT/mayak-draft.mp4"
  exit 0
fi
(cd "$BUILD" && npx remotion render src/index.tsx Mayak out/mayak.mp4 --concurrency=4 --crf=14 --x264-preset=slow --log=warn)
cp "$BUILD/out/mayak.mp4" "$OUT/mayak.mp4"
echo "✓ $OUT/mayak.mp4"
