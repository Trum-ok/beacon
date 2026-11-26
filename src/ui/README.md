# ui — онбординг, HUD, привал, итог и журнал

Импортирует только `core/`. Всё монтирует `src/boot.ts`.

- `theme.ts` — токены `THEME`.
- `format.ts` — форматтеры чисел `formatKm` / `formatDistance` (один формат в HUD, онбординге, журнале).
- `hud.ts` — `mountHud(scene, onFinish)` — км, ×1/×10/×60 (`SPEEDS`, кнопки `speed-1` / `speed-10` / `speed-60`),
  «Закончить».
- `onboarding.ts` — `showOnboarding(scene, onStart)` — кнопка `start`, поле `task`.
- `thought.ts` — `mountThought(scene)` — пузырь мысли героя на привале по `bus "thought"`.
- `camp.ts` — `mountCampActions(scene)` — кнопка `toss` «Ветку в костёр» на привале (#38) →
  `bus "toss"`.
- `finish.ts` — `mountFinish(scene, onAgain)` — карточка итога в лагере (после `bus "sit"`), запись по
  `bus "journal"`, «Ещё путь».

Тесты: `task` — поле «над чем работаю» → HUD; `session` — онбординг → ×10 → «Закончить» → «Ещё путь»;
`finish*` — лагерь и итог: герой сел → карточка → «Ещё путь».
