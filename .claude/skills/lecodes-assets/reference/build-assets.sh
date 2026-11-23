#!/usr/bin/env bash
# Шаблон конвейера ассетов: скопировать в <проект>/_raw/build-assets.sh и править под свои файлы.
# Запуск из корня проекта: bash _raw/build-assets.sh
# Каждый готовый файл = одна команда здесь: пересобрать всё (другой масштаб, KTX2 появился,
# новый клип) — один запуск. Строки ASSETS.md ссылаются на эти команды в колонке «Изменения».
set -euo pipefail
shopt -s nullglob   # пустая папка исходников = пропуск цикла, а не ошибка
cd "$(dirname "$0")/.."
# Проверено 2026-11-24 на сгенерированных файлах: всё, кроме блока «Герой» (нужен настоящий
# Mixamo FBX со скином — его в песочнице не было).

# KTX2 включается, только если есть KTX-Software (toktx или ktx); иначе PNG/JPEG.
KTX=""
if command -v toktx >/dev/null || command -v ktx >/dev/null; then KTX="--ktx2"; fi
TERRAIN_FMT="--png"; [ -n "$KTX" ] && TERRAIN_FMT=""

mkdir -p assets/hero assets/props assets/env assets/terrain assets/sfx

# --- Герой: Mixamo-персонаж + клипы (имя файла клипа = имя клипа) ---
lecodes assets convert _raw/mixamo/hero.fbx \
  --clips _raw/mixamo/clips/*.fbx --drop-model-clips \
  --fix --fix-metallic --max-size 1024 $KTX \
  -o assets/hero/hero.glb
lecodes assets doctor assets/hero/hero.glb      # exit 1 при blocking → set -e остановит

# --- Статичные модели: по одной, со своим -o (пакетный doctor пишет *.fixed.glb) ---
PACK_SCALE=1        # один масштаб на весь кит, чтобы не сломать пропорции
for f in _raw/kenney/*.glb; do
  name=$(basename "$f" .glb | tr 'A-Z ' 'a-z_')
  lecodes assets doctor "$f" --fix --fix-metallic --max-size 512 --scale "$PACK_SCALE" $KTX \
    -o "assets/props/$name.glb"
done
for f in _raw/quaternius/*.fbx; do
  name=$(basename "$f" .fbx | tr 'A-Z ' 'a-z_')
  lecodes assets convert "$f" --fix --fix-metallic --max-size 512 $KTX -o "assets/props/$name.glb"
done

# --- Небо (первый вызов докачивает cmgen, 0.3 МБ) ---
lecodes assets sky _raw/hdri/sky.hdr --size 256 --ibl-size 128 --no-sun -o assets/env

# --- Террейн: ≤ 4 слоя; нормали по имени <слой>_normal.png ---
lecodes assets terrain-pack _raw/terrain/grass.png _raw/terrain/dirt.png _raw/terrain/rock.png \
  --size 1024 $TERRAIN_FMT -o assets/terrain

# --- Звук ---
ffmpeg -hide_banner -loglevel error -y -i _raw/sfx/forest.wav -ac 2 -b:a 128k -af loudnorm assets/sfx/forest_ambient.mp3
ffmpeg -hide_banner -loglevel error -y -i _raw/sfx/fire.wav   -ac 2 -b:a 128k -af loudnorm assets/sfx/campfire.mp3
for i in 1 2 3; do
  ffmpeg -hide_banner -loglevel error -y -i "_raw/sfx/step$i.wav" -ac 1 -ar 44100 -c:a pcm_s16le "assets/sfx/step$i.wav"
done

du -sh assets/*
