#!/usr/bin/env bash
# Свести ветки субагентов в текущую ветку: `git merge --no-edit` по очереди.
#   bash .claude/skills/orchestrator/scripts/wt-merge.sh <ветка>…
# На конфликте останавливается: печатает конфликтующие файлы и что делать дальше.
set -euo pipefail

[ "$#" -gt 0 ] || { echo "использование: wt-merge.sh <ветка>…  (ветки субагентов, по очереди)" >&2; exit 2; }
case "$1" in -h|--help) sed -n '2,4p' "$0"; exit 0 ;; esac

cur=$(git symbolic-ref --short -q HEAD) || { echo "✗ HEAD отцеплен (detached) — сводят в свою ветку" >&2; exit 2; }
[ "$cur" != "master" ] || { echo "✗ текущая ветка master — сводят в ветке оркестратора, в его ворктри" >&2; exit 2; }
if [ -n "$(git status --short --untracked-files=no)" ]; then
  echo "✗ есть незакоммиченные правки — сначала закоммить свои:" >&2
  git status --short --untracked-files=no | head -10 >&2; exit 2
fi
for b in "$@"; do
  git rev-parse -q --verify "refs/heads/$b" >/dev/null || { echo "✗ нет локальной ветки: $b" >&2; exit 2; }
done

echo "в $cur ($(git rev-parse --short HEAD)):"
i=0
for b in "$@"; do
  i=$((i + 1))
  n=$(git rev-list --count "HEAD..$b")
  if [ "$n" = 0 ]; then echo "· $b — уже сведена"; continue; fi
  before=$(git rev-parse HEAD)
  if out=$(git merge --no-edit "$b" 2>&1); then
    files=$(git diff --name-only "$before" HEAD | wc -l | tr -d ' ')
    echo "✓ $b — коммитов $n, файлов $files → $(git rev-parse --short HEAD)"
  else
    conflicts=$(git diff --name-only --diff-filter=U)
    if [ -z "$conflicts" ]; then echo "$out" | tail -5; echo "✗ git merge $b не прошёл (не конфликт — см. выше)"; exit 1; fi
    echo "✗ конфликт при сведении $b, файлы:"
    git diff --name-only --diff-filter=U | sed 's/^/    /'
    echo "дальше: поправить файлы → git add <файлы> → git commit --no-edit"
    echo "        (или отказаться: git merge --abort)"
    rest=("${@:i+1}")
    if [ "${#rest[@]}" -gt 0 ]; then echo "        затем остальные: bash .claude/skills/orchestrator/scripts/wt-merge.sh ${rest[*]}"; fi
    exit 1
  fi
done
echo "готово. Дальше: bash .claude/skills/lecodes/scripts/verify.sh (--3d, если менялась сцена)"
