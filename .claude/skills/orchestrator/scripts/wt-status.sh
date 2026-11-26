#!/usr/bin/env bash
# Сводка по всем ворктри репозитория и уборка брошенных.
#   bash .claude/skills/orchestrator/scripts/wt-status.sh           — только показать
#   bash .claude/skills/orchestrator/scripts/wt-status.sh --clean   — убрать кандидатов
# Кандидат на уборку (правило CLAUDE.md, «Параллельные сессии»): нет незакоммиченного И
# (ветка влита в origin/master ИЛИ все её задачи (#N) в Ready/Done по `gh dojo show N`).
# Никогда не кандидат: основной checkout, текущий ворктри, detached. Locked (харнесс держит
# ворктри, пока жива сессия; pid в причине) — не убирает, печатает подсказку про unlock. --clean: `git worktree remove` + `git branch -d`, без --force и -D;
# отказ git печатается, уборка идёт дальше.
set -euo pipefail
export LC_ALL=C.UTF-8   # ${#s} — в символах (для выравнивания таблицы)

clean=0
case "${1:-}" in
  "") ;;
  --clean) clean=1 ;;
  -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
  *) echo "✗ неизвестный аргумент: $1 (есть только --clean)" >&2; exit 2 ;;
esac

git rev-parse --git-dir >/dev/null 2>&1 || { echo "✗ не git-репозиторий: $PWD" >&2; exit 2; }
here=$(git rev-parse --show-toplevel)
main=$(git worktree list --porcelain | sed -n '1s/^worktree //p')

if ! git fetch -q origin 2>/dev/null; then echo "! git fetch origin не удался — сравниваю со старым origin/master"; fi
git rev-parse -q --verify origin/master >/dev/null || { echo "✗ нет origin/master" >&2; exit 2; }
echo "origin/master = $(git rev-parse --short origin/master)"

# Статус задачи на доске: кэш в файле (bash 3.2 без ассоциативных массивов).
cache=$(mktemp); trap 'rm -f "$cache"' EXIT
board_of() {
  local n=$1 s
  s=$(sed -n "s/^$n //p" "$cache")
  if [ -z "$s" ]; then
    s=$(gh dojo show "$n" 2>/dev/null | sed -n 's/^board: //p' | head -1) || true
    [ -n "$s" ] || s="?"
    echo "$n $s" >>"$cache"
  fi
  echo "$s"
}

up=$(dirname "$main")
rel() {
  case "$1" in
    "$main") echo "(основной)" ;;
    "$main"/*) echo "${1#"$main"/}" ;;
    "$up"/*) echo "../${1#"$up"/}" ;;
    *) echo "$1" ;;
  esac
}

# Разбор `git worktree list --porcelain`: записи через пустую строку.
rows=(); cands=()
path=""; branch=""; locked=0; lockwhy=""; detached=0
flush() {
  [ -n "$path" ] || return 0
  local dirty="нет" ab="-" nums="" merged="-" mark="" b="${branch#refs/heads/}"
  if [ ! -d "$path" ]; then
    rows+=("$(rel "$path")|${b:-detached}|?|-|-|-|нет каталога (git worktree prune)")
    path=""; branch=""; locked=0; lockwhy=""; detached=0; return 0
  fi
  [ -z "$(git -C "$path" status --short 2>/dev/null)" ] || dirty="да"
  if [ "$detached" = 1 ] || [ -z "$b" ]; then
    b="detached"
  else
    local lr; lr=$(git rev-list --left-right --count "origin/master...$b" 2>/dev/null || echo "? ?")
    ab="+${lr#*[[:space:]]}/-${lr%%[[:space:]]*}"
    # Задачи — из коммитов ветки, которых нет в origin/master.
    nums=$(git log --format=%s "origin/master..$b" 2>/dev/null | grep -oE '\(#[0-9]+\)' | tr -d '(#)' | sort -un | tr '\n' ' ' || true)
    nums=${nums% }
    if git merge-base --is-ancestor "$b" origin/master 2>/dev/null; then merged="да"
    elif ! git cherry origin/master "$b" 2>/dev/null | grep -q '^+'; then merged="да (патчи)"
    else merged="нет"; fi
  fi
  # Кандидат?
  local why=""
  if [ "$path" = "$main" ]; then mark="основной checkout"
  elif [ "$path" = "$here" ]; then mark="текущий"
  elif [ "$b" = "detached" ]; then mark="detached — не трогаю"
  elif [ "$dirty" = "да" ]; then mark="есть правки — не трогаю"
  else
    if [ "$merged" != "нет" ]; then why="ветка в origin/master"
    elif [ -n "$nums" ]; then
      local all=1 st n sts=""
      for n in $nums; do
        st=$(board_of "$n"); sts="$sts #$n:$st"
        case "$st" in Ready|Done) ;; *) all=0 ;; esac
      done
      if [ "$all" = 1 ]; then why="задачи$sts"; else mark="в работе:$sts"; fi
    else mark="не влита, задач (#N) нет — не трогаю"; fi
    if [ -n "$why" ] && [ "$locked" = 1 ]; then
      # Lock ставит харнесс на время жизни сессии (pid в причине). Сами не снимаем.
      local pid alive="?"
      pid=$(sed -n 's/.*(pid \([0-9]*\).*/\1/p' <<<"$lockwhy")
      if [ -n "$pid" ]; then if kill -0 "$pid" 2>/dev/null; then alive="жив"; else alive="мёртв"; fi; fi
      mark="кандидат, но locked (pid ${pid:-?} $alive): сессия кончилась → git worktree unlock $(rel "$path"), снова --clean"
    elif [ -n "$why" ]; then mark="→ КАНДИДАТ ($why)"; cands+=("$path|$b")
    elif [ "$locked" = 1 ]; then mark="locked; $mark"; fi
  fi
  rows+=("$(rel "$path")|$b|$dirty|$ab|${nums:--}|$merged|$mark")
  path=""; branch=""; locked=0; lockwhy=""; detached=0
}
while IFS= read -r line; do
  case "$line" in
    "worktree "*) flush; path=${line#worktree } ;;
    "branch "*) branch=${line#branch } ;;
    detached) detached=1 ;;
    locked) locked=1 ;;
    "locked "*) locked=1; lockwhy=${line#locked } ;;
    "") flush ;;
  esac
done < <(git worktree list --porcelain)
flush

# Таблица: ширина в символах, а не байтах (column и printf считают байты кириллицы).
rows=("ПУТЬ|ВЕТКА|ПРАВКИ|+/-|ЗАДАЧИ|В MASTER|" "${rows[@]}")
w=(0 0 0 0 0 0)
for r in "${rows[@]}"; do
  IFS='|' read -r -a f <<<"$r"
  for i in 0 1 2 3 4 5; do [ "${#f[$i]}" -le "${w[$i]}" ] || w[i]=${#f[$i]}; done
done
for r in "${rows[@]}"; do
  IFS='|' read -r -a f <<<"$r"
  out=""
  for i in 0 1 2 3 4 5; do
    cell=${f[$i]}; pad=$(( w[i] - ${#cell} + 2 ))
    out+="$cell$(printf '%*s' "$pad" '')"
  done
  echo "$out${f[6]:-}"
done

if [ "${#cands[@]}" -eq 0 ]; then echo "кандидатов на уборку нет"; exit 0; fi
if [ "$clean" = 0 ]; then
  echo "кандидатов: ${#cands[@]} — убрать: bash .claude/skills/orchestrator/scripts/wt-status.sh --clean"
  exit 0
fi

fail=0
for c in "${cands[@]}"; do
  p=${c%%|*}; b=${c#*|}
  if out=$(git worktree remove "$p" 2>&1); then echo "✓ убран ворктри $(rel "$p")"
  else echo "✗ git worktree remove $(rel "$p"): $out"; fail=1; continue; fi
  if out=$(git branch -d "$b" 2>&1); then echo "✓ удалена ветка $b"
  elif git cherry origin/master "$b" 2>/dev/null | grep -q '^+'; then
    echo "✗ git branch -d $b: $(echo "$out" | head -1) — оставил: там невлитое, скажи пользователю"; fail=1
  else
    # Коммиты в master с другими хешами (rebase после merge) — -d их не узнаёт. Ветка без ворктри
    # не мешает; -D не делаем: удалить её может пользователь.
    echo "· ветка $b оставлена: её коммиты в master с другими хешами (rebase), git -d не удаляет"
  fi
done
exit "$fail"
