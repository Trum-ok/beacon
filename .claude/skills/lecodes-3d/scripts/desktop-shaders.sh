#!/usr/bin/env bash
# Свои шейдеры (assets/shaders/*.mat) для `render --desktop` на Mac.
#
# Desktop-хост на Mac рисует через Metal с DESKTOP shader model и грузит `<hash>_metal.filamat`, а CLI
# собирает metal только мобильным профилем (lecodes-sdk/src/compile/shaderTargets.ts) → «The material
# 'water' was not built for desktop» и segfault хоста, без фоллбэка на Material.lit. Обход: пересобрать
# `_metal.filamat` с `-p all` (мобильный + desktop в одном файле). Только локально — `.lecodes/` не в git,
# публикация собирает шейдеры на платформе, телефоны берут свой мобильный вариант.
#
#   bash .claude/skills/lecodes-3d/scripts/desktop-shaders.sh     (из корня ворктри; verify.sh --3d зовёт сам)
set -u
ls assets/shaders/*.mat >/dev/null 2>&1 || exit 0
[ "$(uname)" = Darwin ] || exit 0
matc=""
for m in "$HOME"/.lecodes/matc/matc-*/matc; do [ -e "$m" ] && matc=$m; done # последний по glob
if [ ! -x "$matc" ]; then echo "… нет matc в ~/.lecodes/matc — render --desktop с .mat может упасть"; exit 0; fi
log=$(lecodes shaders compile 2>&1) || { echo "$log" | tail -20; echo "✗ lecodes shaders compile"; exit 2; }
n=0
for mat in assets/shaders/*.mat; do
  # имя материала из `name : water` — по нему ищем семейство `<hash>_*.filamat`
  name=$(sed -n 's/^[[:space:]]*name[[:space:]]*:[[:space:]]*\([A-Za-z0-9_]*\).*/\1/p' "$mat" | head -1)
  [ -n "$name" ] || name=$(basename "$mat" .mat)
  for gl in .lecodes/shaders/*_opengl.filamat; do
    [ -f "$gl" ] || continue
    grep -qa "$name" "$gl" || continue
    out="${gl%_opengl.filamat}_metal.filamat"
    "$matc" -p all --no-essl1 -a metal -o "$out" "$mat" > /dev/null || { echo "✗ matc -p all: $mat"; exit 2; }
    n=$((n + 1))
  done
done
echo "… шейдеры для desktop-хоста: $n пересобрано (-p all, metal)"
