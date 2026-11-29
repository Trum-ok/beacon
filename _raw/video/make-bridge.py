#!/usr/bin/env python3
"""Плотный flow для сцены мостика (#103): пролог из рубки (точка входа `video/bridge.ts`) — от темноты
до выхода из рубки (`b*.png`), потом общий план камерой ролика к фонарю (`e*.png`); перед ним — заставка
(`l*.png`, загрузка без подсказок).

    python3 -I _raw/video/make-bridge.py
    bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --entry video/bridge.ts \
        --script _raw/video/out/bridge.flow.json --width 844 --height 390 --frames 1 \
        --out-dir _raw/video/out/bridge --logs > _raw/video/out/bridge.log 2>&1
    ffmpeg -y -framerate 20 -i _raw/video/out/bridge/b%05d.png -c:v libx264 -pix_fmt yuv420p \
        -crf 18 _raw/video/out/bridge.mp4

Как в `make-flow.py`: шаг `screenshot` на desktop съедает 3 кадра приложения — 20 снимков на игровую
секунду (20 к/с — реальное время); шаг с `camera` — 4 кадра (15 снимков на секунду).
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PROLOGUE = 960  # 16 с пролога (`DURATION` в src/scene/intro.ts) при 60 к/с
SHOT = 3
LOAD = (30, 110)  # снимков загрузки: до `intro ready` и после (маяк на мысу тёмный, потом загорается), 20 на секунду
EXIT = 10600  # мс пролога: до выхода из рубки — из рубки (b*.png), дальше — общий план камерой ролика
# Общий план вместо пролёта за чайкой: от моря мимо деревни и гавани к горящему маяку, в фонарную комнату.
# Ключи (доля, глаз, куда смотрит, fov), между ключами — smoothstep; шаг с `camera` на desktop — 4 кадра.
FLY = [
    (0.0, [-44, 13, -84], [-4, 7, -12], 44),
    (0.5, [-26, 10, -44], [2, 9, -4], 44),
    (1.0, [-5, 15.5, -12], [0, 14, 0], 50),
]


def main() -> None:
    out = ROOT / "_raw/video/out/bridge.flow.json"
    # заставка трейлера: загрузка без подсказок (`VIDEO.quiet`) — шкала, потом знак загорается; `l*.png`
    steps: list[dict] = [{"frames": 1, "expect": {"log": "[evt] intro bridge"}}]
    steps += [{"screenshot": "l%05d.png" % i} for i in range(1, LOAD[0] + 1)]
    steps.append({"frames": 1, "expect": {"log": "[evt] intro ready"}})
    steps += [{"screenshot": "l%05d.png" % i} for i in range(LOAD[0] + 1, LOAD[0] + LOAD[1] + 1)]
    steps.append({"tap": "loading", "expect": {"log": "[evt] intro play"}})
    shots = EXIT * 60 // 1000 // SHOT
    for i in range(1, shots + 1):
        steps.append({"screenshot": "b%05d.png" % i})
    # общий план: сцена не прячет башню (`VIDEO.outside`, F8), снимки `e*.png`
    steps.append({"key": "F8", "ms": 16, "expect": {"log": "[evt] video outside on"}})
    n = (PROLOGUE - EXIT * 60 // 1000) // (SHOT + 1)
    for i in range(n):
        k = i / max(1, n - 1)
        for (k0, a0, l0, f0), (k1, a1, l1, f1) in zip(FLY, FLY[1:]):
            if k0 <= k <= k1:
                t = (k - k0) / (k1 - k0)
                t = t * t * (3 - 2 * t)
                lerp = lambda a, b: [round(x + (y - x) * t, 3) for x, y in zip(a, b)]
                cam = {"at": lerp(a0, a1), "lookAt": lerp(l0, l1), "fov": round(f0 + (f1 - f0) * t, 2)}
                break
        steps.append({"camera": cam, "screenshot": "e%05d.png" % (i + 1)})
    steps.append({"camera": "off"})
    flow = {"name": "video-bridge-frames", "width": 844, "height": 390, "steps": steps}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(flow, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    print(f"{out.relative_to(ROOT)}: {len(steps)} шагов, {shots} кадров")


main()
