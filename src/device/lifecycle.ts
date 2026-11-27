// Жизненный цикл: `app` pause → событие `pause` (ночь встаёт), resume → `resume` (экран «продолжить»,
// затем `recenter`). Headless pause/resume не шлёт — там «свернул» моделируется `clock` и ловится по `dt`.
// Экран держит `app.setKeepAwake` (SDK 2.14.8+): наклон для ОС не активность, без него экран гаснет
// посреди ночи. Повтор на `resume` безопасен; старый viewer без метода — пропускаем и пишем в лог.
import { bus, evt } from "../core/events"

const keepAwake = (): void => {
  const on = typeof app.setKeepAwake === "function"
  if (on) app.setKeepAwake(true)
  evt("app", "keep-awake", on ? "on" : "unsupported")
}

/** Подписка на `app` pause/resume и keep-awake. Подключает `src/boot.ts`. */
export const installLifecycle = (): void => {
  keepAwake()
  app.addEventListener("pause", () => {
    evt("app", "pause")
    bus.emit("pause")
  })
  app.addEventListener("resume", () => {
    evt("app", "resume")
    keepAwake()
    bus.emit("resume")
  })
}
