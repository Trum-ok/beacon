#!/usr/bin/env bash
# Звук: исходники из _raw/audio/ → готовые зацикленные WAV в assets/audio/ (их ждёт src/audio/catalog.ts).
# Запуск из корня проекта: bash _raw/audio/build-audio.sh
#
# Исходники (скачать вручную с freesound — нужен вход; лицензии и ссылки — ASSETS.md):
#   _raw/audio/beach_src.wav     ← amholma «Gentle Waves – Quiet Beach»  https://freesound.org/s/376795/
#   _raw/audio/campfire_src.wav  ← soundofsong «fire crackling loop»     https://freesound.org/s/650574/
#   _raw/audio/jungle_src.wav    ← seventhsamurai «Jungle ambience. Nagarhole» https://freesound.org/s/644886/
#   _raw/audio/meadow_src.mp3    ← TRP «Field, meadow, insects, crickets…»   https://freesound.org/s/576367/
#   _raw/audio/wind_src.ogg      ← BigSoundBank «Wind in Tall Grass» (0908)  https://bigsoundbank.com/wind-in-tall-grass-s0908.html
# Джунгли и луг: без исходника готовый файл в assets/ не трогается (заглушки нет — он уже в git).
# Если исходника нет — собирается процедурная заглушка (шум), чтобы сборка и тесты жили без файлов:
# `asset('./…')` — литерал, нет файла = ошибка сборки.
#
# Почему WAV, а не MP3: у MP3 есть паддинг энкодера → щелчок/пауза на стыке цикла у AudioPlayer.
# WAV моно 16 бит без паддинга. Вес: пляж 40 с × 32 кГц ≈ 2.5 МБ, костёр 5 с × 44.1 кГц ≈ 0.45 МБ.
set -euo pipefail
cd "$(dirname "$0")/../.."
RAW=_raw/audio
OUT=assets/audio
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
# ONLY="meadow jungle" — собрать только эти (без исходников пляж и костёр иначе станут заглушками).
want() { [ -z "${ONLY:-}" ] || [[ " $ONLY " == *" $1 "* ]]; }

# Громкость: двухпроходный loudnorm в linear-режиме = одна постоянная поправка (не «качает» уровень,
# стык цикла не портится). -20 LUFS для обоих; баланс эмбиент/костёр — в коде (catalog.ts).
norm() { # in out rate
  local j
  j=$(ffmpeg -hide_banner -nostats -i "$1" -af aformat=channel_layouts=mono,loudnorm=I=-20:TP=-2:LRA=11:print_format=json -f null - 2>&1 | sed -n '/^{/,/^}/p')
  local mi mtp mlra mth off
  mi=$(echo "$j" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["input_i"])')
  mtp=$(echo "$j" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["input_tp"])')
  mlra=$(echo "$j" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["input_lra"])')
  mth=$(echo "$j" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["input_thresh"])')
  off=$(echo "$j" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["target_offset"])')
  ffmpeg -hide_banner -loglevel error -y -i "$1" \
    -af "aformat=channel_layouts=mono,loudnorm=I=-20:TP=-2:LRA=11:measured_I=$mi:measured_TP=$mtp:measured_LRA=$mlra:measured_thresh=$mth:offset=$off:linear=true" \
    -ar "$3" -c:a pcm_s16le "$2"
}

# Кроссфейд-цикл длиной L из куска [S, S+L+X): голова [S, S+X) нарастает, хвост [S+L, S+L+X)
# затухает (равная мощность, qsin), смесь ставится в начало, дальше [S+X, S+L). Конец цикла
# переходит в начало без шва: последний сэмпл = orig[S+L-ε], первый ≈ orig[S+L].
xfade_loop() { # in out S L X rate
  local S=$3 L=$4 X=$5
  ffmpeg -hide_banner -loglevel error -y -i "$1" -filter_complex "\
[0:a]aformat=channel_layouts=mono,asplit=3[h][b][t];\
[h]atrim=start=$S:duration=$X,asetpts=PTS-STARTPTS,afade=t=in:d=$X:curve=qsin[hf];\
[t]atrim=start=$((S + L)):duration=$X,asetpts=PTS-STARTPTS,afade=t=out:d=$X:curve=qsin[tf];\
[hf][tf]amix=inputs=2:normalize=0:duration=longest[xf];\
[b]atrim=start=$((S + X)):end=$((S + L)),asetpts=PTS-STARTPTS[body];\
[xf][body]concat=n=2:v=0:a=1[o]" -map "[o]" -ar "$6" -c:a pcm_s16le "$2"
}

if want beach; then
# --- Пляж: ambient-beach → assets/audio/beach.wav ---
if [ -f "$RAW/beach_src.wav" ]; then
  # Исходник 1:40, не цикл. S=10 — пропустить вступление; L=40 — длина цикла; X=4 — кроссфейд.
  # Если на стыке слышна «двойная волна» — сдвинуть S или L на 1–3 с и пересобрать.
  norm "$RAW/beach_src.wav" "$TMP/beach.wav" 48000
  xfade_loop "$TMP/beach.wav" "$OUT/beach.wav" 10 40 4 32000
else
  echo "… нет $RAW/beach_src.wav → заглушка (бурый шум с волнами раз в 8 с)"
  ffmpeg -hide_banner -loglevel error -y -filter_complex "\
anoisesrc=color=brown:amplitude=0.8:sample_rate=22050:duration=20:seed=7,highpass=f=70,lowpass=f=1500[low];\
anoisesrc=color=pink:amplitude=0.25:sample_rate=22050:duration=20:seed=11,highpass=f=2500,lowpass=f=7000[foam];\
[low][foam]amix=inputs=2:normalize=0,volume='0.25+0.75*pow(0.5+0.5*sin(2*PI*t/8),3)':eval=frame[o]" \
    -map "[o]" -c:a pcm_s16le "$TMP/beach_ph.wav"
  norm "$TMP/beach_ph.wav" "$TMP/beach.wav" 22050
  xfade_loop "$TMP/beach.wav" "$OUT/beach.wav" 0 16 2 22050   # L кратно периоду волны 8 с
fi
fi

if want campfire; then
# --- Костёр: campfire → assets/audio/campfire.wav ---
if [ -f "$RAW/campfire_src.wav" ]; then
  # Исходник — уже цикл 5 с: только моно + громкость, без обрезки (обрезка сломает стык).
  # Запасной Defaultv (https://freesound.org/s/536935/) — не цикл: тогда вместо norm-only —
  #   norm …; xfade_loop "$TMP/campfire.wav" "$OUT/campfire.wav" 2 8 1 44100
  norm "$RAW/campfire_src.wav" "$OUT/campfire.wav" 44100
else
  echo "… нет $RAW/campfire_src.wav → заглушка (гул + редкие щелчки)"
  ffmpeg -hide_banner -loglevel error -y -filter_complex "\
anoisesrc=color=brown:amplitude=0.5:sample_rate=22050:duration=6:seed=3,lowpass=f=400[rumble];\
aevalsrc='if(lt(random(0),0.0012),(random(1)-0.5)*1.8,0)':s=22050:d=6,highpass=f=900,lowpass=f=6000[crack];\
[rumble][crack]amix=inputs=2:normalize=0[o]" -map "[o]" -c:a pcm_s16le "$TMP/fire_ph.wav"
  norm "$TMP/fire_ph.wav" "$TMP/campfire.wav" 22050
  xfade_loop "$TMP/campfire.wav" "$OUT/campfire.wav" 0 4 1 22050
fi
fi

if want crackle; then
# --- Ветка в огне: crackle → assets/audio/crackle.wav (своё, процедурное, #38) ---
# Разовый звук ~1.6 с: глухое «вух» (бурый шум, быстрая атака, спад) + густой треск щелчками, который
# редеет. Не цикл и не loudnorm (на коротком звуке он мерит плохо) — пик ограничен лимитером.
ffmpeg -hide_banner -loglevel error -y -filter_complex "\
anoisesrc=color=brown:amplitude=0.9:sample_rate=22050:duration=1.6:seed=5,lowpass=f=320,volume='min(1,t*40)*exp(-3.2*t)':eval=frame[whoomp];\
aevalsrc='if(lt(random(0),0.06*exp(-2.2*t)+0.004),(random(1)-0.5)*2,0)':s=22050:d=1.6,highpass=f=1200,lowpass=f=7500,volume=1.6[crack];\
[whoomp][crack]amix=inputs=2:normalize=0,alimiter=limit=0.89:level=false,afade=t=out:st=1.3:d=0.3[o]" \
  -map "[o]" -ac 1 -c:a pcm_s16le "$OUT/crackle.wav"
fi

if want jungle; then
# --- Джунгли: ambient-jungle → assets/audio/jungle.wav (#37) ---
# Исходник 0:56, утро: птицы, сверчки. S/L подобраны мимо стуков (автор предупреждает о шорохах).
if [ -f "$RAW/jungle_src.wav" ]; then
  norm "$RAW/jungle_src.wav" "$TMP/jungle.wav" 48000
  xfade_loop "$TMP/jungle.wav" "$OUT/jungle.wav" "${JUNGLE_S:-4}" "${JUNGLE_L:-40}" 4 32000
else
  echo "… нет $RAW/jungle_src.wav → assets/audio/jungle.wav как есть"
fi
fi

if want meadow; then
# --- Луг: ambient-meadow → assets/audio/meadow.wav (#37) ---
# Основа — поле с птицами и сверчками (1:52), под неё ветер в траве на −9 дБ: «светло и просторно».
if [ -f "$RAW/meadow_src.mp3" ] && [ -f "$RAW/wind_src.ogg" ]; then
  ffmpeg -hide_banner -loglevel error -y -i "$RAW/meadow_src.mp3" -i "$RAW/wind_src.ogg" -filter_complex "\
[0:a]aformat=channel_layouts=mono,aresample=48000[f];\
[1:a]aformat=channel_layouts=mono,aresample=48000,volume=-9dB[w];\
[f][w]amix=inputs=2:normalize=0:duration=shortest[o]" -map "[o]" -c:a pcm_s16le "$TMP/meadow_mix.wav"
  norm "$TMP/meadow_mix.wav" "$TMP/meadow.wav" 48000
  xfade_loop "$TMP/meadow.wav" "$OUT/meadow.wav" "${MEADOW_S:-6}" "${MEADOW_L:-45}" 4 32000
elif [ -f "$RAW/wind_src.ogg" ]; then
  # Пока нет основы с птицами — один ветер в траве (1:25): лучше, чем прибой вне пляжа.
  echo "… нет $RAW/meadow_src.mp3 → луг из одного ветра"
  norm "$RAW/wind_src.ogg" "$TMP/meadow.wav" 48000
  xfade_loop "$TMP/meadow.wav" "$OUT/meadow.wav" "${MEADOW_S:-6}" "${MEADOW_L:-45}" 4 32000
else
  echo "… нет $RAW/meadow_src.mp3 или $RAW/wind_src.ogg → assets/audio/meadow.wav как есть"
fi
fi

du -h "$OUT"/*
