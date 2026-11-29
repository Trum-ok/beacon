#!/usr/bin/env python3
"""Процедурные звуки «Маяка»: только стандартная библиотека (wave, math, random, struct).

Запуск: python3 -I _raw/audio/gen_sfx.py <папка>   → <папка>/<имя>.wav (моно, 16 бит, 22 050 Гц).
Обычно его зовёт `_raw/audio/build-audio.sh` (блок sfx): короткие звуки потом кодируются в MP3,
петли (wind, rain) остаются WAV — у MP3 паддинг энкодера даёт щелчок на стыке цикла.

Всё собственное, сгенерировано здесь (ASSETS.md → «Своё»). Сид фиксирован — файлы воспроизводимы.
Тон — уютно-сказочный: мягкие атаки, без верхов выше ~4 кГц, пик ≈ −3 дБ.

Звуки:
  horn-near  0,9 с  корабль попал в луч: короткий тёплый гудок
  horn-far   1,6 с  потерянный зовёт: тот же гудок далеко (ниже, глуше, с эхом)
  horn-warn  1,3 с  корабль идёт на скалу: «ду-ду, ду-ду» на двух нотах
  bell       2,6 с  корабль в гавани: портовый колокол, «динь-дилинь»
  wreck      1,4 с  крушение: глухой удар о скалу и треск дерева
  thunder    3,6 с  гром: мягкий раскат (игра ставит задержку после вспышки)
  ratchet    0,35 с заводная рукоять: храповик, 4 щелчка
  click      0,12 с лампа тускнеет: тихий щелчок
  gull       0,6 с  чайка в луче: один крик «кии-а» (с лёгким эхом)
  gulls      3,6 с  рассвет: три крика чаек вдали
  wind       8 с    петля: ветер с порывами (громкость — от weather.wind)
  rain       6 с    петля: дождь, шорох и капли (громкость — от weather.rain)
  flash      0,9 с  вспышка фонаря в ответ на сигнал (#89): «пшш-тинь» — шипящий всплеск и звонкий тон
  signal     0,8 с  корабль просит ответа: два коротких свистка вдали «фью-фьюить»
  wipe       0,4 с  мах по стеклу фонарной: шорох тряпки и короткий скрип
  drip       0,9 с  стекло залило: капли стучат по стеклу
  page       0,38 с рассвет: лист стопки записок ушёл под низ — шорох бумаги, без тона
  theme      26,7 с петля-заглушка темы: музыкальная шкатулка (если нет записанной)
  storm      12 с   петля-заглушка тревожного слоя шторма: низкий дрон
"""
import math
import os
import random
import struct
import sys
import wave

SR = 22050
TAU = 2 * math.pi


def silence(sec):
    return [0.0] * int(sec * SR)


def mix(dst, src, at=0.0, gain=1.0):
    i0 = int(at * SR)
    if i0 + len(src) > len(dst):
        dst.extend([0.0] * (i0 + len(src) - len(dst)))
    for i, v in enumerate(src):
        dst[i0 + i] += v * gain
    return dst


def lowpass(x, fc):
    a = 1 - math.exp(-TAU * fc / SR)
    y, s = [], 0.0
    for v in x:
        s += a * (v - s)
        y.append(s)
    return y


def highpass(x, fc):
    lo = lowpass(x, fc)
    return [a - b for a, b in zip(x, lo)]


def bandpass(x, lo, hi):
    return lowpass(highpass(x, lo), hi)


def env_adsr(n, attack, release, curve=2.0):
    """Мягкая атака и спад: нет щелчков на краях."""
    a, r = max(1, int(attack * SR)), max(1, int(release * SR))
    out = []
    for i in range(n):
        g = 1.0
        if i < a:
            g = math.sin(0.5 * math.pi * i / a) ** 2
        if i > n - r:
            g *= ((n - i) / r) ** curve
        out.append(g)
    return out


def noise(n, rnd):
    return [rnd.uniform(-1, 1) for _ in range(n)]


def brown(n, rnd):
    s, out = 0.0, []
    for _ in range(n):
        s = 0.98 * s + rnd.uniform(-1, 1) * 0.2
        out.append(s)
    return out


def normalize(x, peak=0.7):
    m = max(1e-9, max(abs(v) for v in x))
    return [v * peak / m for v in x]


def echo(x, taps):
    out = list(x) + [0.0] * int(max(d for d, _ in taps) * SR)
    for d, g in taps:
        k = int(d * SR)
        for i, v in enumerate(x):
            out[i + k] += v * g
    return out


def loop_xfade(x, xf):
    """Петля без шва: хвост длиной xf плавно вливается в голову (равная мощность)."""
    k = int(xf * SR)
    body = x[: len(x) - k]
    tail = x[len(x) - k:]
    for i in range(k):
        t = i / k
        body[i] = body[i] * math.sin(0.5 * math.pi * t) + tail[i] * math.cos(0.5 * math.pi * t)
    return body


# ── гудки ────────────────────────────────────────────────────────────────────

def horn_tone(f0, dur, attack, release, bright=1.3, vib=0.004, lp=1800.0, odd=False):
    n = int(dur * SR)
    env = env_adsr(n, attack, release)
    out = []
    ph = [0.0] * 8
    for i in range(n):
        t = i / SR
        # лёгкий подъём высоты на атаке — «вдох» гудка — и тёплое вибрато
        f = f0 * (1 - 0.03 * math.exp(-t / 0.06)) * (1 + vib * math.sin(TAU * 5.2 * t))
        v = 0.0
        for h in range(1, 8):
            if odd and h % 2 == 0:
                continue
            ph[h] += TAU * f * h / SR
            v += math.sin(ph[h]) / h ** bright
        out.append(v * env[i])
    return lowpass(lowpass(out, lp), lp * 1.5)


def horn_near():
    a = horn_tone(165, 0.9, 0.07, 0.35)
    b = horn_tone(165 * 1.0035, 0.9, 0.09, 0.35)  # второй голос чуть выше — «труба» шире
    return normalize([x + 0.6 * y for x, y in zip(a, b)], 0.7)


def horn_far():
    a = horn_tone(131, 1.3, 0.25, 0.6, bright=1.8, lp=700)
    return normalize(lowpass(echo(a, [(0.28, 0.35), (0.57, 0.15)]), 900), 0.55)


def horn_warn():
    # два низких мягких «ду-у… ду-у» вниз (было четыре коротких на нечётных гармониках — пищало
    # «туду-туду»): полный ряд гармоник, медленная атака, глухой фильтр, второй голос шире
    out = silence(1.5)
    for k, (f, at) in enumerate([(175, 0.0), (147, 0.55)]):
        a = horn_tone(f, 0.5, 0.08, 0.22, bright=1.6, lp=800)
        b = horn_tone(f * 1.004, 0.5, 0.1, 0.22, bright=1.6, lp=800)
        mix(out, [x + 0.5 * y for x, y in zip(a, b)], at, 1.0 if k == 0 else 0.9)
    return normalize(lowpass(echo(out, [(0.22, 0.2)]), 1000)[: int(1.5 * SR)], 0.6)


# ── колокол ──────────────────────────────────────────────────────────────────

def bell_strike(f0, dur):
    n = int(dur * SR)
    # колокольные парциалы: гул, основной, терция, квинта, номинал, верхние
    partials = [(0.5, 0.35, 2.2), (1.0, 1.0, 1.4), (1.19, 0.45, 1.0), (1.5, 0.3, 0.8),
                (2.0, 0.5, 0.7), (2.74, 0.18, 0.4), (3.0, 0.12, 0.3)]
    out = []
    for i in range(n):
        t = i / SR
        v = 0.0
        for r, amp, dec in partials:
            v += amp * math.exp(-t / dec) * math.sin(TAU * f0 * r * t + r)
        strike = min(1.0, t / 0.003)  # мягкий удар без щелчка
        out.append(v * strike)
    return lowpass(out, 3500)


def bell():
    out = silence(2.6)
    mix(out, bell_strike(659, 2.6), 0.0, 1.0)
    mix(out, bell_strike(784, 2.1), 0.42, 0.6)
    return normalize(out[: int(2.6 * SR)], 0.65)


# ── удар и треск ─────────────────────────────────────────────────────────────

def wreck(rnd):
    dur = 1.4
    n = int(dur * SR)
    out = [0.0] * n
    # глухой удар: синус, падающий 70 → 38 Гц, и низкий шум
    ph = 0.0
    for i in range(int(0.6 * SR)):
        t = i / SR
        f = 38 + 32 * math.exp(-t / 0.08)
        ph += TAU * f / SR
        out[i] += math.sin(ph) * math.exp(-t / 0.18) * min(1, t / 0.004)
    thud = lowpass(noise(int(0.25 * SR), rnd), 250)
    mix(out, [v * math.exp(-i / SR / 0.06) * 2.5 for i, v in enumerate(thud)], 0.0)
    # треск дерева: щелчки всё реже
    t = 0.06
    while t < 1.0:
        burst = int(rnd.uniform(0.004, 0.014) * SR)
        b = bandpass(noise(burst + 60, rnd), 600, 2800)
        g = 0.55 * math.exp(-(t - 0.06) / 0.35) * rnd.uniform(0.4, 1.0)
        mix(out, [v * math.exp(-i / max(1, burst) * 3) for i, v in enumerate(b)], t, g * 3)
        t += rnd.uniform(0.012, 0.03) + (t ** 2) * 0.12
    # скрип: «пила» 85 Гц с плывущей высотой, глухо
    creak, ph = [], 0.0
    for i in range(int(0.7 * SR)):
        tt = i / SR
        f = 85 + 12 * math.sin(TAU * 1.7 * tt) + 6 * math.sin(TAU * 7 * tt)
        ph = (ph + f / SR) % 1.0
        creak.append((ph * 2 - 1) * math.sin(math.pi * tt / 0.7) ** 2)
    mix(out, bandpass(creak, 300, 1400), 0.45, 0.35)
    out = lowpass(out[:n], 3000)
    e = env_adsr(n, 0.002, 0.25)
    return normalize([v * g for v, g in zip(out, e)], 0.7)


def thunder(rnd):
    dur = 3.6
    n = int(dur * SR)
    rumble = lowpass(lowpass(brown(n, rnd), 260), 320)
    crack = lowpass(highpass(noise(n, rnd), 200), 1400)
    # раскаты: медленные случайные «волны» громкости
    knots = [rnd.uniform(0.3, 1.0) for _ in range(14)]
    out = []
    for i in range(n):
        t = i / SR
        p = t / dur * (len(knots) - 1)
        k = int(p)
        f = p - k
        roll = knots[k] * (1 - f) + knots[min(k + 1, len(knots) - 1)] * f
        body = min(1, t / 0.12) * math.exp(-t / 1.3) * roll
        c = crack[i] * 0.35 * math.exp(-t / 0.25) * min(1, t / 0.02)
        out.append(rumble[i] * body + c)
    e = env_adsr(n, 0.01, 0.8)
    return normalize([v * g for v, g in zip(out, e)], 0.75)


# ── рукоять и лампа ──────────────────────────────────────────────────────────

def tick(rnd, f, dur=0.04, gain=1.0):
    n = int(dur * SR)
    nz = bandpass(noise(n, rnd), 800, 4000)
    return [gain * (0.6 * nz[i] * math.exp(-i / (0.003 * SR)) +
                    math.sin(TAU * f * i / SR) * math.exp(-i / (0.012 * SR))) for i in range(n)]


def ratchet(rnd):
    out = silence(0.35)
    for k in range(4):
        mix(out, tick(rnd, rnd.uniform(1500, 1750), gain=1.0 - 0.12 * k), 0.01 + k * 0.075)
    return normalize(lowpass(out[: int(0.35 * SR)], 4500), 0.6)


def click(rnd):
    out = silence(0.12)
    mix(out, tick(rnd, 950, 0.05), 0.005)
    mix(out, tick(rnd, 620, 0.05, 0.6), 0.045)  # «тик-ток» — лампа щёлкнула
    return normalize(lowpass(out[: int(0.12 * SR)], 3500), 0.5)


# ── рассвет ──────────────────────────────────────────────────────────────────

def gull_cry(rnd, base, dur):
    n = int(dur * SR)
    ph, out = 0.0, []
    for i in range(n):
        t = i / n
        # «кии-а»: вверх, держит, срывается вниз
        f = base * (1 + 0.35 * math.sin(math.pi * min(1, t * 1.6)) - 0.3 * max(0, t - 0.6) / 0.4)
        ph += TAU * f / SR
        v = math.sin(ph) + 0.45 * math.sin(2 * ph + 0.3) + 0.2 * math.sin(3 * ph)
        out.append(v * math.sin(math.pi * t) ** 1.5)
    breath = bandpass(noise(n, rnd), 1500, 4000)
    return [v + 0.06 * b * math.sin(math.pi * i / n) for i, (v, b) in enumerate(zip(out, breath))]


def gulls(rnd):
    out = silence(3.6)
    for at, base, dur, g in [(0.1, 1250, 0.34, 1.0), (0.55, 1380, 0.28, 0.8), (1.6, 1150, 0.4, 0.65),
                             (2.5, 1320, 0.3, 0.45)]:
        mix(out, gull_cry(rnd, base, dur), at, g)
    out = echo(lowpass(out, 3800), [(0.18, 0.25), (0.41, 0.1)])
    return normalize(out[: int(3.6 * SR)], 0.55)


def gull(rnd):
    out = silence(0.6)
    mix(out, gull_cry(rnd, 1300, 0.32), 0.02, 1.0)
    out = echo(lowpass(out, 3800), [(0.16, 0.2)])
    return normalize(out[: int(0.6 * SR)], 0.6)


# ── вспышка и сигнал (#89) ───────────────────────────────────────────────────

def flash(rnd):
    out = silence(0.9)
    n = int(0.35 * SR)
    # «пшш»: шум, полоса уходит вверх и гаснет
    hiss = bandpass(noise(n, rnd), 1200, 4200)
    mix(out, [v * math.sin(math.pi * min(1, i / (0.02 * SR)) / 2) * math.exp(-i / (0.09 * SR)) for i, v in enumerate(hiss)])
    # «тинь»: чистый тон с обертоном, мягкая атака, долгий звон
    m = int(0.8 * SR)
    ting = []
    for i in range(m):
        t = i / SR
        g = min(1.0, t / 0.008) * math.exp(-t / 0.22)
        ting.append(g * (math.sin(TAU * 1760 * t) + 0.35 * math.sin(TAU * 2640 * t) + 0.15 * math.sin(TAU * 3520 * t)))
    mix(out, ting, 0.06, 0.55)
    return normalize(lowpass(out[: int(0.9 * SR)], 4500), 0.65)


def whistle(f0, f1, dur):
    n = int(dur * SR)
    env = env_adsr(n, 0.03, dur * 0.5)
    ph, out = 0.0, []
    for i in range(n):
        f = f0 + (f1 - f0) * math.sin(0.5 * math.pi * i / n)
        ph += TAU * f / SR
        out.append(env[i] * (math.sin(ph) + 0.12 * math.sin(2 * ph)))
    return out


def signal(rnd):
    out = silence(0.8)
    mix(out, whistle(1050, 1350, 0.16), 0.02, 1.0)
    mix(out, whistle(1050, 1500, 0.24), 0.26, 0.9)
    breath = bandpass(noise(len(out), rnd), 1500, 3500)
    out = [v + 0.02 * b for v, b in zip(out, breath)]
    out = echo(lowpass(out, 3000), [(0.2, 0.22)])
    return normalize(out[: int(0.8 * SR)], 0.55)


# ── петли ────────────────────────────────────────────────────────────────────

def wind(rnd):
    L, X = 8.0, 1.0
    n = int((L + X) * SR)
    a = bandpass(noise(n, rnd), 150, 700)
    b = bandpass(noise(n, rnd), 500, 1600)
    out = []
    for i in range(n):
        t = i / SR
        # порывы с периодами, кратными длине петли, — шов не слышен
        g = 0.55 + 0.3 * math.sin(TAU * t / L) + 0.15 * math.sin(TAU * 3 * t / L + 1.0)
        h = 0.5 + 0.5 * math.sin(TAU * 2 * t / L + 2.0)
        out.append(a[i] * g + 0.5 * b[i] * g * h)
    return normalize(loop_xfade(out, X), 0.6)


def rain(rnd):
    L, X = 6.0, 0.8
    n = int((L + X) * SR)
    out = [v * 0.25 for v in bandpass(noise(n, rnd), 900, 5000)]
    # капли: короткие «плинк» по воде и крыше
    for _ in range(int(L * 55)):
        f = rnd.uniform(1800, 3800)
        k = int(0.025 * SR)
        drop = [math.sin(TAU * f * (1 + 0.6 * i / k) * i / SR) * math.exp(-i / (0.006 * SR)) for i in range(k)]
        mix(out, drop, rnd.uniform(0, L + X - 0.03), rnd.uniform(0.05, 0.25))
    out = lowpass(out[:n], 5500)
    return normalize(loop_xfade(out, X), 0.55)


# ── стекло фонарной (#90) ────────────────────────────────────────────────────

def wipe(rnd):
    dur = 0.4
    n = int(dur * SR)
    nz = bandpass(noise(n, rnd), 900, 3200)
    out = []
    for i in range(n):
        t = i / n
        env = math.sin(math.pi * min(1.0, t / 0.85)) ** 1.5 if t < 0.85 else 0.0
        out.append(0.8 * nz[i] * env)
    # скрип: короткий тон вверх с дрожью — мокрое стекло под ладонью
    k = int(0.13 * SR)
    ph, sq = 0.0, []
    for i in range(k):
        t = i / k
        f = 1050 + 450 * t + 35 * math.sin(TAU * 38 * i / SR)
        ph += TAU * f / SR
        sq.append((math.sin(ph) + 0.3 * math.sin(2 * ph)) * math.sin(math.pi * t) ** 2)
    mix(out, sq, 0.22, 0.35)
    return normalize(lowpass(out[:n], 4000), 0.55)


# ── рассвет: стопка записок ──────────────────────────────────────────────────

def page(rnd):
    """Лист бумаги уходит под низ стопки: сухой шорох и хруст, без тона (у `wipe` — скрип-тон, он пищит)."""
    dur = 0.38
    n = int(dur * SR)
    body = bandpass(noise(n, rnd), 450, 2600)
    out = []
    for i in range(n):
        t = i / n
        # два наплыва: лист подняли — и он скользнул по стопке
        env = 0.55 * math.exp(-((t - 0.12) / 0.07) ** 2) + math.exp(-((t - 0.45) / 0.16) ** 2)
        out.append(0.7 * body[i] * env)
    # хруст: редкие короткие щелчки шума — волокна бумаги
    k = int(0.004 * SR)
    for _ in range(26):
        at = rnd.uniform(0.04, 0.7) * dur
        g = rnd.uniform(0.15, 0.45)
        grain = bandpass(noise(k, rnd), 1200, 3800)
        mix(out, [v * math.exp(-j / (0.0012 * SR)) for j, v in enumerate(grain)], at, g)
    return normalize(lowpass(out[:n], 3800), 0.5)


def drip(rnd):
    out = silence(0.9)
    for at, f, g in [(0.02, 2400, 1.0), (0.21, 2900, 0.7), (0.47, 2150, 0.85), (0.66, 3100, 0.5)]:
        k = int(0.05 * SR)
        d = [math.sin(TAU * f * (1 + 0.5 * i / k) * i / SR) * math.exp(-i / (0.009 * SR)) for i in range(k)]
        tap = bandpass(noise(k, rnd), 1500, 4000)
        mix(out, [v + 0.25 * tap[i] * math.exp(-i / (0.002 * SR)) for i, v in enumerate(d)], at, g)
    return normalize(lowpass(out[: int(0.9 * SR)], 4500), 0.5)


# ── музыка-заглушка (если нет записанной темы: build-audio.sh, блок music) ───────

def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def box_note(f0, dur=1.6):
    """Нота музыкальной шкатулки: быстрая атака, мягкий спад, негармоничный верх."""
    n = int(dur * SR)
    parts = [(1.0, 1.0, 0.9), (2.0, 0.35, 0.45), (3.0, 0.12, 0.25), (4.17, 0.08, 0.15)]
    out = [0.0] * n
    for r, amp, dec in parts:
        w = TAU * f0 * r / SR
        k = math.exp(-1 / (dec * SR))
        a = amp
        for i in range(n):
            out[i] += a * math.sin(w * i)
            a *= k
    for i in range(min(n, 60)):
        out[i] *= i / 60
    return out


def theme():
    """Тема-заглушка: шкатулка, C-dur, I–vi–IV–V, 72 bpm, петля 4 такта × 2 (≈ 26,7 с)."""
    beat = 60 / 72 / 2  # восьмые
    chords = [[60, 64, 67, 72], [57, 60, 64, 69], [53, 57, 60, 65], [55, 59, 62, 67]]
    melody = [76, 74, 72, 74, 76, 76, 76, None, 74, 74, 74, None, 76, 79, 79, None]
    total = 2 * 4 * 8 * beat
    out = silence(total + 2)
    cache = {}
    note = lambda m: cache.setdefault(m, box_note(midi(m)))
    for rep in range(2):
        for bar, ch in enumerate(chords):
            t0 = (rep * 4 + bar) * 8 * beat
            for k, m in enumerate([ch[0], ch[1], ch[2], ch[3], ch[2], ch[1], ch[2], ch[1]]):
                mix(out, note(m - 12 if k == 0 else m), t0 + k * beat, 0.25 if k else 0.35)
            for k in range(4):
                m = melody[bar * 4 + k] if rep == 0 else [72, 71, 69, 67][bar] + [0, 2, 4, 7][k] * (k % 2)
                if m:
                    mix(out, note(m), t0 + k * 2 * beat, 0.45)
    # хвост последних нот вливается в начало: петля без обрыва
    n = int(total * SR)
    for i in range(len(out) - n):
        out[i] += out[n + i]
    return normalize(lowpass(out[:n], 5000), 0.6)


def storm_drone(rnd):
    """Тревожный слой-заглушка: низкий дрон A (ля) с медленной пульсацией, петля 12 с."""
    dur = 12.0
    n = int(dur * SR)
    out = [0.0] * n
    for f, amp in [(55.0, 1.0), (110.0, 0.5), (164.8, 0.3), (220.0, 0.15)]:
        for i in range(n):
            t = i / SR
            out[i] += amp * math.sin(TAU * f * t + 0.3 * math.sin(TAU * 0.25 * t)) * (0.7 + 0.3 * math.sin(TAU * t / 3))
    return normalize(lowpass(out, 900), 0.55)


def write(path, x):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, v)) * 32767)) for v in x))


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else "."
    os.makedirs(out, exist_ok=True)
    rnd = random.Random(64)
    sounds = {
        "horn-near": horn_near(), "horn-far": horn_far(), "horn-warn": horn_warn(), "bell": bell(),
        "wreck": wreck(rnd), "thunder": thunder(rnd), "ratchet": ratchet(rnd), "click": click(rnd),
        "gulls": gulls(rnd), "wind": wind(rnd), "rain": rain(rnd),
        "gull": gull(rnd),  # последним: rnd общий, остальные звуки не меняются
    }
    rnd2 = random.Random(89)  # свой сид: прежние файлы не меняются
    sounds["flash"] = flash(rnd2)
    sounds["signal"] = signal(rnd2)
    glass_rnd = random.Random(90)  # свой rnd: прежние звуки не меняются
    sounds["wipe"] = wipe(glass_rnd)
    sounds["drip"] = drip(glass_rnd)
    sounds["page"] = page(random.Random(130))  # свой rnd: прежние звуки не меняются
    # музыка-заглушка: build-audio.sh берёт её, только если нет записанной темы (_raw/audio/theme_src.*)
    sounds["theme"] = theme()
    sounds["storm"] = storm_drone(random.Random(102))
    for name, x in sounds.items():
        write(os.path.join(out, name + ".wav"), x)
        print(f"{name}: {len(x) / SR:.2f} s")


if __name__ == "__main__":
    main()
