// Жизненный цикл: `app` pause → событие `pause` (ночь встаёт), resume → `resume` (экран «продолжить»,
// затем `recenter`). Headless pause/resume не шлёт — там «свернул» моделируется `clock` и ловится по `dt`.
// КАРКАС: задача «Ввод» (эпик Must).

/** Подписка на `app` pause/resume. Подключает `src/boot.ts`. */
export const installLifecycle = (): void => {}
