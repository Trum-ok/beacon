# core — ядро: состояние ночи, шина, часы, параметры, ночь-дуга

Через ядро общаются все области (сами области друг друга не импортируют, кроме scene → scene).
Системы и слушатели перечислены только в `src/boot.ts`.

- `state.ts` — signal'ы ночи, у каждого указан единственный писатель (`daylight` — выводится: этап `dawn` или итог; утром луча и рукояти нет, скалы видны, корабли сами идут в гавань): `phase`, `stage`, `nightTime`,
  `seed`, `weather`, `flash` (пишет `night.ts`); `spot`, `inputKind`, `lampDrain` (`device/input.ts`; `lampDrain` — сценарий разрешил убывание завода, окно `cranks`); `lamp`, `cranking`
  (`ui/crank.ts`); `loading` — загрузочный экран до проезда (`scene/intro.ts`); `glass` — стекло фонарной 0…1 (`scene/glass.ts`); `coach` — немые подсказки (`ui/coach.ts`); `marks` — их цели на экране (`scene/marks.ts`); `fleet` (`scene/ships.ts`) и из него `docked` / `total`; `viewport` (размер экрана) и из него `portrait` (`scene/world.ts`, system `Framing`); `report`, `best`
  (`night.ts`); `dawnNotes` (`ai/`).
- `events.ts` — шина `bus` (`on/off/emit`) по карте `GameEvents` (у каждого события — кто шлёт и кто
  ловит), тип `Stage`. Жесты (#88): `wipe` шлёт `device/input.ts`, `signal` и `reply` —
  `scene/ships.ts`, `glass` — `scene/glass.ts`; `evt()` — строка `[evt] … f=<кадр>` для flow-тестов и видео.
- `controls.ts` — все параметры управления и ощущения: `LAMP`, `BAY`, `HARBOR`, `TILT`, `FINGER`,
  `SMOOTH`, `BEAM`, `SHIP`, `ROCKS`, `CRANK`, `FLASH` (сигнал корабля и ответ лучом), `GLASS` (заливка
  стекла, мах-протирка), `WAVE`, `beamRadius(lamp, glass)` — радиус «в луче» с заводом и стеклом, `beamBright(lamp)` — яркость от завода. Только данные — числа крутить здесь.
- `wave.ts` — `waveAt(x, z, t, wind, out)` заполняет и возвращает `out: WavePoint` `{ y, pitch, roll }`
  (без аллокаций: у вызывающего свой объект, поля забирать сразу): одна волна для воды (`scene/weather.ts`)
  и качания кораблей (`scene/ships.ts`); числа — `WAVE`.
- `report.ts` — типы `ShipState`, `ShipInfo`, `NightReport`, `Dawn`, `DawnNotes`; без SDK — его
  импортирует и `ai/*.server.ts`.
- `night.ts` — ночь-дуга: таблица `STAGES`, `NIGHT_LENGTH`, `endIntro(how)`, `startNight(seed?)`, `againNight()`, `pauseNight(why)`,
  `continueNight()`, system `Night` (после `Clock`). Подробно — ниже.
- `clock.ts` — игровые часы `clock` и system `Clock` (первой в кадре). Подробно — ниже.
- `save.ts` — `localStorage` с версией формата: `loadSave`, `writeSave`. Подробно — ниже.
- `video.ts` — режимы съёмки ролика `VIDEO` (`bridge` — пролог из рубки, `scene/bridge.ts`; надписи вступления
  скрыты, `ui/start.ts`). Ставит точка входа `video/*.ts` до `boot()`; в игре (`main.ts`) всё выключено.

## Ночь-дуга (`night.ts`)

- При загрузке `phase` = `intro` (пролог ~14 с и проезд камеры, `scene/intro.ts`; такты — событие `intro`); `endIntro("end" | "skip")` — доехал
  или пропущен касанием (`ui/start.ts`) → `phase` = `start`, `[evt] intro end|skip` (только из `intro`).
  `startNight(seed?)` → сид
  (случайный, если не дан), `phase` = `night`, `clock.reset()`, `nightTime` = 0, `report` = `null`;
  события и лог по порядку: `night` (`[evt] night <сид>`), `stage calm` (`[evt] stage calm`), `recenter`.
- `nightTime` идёт по `clock.dt` только в `phase` = `night`. Этапы — по `STAGES`, строго по порядку
  (кадр, перескочивший несколько, шлёт каждый): событие `stage` + `[evt] stage <этап>`.
- `weather` плавно (τ = 5 с) идёт к значениям этапа (таблица `WEATHER` в файле): тихо — лёгкий туман;
  туман — плотный; дождь — дождь и течение 0,35 м/с; шторм — ветер 1, течение 0,6 м/с; рассвет — всё
  стихает. Направление течения — по сиду, поперёк залива (±X, чуть по Z).
- Молнии — только в шторме: моменты, длительность (0,3–0,5 с) и сила (0,6–1) из сида (mulberry32), тот
  же сид → те же молнии на тех же секундах. `flash` = сила, резко вверх и мягко вниз; событие
  `lightning(power)` + `[evt] lightning <сила>`.
- Рассвет — на `NIGHT_LENGTH`, или раньше: на этапе `dawn`, если флот не пуст и все `docked` / `wrecked`
  (пустой флот раннего рассвета не даёт). `report` из `fleet`: `lost` / `lit` → `outcome: "waited"`;
  `phase` = `dawn`; `[evt] dawn saved=N of=M`; событие `dawn`. **Недошедших в `waited` переводит
  `scene/ships.ts` сам по событию `dawn`** (`fleet` пишет только он). Пустой флот — «спасено 0 из 0».
- Рекорд `best` — `localStorage` `mayak.best` (версия 1), читается при загрузке модуля, пишется на
  рассвете, если побит.
- Пауза: `pauseNight("menu")` (кнопка паузы в HUD, Escape / P) или событие `pause` (`app` свёрнуто) → `phase` = `paused`
  (`[evt] pause menu|app`), ночь стоит. `resume` фазу не трогает — меню паузы в HUD: «Продолжить» →
  `continueNight()` → `night`, `[evt] continue`, `recenter`; «Новая ночь» → `startNight()`; «Ещё ночь» на рассвете → `againNight()`
  (только из `dawn`, один раз до новой ночи): `[evt] again` и событие `again`, ночь начинает `scene/finale.ts`
  в конце пролёта к фонарю.
- Разработка и тесты: клавиша **F** — ускорение ×30 (`setSpeed`) и обратно; `[evt] speed x30`.
  Шаг `clock` во flow ночь не двигает: 3D-системы прыжок часов не видят.
- `clock.ts` — игровые часы `clock.dt` / `clock.now` / `clock.frame` / `reset()` /
  `setFixedStep(step)` (сценарий ввода: кадр N — всегда та же секунда ночи), ускорение `speed` /
  `setSpeed()`; system `Clock` тикает их первой в кадре и двигает номер кадра в `evt`.
- `save.ts` — `localStorage` с версией формата: `loadSave(key, version, valid)` → значение или `null`
  (нет / битое / чужая версия), `writeSave(key, version, data)`. Ключи: `mayak.best` (`night.ts`), `mayak.notes-wall` (`scene/notes-wall.ts`).

Тесты: `smoke` — загрузка, `[evt] boot`, кадр; `night` — старт → все этапы по порядку
(ускорение клавишей F) → молния → рассвет «спасено 0 из M» → «Ещё ночь»; кадры старта, HUD, рассвета.
