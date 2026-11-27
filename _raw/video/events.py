#!/usr/bin/env python3
"""Дорожка событий из лога `lecodes render --logs`: строки `[evt] … f=<кадр>` по порядку.

    python3 -I _raw/video/events.py <лог> [--aim] [--relative] > events.txt

По умолчанию без `[evt] aim` (их по строке на кадр — отдельная дорожка телефона; `--aim` — только
они); `[evt] sound …` — что и когда играет, это дорожка звука. `--relative` — кадры от `[evt] night`
(сравнить ночь, начатую в разный кадр, например запёкшийся сценарий с прогоном автопилота).
"""
import re
import sys
from pathlib import Path

EVT = re.compile(r"\[evt\] (.*) f=(\d+)\s*$")


def track(path: str, aim: bool = False, relative: bool = False) -> list[tuple[int, str]]:
    rows: list[tuple[int, str]] = []
    base = 0
    for line in Path(path).read_text(errors="replace").splitlines():
        m = EVT.search(line)
        if not m:
            continue
        text, f = m[1], int(m[2])
        if relative and text.startswith("night "):
            base = f
            rows = []  # до ночи — не сравниваем
        is_aim = text.startswith("aim ")
        if is_aim != aim:
            continue
        rows.append((f, text))
    return [(f - base, t) for f, t in rows] if relative else rows


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    for f, t in track(args[0], aim="--aim" in args, relative="--relative" in args):
        print(f"{f}\t{t}")
