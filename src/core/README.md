# core — ядро: шина, часы, сохранения

Через ядро общаются все области (сами области друг друга не импортируют, кроме scene → scene).
Системы и слушатели перечислены только в `src/boot.ts`.

- `events.ts` — шина `bus` (`on/off/emit`) по карте `GameEvents` (пока пустая: новое событие — строка
  туда); `evt()` — строка `[evt] …` для flow-тестов.
- `clock.ts` — игровые часы `clock.dt` / `clock.now` / `reset()`, ускорение `speed` / `setSpeed()`
  (ускоряет только игровое время, не `Time.scale`); system `Clock` тикает их первой в кадре.
- `save.ts` — `localStorage` с версией формата: `loadSave(key, version, valid)` → значение или `null`
  (нет / битое / чужая версия), `writeSave(key, version, data)`. Ключей пока нет.

Общих signal'ов пока нет; когда появятся — `state.ts` (у каждого — кто пишет).

Тесты: `smoke` — загрузка, `[evt] boot`, кадр.
