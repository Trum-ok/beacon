# core — ядро: состояние, шина, правила, часы, сохранения

Через ядро общаются все области (сами области друг друга не импортируют, кроме scene → scene).
Системы и слушатели перечислены только в `src/boot.ts`.

- `events.ts` — шина `bus` (`on/off/emit`): `hold` (взял/положил), `mode` (переход StateMachine,
  `from` = "" при первом входе), `sit` (герой сел / начал вставать, шлёт `scene/hero.ts`), `thought`
  (мысль готова, показывает ui), `toss` (просьба подбросить ветку, шлют ui/device, ловит
  `scene/camp.ts`), `flare` (ветка упала в огонь, шлёт `scene/camp.ts`; звук и вибрация — по нему),
  `journal` (запись журнала готова, шлёт `ai/journal.ts`, показывает ui). `evt()` — строка `[evt] …`
  для flow-тестов; тип `Mode` = `start | walk | camp | finish`.
- `state.ts` — общие signal'ы (кто пишет — указано у каждого, остальные только читают):
  - `holding` + `setHolding(held, source)` — единственный вход «взял / положил» (источники в
    `device/`), пишет `[evt] pickup|putdown <source>` и `bus "hold"`; `HoldSource` = touch | motion;
  - `mode` — зеркало StateMachine, пишет `core/game.ts`;
  - `distance` — абсолютная позиция на тропе, м, пишет герой; между запусками сохраняется,
    `Game.reset` её не обнуляет;
  - `sessionStart` (пишет `Game.begin`) / `sessionDistance` (computed, км сессии для HUD),
    `sessionBiomes` (биомы сессии по порядку, пишет `game.ts`), `task` (пишет `Game.begin`),
    `seed` (сид тропы, не меняется в рантайме);
  - `biome` — биом под героем (id из `scene/biome.ts`), пишет только сцена (`Sky`);
  - привал (#38): `look` `{yaw, pitch}` — осмотр, пишет только `device/`, читает камера; `LOOK_LIMIT`
    — пределы осмотра; `fireHit.test(x, y)` — попадание касания в огонь, ставит `scene/camp.ts`,
    спрашивает `device/touch.ts`; `heroHead` — макушка героя на экране (px), пишет `scene/camera.ts`
    вне хода, читает пузырь мысли (`ui/thought.ts`).
- `save.ts` — `localStorage` `trail.save` = `{v, seed, d}` — только сид и позиция; `loadSave()` /
  `writeSave()`.
- `clock.ts` — игровые часы `clock.dt` / `clock.now` и ускорение `speed` / `setSpeed()` (ускоряет
  только путь, не `Time.scale`).
- `game.ts` — system `Game`: StateMachine start → идёт ⇄ привал → финиш (лагерь), `begin(task)` /
  `finish()` / `again()`; тикает часы раньше всех в кадре, сохраняет позицию.
- `journal.ts` — `localStorage` `trail.journal` — список сессий `{date, km, biomes, task, title, text}`;
  `loadJournal()` / `appendJournal()`, тип `JournalRecord`.
- `biomes.ts` — русские названия биомов `BIOME_NAMES` / `biomeNames()` (чистый, и для сервера).

Тесты: `walk` — км растут на ходу и стоят на привале; `session` — онбординг → ×10 → «Закончить» →
«Ещё путь»; `save` — пройти, «Закончить», перезапуск — тот же километр; `holding` — идёт ⇄ привал по тапу.
