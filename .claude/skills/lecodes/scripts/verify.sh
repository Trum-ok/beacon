#!/usr/bin/env bash
# Проверка «готово» для проекта LeCodes: typecheck + flow-тесты + один скриншот.
# Запуск из корня проекта (папка с main.ts / .lecodes/):
#   bash .claude/skills/lecodes/scripts/verify.sh [--no-png | --3d] [аргументы для lecodes test]
#   --3d: скриншот через `render --desktop` (настоящие 3D-пиксели, ~6 с) вместо headless
# Выполняет все шаги, даже если какой-то упал; код выхода ненулевой, если упал хоть один.
# Скриншот — в tests/.shots/verify.png (шаблон lecodes init держит его в .gitignore).
# Вьюпорт кадра — ландшафт 844×390 («Потихоньку» горизонтальное); другой — VERIFY_SIZE=390x844.
# Вьюпорт тестов задаёт сам flow-файл (`"width": 844, "height": 390` в конверте).

export LECODES_YES=1 NO_COLOR=1
size="${VERIFY_SIZE:-844x390}"
png=1; host=""
if [ "${1:-}" = "--no-png" ]; then png=0; shift
elif [ "${1:-}" = "--3d" ]; then host="--desktop"; shift; fi

# Корень узнаём по main.ts (он в git): в свежем ворктри .lecodes/ ещё нет — его создаст update ниже.
if [ ! -f main.ts ] && [ ! -d .lecodes ] && [ ! -f app.json ]; then
  echo "✗ это не корень проекта LeCodes (нет main.ts, .lecodes/ или app.json в $PWD)"; exit 2
fi
# CLI ищет корень вверх по .lecodes/manifest.json. Ворктри лежат внутри основного checkout
# (.claude/worktrees/…), и без своего манифеста update/test/render молча берут main.ts и tests/
# ОСНОВНОГО checkout. Локальная заглушка без uuid (не привязка к le.codes; .lecodes/ в .gitignore).
# Ставится ДО update, иначе update тоже уйдёт в основной checkout.
if [ ! -f .lecodes/manifest.json ]; then
  mkdir -p .lecodes
  printf '{\n  "name": "local worktree (not linked)",\n  "files": {}\n}\n' > .lecodes/manifest.json
  echo "… нет .lecodes/manifest.json → локальная заглушка (иначе CLI возьмёт корень выше)"
fi
if [ ! -d .lecodes/types ]; then
  echo "… нет .lecodes/types (свежий ворктри?) → lecodes update"
  out=$(lecodes update 2>&1)
  [ -d .lecodes/types ] || { echo "$out" | tail -20; echo "✗ lecodes update не создал .lecodes/types"; exit 2; }
fi

fail=0
ok=()   # пройденные шаги — печатаются одной строкой в конце

if out=$(npx -y -p typescript tsc --noEmit 2>&1); then ok+=("tsc")
else printf '\n── typecheck (tsc --noEmit)\n'; echo "$out" | head -40; echo "✗ typecheck упал"; fail=1; fi

if out=$(lecodes test "$@" 2>&1); then ok+=("test: $(echo "$out" | grep -E 'passed|failed|skipped' | tail -1 | sed 's/^[[:space:]]*✓ *//')")
else printf '\n── lecodes test %s\n' "$*"; echo "$out" | tail -60; echo "✗ тесты упали (кадры: tests/.artifacts/)"; fail=1; fi

if [ $png = 1 ]; then
  mkdir -p tests/.shots
  if out=$(lecodes render $host --width "${size%x*}" --height "${size#*x}" --png tests/.shots/verify.png 2>&1); then ok+=("render ${host:-headless} $size → tests/.shots/verify.png")
  else printf '\n── render %s → tests/.shots/verify.png\n' "${host:-headless}"; echo "$out" | tail -20; echo "✗ render упал"; fail=1; fi
fi

[ ${#ok[@]} -gt 0 ] && printf '✓ %s\n' "${ok[@]}"
if [ $fail = 0 ]; then echo "ВСЁ ЗЕЛЁНОЕ"; else echo; echo "ЕСТЬ ОШИБКИ"; fi
exit $fail
