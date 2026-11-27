// Жизненный цикл: `app` pause → событие `pause` (ночь встаёт), resume → `resume` (экран «продолжить»,
// затем `recenter`). Headless pause/resume не шлёт — там «свернул» моделируется `clock` и ловится по `dt`.
import { bus, evt } from "../core/events"

/** Подписка на `app` pause/resume. Подключает `src/boot.ts`. */
export const installLifecycle = (): void => {
  app.addEventListener("pause", () => {
    evt("app", "pause")
    bus.emit("pause")
  })
  app.addEventListener("resume", () => {
    evt("app", "resume")
    bus.emit("resume")
  })
}
