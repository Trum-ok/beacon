# device — «взял / положил», жесты привала, вибрация, жизненный цикл

Импортирует только `core/`. Подключает `src/boot.ts`.

- `holding.ts` — `installHoldingSource(scene)` выбирает источник «взял / положил» (сейчас — касание;
  `device.motion` с задержкой и гистерезисом — #24). Все источники пишут только через `setHolding`.
- `touch.ts` — `installTouchHolding(scene)`: тап по свободной части сцены (кнопки HUD его не получают).
  На привале (#38) различает свайп (> 14 pt) → осмотр / тап по огню (`fireHit`, ставит `scene/camp.ts`)
  → `bus "toss"` / тап мимо → «положил». Тап по огню ловится через 0,9 с после «сел» (`SETTLED` в `scene/camp.ts`).
- `look.ts` — system `Look` (привал, #38): наклон (`attitude`) + свайп (`swipeLook` / `endSwipeLook`) →
  signal `look` (пределы `LOOK_LIMIT`), камера поворачивает взгляд.
- `haptics.ts` — `haptic(style, why)` — единственный вызов `device.vibrate`; `wireHaptics()` — импульс
  на привал / с привала и `haptic heavy branch` по `bus "flare"` (лог `[evt] haptic …`).

Тесты: `holding` — идёт ⇄ привал по тапу; `camp-play` — привал: свайп → `look`, ветка кнопкой и тапом по
огню → land / flare / haptic, тап мимо → идёт. «Положил» на привале в тестах — тап `(300, 300)`:
`(200, 500)` бывает огнём (там — ветка).
