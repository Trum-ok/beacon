# shellcheck shell=bash
# Очередь тяжёлых прогонов на всю машину — подключать `source`, потом `slot_acquire`.
# Параллельные сессии гоняют verify.sh, `lecodes render` и `lecodes test` одновременно; при 4+ прогонах
# (10+ процессов node на 8 ядрах) всё уходит в своп и render падает по таймауту. Не больше
# VERIFY_SLOTS (2) прогонов сразу (0 — без очереди), остальные ждут.
# Слот — symlink на pid владельца (`ln -s` атомарен); слот умершего процесса (kill -9, закрытая
# сессия, завершённый exec) забирается. Пользователи: verify.sh, lq.sh.

slot=""
slots_dir="${XDG_CACHE_HOME:-$HOME/.cache}/larp-lecodes/verify-slots"

# slot_acquire [pid] [пул] [число слотов] — ждёт свободный слот и пишет его путь в $slot. pid
# владельца — по умолчанию $$. Пул — префикс имени слота: `slot` (тяжёлые, VERIFY_SLOTS) или `light`
# (лёгкие прогоны verify.sh, свой счёт — не стоят за тяжёлыми).
slot_acquire() {
  local owner_pid="${1:-$$}" pool="${2:-slot}" nslots="${3:-${VERIFY_SLOTS:-2}}" waited=0 s f owner
  [ "$nslots" -gt 0 ] 2>/dev/null || return 0
  mkdir -p "$slots_dir"
  while [ -z "$slot" ]; do
    for ((s = 1; s <= nslots; s++)); do
      f="$slots_dir/$pool$s"
      if ln -s "$owner_pid" "$f" 2>/dev/null; then slot="$f"; break; fi
      owner=$(readlink "$f" 2>/dev/null)
      if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null && [ "$(readlink "$f" 2>/dev/null)" = "$owner" ]; then
        rm -f "$f"; ln -s "$owner_pid" "$f" 2>/dev/null && { slot="$f"; break; }
      fi
    done
    [ -n "$slot" ] && break
    if [ $waited = 0 ]; then
      echo "… очередь lecodes ($pool): занято $nslots из $nslots ($(slot_owners "$pool")), жду слот" >&2
    fi
    sleep 2; waited=$((waited + 2))
  done
  [ $waited -gt 0 ] && echo "… слот получен через ${waited} с" >&2
  return 0
}

# Кто держит слоты: «pid команда», через запятую.
slot_owners() {
  local f p out=""
  for f in "$slots_dir/${1:-slot}"*; do
    [ -L "$f" ] || continue
    p=$(readlink "$f" 2>/dev/null)
    out="$out${out:+, }$p $(ps -o command= -p "$p" 2>/dev/null | cut -c1-60)"
  done
  echo "$out"
}

slot_release() { [ -n "$slot" ] && rm -f "$slot"; slot=""; }
