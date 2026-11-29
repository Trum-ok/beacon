#!/usr/bin/env python3
"""Расписание ролика для Remotion (#103): из логов desktop-съёмки мостика и ночи — какой снимок игры в каком
кадре ролика, звук по `[evt] sound …`, титры, наклон телефона. Пишет `plan.json` и раскладывает `public/`
(ссылки на кадры, звуки, шрифты) в папке сборки.

    python3 -I _raw/video/remotion/prep.py <папка сборки>      # зовёт render.sh

Нарезка ночи — по событиям игры (`SEGMENTS`): участок «от события до события» со своей скоростью; снимков
20 на игровую секунду, скорость 2 — каждый третий кадр ролика пропускает снимок, перерендер не нужен.
Разовые звуки из пропущенных кусков выпадают, петли (море, музыка, дождь) играют в обычной скорости.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "_raw/video/out"
FPS = 30
RATE = 20  # снимков на игровую секунду (шаг screenshot на desktop = 3 кадра приложения при 60 к/с)
W, H, GAME_H = 1920, 1080, 888
CARD = 4 * FPS
EVT = re.compile(r"\[evt\] (.*) f=(\d+)\s*$")
SHOT = re.compile(r"\[script\] #\d+ done shot")

# Ночь: (от события, сдвиг в снимках, до события, сдвиг, скорость). Событие — начало строки `[evt] …`.
SEGMENTS = [
    ("night 777", 0, "ship 1 lit", 70, 1.0),  # наклон — луч ведёт корабль
    ("ship 1 lit", 70, "ship 1 docked", 25, 3.0),  # корабль в гавань, колокол
    ("wreck 2", -70, "lifeboat 2", 70, 1.0),  # гудок, скала, шлюпка
    ("lifeboat 2", 70, "stage fog", 120, 4.0),  # туман: скалы только в луче
    ("stage fog", 120, "stage rain", 140, 5.0),  # дождь: течение сносит
    ("stage rain", 140, "lightning", -40, 6.0),  # к шторму
    ("lightning", -40, "lightning", 70, 1.0),  # молния показывает залив
    ("lightning", 70, "dawn", 0, 6.0),  # к рассвету
    ("dawn", 0, "page i=1", 60, 1.4),  # «спасено N из M», записки
]

# Титры: (источник и событие, сдвиг в кадрах ролика, длина, текст, вид).
TITLES = [
    ("bridge", "intro play", 18, 105, "Ночь. Туман. Курс — на ощупь", "big"),
    ("night", "night 777", 30, 150, "наклон телефона → луч · device.motion", "tech"),
    ("night", "wreck 2", 0, 120, "крушение без жертв — команда в шлюпке", "tech"),
    ("night", "lightning", 0, 90, "молния на миг показывает весь залив", "tech"),
    ("night", "dawn", 20, 160, "записки капитанов пишет ИИ · ai.send", "tech"),
]
TAIL = [("bridge", "кадры — рендер самого приложения на LeCodes")]


def catalog() -> dict[str, tuple[str, float]]:
    """id звука → (файл в assets/audio, громкость) из `src/audio/catalog.ts`."""
    out = {}
    text = (ROOT / "src/audio/catalog.ts").read_text()
    for m in re.finditer(r'"?([\w-]+)"?: \{ src: asset\("\.\./\.\./assets/audio/([^"]+)"\), volume: ([\d.]+)', text):
        out[m[1]] = (m[2], float(m[3]))
    return out


def parse(log: Path) -> tuple[list[int], list[tuple[int, str]]]:
    """Кадр приложения каждого снимка по порядку и события `(f, текст)`."""
    shots, events, f = [], [], 0
    for line in log.read_text(errors="replace").splitlines():
        m = EVT.search(line)
        if m:
            f = int(m[2])
            events.append((f, m[1]))
        elif SHOT.search(line):
            shots.append(f)
    return shots, events


def first_shot(shots: list[int], f: int) -> int:
    for i, s in enumerate(shots):
        if s >= f:
            return i
    return len(shots) - 1


def main() -> None:
    build = Path(sys.argv[1])
    pub = build / "public"
    pub.mkdir(parents=True, exist_ok=True)
    for name, src in [("bridge", OUT / "bridge"), ("night", OUT / "night"), ("audio", ROOT / "assets/audio"), ("fonts", ROOT / "assets/fonts")]:
        link = pub / name
        if link.is_symlink() or link.exists():
            link.unlink()
        link.symlink_to(src)
    cat = catalog()

    src = {}
    for name, prefix in [("bridge", "b"), ("night", "n")]:
        shots, events = parse(OUT / f"{name}.log")
        n = len(list((OUT / name).glob(prefix + "*.png")))
        shots = shots[:n]
        src[name] = {"shots": shots, "events": events, "prefix": prefix}

    def ev(name: str, key: str, nth: int = 0) -> int:
        hits = [f for f, t in src[name]["events"] if t.startswith(key)]
        if not hits:
            sys.exit(f"✗ в логе {name} нет события «{key}»")
        return hits[min(nth, len(hits) - 1)]

    aims = {}
    for f, t in src["night"]["events"]:
        if t.startswith("aim "):
            kv = dict(x.split("=") for x in t.split()[1:])
            aims[f] = (float(kv["yaw"]), float(kv["pitch"]))

    # кадры ролика: (источник, индекс снимка)
    # мостик в реальном времени: 20 снимков/с → 30 к/с
    frames: list[tuple[str, int]] = [("bridge", int(k * RATE / FPS)) for k in range(int(len(src["bridge"]["shots"]) * FPS / RATE))]
    ns = src["night"]["shots"]
    for a, da, b, db, speed in SEGMENTS:
        i0 = first_shot(ns, ev("night", a)) + da
        i1 = first_shot(ns, ev("night", b)) + db
        pos = float(max(0, i0))
        while pos < min(i1, len(ns)):
            frames.append(("night", int(pos)))
            pos += speed * RATE / FPS

    def out_frame(name: str, f: int, edge: bool) -> int | None:
        """Первый кадр ролика источника `name`, где кадр приложения уже ≥ f; `edge` — до первого кадра
        источника — его начало (петли), иначе None."""
        first = None
        for k, (s, i) in enumerate(frames):
            if s != name:
                continue
            if first is None:
                first = k
                if src[name]["shots"][i] > f + 3 * RATE:
                    return first if edge else None
            if src[name]["shots"][i] >= f:
                return k
        return None

    def last_frame(name: str) -> int:
        return max(k for k, (s, _) in enumerate(frames) if s == name) + 1

    once, loops = [], []
    for name in ("bridge", "night"):
        open_loops: dict[str, tuple[int, float]] = {}
        end = last_frame(name)
        for f, t in src[name]["events"]:
            p = t.split()
            if p[0] != "sound" or len(p) < 3:
                continue
            kind, sid = p[1], p[2]
            if sid not in cat:
                continue
            file, vol = cat[sid]
            if kind == "once":
                k = out_frame(name, f, False)
                if k is not None:
                    once.append({"at": k, "file": "audio/" + file, "volume": vol})
            elif kind in ("loop", "stop", "volume"):
                k = out_frame(name, f, True)
                k = end if k is None else k
                if sid in open_loops:
                    k0, v0 = open_loops.pop(sid)
                    if k > k0:
                        loops.append({"from": k0, "to": k, "file": "audio/" + file, "volume": v0})
                level = vol if kind == "loop" else (vol * float(p[3]) if kind == "volume" and len(p) > 3 else 0)
                if level > 0:
                    open_loops[sid] = (k, level)
        for sid, (k0, v0) in open_loops.items():
            loops.append({"from": k0, "to": end, "file": "audio/" + cat[sid][0], "volume": v0})

    titles = []
    for name, key, off, dur, text, kind in TITLES:
        k = out_frame(name, ev(name, key), False)
        if k is not None:
            titles.append({"from": k + off, "to": k + off + dur, "text": text, "kind": kind})
    for name, text in TAIL:
        e = last_frame("night")
        titles.append({"from": e - 150, "to": e, "text": text, "kind": "tech"})

    dawn_f = ev("night", "dawn")
    aim_f = sorted(aims)

    def shot(name: str, i: int) -> dict:
        """Снимок кадра ролика; ночью до рассвета — телефон с последним наклоном из сценария."""
        d = {"src": f"{name}/{src[name]['prefix']}{i + 1:05d}.png"}
        if name == "night":
            f = src[name]["shots"][i]
            a = [g for g in aim_f if g <= f]
            if a and f < dawn_f:
                d["phone"] = aims[a[-1]]
        return d

    plan = {
        "fps": FPS, "width": W, "height": H, "gameH": GAME_H, "card": CARD,
        "frames": [shot(s, i) for s, i in frames],
        "once": once, "loops": loops, "titles": titles,
    }
    (build / "src/plan.json").write_text(json.dumps(plan, ensure_ascii=False))
    secs = (len(frames) + CARD) / FPS
    print(f"plan.json: {len(frames)} кадров + карточка = {secs:.1f} с; звуков {len(once)}, петель {len(loops)}, титров {len(titles)}")


main()
