# core — ядро: состояние ночи, шина, часы, параметры, ночь-дуга

Через ядро общаются все области (сами области друг друга не импортируют, кроме scene → scene).
Системы и слушатели перечислены только в `src/boot.ts`.

- `state.ts` — signal'ы ночи, у каждого указан единственный писатель: `phase`, `stage`, `nightTime`,
  `seed`, `weather`, `flash` (пишет `night.ts`); `spot`, `inputKind` (`device/input.ts`); `lamp`
  (`ui/crank.ts`); `fleet` (`scene/ships.ts`) и из него `docked` / `total`; `report`, `best`
  (`night.ts`); `dawnNotes` (`ai/`).
- `events.ts` — шина `bus` (`on/off/emit`) по карте `GameEvents` (у каждого события — кто шлёт и кто
  ловит), тип `Stage`; `evt()` — строка `[evt] … f=<кадр>` для flow-тестов и видео.
- `controls.ts` — все параметры управления и ощущения: `LAMP`, `BAY`, `HARBOR`, `TILT`, `FINGER`,
  `SMOOTH`, `BEAM`, `SHIP`, `ROCKS`, `CRANK`, `beamRadius(lamp)`. Только данные — числа крутить здесь.
- `report.ts` — типы `ShipState`, `ShipInfo`, `NightReport`, `Dawn`, `DawnNotes`; без SDK — его
  импортирует и `ai/*.server.ts`.
- `night.ts` — ночь-дуга: таблица `STAGES`, `NIGHT_LENGTH`, `startNight(seed?)`, system `Night`
  (после `Clock`). **Каркас** — логика в задаче «Ночь-дуга».
- `clock.ts` — игровые часы `clock.dt` / `clock.now` / `clock.frame` / `reset()` /
  `setFixedStep(step)` (сценарий ввода: кадр N — всегда та же секунда ночи), ускорение `speed` /
  `setSpeed()`; system `Clock` тикает их первой в кадре и двигает номер кадра в `evt`.
- `save.ts` — `localStorage` с версией формата: `loadSave(key, version, valid)` → значение или `null`
  (нет / битое / чужая версия), `writeSave(key, version, data)`. Ключ рекорда `best` — задача «Ночь-дуга».

Тесты: `smoke` — загрузка, `[evt] boot`, кадр; `night` — дуга целиком на ускорении (задача «Ночь-дуга»).
