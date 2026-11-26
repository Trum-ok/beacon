# ui — онбординг, HUD, привал, итог и журнал

Импортирует только `core/`. Всё монтирует `src/boot.ts`.

- `theme.ts` — токены `THEME`.
- `format.ts` — форматтеры чисел `formatKm` / `formatDistance` (один формат в HUD, онбординге, журнале).
- `hud.ts` — `mountHud(scene, onFinish)` — км, ×1/×10/×60 (`SPEEDS`, кнопки `speed-1` / `speed-10` / `speed-60`;
  только на ходу — на привале и в лагере скрыты), «Закончить».
- `onboarding.ts` — `showOnboarding(scene, onStart)` — кнопка `start`, поле `task`.
- `thought.ts` — `mountThought(scene)` — пузырь мысли героя на привале по `bus "thought"`; висит над героем
  (`heroHead`), а не над экраном: при облёте камеры едет вместе с ним.
- `camp.ts` — `mountCampHint(scene)` — кнопки нет, костёр и есть кнопка: подсказка «Коснись огня» на
  привале, пока человек не бросил ни одной ветки (`bus "flare"` → больше не появляется, `localStorage`
  `trail.tossed`) (#38, #42).
- `finish.ts` — `mountFinish(scene, onAgain)` — карточка итога в лагере (после `bus "sit"`), запись по
  `bus "journal"`, «Ещё путь».

Тесты: `task` — поле «над чем работаю» → HUD; `session` — онбординг → ×10 → «Закончить» → «Ещё путь»;
`finish*` — лагерь и итог: герой сел → карточка → «Ещё путь».
