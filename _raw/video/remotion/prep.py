#!/usr/bin/env python3
"""Расписание трейлера для Remotion (#103): сцены из кадров desktop-съёмки — заставка и мостик
(`make-bridge.py` → `out/bridge/`, `l*.png` и `b*.png`), окна ленивой ночи (`make-trailer.py` →
`out/trailer/`, список окон `out/trailer.windows.json`). Пишет `plan.json` и раскладывает `public/`
(ссылки на кадры, звуки, шрифты) в папке сборки.

    python3 -I _raw/video/remotion/prep.py <папка сборки>      # зовёт render.sh

Порядок сцен — по шагам `main()` (подробно — `_raw/video/README.md`, «Трейлер»); снимков 20 на игровую секунду, ролик 30 к/с: скорость 1 — реальное время. Звук:
разовые по `[evt] sound once …` внутри окна, фон — петли на сцену и подложка музыки темы.
"""
import bisect
import json
import math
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
    "Телефон в руках — фонарь маяка",
    "Поворачивай телефон — луч скользит по ночному заливу",
    "Корабли идут на свет. Проведи их в гавань до рассвета",
]
# Заставка: знак и маяк зажигаются около снимка 62 — берём ~1,7 с темноты до и ~2,5 с после.
LOAD_CUT = (27, 112)
# Знак «МАЯК» на последнем кадре заставки (844×390): x, y, w, h вырезки со свечением.
LOGO_CROP = (262, 72, 320, 190)
# История мостика: (событие/снимок b* от начала, конец, текст). Снимок b* ↔ кадр приложения 426 + 3·i
# (`intro play` f=426, шаг снимка 3 кадра); события `intro lamp` (маяк зажёгся) и `intro found` (луч нашёл
# лодку) — из `out/bridge.log`. Последняя подпись — на общем плане к маяку (`e*`).
STORY = [
    ("Ночь. Туман. Берега не видно", None, "intro lamp"),
    ("Но на мысе загорается маяк", "intro lamp", "intro found"),
    ("Его свет ведёт лодку домой", "intro found", None),
]
STORY_LAST = "Ты — смотритель маяка"
# Пролог экрана-объяснения — ключи сценария `sweep` из `video/trailer.ts` (кадр сценария, u, v); наклон
# телефона из прицела: yaw ≈ 22·u, pitch ≈ 14·v (по `[evt] aim` ночи трейлера).
SWEEP = [(0, -0.75, 0.85), (90, -0.7, 0.8), (330, -0.25, 0.15), (560, 0.18, -0.5), (900, 0.2, -0.52)]
YAW_U, PITCH_V = 25.0, 15.0  # TILT.rangeSide / rangeUp в src/core/controls.ts
PHONE_GAIN = 3.2  # в игровых клипах телефон наклоняется заметнее, чем в игре (наклон должен читаться)
PHONE_SIGMA = 7.0  # сглаживание телефона, кадров ролика (30 к/с)
DAWN_BG = "d-dawn-0144.png"  # утро: маяк, деревня и гавань с кораблями — фон записок
XF = 12  # кадров ролика на плавный стык пролётов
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

    def smooth(ph: list, sigma: float = PHONE_SIGMA) -> list:
        """Гауссово сглаживание наклонов по кадрам ролика: в игре и в сценарии наклон идёт ступеньками
        (стоит несколько кадров, потом скачок) — телефон на иллюстрации дёргался, стрелки мигали."""
        r = int(sigma * 3)
        ker = [math.exp(-(k * k) / (2 * sigma * sigma)) for k in range(-r, r + 1)]
        out = []
        for i, a in enumerate(ph):
            if a is None:
                out.append(None)
                continue
            acc, wsum = [0.0, 0.0], 0.0
            for k, wk in zip(range(-r, r + 1), ker):
                b = ph[min(len(ph) - 1, max(0, i + k))]
                if b is None:
                    continue
                acc = [acc[j] + b[j] * wk for j in range(2)]
                wsum += wk
            out.append([round(acc[j] / wsum, 3) for j in range(2)])
        return out

    def arrows(ph: list) -> list:
        """Одна стрелка на кадр — куда телефон движется сейчас (0 влево, 1 вправо, 2 к горизонту, 3 к себе),
        с гистерезисом: зажигается от 0,05°/кадр, держится до 0,02°/кадр и не меньше 15 кадров; новое
        направление — если держится 6 кадров. Прозрачность каждой — плавно, 1/8 за кадр.
        Ответ — [[α влево, α вправо, α вверх, α вниз], …]."""
        n = len(ph)
        at = lambda i: ph[min(n - 1, max(0, i))] or [0.0, 0.0]
        cur, held, cand, cand_n = None, 0, None, 0
        alpha = [0.0] * 4
        out = []
        for i in range(n):
            d = [(at(i + 8)[j] - at(i - 8)[j]) / 16 for j in range(2)]
            sp = [-d[0], d[0], d[1], -d[1]]
            best = max(range(4), key=lambda k: sp[k])
            want = best if sp[best] >= 0.05 else None
            if cur is not None and sp[cur] >= 0.02 and (want is None or want == cur):
                want = cur
            held += 1
            if want != cur:
                cand_n = cand_n + 1 if want == cand else 1
                cand = want
                if cand_n >= 6 and (held >= 15 or cur is None):
                    cur, held, cand_n = want, 0, 0
            else:
                cand_n = 0
            alpha = [min(1.0, a + 0.125) if k == cur else max(0.0, a - 0.125) for k, a in enumerate(alpha)]
            out.append([round(a, 3) for a in alpha])
        return out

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

    # 1. заставка — загрузка без подсказок, укорочена вокруг зажигания знака
    shots(["bridge/" + f for f in load[LOAD_CUT[0]:LOAD_CUT[1]]], rt(LOAD_CUT[1] - LOAD_CUT[0]))
    # 2. мостик — до выхода из рубки, потом общий план камерой к фонарю (вместо пролёта за чайкой);
    # история в подписях по событиям вступления
    b0 = at
    shots(["bridge/" + f for f in bridge], rt(len(bridge)))
    e0 = at
    shots(["bridge/" + f for f in est], rt(len(est), 0.75), 0.75)
    loops.append({"from": b0, "to": at, "file": snd("ambient-sea"), "volume": vol("ambient-sea") * 0.8})
    sounds(b_events, b_app, b0)
    ev_f = {t.split()[0] + " " + t.split()[1]: f for f, t in b_events if t.startswith("intro ")}
    b_at = lambda key: b0 + rt(max(0, (ev_f[key] - ev_f["intro play"]) // 3 - BRIDGE_CUT))
    for text, start, end in STORY:
        fr = b0 + 12 if start is None else b_at(start) + 10
        to = e0 + 30 if end is None else b_at(end) - 4
        titles.append({"from": fr, "to": to, "text": text, "kind": "big"})
    titles.append({"from": e0 + 40, "to": at - 4, "text": STORY_LAST, "kind": "big"})
    music0 = at

    # 3. экран-объяснение: из фонарной комнаты луч плавно ведёт к гавани (пролог `sweep`), знак сверху,
    # телефон в руках наклоняется по ключам сценария
    xw = win["x-sweep"]
    xs = xw["files"]
    s_start = next(f for f, t in t_events if t == "input script sweep")

    def sweep_aim(f: int) -> list[float]:
        k = f - s_start
        for (fa, ua, va), (fb, ub, vb) in zip(SWEEP, SWEEP[1:]):
            if k <= fb:
                q = max(0.0, min(1.0, (k - fa) / (fb - fa)))
                return [round((ua + (ub - ua) * q) * YAW_U, 2), round((va + (vb - va) * q) * PITCH_V, 2)]
        return [SWEEP[-1][1] * YAW_U, SWEEP[-1][2] * PITCH_V]

    def app_at(app: list[int], i: int, speed: float = 1.0) -> float:
        """Дробный кадр приложения на кадр ролика `i`: между снимками (20/с) — линейно, телефон идёт 30 к/с."""
        q = i * speed * RATE / FPS
        k = min(len(app) - 1, int(q))
        if k + 1 >= len(app):
            return float(app[k])
        return app[k] + (app[k + 1] - app[k]) * (q - k)

    def sweep_aim_f(x: float) -> list[float]:
        a, b = sweep_aim(int(x)), sweep_aim(int(x) + 1)
        t = x - int(x)
        return [round(a[j] + (b[j] - a[j]) * t, 3) for j in range(2)]

    n = rt(len(xs))
    ex = {"t": "explain", "at": at, "len": n, "frames": take(xs, n), "lines": LINES,
          "logo": {"src": "bridge/" + load[-1], "crop": list(LOGO_CROP)},
          "phone": smooth([sweep_aim_f(app_at(xw["app"], i)) for i in range(n)])}
    segs.append(ex)
    loops.append({"from": at, "to": at + ex["len"], "file": snd("ambient-sea"), "volume": vol("ambient-sea") * 0.7})
    at += ex["len"]

    # 4. пролёт над заливом: одно окно `f-bay`, иначе три старых подряд с плавными стыками
    t0 = at
    parts = ["f-bay"] if "f-bay" in win else ["f-high", "f-tower", "f-village"]
    frames: list[str] = []
    mix: list = []
    for name in parts:  # шаг с камерой — 4 кадра: 15 снимков/с
        fs = win[name]["files"]
        part = take(fs, rt(len(fs), 0.75), 0.75)
        if not frames:
            frames, mix = part, [None] * len(part)
            continue
        k = min(XF, len(frames) - 1, len(part) - 1)
        head = frames[:-k]
        # стык: хвост прошлого под началом нового, новое проявляется
        blend = [part[i] for i in range(k)]
        mix = mix[:-k] + [[frames[len(frames) - k + i], round(1 - (i + 1) / (k + 1), 3)] for i in range(k)] + [None] * (len(part) - k)
        frames = head + blend + part[k:]
    segs.append({"t": "shots", "at": at, "len": len(frames), "frames": frames, "mix": mix})
    at += len(frames)
    titles.append({"from": t0 + 10, "to": at - 10, "text": "весь залив — 3D-сцена на LeCodes: свет, туман, вода", "kind": "tech"})

    # 5. геймплей в реальном времени: телефон в руках, звук событий
    aim_of = dict(aims)
    aim_fs = [g for g, _ in aims]

    def aim_near(f: int):
        """Наклон на кадр приложения `f` (пропуск — ближайший прошлый)."""
        if f in aim_of:
            return aim_of[f]
        k = bisect.bisect_right(aim_fs, f) - 1
        return aim_of[aim_fs[k]] if k >= 0 else None

    def phone_for(app: list[int], n: int) -> list:
        """Наклон на каждый кадр ролика — между кадрами приложения линейно (без ступенек 20 снимков/с)."""
        out = []
        for i in range(n):
            x = app_at(app, i)
            a, b = aim_near(int(x)), aim_near(int(x) + 1)
            if a is None:
                out.append(None)
                continue
            b = b or a
            t = x - int(x)
            out.append([round(a[j] + (b[j] - a[j]) * t, 3) for j in range(2)])
        return out

    def touches_for(app: list[int]) -> list:
        """Касание рукояти на снимок: последние точки жеста `[evt] crank touch x= y=` (пиксели 844×390)."""
        pts = [(f, float(m[1]), float(m[2])) for f, t in t_events
               for m in [re.match(r"crank touch x=(\S+) y=(\S+)", t)] if m]
        out = []
        for f in app:
            near = [(x, y) for g, x, y in pts if f - 12 <= g <= f]
            out.append([list(p) for p in near[-6:]] if near else None)
        return out

    clips = [
        ("g-lit", "поворачиваешь телефон — луч ведёт корабль · device.motion"),
        ("g-dock", "в гавани — колокол, огни и вибрация"),
        ("g-crank", "лампа садится — крутани рукоять"),
        ("g-wreck", "не успел — корабль на скалах, но команда цела"),
    ]
    for name, text in clips:
        if name not in win:  # окна ещё нет в съёмке (g-crank) — клип пропускаем
            continue
        w = win[name]
        sp = 0.75 if name == "g-wreck" else 1.0  # крушение — крупный план камерой ролика, без телефона
        n = rt(len(w["files"]), sp)
        s0 = at
        s = shots(w["files"], n, sp)
        idx = [min(len(w["app"]) - 1, int(i * RATE / FPS)) for i in range(n)]
        if name in ("g-lit", "g-dock"):
            ph = phone_for(w["app"], n)
            # в игре наклоны клипа мелкие (±1–4°): отклонение от среднего клипа усиливаем, чтобы читалось
            got = [a for a in ph if a]
            mid = [sum(a[j] for a in got) / len(got) for j in range(2)] if got else [0.0, 0.0]
            lim = (YAW_U, PITCH_V)
            s["phone"] = smooth([[round(max(-lim[j], min(lim[j], mid[j] + (a[j] - mid[j]) * PHONE_GAIN)), 3) for j in range(2)]
                                 if a else None for a in ph])
        if name == "g-crank":
            tc = touches_for(w["app"])
            s["touch"] = [tc[i] for i in idx]
        sounds(t_events, w["app"], s0, sp)
        loops.append({"from": s0, "to": at, "file": snd("ambient-sea"), "volume": vol("ambient-sea"), "fade": 6})
        titles.append({"from": s0 + 6, "to": at - 4, "text": text, "kind": "tech"})

    # 6. погода бок о бок (сразу после крушения — без клипа молнии g-bolt)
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
    notes = {"t": "notes", "at": at, "len": 240, "bg": "trailer/" + DAWN_BG, "heading":"На рассвете капитаны пишут смотрителю",
             "sub": "у каждого корабля — своя записка о его ночи · текст пишет ИИ (ai.send)",
             "cards": [{"src": "trailer/" + f, "crop": list(NOTE_CROP), "label": label} for f, label in NOTE_PICK]}
    segs.append(notes)
    at += 240

    # 9. карточка
    segs.append({"t": "card", "at": at, "len": 4 * FPS, "bg": "bridge/" + load[-1]})
    at += 4 * FPS

    # подложка: музыка темы от объяснения до конца
    loops.append({"from": music0, "to": at, "file": snd("music-theme"), "volume": 0.45, "fade": 30})

    for sg in segs:  # стрелки телефона — по сглаженному наклону сегмента
        if sg.get("phone"):
            sg["arrows"] = arrows(sg["phone"])
    plan = {"fps": FPS, "width": W, "height": H, "segs": segs, "once": once, "loops": loops, "titles": titles}
    (build / "src/plan.json").write_text(json.dumps(plan, ensure_ascii=False))
    print(f"plan.json: {len(segs)} сцен, {at / FPS:.1f} с; звуков {len(once)}, петель {len(loops)}, титров {len(titles)}; итог ночи {sv} из {of}")


main()
