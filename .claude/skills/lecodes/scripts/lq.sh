#!/usr/bin/env bash
# Запуск тяжёлой команды lecodes через общую очередь машины (slot.sh) — та же, что у verify.sh:
#   bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --script tests/.shots/x.flow.json --out-dir …
#   bash .claude/skills/lecodes/scripts/lq.sh lecodes test intro
# Ждёт слот и делает exec: pid остаётся тем же, слот принадлежит самой команде и освобождается,
# когда она завершится (или её убьют). Хук .claude/hooks/lecodes-queue.py не пускает прямой
# `lecodes render/test` мимо очереди. Без очереди — VERIFY_SLOTS=0.
[ $# -gt 0 ] || { echo "usage: lq.sh <команда …>" >&2; exit 2; }
# shellcheck disable=SC1091  # slot.sh проверяется сам по себе
source "$(dirname "${BASH_SOURCE[0]}")/slot.sh"
slot_acquire
exec "$@"
