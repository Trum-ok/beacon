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
# tsc и скриншот идут фоном, пока идут тесты. Выполняет все шаги, даже если какой-то упал; код
# выхода ненулевой, если упал хоть один.
# Скриншот — в tests/.shots/verify.png (шаблон lecodes init держит его в .gitignore).
# Вьюпорт кадра — ландшафт 844×390 («Маяк» горизонтальное); другой — VERIFY_SIZE=390x844.
# Вьюпорт тестов задаёт сам flow-файл (`"width": 844, "height": 390` в конверте).
# На машине одновременно не больше VERIFY_SLOTS (2) прогонов — остальные ждут слот (см. ниже).

export LECODES_YES=1 NO_COLOR=1
size="${VERIFY_SIZE:-844x390}"
png=1; host=""; changed=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-png) png=0; shift ;;
    --3d) host="--desktop"; shift ;;
    --changed) changed=1; shift ;;
    *) break ;;
  esac
done
# Flow, которым нужен бэкенд (*.server.ts): делят .lecodes/test-db — только в одном процессе.
# Шаблоны имён: flow с серверными вызовами называть по ним (dawn-* — записки на рассвете).
SERVER_FLOWS="dawn*"
# Процессов `lecodes test` в полном прогоне. При 3 flow с ожиданием ответа бэкенда под нагрузкой
# изредка не успевали (замер прошлой игры: 2/13 прогонов против 0/8 при 2).
GROUPS_MAX=2
PAR_MIN=4         # меньше flow — один процесс (запуск процесса ~2 с)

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
slot=""
trap 'rm -rf "$tmp"; [ -n "$slot" ] && rm -f "$slot"' EXIT
trap 'jobs -p | xargs kill 2>/dev/null; exit 130' INT TERM

# Очередь на всю машину: параллельные сессии гоняют verify одновременно, и при 4+ прогонах (10+
# процессов node на 8 ядрах) render падает по таймауту 15 с. Не больше VERIFY_SLOTS прогонов сразу
# (0 — без очереди), остальные ждут. Слот — symlink на pid владельца (`ln -s` атомарен); слот
# умершего процесса (kill -9, закрытая сессия) забирается.
slots_dir="${XDG_CACHE_HOME:-$HOME/.cache}/larp-lecodes/verify-slots"
nslots="${VERIFY_SLOTS:-2}"
if [ "$nslots" -gt 0 ] 2>/dev/null; then
  mkdir -p "$slots_dir"
  waited=0
  while [ -z "$slot" ]; do
    for ((s = 1; s <= nslots; s++)); do
      f="$slots_dir/slot$s"
      if ln -s "$$" "$f" 2>/dev/null; then slot="$f"; break; fi
      owner=$(readlink "$f" 2>/dev/null)
      if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null && [ "$(readlink "$f" 2>/dev/null)" = "$owner" ]; then
        rm -f "$f"; ln -s "$$" "$f" 2>/dev/null && { slot="$f"; break; }
      fi
    done
    [ -n "$slot" ] && break
    [ $waited = 0 ] && echo "… очередь verify: занято $nslots из $nslots (другие сессии), жду слот"
    sleep 2; waited=$((waited + 2))
  done
  [ $waited -gt 0 ] && echo "… слот получен через ${waited} с"
fi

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

# фоном: tsc и скриншот
npx -y -p typescript tsc --noEmit > "$tmp/tsc.log" 2>&1 &
tsc_pid=$!
if [ $png = 1 ]; then
  mkdir -p tests/.shots
  # свои .mat на Mac: desktop-хосту нужен metal с -p all, иначе segfault (скрипт — lecodes-3d)
  if [ -n "$host" ]; then bash .claude/skills/lecodes-3d/scripts/desktop-shaders.sh || exit 2; fi
  lecodes render $host --timeout 45000 --width "${size%x*}" --height "${size#*x}" --png tests/.shots/verify.png > "$tmp/render.log" 2>&1 &
  render_pid=$!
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
pids=()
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
done

if wait $tsc_pid; then ok+=("tsc")
else printf '\n── typecheck (tsc --noEmit)\n'; head -40 "$tmp/tsc.log"; echo "✗ typecheck упал"; fail=1; fi

passed=0; failed=0; tfail=0
for ((g = 0; g < ${#groups[@]}; g++)); do
  read -r art names <<< "${groups[g]}"
  wait "${pids[g]}"; rc=$?
  log="$tmp/test.$g.log"
  p=$(grep -oE '[0-9]+ passed' "$log" | tail -1 | grep -oE '[0-9]+'); passed=$((passed + ${p:-0}))
  f=$(grep -oE '[0-9]+ failed' "$log" | tail -1 | grep -oE '[0-9]+'); failed=$((failed + ${f:-0}))
  if [ $rc != 0 ]; then
    tfail=1
    if [ $tests_mode = args ]; then printf '\n── lecodes test %s\n' "$*"; else printf '\n── lecodes test%s\n' "${names:+ $names}"; fi
    grep -v '^\[gl-lite\]' "$log" | tail -60; echo "✗ тесты упали (кадры: $art/)"
  fi
done
if [ ${#groups[@]} -gt 0 ]; then
  sum="$passed passed"; [ "$failed" != 0 ] && sum="$failed failed, $sum"
  [ ${#groups[@]} -gt 1 ] && sum="$sum (${#groups[@]} процесса)"
  if [ $tfail = 0 ]; then ok+=("test: $sum"); else echo "✗ test: $sum"; fail=1; fi
fi

if [ $png = 1 ]; then
  if wait "$render_pid"; then ok+=("render ${host:-headless} $size → tests/.shots/verify.png")
  else printf '\n── render %s → tests/.shots/verify.png\n' "${host:-headless}"; tail -20 "$tmp/render.log"; echo "✗ render упал"; fail=1; fi
fi

[ ${#ok[@]} -gt 0 ] && printf '✓ %s\n' "${ok[@]}"
if [ $fail = 0 ]; then echo "ВСЁ ЗЕЛЁНОЕ"; else echo; echo "ЕСТЬ ОШИБКИ"; fi
exit $fail
