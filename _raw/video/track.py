#!/usr/bin/env python3
"""Дорожка для Remotion из desktop-прогона `make-flow.py`: PNG по порядку ↔ кадр приложения, события
(`[evt] …`, в т.ч. `sound …`) и наклон телефона — к номеру PNG.

    python3 -I _raw/video/track.py _raw/video/out/desktop.log [--png _raw/video/out/png]
    → _raw/video/out/track.json

Кадр PNG берётся из лога: строка `[script] #… done shot` идёт после последней `[evt] … f=<кадр>`,
нарисованного на снимке (шаги снимка и клавиш на desktop сами крутят кадры — счёт шагов врёт).
"""
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from events import EVT  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def main() -> None:
    a = sys.argv[1:]
    if not a:
        sys.exit(__doc__)
    log = Path(a[0])
    png = Path(a[a.index("--png") + 1]) if "--png" in a else ROOT / "_raw/video/out/png"
    names = sorted(p.name for p in png.glob("s*.png") if re.fullmatch(r"s\d{5}\.png", p.name))
    events: list[tuple[int, str]] = []
    shot_f: list[int] = []
    f = 0
    for line in log.read_text(errors="replace").splitlines():
        m = EVT.search(line)
        if m:
            f = int(m[2])
            events.append((f, m[1]))
        elif re.search(r"\[script\] #\d+ done shot", line):
            shot_f.append(f)
    if len(shot_f) != len(names):
        print(f"! снимков в логе {len(shot_f)}, PNG в {png}: {len(names)} — беру меньшее", file=sys.stderr)
    n = min(len(shot_f), len(names))
    names, shot_f = names[:n], shot_f[:n]
    night_f = next(f for f, t in events if t.startswith("night "))

    def png_at(f: int) -> int:
        """Номер первого PNG, на котором кадр f уже прошёл."""
        lo, hi = 0, n - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if shot_f[mid] >= f:
                hi = mid
            else:
                lo = mid + 1
        return lo

    aim_by_f = {}
    out_events = []
    for f, t in events:
        if t.startswith("aim "):
            aim_by_f[f] = {k: float(v) for k, v in (kv.split("=") for kv in t.split()[1:])}
        else:
            out_events.append({"f": f, "night": f - night_f, "png": png_at(f), "evt": t})
    track = {
        "pngDir": str(png),
        "appFps": 60,
        "nightFrame": night_f,
        "frames": [
            {"png": name, "f": f, "night": f - night_f, **({"aim": aim_by_f[f]} if f in aim_by_f else {})}
            for name, f in zip(names, shot_f)
        ],
        "events": out_events,
    }
    out = ROOT / "_raw/video/out/track.json"
    out.write_text(json.dumps(track, ensure_ascii=False, indent=1) + "\n")
    steps = sorted({b - a for a, b in zip(shot_f, shot_f[1:])})
    print(f"{out.relative_to(ROOT)}: {n} кадров (шаг {steps} кадров приложения), {len(out_events)} событий, ночь с кадра {night_f}")


main()
