#!/usr/bin/env bash
# Проверка «готово» для проекта LeCodes: typecheck + flow-тесты + один скриншот.
# Запуск из корня проекта (папка с main.ts / .lecodes/):
#   bash .claude/skills/lecodes/scripts/verify.sh [--changed] [--no-png | --3d] [flow… | аргументы lecodes test]
#   (без flow)  все tests/*.flow.json — в 2 параллельных процесса (серверные flow — в одном)
#   flow…       только они, одним `lecodes test …` (аргументы уходят в него как есть)
#   --changed   только flow областей, которые задел diff от origin/master (+ незакоммиченное),
#               по карте tests/areas.txt; ничего из src/ и tests/ не задето — только tsc
#   --3d        скриншот через `render --desktop` (настоящие 3D-пиксели) вместо headless
#   --no-png    без скриншота
#   --skip-if-green  полный прогон уже был зелёным на этом же дереве — сразу выход 0 (land.sh)
# Зелёный полный прогон (все flow + кадр) на чистом дереве пишет отметку в .lecodes/verify-green:
# хеш дерева коммита + хост кадра (headless | desktop). Любая правка, rebase, новый файл — другое
# дерево или грязный status, отметка не подходит. Отметка desktop годится и для запроса без --3d.
# tsc и скриншот идут фоном, пока идут тесты. Выполняет все шаги, даже если какой-то упал; код
# выхода ненулевой, если упал хоть один.
# Скриншот — в tests/.shots/verify.png (шаблон lecodes init держит его в .gitignore).
# Вьюпорт кадра — ландшафт 844×390 («Маяк» горизонтальное); другой — VERIFY_SIZE=390x844.
# Вьюпорт тестов задаёт сам flow-файл (`"width": 844, "height": 390` в конверте).
# На машине одновременно не больше VERIFY_SLOTS (2) прогонов verify и lq.sh — остальные ждут слот
# (slot.sh). Лёгкие прогоны (без кадра, ≤ LIGHT_MAX flow) — в своём пуле VERIFY_LIGHT_SLOTS (2),
# «только tsc» — без очереди; tsc стартует сразу и идёт, пока прогон ждёт слот.
# Процесс test или кадр без результата за VERIFY_TIMEOUT (600) с убивается — красный.

export LECODES_YES=1 NO_COLOR=1
size="${VERIFY_SIZE:-844x390}"
png=1; host=""; changed=0; skip_green=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-png) png=0; shift ;;
    --3d) host="--desktop"; shift ;;
    --changed) changed=1; shift ;;
    --skip-if-green) skip_green=1; shift ;;
    *) break ;;
  esac
done
GREEN=.lecodes/verify-green
# Ключ дерева: хеш дерева HEAD, если рабочее дерево чистое (и без неотслеживаемых); иначе пусто.
green_key() {
  [ -z "$(git status --porcelain 2>/dev/null)" ] || return 0
  git rev-parse -q --verify 'HEAD^{tree}' 2>/dev/null
}
full_run=0
[ $# = 0 ] && [ $changed = 0 ] && [ $png = 1 ] && full_run=1
key0=""; [ $full_run = 1 ] && key0=$(green_key)
if [ $skip_green = 1 ] && [ -n "$key0" ] && [ -f "$GREEN" ]; then
  read -r gtree ghost < "$GREEN"
  if [ "$gtree" = "$key0" ] && { [ -z "$host" ] || [ "$ghost" = desktop ]; }; then
    echo "✓ полный verify уже зелёный на этом дереве (${key0:0:9}, кадр $ghost) — пропускаю"
    echo "ВСЁ ЗЕЛЁНОЕ"; exit 0
  fi
fi
# Flow, которым нужен бэкенд (*.server.ts): делят .lecodes/test-db — только в одном процессе.
# Шаблоны имён: flow с серверными вызовами называть по ним (dawn-* — записки на рассвете).
SERVER_FLOWS="dawn*"
# Процессов `lecodes test` в полном прогоне. При 3 flow с ожиданием ответа бэкенда под нагрузкой
# изредка не успевали (замер прошлой игры: 2/13 прогонов против 0/8 при 2).
GROUPS_MAX=2
PAR_MIN=4         # меньше flow — один процесс (запуск процесса ~2 с)
LIGHT_MAX=3       # без кадра и ≤ стольких flow (один процесс) — лёгкий прогон, свой пул слотов
# Предел на процесс `lecodes test` и на кадр, с. Бывает, test висит при 0% CPU (вместе с chisel) и
# держит слот очереди всех сессий; полный прогон обычно укладывается в 2–4 мин.
LIMIT="${VERIFY_TIMEOUT:-600}"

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
# Типы SDK. test/render нужен только корень (манифест выше), tsc — .lecodes/types; пиры CLI
# (headless и др.) — общие в ~/.lecodes/peers. Типы зависят только от версии CLI: кэш на версию,
# при промахе — `update --local` (типы из SDK внутри CLI, ~2 с; хост и matc не трогает), как в CI.
if [ ! -f .lecodes/types/global.d.ts ]; then
  ver=$(lecodes --version 2>/dev/null | awk '/^lecodes-cli/ { print $2; exit }')
  cache="${XDG_CACHE_HOME:-$HOME/.cache}/larp-lecodes/${ver:-none}"
  if [ -n "$ver" ] && [ -f "$cache/types/global.d.ts" ]; then
    rm -rf .lecodes/types
    cp -R "$cache/types" .lecodes/types
    echo "… нет .lecodes/types → из кэша $cache"
  else
    echo "… нет .lecodes/types (свежий ворктри?) → lecodes update --local"
    out=$(LECODES_DESKTOP_EXE=/bin/false LECODES_MATC=/bin/false lecodes update --local --no-cli --no-shells 2>&1)
    [ -f .lecodes/types/global.d.ts ] || { echo "$out" | tail -20; echo "✗ lecodes update не создал .lecodes/types"; exit 2; }
    if [ -n "$ver" ] && [ ! -d "$cache/types" ] && mkdir -p "$cache"; then
      tmpc=$(mktemp -d "$cache/.types.XXXXXX") && cp -R .lecodes/types "$tmpc/types" \
        && { [ -d "$cache/types" ] || mv "$tmpc/types" "$cache/types"; }
      rm -rf "$tmpc"
    fi
  fi
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/verify.XXXXXX")
# Очередь на всю машину — общая с lq.sh (прямые `lecodes render/test` сессий): slot.sh.
# shellcheck source=slot.sh
# shellcheck disable=SC1091  # slot.sh проверяется сам по себе
source "$(dirname "${BASH_SOURCE[0]}")/slot.sh"
trap 'rm -rf "$tmp"; slot_release' EXIT
trap 'jobs -p | xargs kill 2>/dev/null; exit 130' INT TERM

all_flows() { for f in tests/*.flow.json; do [ -f "$f" ] && basename "$f" .flow.json; done; }

# Имена flow по токенам карты (одной строкой): имя, glob по именам или * (все).
expand_flows() {
  local tok n toks
  set -f; read -r -a toks <<< "$1"; set +f
  for tok in "${toks[@]}"; do
    for n in $(all_flows); do
      # shellcheck disable=SC2254  # tok — glob из карты
      case "$n" in $tok) echo "$n" ;; esac
    done
  done
}

# --changed: flow затронутых областей (по одному на строку).
changed_flows() {
  local base files f pat flows hit
  if base=$(git merge-base HEAD origin/master 2>/dev/null); then :
  else echo "… нет origin/master — смотрю только незакоммиченное" >&2; base=HEAD; fi
  files=$( { git diff --name-only "$base"; git ls-files --others --exclude-standard; } | sort -u)
  for f in $files; do
    case "$f" in
      tests/*.flow.json) expand_flows "$(basename "$f" .flow.json)"; continue ;;
      tests/*.fixtures.json) expand_flows "$(basename "$f" .fixtures.json)"; continue ;;
    esac
    hit=0
    while read -r pat flows; do
      case "$pat" in ''|'#'*) continue ;; esac
      # shellcheck disable=SC2254  # pat — glob из карты
      case "$f" in $pat) hit=1; expand_flows "$flows" ;; esac
    done < tests/areas.txt
    case "$hit:$f" in 0:src/*) echo "… $f нет в tests/areas.txt → все flow" >&2; all_flows ;; esac
  done | sort -u
}

# watchdog <pid> <лог> — фоном: процесс жив через $LIMIT с или через FATAL_GRACE с после фатальной
# строки в логе ($LECODES_FATAL, slot.sh: CLI после неё сам не выходит) → причина в <лог>.timeout
# (не в сам лог: процесс пишет в него со своей позиции и затёр бы строку), дерево убито (kill_tree —
# slot.sh). Pid сторожа — в $wd_pid; после `wait` процесса сторожа снять: kill_tree $wd_pid.
watchdog() {
  ( t=0; fatal_at=""
    while kill -0 "$1" 2>/dev/null; do
      if [ -z "$fatal_at" ] && grep -qE "$LECODES_FATAL" "$2" 2>/dev/null; then fatal_at=$t; fi
      if [ -n "$fatal_at" ] && [ $((t - fatal_at)) -ge "$FATAL_GRACE" ]; then
        echo "✗ фатальная ошибка lecodes выше, а CLI не вышел за $FATAL_GRACE с — процесс убит" > "$2.timeout"
        kill_tree "$1"; exit 0
      fi
      if [ "$t" -ge "$LIMIT" ]; then
        echo "✗ нет результата за $LIMIT с (VERIFY_TIMEOUT) — завис, процесс убит" > "$2.timeout"
        kill_tree "$1"; exit 0
      fi
      sleep 1; t=$((t + 1))
    done ) &
  wd_pid=$!
}

is_server() {
  local p
  for p in $SERVER_FLOWS; do
    # shellcheck disable=SC2254
    case "$1" in $p) return 0 ;; esac
  done
  return 1
}

fail=0
ok=()   # пройденные шаги — печатаются одной строкой в конце

# Что тестировать: tests_mode = args (как есть) | list (flows) | none.
if [ $# -gt 0 ]; then tests_mode=args
elif [ $changed = 1 ]; then
  flows=$(changed_flows)
  if [ -z "$flows" ]; then
    tests_mode=none; png=0
    echo "… --changed: src/ и tests/ не задеты — только tsc"
  else
    tests_mode=list
    echo "… --changed → $(echo "$flows" | tr '\n' ' ')"
  fi
else tests_mode=list; flows=$(all_flows); fi

# tsc — один процесс: стартует до очереди и идёт, пока прогон ждёт слот.
npx -y -p typescript tsc --noEmit > "$tmp/tsc.log" 2>&1 &
tsc_pid=$!

# Вес прогона: none (только tsc) | light (без кадра, ≤ LIGHT_MAX flow — один `lecodes test`) | full.
# В режиме args лёгкий — только если каждый аргумент — имя существующего flow (иначе там могут быть
# флаги или шаблоны, захватывающие весь набор).
weight=full
if [ $tests_mode = none ]; then weight=none
elif [ $png = 0 ]; then
  if [ $tests_mode = args ]; then
    weight=light; [ $# -le $LIGHT_MAX ] || weight=full
    for a in "$@"; do [ -f "tests/$a.flow.json" ] || weight=full; done
  elif [ "$(echo "$flows" | grep -c .)" -le $LIGHT_MAX ]; then weight=light; fi
fi
# Очередь (slot.sh). Полные — в общем пуле с lq.sh. Лёгкие (1 процесс test + tsc, без render) — в
# своём пуле: не стоят за полными, а node разом остаётся ≤ ~10 (2 полных × ~4 + 2 лёгких × 2).
# «Только tsc» — один процесс, без очереди.
case $weight in
  full) slot_acquire 2>&1 ;;
  light) slot_acquire $$ light "${VERIFY_LIGHT_SLOTS:-2}" 2>&1 ;;
esac

# фоном: скриншот
if [ $png = 1 ]; then
  mkdir -p tests/.shots
  # свои .mat на Mac: desktop-хосту нужен metal с -p all, иначе segfault (скрипт — lecodes-3d)
  if [ -n "$host" ]; then bash .claude/skills/lecodes-3d/scripts/desktop-shaders.sh || exit 2; fi
  lecodes render $host --timeout 45000 --width "${size%x*}" --height "${size#*x}" --png tests/.shots/verify.png > "$tmp/render.log" 2>&1 &
  render_pid=$!
  watchdog $render_pid "$tmp/render.log"; render_wd=$wd_pid
fi

# тесты: группы → процессы `lecodes test` (каждый со своей папкой кадров)
groups=()   # строка группы: "<папка кадров> flow flow …"
if [ $tests_mode = args ]; then
  groups=("tests/.artifacts")
elif [ $tests_mode = list ]; then
  # shellcheck disable=SC2086
  set -- $flows
  if [ $# -lt $PAR_MIN ]; then
    groups=("tests/.artifacts $*")
  else
    srv=""; other=()
    for n in "$@"; do if is_server "$n"; then srv="$srv $n"; else other+=("$n"); fi; done
    slots=$GROUPS_MAX; [ -n "$srv" ] && slots=$((GROUPS_MAX - 1))
    [ $slots -lt 1 ] && slots=1
    part=()
    for ((i = 0; i < ${#other[@]}; i++)); do part[i % slots]="${part[i % slots]:-} ${other[i]}"; done
    [ -n "$srv" ] && groups+=("tests/.artifacts/server$srv")
    for ((i = 0; i < slots; i++)); do [ -n "${part[i]:-}" ] && groups+=("tests/.artifacts/p$((i + 1))${part[i]}"); done
    [ ${#groups[@]} = 1 ] && groups=("tests/.artifacts ${groups[0]#* }")
  fi
fi
pids=(); wds=()
for ((g = 0; g < ${#groups[@]}; g++)); do
  read -r art names <<< "${groups[g]}"
  [ "$art" != tests/.artifacts ] && rm -rf "$art"
  if [ $tests_mode = args ]; then
    lecodes test "$@" > "$tmp/test.$g.log" 2>&1 &
  else
    # shellcheck disable=SC2086
    lecodes test $names --artifacts "$art" > "$tmp/test.$g.log" 2>&1 &
  fi
  pids+=($!)
  watchdog $! "$tmp/test.$g.log"; wds+=("$wd_pid")
done

if wait $tsc_pid; then ok+=("tsc")
else printf '\n── typecheck (tsc --noEmit)\n'; head -40 "$tmp/tsc.log"; echo "✗ typecheck упал"; fail=1; fi

passed=0; failed=0; tfail=0
for ((g = 0; g < ${#groups[@]}; g++)); do
  read -r art names <<< "${groups[g]}"
  wait "${pids[g]}"; rc=$?
  kill_tree "${wds[g]}"
  log="$tmp/test.$g.log"
  p=$(grep -oE '[0-9]+ passed' "$log" | tail -1 | grep -oE '[0-9]+'); passed=$((passed + ${p:-0}))
  f=$(grep -oE '[0-9]+ failed' "$log" | tail -1 | grep -oE '[0-9]+'); failed=$((failed + ${f:-0}))
  if [ $rc != 0 ]; then
    tfail=1
    if [ $tests_mode = args ]; then printf '\n── lecodes test %s\n' "$*"; else printf '\n── lecodes test%s\n' "${names:+ $names}"; fi
    grep -v '^\[gl-lite\]' "$log" | tail -60; cat "$log.timeout" 2>/dev/null; echo "✗ тесты упали (кадры: $art/)"
  fi
done
if [ ${#groups[@]} -gt 0 ]; then
  sum="$passed passed"; [ "$failed" != 0 ] && sum="$failed failed, $sum"
  [ ${#groups[@]} -gt 1 ] && sum="$sum (${#groups[@]} процесса)"
  if [ $tfail = 0 ]; then ok+=("test: $sum"); else echo "✗ test: $sum"; fail=1; fi
fi

if [ $png = 1 ]; then
  wait "$render_pid"; rc=$?; kill_tree "$render_wd"
  if [ $rc = 0 ]; then ok+=("render ${host:-headless} $size → tests/.shots/verify.png")
  else printf '\n── render %s → tests/.shots/verify.png\n' "${host:-headless}"; tail -20 "$tmp/render.log"; cat "$tmp/render.log.timeout" 2>/dev/null; echo "✗ render упал"; fail=1; fi
fi

[ ${#ok[@]} -gt 0 ] && printf '✓ %s\n' "${ok[@]}"
if [ $fail = 0 ]; then
  # Отметка — только если дерево за прогон не менялось.
  if [ -n "$key0" ] && [ "$(green_key)" = "$key0" ]; then
    kind=headless; [ -n "$host" ] && kind=desktop
    echo "$key0 $kind" > "$GREEN"
  fi
  echo "ВСЁ ЗЕЛЁНОЕ"
else rm -f "$GREEN"; echo; echo "ЕСТЬ ОШИБКИ"; fi
exit $fail
