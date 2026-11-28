#!/usr/bin/env python3
"""PreToolUse(Bash): прямой `lecodes render` / `lecodes test` — только через очередь машины.

Параллельные сессии гоняют рендер и тесты одновременно, и машина (8 ядер) уходит в своп. verify.sh
и lq.sh берут общий слот (.claude/skills/lecodes/scripts/slot.sh); голый вызов мимо них хук
отклоняет и подсказывает команду с lq.sh. Внутренние вызовы verify.sh хук не видит — они не
команда Bash-инструмента.
"""
import json
import re
import sys

LQ = "bash .claude/skills/lecodes/scripts/lq.sh"
# Начало команды или сегмента после ; & | ( — env-присваивания, timeout N, npx [-y] — lecodes render|test.
PAT = re.compile(
    r"(?:^|[;&|(]\s*)"
    r"(?:[A-Za-z_][A-Za-z0-9_]*=\S*\s+)*"
    r"(?:timeout\s+\S+\s+)?"
    r"(?:npx\s+(?:-y\s+)?)?"
    r"(?:\S*/)?lecodes\s+(render|test)\b"
)
QUOTED = re.compile(r"'[^']*'|\"(?:[^\"\\]|\\.)*\"")


def main() -> None:
    try:
        data = json.load(sys.stdin)
    except Exception:
        return
    if data.get("tool_name") != "Bash":
        return
    cmd = (data.get("tool_input") or {}).get("command") or ""
    if "lq.sh" in cmd:
        return
    # Строки в кавычках — аргументы (шаблон grep, сообщение коммита), не команды: `|` в них не конвейер.
    bare = QUOTED.sub("''", cmd)
    m = PAT.search(bare)
    if not m:
        return
    sub = m.group(1)
    reason = (
        f"`lecodes {sub}` — только через очередь машины (параллельные сессии иначе забивают все ядра "
        f"и своп). Запусти так же, но с префиксом: `{LQ} lecodes {sub} …` (одна команда, `| tail -N` "
        "можно). Если слоты заняты, команда ждёт — для долгого рендера ставь run_in_background или "
        "timeout побольше. Проверка «готово» — по-прежнему verify.sh (он сам в очереди)."
    )
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "deny",
            "permissionDecisionReason": reason,
        }
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
