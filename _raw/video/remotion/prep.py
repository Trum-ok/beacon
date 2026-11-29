#!/usr/bin/env python3
"""Расписание трейлера для Remotion (#103): сцены из кадров desktop-съёмки — заставка и мостик
(`make-bridge.py` → `out/bridge/`, `l*.png` и `b*.png`), окна ленивой ночи (`make-trailer.py` →
`out/trailer/`, список окон `out/trailer.windows.json`). Пишет `plan.json` и раскладывает `public/`
(ссылки на кадры, звуки, шрифты) в папке сборки.

    python3 -I _raw/video/remotion/prep.py <папка сборки>      # зовёт render.sh

Порядок сцен — `CUT`; снимков 20 на игровую секунду, ролик 30 к/с: скорость 1 — реальное время. Звук:
разовые по `[evt] sound once …` внутри окна, фон — петли на сцену и подложка музыки темы.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "_raw/video/out"
FPS = 30
RATE = 20  # снимков на игровую секунду
W, H = 1920, 1080
EVT = re.compile(r"\[evt\] (.*) f=(\d+)\s*$")
SHOT = re.compile(r"\[script\] #\d+ done shot")

# Записки: какие страницы рассвета (`notes-N.png`) — три вида, и где на кадре 844×390 сама записка.
NOTE_PICK = [("notes-1.png", "судовой журнал"), ("notes-6.png", "телеграмма"), ("notes-9.png", "рисунок юнги")]
NOTE_CROP = (36, 72, 330, 232)

LINES = [
    "Маяк · ночь у залива",
    "Ты — смотритель маяка. Телефон в руках — его фонарь",
    "Наклоняй телефон — луч скользит по ночному заливу",
    "Корабли идут на свет. Проведи их в гавань до рассвета",
]
WEATHER = [
    ("w-calm", "тихо", "корабли идут на свет"),
    ("w-fog", "туман", "скалы видно только в луче"),
    ("w-rain", "дождь", "течение сносит корабли"),
    ("w-storm", "шторм", "молния на миг показывает залив"),
]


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


def main() -> None:
    build = Path(sys.argv[1])
    pub = build / "public"
    pub.mkdir(parents=True, exist_ok=True)
    for name, src in [("bridge", OUT / "bridge"), ("trailer", OUT / "trailer"), ("audio", ROOT / "assets/audio"), ("fonts", ROOT / "assets/fonts")]:
        link = pub / name
        if link.is_symlink() or link.exists():
            link.unlink()
        link.symlink_to(src)
    cat = catalog()
    snd = lambda sid: "audio/" + cat[sid][0]
    vol = lambda sid: cat[sid][1]

    # ── источники: мостик и окна ночи с кадром приложения на каждый снимок ──
    b_shots, b_events = parse(OUT / "bridge.log")
    load = sorted(p.name for p in (OUT / "bridge").glob("l*.png"))
    bridge = sorted(p.name for p in (OUT / "bridge").glob("b*.png"))
    # общий план к фонарю, 15 снимков/с; последние кадры — камера влетает в засвет фонаря, режем
    est = sorted(p.name for p in (OUT / "bridge").glob("e*.png"))[:69]
    b_app = b_shots[len(load):len(load) + len(bridge)]
    # первые снимки мостика — игра растворяет загрузку через светлую вспышку (до 75 % яркости): режем,
    # склейка встык с тёмной рубкой
    BRIDGE_CUT = 22
    bridge, b_app = bridge[BRIDGE_CUT:], b_app[BRIDGE_CUT:]
    t_shots, t_events = parse(OUT / "trailer.log")
    wins = json.loads((OUT / "trailer.windows.json").read_text())
    win: dict[str, dict] = {}
    k = 0
    for w in wins:
        n = len(w["files"])
        win[w["name"]] = {"files": ["trailer/" + f for f in w["files"]], "app": t_shots[k:k + n]}
        k += n
    aims = sorted((f, (float(kv["yaw"]), float(kv["pitch"]))) for f, t in t_events if t.startswith("aim ")
                  for kv in [dict(x.split("=") for x in t.split()[1:])])
    saved = next((t for _, t in t_events if t.startswith("dawn saved=")), "dawn saved=? of=?")
    sv, of = re.search(r"saved=(\S+) of=(\S+)", saved).groups()

    segs: list[dict] = []
    once: list[dict] = []
    loops: list[dict] = []
    titles: list[dict] = []
    at = 0

    def take(files: list[str], length: int, speed: float = 1.0) -> list[str]:
        return [files[min(len(files) - 1, int(i * speed * RATE / FPS))] for i in range(length)]

    def rt(n: int, speed: float = 1.0) -> int:
        """Кадров ролика на `n` снимков при скорости `speed`."""
        return int(n * FPS / RATE / speed)

    def sounds(events: list[tuple[int, str]], app: list[int], start: int, speed: float = 1.0) -> None:
        """Разовые звуки событий, попавших в снимки `app`, — на кадры ролика от `start`."""
        if not app:
            return
        for f, t in events:
            p = t.split()
            if p[0] != "sound" or len(p) < 3 or p[1] != "once" or p[2] not in cat:
                continue
            if app[0] <= f <= app[-1]:
                i = next(j for j, a in enumerate(app) if a >= f)
                once.append({"at": start + rt(i, speed), "file": snd(p[2]), "volume": vol(p[2])})

    def shots(files: list[str], length: int, speed: float = 1.0, **extra) -> dict:
        nonlocal at
        s = {"t": "shots", "at": at, "len": length, "frames": take(files, length, speed), **extra}
        segs.append(s)
        at += length
        return s

    # 1. заставка — загрузка без подсказок
    shots(["bridge/" + f for f in load], rt(len(load)))
    # 2. мостик — до выхода из рубки, потом общий план камерой к фонарю (вместо пролёта за чайкой)
    b0 = at
    shots(["bridge/" + f for f in bridge], rt(len(bridge)))
    shots(["bridge/" + f for f in est], rt(len(est), 0.75), 0.75)
    loops.append({"from": b0, "to": at, "file": snd("ambient-sea"), "volume": vol("ambient-sea") * 0.8})
    sounds(b_events, b_app, b0)
    play = next((i for i, a in enumerate(b_app) if a >= next(f for f, t in b_events if t.startswith("intro play"))), 0)
    titles.append({"from": b0 + rt(play) + 18, "to": b0 + rt(play) + 120, "text": "Ночь. Туман. Курс — на ощупь", "kind": "big"})
    music0 = at

    # 3. экран-объяснение: из фонарной комнаты луч плавно ведёт к гавани (пролог `sweep`)
    xs = win["x-sweep"]["files"]
    ex = {"t": "explain", "at": at, "len": rt(len(xs)), "frames": take(xs, rt(len(xs))), "lines": LINES}
    segs.append(ex)
    loops.append({"from": at, "to": at + ex["len"], "file": snd("ambient-sea"), "volume": vol("ambient-sea") * 0.7})
    at += ex["len"]

    # 4. пролёты по локациям
    t0 = at
    for name in ("f-high", "f-tower", "f-village"):  # шаг с камерой — 4 кадра: 15 снимков/с
        shots(win[name]["files"], rt(len(win[name]["files"]), 0.75), 0.75)
    titles.append({"from": t0 + 10, "to": at - 10, "text": "весь залив — 3D-сцена на LeCodes: свет, туман, вода", "kind": "tech"})

    # 5. геймплей в реальном времени: телефон в руках, звук событий
    def phone_for(app: list[int]) -> list:
        out = []
        for f in app:
            a = [v for g, v in aims if g <= f]
            out.append(a[-1] if a else None)
        return out

    clips = [
        ("g-lit", "наклоняешь телефон — луч ведёт корабль · device.motion"),
        ("g-dock", "в гавани — колокол, огни и вибрация"),
        ("g-wreck", "не успел — корабль на скалах, но команда цела"),
        ("g-bolt", "шторм: молния на миг показывает весь залив"),
    ]
    for name, text in clips:
        w = win[name]
        sp = 0.75 if name == "g-wreck" else 1.0  # крушение — крупный план камерой ролика, без телефона
        n = rt(len(w["files"]), sp)
        s0 = at
        s = shots(w["files"], n, sp)
        if name != "g-wreck":
            s["phone"] = [phone_for(w["app"])[min(len(w["app"]) - 1, int(i * RATE / FPS))] for i in range(n)]
        sounds(t_events, w["app"], s0, sp)
        loops.append({"from": s0, "to": at, "file": snd("ambient-sea"), "volume": vol("ambient-sea"), "fade": 6})
        if name == "g-bolt":
            loops.append({"from": s0, "to": at, "file": snd("ambient-rain"), "volume": vol("ambient-rain"), "fade": 6})
        titles.append({"from": s0 + 6, "to": at - 4, "text": text, "kind": "tech"})

    # 6. погода бок о бок
    glen = 165
    grid = {"t": "grid", "at": at, "len": glen, "heading": "Ночь — одна дуга: каждый этап добавляет силу", "panels": [
        {"frames": take(win[name]["files"], glen, 0.6), "label": label, "sub": sub} for name, label, sub in WEATHER
    ]}
    segs.append(grid)
    loops.append({"from": at, "to": at + glen, "file": snd("ambient-rain"), "volume": 0.5})
    storm = win["w-storm"]
    sounds([(f, t) for f, t in t_events if "thunder" in t], storm["app"], at, 0.6)
    at += glen

    # 7. рассвет одним планом: родной пролёт финала из фонарной комнаты к пейзажу
    d0 = at
    shots(win["d-dawn"]["files"], rt(len(win["d-dawn"]["files"])))
    loops.append({"from": d0, "to": at, "file": snd("gulls"), "volume": 0.4})
    titles.append({"from": d0 + 10, "to": d0 + 110, "text": "Рассвет", "kind": "big"})
    titles.append({"from": d0 + 110, "to": at - 6, "text": f"спасено {sv} из {of} — проигрыша нет, ночь всегда кончается рассветом", "kind": "tech"})

    # 8. записки: три вида рядом
    notes = {"t": "notes", "at": at, "len": 240, "heading": "На рассвете капитаны пишут смотрителю",
             "sub": "у каждого корабля — своя записка о его ночи · текст пишет ИИ (ai.send)",
             "cards": [{"src": "trailer/" + f, "crop": list(NOTE_CROP), "label": label} for f, label in NOTE_PICK]}
    segs.append(notes)
    at += 240

    # 9. карточка
    segs.append({"t": "card", "at": at, "len": 4 * FPS, "bg": "bridge/" + load[-1]})
    at += 4 * FPS

    # подложка: музыка темы от объяснения до конца
    loops.append({"from": music0, "to": at, "file": snd("music-theme"), "volume": 0.45, "fade": 30})

    plan = {"fps": FPS, "width": W, "height": H, "segs": segs, "once": once, "loops": loops, "titles": titles}
    (build / "src/plan.json").write_text(json.dumps(plan, ensure_ascii=False))
    print(f"plan.json: {len(segs)} сцен, {at / FPS:.1f} с; звуков {len(once)}, петель {len(loops)}, титров {len(titles)}; итог ночи {sv} из {of}")


main()
