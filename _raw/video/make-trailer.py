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
`f-bay` — один пролёт камерой без UI (`camera` в шаге), `g-crank` — завод рукояти сценарием (UI видно;
палец — по `[evt] crank touch x= y=` в логе desktop), на рассвете — пролёты и страницы записок `notes-N.png`.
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

# Пути камеры: ключи (доля 0…1, глаз, куда смотрит, fov). Два ключа — smoothstep; больше — сплайн Эрмита с
# касательными Катмулла–Рома по долям ключей (непрерывная скорость на стыках), на концах скорость 0 —
# пролёт сам трогается и садится. Доли ключей — примерно по длине пути, чтобы скорость была ровной.
CAMS = {
    # один пролёт (~13 с): высоко над маяком вперёд к горизонту (горизонт в кадре) → дугой над морем вправо,
    # взгляд разворачивается к башне → облёт башни со стороны моря справа налево, башня целиком → тем же ходом
    # вниз над гаванью и низко над водой вдоль берега мимо левой деревни (дома x −8…−26, z ≈ −18; ближе
    # z ≈ −31 дома во весь кадр). Без разворотов
    # пути — ход всё время в одну сторону, поворачивает только взгляд
    "bay": [
        (0.00, [0, 30, 16], [0, 2, -60], 50),
        (0.17, [8, 25, -14], [6, 1, -66], 50),
        (0.34, [34, 16, -32], [4, 6, -16], 46),
        (0.52, [24, 13, -44], [0, 8, 2], 40),
        (0.68, [2, 10, -48], [0, 7, 2], 40),
        (0.84, [-8, 7, -45], [-12, 2, -20], 44),
        (1.00, [-28, 7, -43], [-20, 2, -18], 44),
    ],
    # к скалам: низко над водой, с правой стороны (у ворот — буи фарватера)
    # крушение крупным планом: корабль 2 о скалу 0 (x 20,6, z −62,4), подход с горизонта
    "wreck": [(0, [31.5, 3.4, -58.2], [21, 1.6, -63.5], 42), (1, [30, 3.0, -59], [21, 1.3, -63.5], 38)],
    # «room» — не путь: игровая камера фонарной комнаты, только без UI (погода, рассвет, объяснение)
}

# Окна ночи: (имя, событие-якорь, n-е вхождение, от, до — в кадрах приложения от события; путь камеры).
# Якорь `t=<с>` — секунда ночи. Окна не пересекаются (проверка ниже).
WINDOWS = [
    ("g-lit", "ship 1 lit", 0, -30, 150, None),
    ("g-dock", "ship 1 docked", 0, -150, 60, None),
    ("w-calm", "t=18", 0, 0, 300, "room"),
    ("g-wreck", "wreck", 0, -60, 160, "wreck"),
    ("w-fog", "t=30.2", 0, 0, 300, "room"),
    # один пролёт в тумане (крушение корабля 3 — под ним, не в кадре): 210 снимков по 4 кадра — 14 с
    # игрового времени (prep.py играет пролёты по 15 снимков/с)
    ("f-bay", "t=35.5", 0, 0, 840, "bay"),
    # рукоять (`cranks` сценария `trailer`): лампа садится с кадра 2760, свайп 48 кадров с `crank touch` #0,
    # окно — 1 с до жеста и 1,5 с после вспышки; UI и игровая камера
    ("g-crank", "crank touch", 0, -60, 48 + 90, None),
    ("w-rain", "t=74", 0, 0, 300, "room"),
    ("g-bolt", "lightning", 1, -40, 90, None),
    ("w-storm", "lightning", 2, -60, 240, "room"),
]


def smooth(k: float) -> float:
    return k * k * (3 - 2 * k)


def spline(ts: list[float], ps: list[list[float]], k: float) -> list[float]:
    """Эрмит по ключам (ts, ps): касательные Катмулла–Рома с учётом неравных долей, на концах — 0."""
    n = len(ts)
    i = max(0, min(n - 2, next((j for j in range(n - 1) if k <= ts[j + 1]), n - 2)))
    h = ts[i + 1] - ts[i] or 1
    s = max(0.0, min(1.0, (k - ts[i]) / h))

    def tan(j: int) -> list[float]:
        if j == 0 or j == n - 1:
            return [0.0] * len(ps[j])
        return [(b - a) / (ts[j + 1] - ts[j - 1]) for a, b in zip(ps[j - 1], ps[j + 1])]

    m0, m1 = tan(i), tan(i + 1)
    h00, h10, h01, h11 = 2 * s**3 - 3 * s**2 + 1, s**3 - 2 * s**2 + s, -2 * s**3 + 3 * s**2, s**3 - s**2
    return [h00 * p0 + h10 * h * a + h01 * p1 + h11 * h * b for p0, p1, a, b in zip(ps[i], ps[i + 1], m0, m1)]


RAMP = 0.1  # доля пролёта на разгон и на торможение
TURN_M = 0.25  # м пути, равные 1° поворота взгляда, — в «длине» пролёта


def ease(k: float) -> float:
    """Ход по пути: разгон за `RAMP` (скорость по sin²), ровно, торможение за `RAMP`."""
    n = 2000
    v = lambda x: min(1.0, math.sin(min(x, 1 - x) / RAMP * math.pi / 2) ** 2 if min(x, 1 - x) < RAMP else 1.0)
    xs = [i / n for i in range(n + 1)]
    acc = [0.0]
    for a, b in zip(xs, xs[1:]):
        acc.append(acc[-1] + (v(a) + v(b)) / 2)
    i = min(n - 1, int(k * n))
    return (acc[i] + (acc[i + 1] - acc[i]) * (k * n - i)) / acc[-1]


def arc_table(path: list, n: int = 2000) -> tuple[list[float], list[float]]:
    """Параметр сплайна ↔ доля «длины» пролёта (путь глаза + поворот взгляда): ровная скорость при любых долях ключей."""
    ts = [p[0] for p in path]
    us = [i / n for i in range(n + 1)]
    pts = [(spline(ts, [p[1] for p in path], u), spline(ts, [p[2] for p in path], u)) for u in us]

    def look(a: list[float], l: list[float]) -> list[float]:
        d = [y - x for x, y in zip(a, l)]
        m = math.hypot(*d) or 1
        return [x / m for x in d]

    acc = [0.0]
    for (a0, l0), (a1, l1) in zip(pts, pts[1:]):
        dot = max(-1.0, min(1.0, sum(x * y for x, y in zip(look(a0, l0), look(a1, l1)))))
        acc.append(acc[-1] + math.dist(a0, a1) + TURN_M * math.degrees(math.acos(dot)))
    return us, [c / acc[-1] for c in acc]


ARCS: dict[int, tuple[list[float], list[float]]] = {}


def cam_at(path: list, k: float) -> dict:
    if len(path) > 2:
        ts = [p[0] for p in path]
        if id(path) not in ARCS:
            ARCS[id(path)] = arc_table(path)
        us, cs = ARCS[id(path)]
        q = ease(k)
        j = max(0, min(len(cs) - 2, next((i for i in range(len(cs) - 1) if cs[i + 1] >= q), len(cs) - 2)))
        u = us[j] + (us[j + 1] - us[j]) * ((q - cs[j]) / ((cs[j + 1] - cs[j]) or 1))
        r = lambda v, d=3: [round(x, d) for x in v]
        return {
            "at": r(spline(ts, [p[1] for p in path], u)),
            "lookAt": r(spline(ts, [p[2] for p in path], u)),
            "fov": round(spline(ts, [[p[3]] for p in path], u)[0], 2),
        }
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
