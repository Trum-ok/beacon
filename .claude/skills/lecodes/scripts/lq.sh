#!/usr/bin/env bash
# Запуск тяжёлой команды lecodes через общую очередь машины (slot.sh) — та же, что у verify.sh:
#   bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --script tests/.shots/x.flow.json --out-dir …
#   bash .claude/skills/lecodes/scripts/lq.sh lecodes test intro
# Хук .claude/hooks/lecodes-queue.py не пускает прямой `lecodes render/test` мимо очереди. Без
# очереди — VERIFY_SLOTS=0 (не надо: слоты держат только живые процессы, а висящие lq.sh убивает сам).
#
# Сверх очереди lq.sh:
# - перед `render --desktop` пересобирает свои шейдеры под desktop-хост (desktop-shaders.sh из
#   lecodes-3d) — иначе вода (assets/shaders/water.mat) роняет хост на Mac SIGSEGV;
# - сторожит вывод: фатальная строка ($LECODES_FATAL: «[crash] SIG…», «✗ The renderer exited…») —
#   и CLI жив ещё FATAL_GRACE с → убивает дерево (CLI 2.14.8 после такой ошибки сам не выходит);
# - больше LQ_TIMEOUT (900) с — убивает дерево. Код: команды; 3 — убит после фатальной ошибки;
#   124 — по LQ_TIMEOUT.
[ $# -gt 0 ] || { echo "usage: lq.sh <команда …>" >&2; exit 2; }
here=$(dirname "${BASH_SOURCE[0]}")
# shellcheck disable=SC1091  # slot.sh проверяется сам по себе
source "$here/slot.sh"
limit="${LQ_TIMEOUT:-900}"

# render --desktop: шейдеры до слота (matc — секунды, не тяжёлый прогон).
is_render=0; is_desktop=0
for a in "$@"; do
  case "$a" in render) is_render=1 ;; --desktop) is_desktop=1 ;; esac
done
if [ $is_render = 1 ] && [ $is_desktop = 1 ]; then
  bash "$here/../../lecodes-3d/scripts/desktop-shaders.sh" >&2 || exit 2
fi

slot_acquire
log=$(mktemp "${TMPDIR:-/tmp}/lq.XXXXXX")
"$@" > "$log" 2>&1 &
pid=$!
trap 'kill_tree "$pid"; slot_release; rm -f "$log"' EXIT
trap 'exit 130' INT TERM

# Вывод команды — по мере появления (фоновые задачи сессий читают его из файла).
off=0
flush() {
  local size
  size=$(wc -c < "$log")
  if [ "$size" -gt "$off" ]; then tail -c +$((off + 1)) "$log" | head -c $((size - off)); off=$size; fi
}

t=0; fatal_at=""; rc=""
while kill -0 "$pid" 2>/dev/null; do
  flush
  if [ -z "$fatal_at" ] && grep -qE "$LECODES_FATAL" "$log"; then fatal_at=$t; fi
  if [ -n "$fatal_at" ] && [ $((t - fatal_at)) -ge "$FATAL_GRACE" ]; then
    echo "✗ lq.sh: фатальная ошибка lecodes выше, а CLI не вышел за ${FATAL_GRACE} с (висит на бэкенде) — убит" >&2
    rc=3; break
  fi
  if [ "$t" -ge "$limit" ]; then
    echo "✗ lq.sh: нет результата за $limit с (LQ_TIMEOUT) — завис, убит" >&2
    rc=124; break
  fi
  sleep 1; t=$((t + 1))
done
if [ -n "$rc" ]; then
  kill_tree "$pid"; sleep 1
  kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null
else
  wait "$pid"; rc=$?
fi
flush
exit "$rc"
