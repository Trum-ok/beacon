#!/usr/bin/env python3
"""Запечь прогон автопилота в сценарий ввода `src/device/video-night.ts`.

    python3 -I _raw/video/bake.py <лог render --logs с автопилотом> [--seed 42]

Автопилот (`autopilot.patch`) пишет `[bake] <f> <u> <v>` — ключевой кадр, который он сам же и
проигрывает (решение в кадре f−15 действует линейно до кадра f). Запечённый сценарий даёт ту же ночь
кадр в кадр. Подряд идущие одинаковые ключи сжимаются (линейная интерполяция между равными точками
даёт ровно то же число).
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "src/device/video-night.ts"


def main() -> None:
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    seed = 42
    if "--seed" in args:
        i = args.index("--seed")
        seed = int(args[i + 1])
        del args[i : i + 2]
    out, prefix = OUT, "VIDEO"
    if "--trailer" in args:
        # ленивая ночь трейлера (#103): своя точка входа `video/trailer.ts`, сценарий `trailer` (Digit8)
        args.remove("--trailer")
        out, prefix = ROOT / "video/trailer-night.ts", "TRAILER"
    keys = [[0, 0.0, 0.6]]  # стартовый ключ автопилота
    for line in Path(args[0]).read_text().splitlines():
        m = re.search(r"\[bake\] (\d+) (\S+) (\S+)", line)
        if m:
            keys.append([int(m[1]), float(m[2]), float(m[3])])
    if len(keys) < 2:
        sys.exit("в логе нет строк [bake] — прогон был без автопилота?")
    packed = [keys[0]]
    for i in range(1, len(keys) - 1):
        a, b, c = packed[-1], keys[i], keys[i + 1]
        if a[1:] == b[1:] == c[1:]:
            continue
        packed.append(b)
    packed.append(keys[-1])
    num = lambda x: int(x) if float(x).is_integer() else x
    rows = "\n".join("  [" + ", ".join(str(num(x)) for x in k) + "]," for k in packed)
    where = "`video` — `SCRIPTS` в `input.ts` (Digit4)" if prefix == "VIDEO" else "`trailer` — `video/trailer.ts` (Digit8)"
    out.write_text(
        "// Сгенерировано `_raw/video/bake.py` из прогона автопилота (`_raw/video/README.md`) — руками не править.\n"
        f"// Ключи прицела: [кадр от старта ночи, u, v]. Сценарий {where}.\n"
        f"export const {prefix}_SEED = {seed}\n\n"
        f"export const {prefix}_AIM: [number, number, number][] = [\n{rows}\n]\n"
    )
    print(f"{out.relative_to(ROOT)}: {len(packed)} ключей из {len(keys)}, последний кадр {keys[-1][0]}")


main()
