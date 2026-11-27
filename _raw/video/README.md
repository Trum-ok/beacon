# Видео-ночь: кадры, дорожка событий, детерминизм (#67)

Ролик собирается в Remotion из кадров самого приложения. Ночь воспроизводима: сценарий ввода `video`
(`SCRIPTS[3]` в `src/device/input.ts`, клавиша **Digit4**, сид **42**) + фиксированный шаг часов →
та же ночь кадр в кадр. Что в ней: вступление → экран старта → 16 кораблей, 15 луч проводит в гавань
в обход скал, корабль 2 «Тихоня» уходит на скалу (тревожный гудок, крушение, шлюпка доходит до гавани),
туман → дождь → шторм с 6 молниями → рассвет «спасено 15 из 16» и записки капитанов. Лампа в сценарии
не гаснет (завод не убывает, пока `inputKind` = `script`).

## Файлы

| файл | что |
| --- | --- |
| `tests/video-night.flow.json` | headless-проверка ночи по шагам (в обычном `verify.sh`, ~3 с) и 10 опорных кадров `video-*.png` |
| `make-flow.py` | плотный flow `out/frames.flow.json`: снимок каждые 3 кадра приложения (20 к/с игрового времени) |
| `track.py` | `out/track.json` для Remotion: PNG по порядку ↔ кадр приложения, события, наклон |
| `events.py` | дорожка `[evt] … f=` из лога (`--aim` — прицел, `--relative` — кадры от `[evt] night`) |
| `determinism.py` | два headless-прогона → те же события и прицел с теми же `f=`; `--desktop <лог>` — и ночь desktop |
| `autopilot.patch`, `bake.py` | как получен сценарий (перепечь, если поменялись корабли, скалы, гавань, луч) |
| `out/` | всё сгенерированное (в git не идёт) |

## Пересобрать кадры ролика

```bash
python3 -I _raw/video/make-flow.py                     # 3886 снимков
lecodes render --desktop --script _raw/video/out/frames.flow.json --width 844 --height 390 \
  --out-dir _raw/video/out/png --logs > _raw/video/out/desktop.log 2>&1      # ~11 мин на M1
python3 -I _raw/video/track.py _raw/video/out/desktop.log                    # → out/track.json
python3 -I _raw/video/determinism.py --desktop _raw/video/out/desktop.log    # ночь та же, что headless
```

Кадры `out/png/s00001.png` … по порядку. На desktop шаг `screenshot` сам крутит 3 кадра приложения
(`settle: 0` не помогает), поэтому снимок — каждые 3 кадра: 20 снимков на игровую секунду. В Remotion:
20 к/с — ночь в реальном времени (~3 мин 15 с), 30 к/с — в 1,5 раза быстрее (~2 мин 10 с).

`track.json`: `frames[]` — `{png, f, night, aim}` по порядку (`f` — кадр приложения, `night` — от
`[evt] night`; aim: `u v` прицела, `yaw pitch` — наклон телефона в градусах от позы старта, `x z` —
пятно на заливе, м), `events[]` — `{f, night, png, evt}`: `png` — индекс снимка, с которого событие
идёт (`sound once bell`, `sound loop ambient-rain` …; картинка — `ship 3 docked`, `lightning 0.78`,
`wreck 2 …`). Кадр снимка `track.py` берёт из лога (`[script] #… done shot` после `[evt] … f=`), а не
из счёта шагов. До ночи (120 снимков вступления и старта) `[evt]` по кадрам нет, там `f` — кадр
последнего события, грубо; с ночи шаг ровно 3 кадра. Прогон 2026-11-28: 3886 снимков, ночь с кадра 422,
`dawn saved=15 of=16` — снимок 3677, первая молния — 2279, крушение — 512.

Кадры до ночи на desktop не кадр в кадр (вступление идёт по реальному времени хоста, шаги клавиш и
снимков съедают разное число кадров: headless ночь с кадра 452, desktop — со своего), поэтому ночь
сверяется от `[evt] night`: она кадр в кадр та же на обоих хостах.

## Проверить детерминизм

```bash
python3 -I _raw/video/determinism.py      # ✓ события: 871 строк совпали / ✓ прицел (aim): 10925 строк совпали
```

## Перепечь сценарий (после правок кораблей, скал, гавани, луча, сглаживания)

Сценарий — не ручные ключи, а запись автопилота: каждые 15 кадров он смотрит на корабли и скалы и
ставит следующий ключ прицела (пятно на 5 м впереди корабля по пути A* в обход скал к воротам; корабль
2 ведёт на ближайшую скалу), сам же проигрывает эти ключи — значит, запечённые ключи дают ту же ночь.

```bash
git apply _raw/video/autopilot.patch      # временно: AutoSource на Digit9, корабли/скалы в globalThis
# tests/video-night.flow.json: Digit4 → Digit9 (в рабочей копии)
lecodes render --script tests/video-night.flow.json --width 844 --height 390 --logs > _raw/video/out/auto.log 2>&1
python3 -I _raw/video/bake.py _raw/video/out/auto.log --seed 42   # → src/device/video-night.ts
git apply -R _raw/video/autopilot.patch   # и вернуть Digit4
```

Сид в патче — `AUTO_SEED`. Сиды подбирались прогоном автопилота: у 42 и 777 — ровно одно крушение
(намеренное); у остальных потерянные корабли сносит течением на скалы в шторм. После перепечки
поправить ожидания в `tests/video-night.flow.json` (позиции и кадры событий —
`python3 -I _raw/video/events.py _raw/video/out/run1.log`) и прогнать `determinism.py`.
