#!/usr/bin/env bash
# Проверка «готово» для проекта LeCodes: typecheck + flow-тесты + один скриншот.
# Запуск из корня проекта (папка с main.ts / .lecodes/):
#   bash .claude/skills/lecodes/scripts/verify.sh [--no-png] [аргументы для lecodes test]
# Выполняет все шаги, даже если какой-то упал; код выхода ненулевой, если упал хоть один.
# Скриншот — в tests/.shots/verify.png (шаблон lecodes init держит его в .gitignore).

export LECODES_YES=1 NO_COLOR=1
png=1
if [ "${1:-}" = "--no-png" ]; then png=0; shift; fi

if [ ! -d .lecodes ] && [ ! -f app.json ]; then
  echo "✗ это не корень проекта LeCodes (нет .lecodes/ или app.json в $PWD)"; exit 2
fi
[ -d .lecodes/types ] || { echo "… нет .lecodes/types → lecodes update"; lecodes update >/dev/null 2>&1; }

fail=0
step() { printf '\n── %s\n' "$1"; }

step "typecheck (tsc --noEmit)"
if out=$(npx -y -p typescript tsc --noEmit 2>&1); then echo "✓ типы в порядке"
else echo "$out" | head -40; echo "✗ typecheck упал"; fail=1; fi

step "lecodes test $*"
if out=$(lecodes test "$@" 2>&1); then echo "$out" | grep -E '✓|✗|passed|failed|skipped' | tail -30
else echo "$out" | tail -60; echo "✗ тесты упали (кадры: tests/.artifacts/)"; fail=1; fi

if [ $png = 1 ]; then
  step "render → tests/.shots/verify.png"
  mkdir -p tests/.shots
  if out=$(lecodes render --png tests/.shots/verify.png 2>&1); then echo "✓ $(echo "$out" | tail -1)"
  else echo "$out" | tail -20; echo "✗ render упал"; fail=1; fi
fi

echo
[ $fail = 0 ] && echo "ВСЁ ЗЕЛЁНОЕ" || echo "ЕСТЬ ОШИБКИ"
exit $fail
