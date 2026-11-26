// Вибрация: единственное место, где игра трогает `device.vibrate`. Стили семантические (длины нет):
// iOS — UIFeedbackGenerator, Android — системные эффекты, веб — одно «бзз», desktop/headless — no-op.
// Для тестов каждый импульс пишется в лог: `[evt] haptic <стиль> <повод>`.
import { bus, evt } from "../core/events"

/** Один короткий импульс. Никогда не бросает: где вибрации нет — просто лог. */
export const haptic = (style: HapticStyle, why: string): void => {
  try {
    device.vibrate(style)
  } catch {
    // нет хоста / нет моторчика — отклик всё равно есть картинкой
  }
  evt("haptic", style, why)
}

/** Отклик на «взял / положил»: сели у костра — мягкий тычок, пошли дальше — лёгкий; ветка в огне — плотный. */
export const wireHaptics = (): void => {
  bus.on("mode", (to, from) => {
    if (from === "walk" && to === "camp") haptic("medium", "camp")
    else if (from === "camp" && to === "walk") haptic("light", "walk")
  })
  // ветка упала в огонь — плотный толчок вместе со снопом искр
  bus.on("flare", () => haptic("heavy", "branch"))
}
