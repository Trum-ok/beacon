#!/usr/bin/env python3
"""Плотный flow для сцены мостика (#103): пролог из рубки (точка входа `video/bridge.ts`) — от темноты
до фонарной комнаты, скриншот подряд.

    python3 -I _raw/video/make-bridge.py
    bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --entry video/bridge.ts \
        --script _raw/video/out/bridge.flow.json --width 844 --height 390 --frames 1 \
        --out-dir _raw/video/out/bridge --logs > _raw/video/out/bridge.log 2>&1
    ffmpeg -y -framerate 20 -i _raw/video/out/bridge/b%05d.png -c:v libx264 -pix_fmt yuv420p \
        -crf 18 _raw/video/out/bridge.mp4

Как в `make-flow.py`: шаг `screenshot` на desktop съедает 3 кадра приложения — 20 снимков на игровую
секунду (20 к/с — реальное время). Пролог 16 с + `TAIL` кадров в комнате.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROLOGUE = 960  # 16 с пролога (`DURATION` в src/scene/intro.ts) при 60 к/с
TAIL = 60  # в комнате: камера встаёт на план ночи
SHOT = 3
LOAD = (50, 70)  # снимков загрузки: до `intro ready` (шкала идёт) и после (знак горит), 20 на секунду


def main() -> None:
    out = ROOT / "_raw/video/out/bridge.flow.json"
    # заставка трейлера: загрузка без подсказок (`VIDEO.quiet`) — шкала, потом знак загорается; `l*.png`
    steps: list[dict] = [{"frames": 1, "expect": {"log": "[evt] intro bridge"}}]
    steps += [{"screenshot": "l%05d.png" % i} for i in range(1, LOAD[0] + 1)]
    steps.append({"frames": 1, "expect": {"log": "[evt] intro ready"}})
    steps += [{"screenshot": "l%05d.png" % i} for i in range(LOAD[0] + 1, LOAD[0] + LOAD[1] + 1)]
    steps.append({"tap": "loading", "expect": {"log": "[evt] intro play"}})
    shots = (PROLOGUE + TAIL) // SHOT
    for i in range(1, shots + 1):
        steps.append({"screenshot": "b%05d.png" % i})
    flow = {"name": "video-bridge-frames", "width": 844, "height": 390, "steps": steps}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(flow, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    print(f"{out.relative_to(ROOT)}: {len(steps)} шагов, {shots} кадров")


main()
