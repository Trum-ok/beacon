#!/usr/bin/env bash
# Проверка «готово» для проекта LeCodes: typecheck + flow-тесты + один скриншот.
# Запуск из корня проекта (папка с main.ts / .lecodes/):
#   bash .claude/skills/lecodes/scripts/verify.sh [--no-png | --3d] [аргументы для lecodes test]
#   --3d: скриншот через `render --desktop` (настоящие 3D-пиксели, ~6 с) вместо headless
# Выполняет все шаги, даже если какой-то упал; код выхода ненулевой, если упал хоть один.
# Скриншот — в tests/.shots/verify.png (шаблон lecodes init держит его в .gitignore).

export LECODES_YES=1 NO_COLOR=1
png=1; host=""
if [ "${1:-}" = "--no-png" ]; then png=0; shift
elif [ "${1:-}" = "--3d" ]; then host="--desktop"; shift; fi

if [ ! -d .lecodes ] && [ ! -f app.json ]; then
  echo "✗ это не корень проекта LeCodes (нет .lecodes/ или app.json в $PWD)"; exit 2
fi
[ -d .lecodes/types ] || { echo "… нет .lecodes/types → lecodes update"; lecodes update >/dev/null 2>&1; }

fail=0
ok=()   # пройденные шаги — печатаются одной строкой в конце

if out=$(npx -y -p typescript tsc --noEmit 2>&1); then ok+=("tsc")
else printf '\n── typecheck (tsc --noEmit)\n'; echo "$out" | head -40; echo "✗ typecheck упал"; fail=1; fi

if out=$(lecodes test "$@" 2>&1); then ok+=("test: $(echo "$out" | grep -E 'passed|failed|skipped' | tail -1 | sed 's/^[[:space:]]*✓ *//')")
else printf '\n── lecodes test %s\n' "$*"; echo "$out" | tail -60; echo "✗ тесты упали (кадры: tests/.artifacts/)"; fail=1; fi

if [ $png = 1 ]; then
  mkdir -p tests/.shots
  if out=$(lecodes render $host --png tests/.shots/verify.png 2>&1); then ok+=("render ${host:-headless} → tests/.shots/verify.png")
  else printf '\n── render %s → tests/.shots/verify.png\n' "${host:-headless}"; echo "$out" | tail -20; echo "✗ render упал"; fail=1; fi
fi

[ ${#ok[@]} -gt 0 ] && printf '✓ %s\n' "${ok[@]}"
[ $fail = 0 ] && echo "ВСЁ ЗЕЛЁНОЕ" || { echo; echo "ЕСТЬ ОШИБКИ"; }
exit $fail
