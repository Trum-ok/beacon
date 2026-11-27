#!/usr/bin/env python3
"""Плотный flow для кадров ролика: вступление → экран старта → сценарий `video` (Digit4, сид 42) →
ночь → рассвет с записками, скриншот подряд.

    python3 -I _raw/video/make-flow.py [--every 3] [--night 11300]
    lecodes render --desktop --script _raw/video/out/frames.flow.json --width 844 --height 390 \
        --out-dir _raw/video/out/png --logs > _raw/video/out/desktop.log 2>&1
    python3 -I _raw/video/track.py _raw/video/out/desktop.log      # → _raw/video/out/track.json

На desktop каждый шаг со `screenshot` сам прокручивает 3 кадра приложения (два кадра «осесть» + кадр
снимка; `settle: 0` не помогает), поэтому шаг — голый `screenshot`: кадр каждые 3 кадра приложения =
20 кадров на игровую секунду (ролик 20 к/с — в реальном времени, 30 к/с — ночь в 1,5 раза быстрее).
`--every N` (> 3) — реже: перед снимком `frames: N − 3`. Какой кадр приложения на каком PNG — не
из счёта шагов, а из лога этого прогона (`track.py`: `[script] #… done shot` после `[evt] … f=`).
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INTRO = 361  # кадров приложения до Digit4: вступление (~265) + экран старта (как в tests/video-night.flow.json)
NIGHT = 11300  # кадров после Digit4: рассвет ~10675-й кадр ночи + ~10 с итога и записок на экране
SHOT = 3  # столько кадров приложения съедает шаг `screenshot` на desktop


def arg(name: str, default: str) -> str:
    a = sys.argv[1:]
    return a[a.index(name) + 1] if name in a else default


def main() -> None:
    every = max(SHOT, int(arg("--every", str(SHOT))))
    night = int(arg("--night", str(NIGHT)))
    out = ROOT / "_raw/video/out/frames.flow.json"
    steps: list[dict] = [{"frames": 1, "expect": {"log": "[evt] intro play"}}]
    shots = 0

    def shoot(frames: int) -> None:
        nonlocal shots
        for _ in range(frames // every):
            if every > SHOT:
                steps.append({"frames": every - SHOT})
            shots += 1
            steps.append({"screenshot": "s%05d.png" % shots})

    shoot(INTRO)
    steps.append({"keyDown": "Digit4"})
    steps.append({"keyUp": "Digit4"})
    shoot(night)
    flow = {"name": "video-frames", "width": 844, "height": 390, "steps": steps}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(flow, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    print(f"{out.relative_to(ROOT)}: {len(steps)} шагов, {shots} кадров (каждые {every} кадров приложения)")


main()
