#!/usr/bin/env bash
# Влить свою ветку в master (без PR): fetch → rebase origin/master → verify.sh → push HEAD:master.
#   bash .claude/skills/orchestrator/scripts/land.sh N… [--3d] [--dry-run]
#   N…        номера задач — для готовой команды `gh dojo ready` в конце
#   --3d      verify.sh --3d (менялась 3D-сцена)
#   --dry-run ничего не меняет: fetch и план — что уйдёт в master, нужен ли rebase
# verify пропускается, если полный прогон на этом же дереве уже зелёный (verify.sh --skip-if-green).
# Пуш отклонён → один повтор (fetch, rebase, verify, push), потом стоп. Никогда --force.
# `gh dojo ready` сам не вызывает — печатает команду.
set -euo pipefail

nums=(); v3d=(); dry=0
for a in "$@"; do
  case "$a" in
    --3d) v3d=(--3d) ;;
    --dry-run) dry=1 ;;
    -h|--help) sed -n '2,8p' "$0"; exit 0 ;;
    *[!0-9]*|"") echo "✗ непонятный аргумент: $a (ждём номера задач, --3d, --dry-run)" >&2; exit 2 ;;
    *) nums+=("$a") ;;
  esac
done
[ "${#nums[@]}" -gt 0 ] || { echo "использование: land.sh N… [--3d] [--dry-run]" >&2; exit 2; }

cur=$(git symbolic-ref --short -q HEAD) || { echo "✗ HEAD отцеплен (detached) — вливают свою ветку" >&2; exit 2; }
[ "$cur" != "master" ] || { echo "✗ ты на master — вливают из своей ветки в своём ворктри" >&2; exit 2; }
[ -f main.ts ] || { echo "✗ запускать из корня ворктри (нет main.ts в $PWD)" >&2; exit 2; }
if [ -n "$(git status --short --untracked-files=no)" ]; then
  echo "✗ есть незакоммиченные правки — закоммить (с (#N) в первой строке) и запусти снова:" >&2
  git status --short --untracked-files=no | head -10 >&2; exit 2
fi

step() { echo "── $*"; }

fetch() { step "git fetch origin"; git fetch -q origin || { echo "✗ git fetch origin не удался (сеть?)"; exit 1; }; }

rebase() {
  if git merge-base --is-ancestor origin/master HEAD; then echo "· уже на origin/master, rebase не нужен"; return 0; fi
  step "git rebase origin/master"
  local out conflicts
  if out=$(git rebase origin/master 2>&1); then echo "✓ rebase → $(git rev-parse --short HEAD)"; return 0; fi
  conflicts=$(git diff --name-only --diff-filter=U)
  if [ -z "$conflicts" ]; then echo "$out" | tail -5; echo "✗ git rebase не прошёл (не конфликт — см. выше)"; exit 1; fi
  echo "✗ конфликт при rebase на origin/master, файлы:"
  git diff --name-only --diff-filter=U | sed 's/^/    /'
  echo "дальше: поправить файлы → git add <файлы> → git rebase --continue (до конца)"
  echo "        потом снова: bash .claude/skills/orchestrator/scripts/land.sh ${nums[*]}${v3d[*]+ ${v3d[*]}}"
  echo "        (передумал — git rebase --abort)"
  exit 1
}

verify() {
  step "verify.sh${v3d[*]+ ${v3d[*]}}"
  # --skip-if-green: полный прогон на этом же дереве уже был зелёным (оркестратор на сведённом
  # дереве, прошлый land.sh) — не повторять. После rebase дерево другое — прогон идёт.
  if ! bash .claude/skills/lecodes/scripts/verify.sh --skip-if-green ${v3d[@]+"${v3d[@]}"}; then
    echo "✗ verify.sh красный — в master не пушу. Починить, закоммитить, запустить land.sh снова."
    exit 1
  fi
  echo "· посмотри кадр: tests/.shots/verify.png"
}

push() {
  local out
  step "git push origin HEAD:master"
  out=$(git push -q origin HEAD:master 2>&1) && return 0
  grep -v '^hint:' <<<"$out" | head -3
  return 1
}

check_nums() {
  local subj n; subj=$(git log --format=%s origin/master..HEAD)
  for n in "${nums[@]}"; do
    grep -qF "(#$n)" <<<"$subj" || echo "! в коммитах ветки нет (#$n) — номер задачи точно тот?"
  done
}

fetch
ahead=$(git rev-list --count origin/master..HEAD)
behind=$(git rev-list --count HEAD..origin/master)
echo "$cur: +$ahead/-$behind к origin/master"
[ "$ahead" -gt 0 ] || { echo "· нечего вливать: все коммиты ветки уже в origin/master"; exit 0; }

if [ "$dry" = 1 ]; then
  echo "уйдёт в master:"
  git log --format='    %h %s' origin/master..HEAD | head -15
  check_nums
  if [ "$behind" -gt 0 ]; then
    echo "план: rebase на origin/master (в master новых коммитов: $behind)"
    # Пробное слияние без изменений в дереве (≈ rebase: тот покоммитно, может разойтись в деталях).
    if out=$(git merge-tree --write-tree --name-only --no-messages origin/master HEAD 2>&1); then
      echo "      конфликтов не видно (пробное слияние)"
    else echo "      будет конфликт в:"; echo "$out" | sed '1d' | head -10 | sed 's/^/        /'; fi
  else echo "план: rebase не нужен"; fi
  echo "      → verify.sh${v3d[*]+ ${v3d[*]}} → git push origin HEAD:master → gh dojo ready ${nums[*]} --comment <хеш>"
  echo "--dry-run: ничего не изменено, не запушено"
  exit 0
fi

check_nums
rebase
verify
if ! push; then
  echo "! пуш отклонён (кто-то влил раньше) — один повтор"
  fetch; rebase; verify
  push || { echo "✗ пуш снова отклонён — стоп. Разберись (git fetch; git log HEAD..origin/master) и запусти land.sh снова."; exit 1; }
fi

h=$(git rev-parse --short HEAD)
echo "✓ в master: $h"
echo "дальше:"
echo "  gh dojo ready ${nums[*]} --comment $h"
echo "  оркестратор, до своего ExitWorktree: bash .claude/skills/orchestrator/scripts/wt-status.sh --clean"
echo "  ExitWorktree action \"keep\" (не remove: он сверяет с неподтянутым локальным master)"
echo "  в основном checkout, если он на master: git pull --ff-only"
echo "  там же: git worktree remove $PWD && git branch -d $cur"
