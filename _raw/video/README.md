# Видео-ночь: кадры, дорожка событий, детерминизм (#67)

Ролик собирается в Remotion из кадров самого приложения. Ночь воспроизводима: сценарий ввода `video`
(`SCRIPTS[3]` в `src/device/input.ts`, клавиша **Digit4**, сид **777**) + фиксированный шаг часов →
та же ночь кадр в кадр. С укороченными дождём и штормом (29.11, ночь 140 с) — 12 кораблей; без тапов (29.11) сценарий
перепечён: «спасено 11 из 12», одно крушение (корабль 2), первая минута та же. Ниже — состав до укорочения. Что в ней: вступление → экран старта → 15 кораблей, 13 луч проводит в гавань
в обход скал (среди них две шхуны, #92: корабли 6 и 11 — медленные, по ~30 с от горизонта до ворот, и два пароходика с дымом — 8 и 12), корабль 2 «Ласточка» уходит на скалу (тревожный гудок, крушение с брызгами, шлюпка доходит
до гавани), один к рассвету пережидает в бухте (третья шхуна, 15); туман → дождь → шторм с 7 молниями → рассвет «спасено 13
из 15», журнал и записки (первой — команда из шлюпки, «и ещё N» листает), «Записки на стену» и стена в начале новой ночи. Лампа в сценарии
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
| `make-bridge.py` | плотный flow мостика `out/bridge.flow.json` (#103): пролог из рубки, точка входа `video/bridge.ts`, 340 снимков → `out/bridge/b*.png`, `out/bridge.mp4` (команды — в шапке скрипта, ~2 мин) |
| `make-night.py` | плотный flow ночи `out/night.flow.json` из самого `tests/video-night.flow.json` (шаг `frames: N` → снимки подряд) → `out/night/n*.png`, `out/night.log`, ~12 мин; `make-flow.py` устарел |
| `make-trailer.py`, `trailer-hl.flow.json` | трейлер: ленивая ночь `trailer` (`video/trailer.ts`, Digit8, ключи — `video/trailer-night.ts`, запёк автопилот с `AUTO_REACT`/`AUTO_IDLE`) — headless-прогон даёт события, генератор — flow только с нужными окнами: геймплей `g-*`, погода с одного ракурса `w-*`, пролёты камерой без UI `f-*` (F7 в `VIDEO.quiet`), страницы записок; `out/trailer/`, `out/trailer.windows.json` |
| `remotion/` | ролик: `prep.py` (расписание по событиям логов — нарезка ночи `SEGMENTS`, титры `TITLES`, звук по `[evt] sound …`) + `src/Mayak.tsx`; `bash _raw/video/remotion/render.sh` → `out/mayak.mp4` (сборка в `~/.cache/larp-remotion`) |
| `out/` | всё сгенерированное (в git не идёт) |

## Трейлер (#103, 29.11)

```bash
python3 -I _raw/video/make-bridge.py        # заставка l*.png + мостик b*.png → out/bridge/ (команды — в шапке)
bash .claude/skills/lecodes/scripts/lq.sh lecodes render --entry video/trailer.ts --script _raw/video/trailer-hl.flow.json \
  --width 844 --height 390 --logs -o _raw/video/out/trailer-hl.json > _raw/video/out/trailer-hl.log 2>&1
python3 -I _raw/video/make-trailer.py       # окна от событий ночи → out/trailer.flow.json (команда desktop — в шапке)
bash _raw/video/remotion/render.sh          # → out/mayak.mp4
```

Сцены — `prep.py`: заставка → мостик → экран-объяснение → пролёты → 4 клипа геймплея в реальном времени →
погода 2×2 → рассвет → три вида записок (`NOTE_PICK`, `NOTE_CROP` — по кадрам `out/trailer/notes-*.png`) →
карточка. Ленивую ночь перепечь: в патче `AUTO_REACT = 300`, `AUTO_IDLE = [[2300, 3600], [5000, 6400]]` (итог 7 из 9),
`bake.py <лог> --seed 777 --trailer` → `video/trailer-night.ts`.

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
последнего события, грубо; с ночи шаг ровно 3 кадра. Прогон 2026-11-28 (сид 42, до #75): 3886 снимков,
ночь с кадра 422. С #75 сид 777 и ночь длиннее — числа снимков пересчитать при следующей сборке ролика.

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
python3 -I _raw/video/bake.py _raw/video/out/auto.log --seed 777  # → src/device/video-night.ts
git apply -R _raw/video/autopilot.patch   # и вернуть Digit4
```

Автопилот машет по стеклу теми же `wipes`, что и `video` (без махов стекло заливает — ночь другая). Сид в патче — `AUTO_SEED` (в патче 42 — поставить нужный на время прогона, перед `git apply -R` вернуть 42,
иначе патч не снимется; в копии flow — `Digit9` и `[evt] night <сид>`, ожидание `input script auto`).
С #75 (после крушения новый корабль появляется через 3 с и не за разбитым): у 777 — одно намеренное
крушение и один пережидает, 15 из 17 (со шхунами #92 — 13 из 15); у 42 — лишнее крушение (14 из 16); 11, 314, 2026 — 4–7 крушений. После перепечки
поправить ожидания в `tests/video-night.flow.json` (позиции и кадры событий —
`python3 -I _raw/video/events.py _raw/video/out/run1.log`) и прогнать `determinism.py`.

Тапов нет (убраны 29.11): на сигнал отвечает луч, автопилот ловит мигающих сам (`reply` в логе).
Махи `wipes` стоят парами через ~80 кадров после каждого `glass wet` прогона (стекло от кораблей не
зависит). Перепечка 29.11: шхуна 6 с запасом автопилота `r.r + 2.6` у скалы 3 разбивалась — на время
прогона в `planPath` стоял `r.r + 3.6` (в патче остался 2.6; перед `patch -R` вернуть). Итог — 11 из 12.
