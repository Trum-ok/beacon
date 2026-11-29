#!/usr/bin/env bash
# Звук: исходники из _raw/audio/ → готовые зацикленные WAV в assets/audio/ (их ждёт src/audio/catalog.ts).
# Запуск из корня проекта: bash _raw/audio/build-audio.sh
#
# Исходники (скачать вручную с freesound — нужен вход; лицензии и ссылки — ASSETS.md):
#   _raw/audio/beach_src.wav     ← amholma «Gentle Waves – Quiet Beach»  https://freesound.org/s/376795/
# Звуки событий (гудки, колокол, гром, рукоять, чайки, петли ветра и дождя) — собственные, их синтезирует
# _raw/audio/gen_sfx.py (python3, только стандартная библиотека), блок sfx ниже; ONLY="sfx" — только их.
# Если исходника нет — собирается процедурная заглушка (шум), чтобы сборка и тесты жили без файлов:
# `asset('./…')` — литерал, нет файла = ошибка сборки.
#
# Почему WAV, а не MP3: у MP3 есть паддинг энкодера → щелчок/пауза на стыке цикла у AudioPlayer.
# WAV моно 16 бит без паддинга. Вес: море 40 с × 32 кГц ≈ 2.5 МБ.
set -euo pipefail
cd "$(dirname "$0")/../.."
RAW=_raw/audio
OUT=assets/audio
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
# ONLY="beach" — собрать только эти (без исходника звук иначе станет заглушкой).
want() { [ -z "${ONLY:-}" ] || [[ " $ONLY " == *" $1 "* ]]; }

# Громкость: двухпроходный loudnorm в linear-режиме = одна постоянная поправка (не «качает» уровень,
# стык цикла не портится). -20 LUFS; баланс между звуками — в коде (catalog.ts).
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
  local S=$3 L=$4 X=$5 SL SX
  SL=$(python3 -I -c "print($S + $L)")  # дробные S, L
  SX=$(python3 -I -c "print($S + $X)")
  ffmpeg -hide_banner -loglevel error -y -i "$1" -filter_complex "\
[0:a]aformat=channel_layouts=mono,asplit=3[h][b][t];\
[h]atrim=start=$S:duration=$X,asetpts=PTS-STARTPTS,afade=t=in:d=$X:curve=qsin[hf];\
[t]atrim=start=$SL:duration=$X,asetpts=PTS-STARTPTS,afade=t=out:d=$X:curve=qsin[tf];\
[hf][tf]amix=inputs=2:normalize=0:duration=longest[xf];\
[b]atrim=start=$SX:end=$SL,asetpts=PTS-STARTPTS[body];\
[xf][body]concat=n=2:v=0:a=1[o]" -map "[o]" -ar "$6" -c:a pcm_s16le "$2"
}

if want beach; then
# --- Море: ambient-sea → assets/audio/beach.wav ---
if [ -f "$RAW/beach_src.wav" ]; then
  # Исходник 1:40, не цикл. S, L подобраны по огибающей (#102): голова [S, S+X) и хвост [S+L, S+L+X)
  # совпадают по уровню и ритму волн (≈2,4 dB) — иначе на стыке громкий прибой уходит в тихий
  # (было S=10 L=40: хвост на ~4 dB громче головы, слышен «переход»). X=6 — длинный кроссфейд.
  # Если на стыке слышна «двойная волна» — сдвинуть S или L на 1–3 с и пересобрать.
  norm "$RAW/beach_src.wav" "$TMP/beach.wav" 48000
  xfade_loop "$TMP/beach.wav" "$OUT/beach.wav" 43 42.25 6 32000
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

if want sfx; then
# --- Процедурные звуки событий (собственные): _raw/audio/gen_sfx.py → assets/audio/ ---
# Короткие (отклик) — MP3 mono 22 кГц 64k: лёгкие, щелчок паддинга в начале не слышен.
# Петли (wind, rain) — WAV: у MP3 паддинг даёт щелчок на стыке цикла.
python3 -I "$RAW/gen_sfx.py" "$TMP/sfx" >/dev/null
for s in horn-near horn-far horn-warn bell wreck thunder ratchet click gull gulls flash signal wipe drip page; do
  ffmpeg -hide_banner -loglevel error -y -i "$TMP/sfx/$s.wav" -ac 1 -ar 22050 -c:a libmp3lame -b:a 64k "$OUT/$s.mp3"
done
cp "$TMP/sfx/wind.wav" "$TMP/sfx/rain.wav" "$OUT/"
fi

# первый исходник <путь>_src.* или пусто (glob, не ls — SC2012)
first_src() { local f; for f in "$1"_src.*; do [ -e "$f" ] && { echo "$f"; return 0; }; done; return 0; }

if want live; then
# --- Живые записи поверх синтеза: _raw/audio/<src>_src.* (freesound, ссылки — ASSETS.md) → MP3 ---
# Нет исходника — остаётся синтез из блока sfx. Каждый: с отступа OFF (с), длиной до DUR, в конце
# фейд FADE с (по умолчанию 0,3); громкость −18 LUFS (баланс — catalog.ts). EXTRA — доп. фильтр до нормализации.
live() { # out src OFF DUR [EXTRA] [FADE]
  local src
  src=$(first_src "$RAW/$2")
  [ -n "$src" ] || { echo "… нет $RAW/$2_src.* → $1 остаётся синтезом"; return 0; }
  local extra=${5:-anull} fade=${6:-0.3}
  ffmpeg -hide_banner -loglevel error -y -ss "$3" -t "$4" -i "$src" -filter_complex "\
[0:a]aformat=channel_layouts=mono,$extra,afade=t=in:d=0.01,afade=t=out:st=$(python3 -I -c "print(max(0,$4-$fade))"):d=$fade,\
loudnorm=I=-18:TP=-2:LRA=11[o]" -map "[o]" -ar 22050 -c:a libmp3lame -b:a 64k "$OUT/$1.mp3"
  echo "✓ $1 ← $src"
}
# колокол: удар и второй тише через 0,45 с — «динь-дилинь»
live bell bell 0 3 "asplit[a][b];[b]adelay=450,volume=0.55[d];[a][d]amix=inputs=2:normalize=0:duration=longest"
# точки реза — по огибающей исходника (dBFS по окнам 0,1–0,5 с)
live thunder thunder 5.3 6.5 anull 1.5            # основной раскат 5,3–11 с, хвост в фейд
live horn-near horn 0.4 2.4 anull 0.7             # гудок стартует на 0,45 с; первые 2 с из 4, мягкий конец
live horn-far hornfar 0 5.4 "lowpass=f=2200" 0.8   # туманный горн целиком, глуше — «вдали»
live wreck wreck 0 3 anull 0.5                    # удар и треск, к 2,5 с стихает
fi

if want music; then
# --- Музыка: тема (вступление, рассвет) и тревожный слой шторма → MP3 ---
# Длинные петли — MP3 (WAV на минуты — мегабайты); паддинг энкодера на стыке музыки не слышен:
# в начале и в конце петли тихо. Исходник — _raw/audio/theme_src.* / storm_src.* (ссылки — ASSETS.md);
# без него — заглушка из gen_sfx.py (шкатулка / дрон).
music() { # id громкость-LUFS
  local src
  src=$(first_src "$RAW/$1")
  if [ -z "$src" ]; then
    echo "… нет $RAW/$1_src.* → заглушка gen_sfx.py"
    [ -d "$TMP/sfx" ] || python3 -I "$RAW/gen_sfx.py" "$TMP/sfx" >/dev/null
    src="$TMP/sfx/$1.wav"
  fi
  ffmpeg -hide_banner -loglevel error -y -i "$src" \
    -af "aformat=channel_layouts=mono,loudnorm=I=$2:TP=-2:LRA=11,afade=t=in:d=0.05" \
    -ar 44100 -c:a libmp3lame -b:a 96k "$OUT/$1.mp3"
}
music theme -20
music storm -24
fi

du -h "$OUT"/*
