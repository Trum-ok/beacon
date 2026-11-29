#!/usr/bin/env python3
"""Кадровый flow трейлера (#103): ленивая ночь `trailer` (точка входа `video/trailer.ts`, Digit8), снимки
только в окнах, которые нужны ролику, — остальное голыми `frames`. Окна считаются от `[evt] night` по
headless-прогону той же ночи (ночь кадр в кадр та же на обоих хостах):

    bash .claude/skills/lecodes/scripts/lq.sh lecodes render --entry video/trailer.ts \
        --script _raw/video/trailer-hl.flow.json --width 844 --height 390 --logs -o _raw/video/out/trailer-hl.json \
        > _raw/video/out/trailer-hl.log 2>&1                      # headless: события ночи, ~2 мин
    python3 -I _raw/video/make-trailer.py                         # → out/trailer.flow.json
    bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop --entry video/trailer.ts \
        --script _raw/video/out/trailer.flow.json --width 844 --height 390 --frames 1 \
        --out-dir _raw/video/out/trailer --logs > _raw/video/out/trailer.log 2>&1

Окна: `g-*` — геймплей как есть (UI, обычная камера), `w-*` — погода с одного ракурса без UI (сетка 2×2),
`f-*` — пролёты камерой без UI (`camera` в шаге), на рассвете — пролёты и страницы записок `notes-N.png`.
Снимок `<окно>-<k>.png`; шаг `screenshot` на desktop — 3 кадра приложения (20 снимков на игровую секунду).
Окна и пути камеры — `WINDOWS`, `CAMS` ниже; список окон с кадрами — `out/trailer.windows.json` (для prep.py).
"""
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "_raw/video/out"
SHOT = 3
SWEEP = 600  # кадров пролога `sweep` (луч к гавани) для экрана-объяснения
EVT = re.compile(r"\[evt\] (.*) f=(\d+)\s*$")

# Пути камеры: ключи (доля 0…1, глаз, куда смотрит, fov). Между ключами — плавно (smoothstep).
CAMS = {
    # залив с высоты: над маяком вперёд к гавани
    # сверху края воды видно — держим горизонт в кадре
    "high": [(0, [0, 30, 16], [0, 2, -60], 50), (1, [-4, 22, -8], [4, 0, -64], 50)],
    # маяк: облёт башни со стороны моря, издали — башня целиком
    "tower": [(0, [36, 12, -24], [0, 9, 2], 40), (1, [-30, 14, -30], [0, 9, 2], 40)],
    # деревня и гавань: низко вдоль берега
    "village": [(0, [-26, 5, -31], [-12, 2, -17], 44), (1, [2, 5, -34], [12, 2, -20], 44)],
    # к скалам: низко над водой, с правой стороны (у ворот — буи фарватера)
    # крушение крупным планом: корабль 2 о скалу 0 (x 20,6, z −62,4), подход с горизонта
    "wreck": [(0, [31.5, 3.4, -58.2], [21, 1.6, -63.5], 42), (1, [30, 3.0, -59], [21, 1.3, -63.5], 38)],
    # «room» — не путь: игровая камера фонарной комнаты, только без UI (погода, рассвет, объяснение)
}

# Окна ночи: (имя, событие-якорь, n-е вхождение, от, до — в кадрах приложения от события; путь камеры).
# Якорь `t=<с>` — секунда ночи. Окна не пересекаются (проверка ниже).
WINDOWS = [
    ("f-high", "t=0", 0, 0, 240, "high"),
    ("g-lit", "ship 1 lit", 0, -30, 150, None),
    ("f-tower", "t=9.5", 0, 0, 236, "tower"),
    ("g-dock", "ship 1 docked", 0, -150, 60, None),
    ("w-calm", "t=18", 0, 0, 300, "room"),
    ("g-wreck", "wreck", 0, -60, 160, "wreck"),
    ("f-village", "t=31", 0, 0, 200, "village"),
    ("w-fog", "t=38", 0, 0, 300, "room"),
    ("w-rain", "t=74", 0, 0, 300, "room"),
    ("g-bolt", "lightning", 1, -40, 90, None),
    ("w-storm", "lightning", 2, -60, 240, "room"),
]


def smooth(k: float) -> float:
    return k * k * (3 - 2 * k)


def cam_at(path: list, k: float) -> dict:
    for (k0, a0, l0, f0), (k1, a1, l1, f1) in zip(path, path[1:]):
        if k0 <= k <= k1:
            t = smooth((k - k0) / (k1 - k0 or 1))
            lerp = lambda a, b: [round(x + (y - x) * t, 3) for x, y in zip(a, b)]
            return {"at": lerp(a0, a1), "lookAt": lerp(l0, l1), "fov": round(f0 + (f1 - f0) * t, 2)}
    _, a, l, f = path[-1]
    return {"at": a, "lookAt": l, "fov": f}


def events(log: Path) -> list[tuple[int, str]]:
    out = []
    for line in log.read_text(errors="replace").splitlines():
        m = EVT.search(line)
        if m:
            out.append((int(m[2]), m[1]))
    return out


def main() -> None:
    ev = events(OUT / "trailer-hl.log")
    night0 = [f for f, t in ev if t.startswith("night ")][-1]  # ночь трейлера — после пролога `sweep`
    rel = [(f - night0, t) for f, t in ev if f >= night0]

    def anchor(key: str, nth: int) -> int:
        if key.startswith("t="):
            return int(float(key[2:]) * 60)
        hits = [f for f, t in rel if t.startswith(key)]
        if len(hits) <= nth:
            sys.exit(f"✗ в ночи нет события «{key}» #{nth}")
        return hits[nth]

    wins = sorted(((anchor(a, n) + d0, anchor(a, n) + d1, name, cam) for name, a, n, d0, d1, cam in WINDOWS))
    for (a0, a1, n0, _), (b0, b1, n1, _) in zip(wins, wins[1:]):
        if b0 < a1 + 4:
            sys.exit(f"✗ окна пересекаются: {n0} [{a0}, {a1}] и {n1} [{b0}, {b1}] — поправь WINDOWS")

    steps: list[dict] = [
        {"frames": 80, "expect": {"log": "[evt] intro ready"}},
        {"frames": 30},
        {"tap": "loading", "expect": {"log": "[evt] intro play"}},
        {"frames": 980, "expect": {"log": "[evt] intro end"}},
        {"frames": 20},
        # пролог экрана-объяснения: луч из комнаты плавно к гавани, без UI
        {"keyDown": "Digit9"},
        {"keyUp": "Digit9"},
        {"frames": 1, "expect": {"log": "[evt] input script sweep"}},
        {"key": "F7", "ms": 16},
    ]
    steps += [{"screenshot": f"x-sweep-{k + 1:04d}.png"} for k in range(SWEEP // SHOT)]
    steps += [
        {"key": "F7", "ms": 16},
        {"keyDown": "Digit8"},
        {"keyUp": "Digit8"},
        {"frames": 1, "expect": {"log": "[evt] night "}},
    ]
    cur = 1  # кадров ночи уже прошло (шаг после старта)
    plan = [{"name": "x-sweep", "files": [f"x-sweep-{k + 1:04d}.png" for k in range(SWEEP // SHOT)]}]

    def burst(name: str, n: int, cam: str | None) -> None:
        nonlocal cur
        fly = cam not in (None, "room")
        if cam:
            steps.append({"key": "F7", "ms": 16})
            cur += 2  # клавиша на desktop — ~2 кадра
        if fly:
            steps.append({"key": "F8", "ms": 16})  # VIDEO.outside: сцена не прячет башню и остров
            cur += 2
        files = []
        for k in range(n):
            st: dict = {"screenshot": f"{name}-{k + 1:04d}.png"}
            if fly:
                st["camera"] = cam_at(CAMS[cam], k / max(1, n - 1))
            steps.append(st)
            files.append(st["screenshot"])
            cur += SHOT + (1 if fly else 0)  # шаг с `camera` на desktop — 4 кадра
        if fly:
            steps.append({"camera": "off"})
            steps.append({"key": "F8", "ms": 16})
            cur += 3
        if cam:
            steps.append({"key": "F7", "ms": 16})
            cur += 2
        plan.append({"name": name, "files": files})

    for w0, w1, name, cam in wins:
        if w0 > cur:
            steps.append({"frames": w0 - cur})
            cur = w0
        if cur > w0 + 2:
            print(f"! окно {name} начнётся на {cur - w0} кадров позже")
        burst(name, max(1, (w1 - w0) // (SHOT + 1 if cam not in (None, "room") else SHOT)), cam)

    # рассвет: ждём итог и пролёт финала, пролёты без UI, потом записки по страницам
    dawn = anchor("dawn ", 0)
    if dawn > cur:
        steps.append({"frames": dawn - cur})
        cur = dawn
    # страниц на рассвете — записки и журнал смотрителя (в video-night: notes=12 → n=13)
    m = re.search(r"\[ai\] dawn notes=(\d+)", (OUT / "trailer-hl.log").read_text(errors="replace"))
    notes = int(m[1]) + 1 if m else 0
    # рассвет одним планом: родной пролёт финала (`finale fly` → `finale land`) из комнаты к пейзажу, без UI
    land = anchor("finale land", 0)
    burst("d-dawn", (land - dawn + 90) // SHOT, "room")
    steps.append({"frames": 30, "expect": {"node": "dawn-note-0"}})
    files = []
    steps.append({"frames": 30, "screenshot": "notes-0.png"})
    files.append("notes-0.png")
    total = notes or 12
    for i in range(1, total):
        steps.append({"tap": "dawn-next", "expect": {"log": f"[evt] page i={i}"}})
        steps.append({"frames": 45, "screenshot": f"notes-{i}.png"})
        files.append(f"notes-{i}.png")
    plan.append({"name": "notes", "files": files})

    flow = {"name": "video-trailer-frames", "width": 844, "height": 390, "steps": steps}
    (OUT / "trailer.flow.json").write_text(json.dumps(flow, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")
    (OUT / "trailer.windows.json").write_text(json.dumps(plan, ensure_ascii=False, indent=1))
    shots = sum(len(p["files"]) for p in plan)
    print(f"out/trailer.flow.json: {len(steps)} шагов, {shots} снимков; окна: " + ", ".join(f"{n}@{a / 60:.1f}с" for a, _, n, _ in wins))


main()
