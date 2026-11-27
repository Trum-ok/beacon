#!/usr/bin/env python3
"""Детерминизм видео-ночи: два прогона `tests/video-night.flow.json` (headless, сид 42) дают ту же
последовательность `[evt] …` с теми же `f=` — и события, и дорожку прицела `[evt] aim`.

    python3 -I _raw/video/determinism.py                       # два headless-прогона, ~10 с
    python3 -I _raw/video/determinism.py --desktop <лог>       # + сверить ночь desktop-прогона
                                                               #   (кадры от `[evt] night`)

Выход 0 — совпало; 1 — первое расхождение напечатано. Логи — `_raw/video/out/run{1,2}.log`.
"""
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from events import track  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "_raw/video/out"
FLOW = "tests/video-night.flow.json"


def run(n: int) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    log = OUT / f"run{n}.log"
    with log.open("w") as fh:
        r = subprocess.run(
            ["lecodes", "render", "--script", FLOW, "--width", "844", "--height", "390",
             "--out-dir", str(OUT / f"run{n}"), "--logs"],
            cwd=ROOT, stdout=fh, stderr=subprocess.STDOUT, env={**__import__("os").environ, "LECODES_YES": "1"},
        )
    if r.returncode != 0:
        sys.exit(f"✗ прогон {n} упал (код {r.returncode}), лог: {log}")
    return log


def compare(name: str, a: list, b: list) -> bool:
    for i, (x, y) in enumerate(zip(a, b)):
        if x != y:
            print(f"✗ {name}: расхождение в строке {i + 1}:\n  {x}\n  {y}")
            return False
    if len(a) != len(b):
        print(f"✗ {name}: длина {len(a)} ≠ {len(b)}")
        return False
    print(f"✓ {name}: {len(a)} строк совпали")
    return True


def main() -> None:
    a, b = run(1), run(2)
    ok = compare("события", track(str(a)), track(str(b)))
    ok = compare("прицел (aim)", track(str(a), aim=True), track(str(b), aim=True)) and ok
    if "--desktop" in sys.argv:
        d = sys.argv[sys.argv.index("--desktop") + 1]
        # desktop — свой хост: кадры до ночи другие (вступление по реальному времени, шаги клавиш),
        # ночь — кадр в кадр от `[evt] night`; сверяем, пока desktop-прогон не кончился
        h = [r for r in track(str(a), relative=True) if not r[1].startswith(("input ", "sound unlock"))]
        dk = [r for r in track(d, relative=True) if not r[1].startswith(("input ", "sound unlock"))]
        last = min(h[-1][0], dk[-1][0])
        ok = compare("ночь headless ↔ desktop", [r for r in h if r[0] <= last], [r for r in dk if r[0] <= last]) and ok
    sys.exit(0 if ok else 1)


main()
