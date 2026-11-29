#!/usr/bin/env python3
"""Плотный flow ночи для ролика из самого теста `tests/video-night.flow.json`: каждый шаг `frames: N`
раскладывается на снимки подряд (шаг `screenshot` на desktop съедает 3 кадра приложения — 20 снимков на
игровую секунду), остаток кадров — голым `frames`; ожидания, тапы, клавиши и протяжки — как в тесте.
Так кадры ролика всегда идут по проверенному сценарию (заменяет устаревший `make-flow.py`).

    python3 -I _raw/video/make-night.py
    bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop \
        --script _raw/video/out/night.flow.json --width 844 --height 390 --frames 1 \
        --out-dir _raw/video/out/night --logs > _raw/video/out/night.log 2>&1      # ~12 мин

В логе `[script] #… done shot` после `[evt] … f=` — какой кадр приложения на каком PNG.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SHOT = 3


def main() -> None:
    src = json.loads((ROOT / "tests/video-night.flow.json").read_text())
    steps: list[dict] = []
    shots = 0
    for st in src["steps"]:
        st = {k: v for k, v in st.items() if k != "screenshot"}
        n = st.pop("frames", 0)
        if n < SHOT:
            if n:
                st["frames"] = n
            if st:
                steps.append(st)
            continue
        k, rest = divmod(n, SHOT)
        for i in range(k):
            shots += 1
            step: dict = {"screenshot": "n%05d.png" % shots}
            if i == k - 1 and not rest:
                step.update(st)
            steps.append(step)
        if rest:
            steps.append({"frames": rest, **st})
    flow = {"name": "video-night-frames", "width": src["width"], "height": src["height"], "steps": steps}
    out = ROOT / "_raw/video/out/night.flow.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(flow, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    print(f"{out.relative_to(ROOT)}: {len(steps)} шагов, {shots} снимков")


main()
