// Вибрация: единственное место, где игра трогает `device.vibrate`. Стили семантические (длины нет):
// iOS — UIFeedbackGenerator, Android — системные эффекты, веб — одно «бзз», desktop/headless — no-op.
// Для тестов каждый импульс пишется в лог: `[evt] haptic <стиль> <повод>`.
import { clock } from "../core/clock"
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

/** Корабль, мелькающий на краю луча, «щёлкает» не чаще раза в столько игровых секунд (как и гудок). */
const LIT_GAP = 2.5

/** Вибрация на события шины (docs/DESIGN.md, «Звук и вибрация»). Подключает `src/boot.ts`. */
export const installHaptics = (): void => {
  const litAt = new Map<number, number>()
  bus.on("night", () => litAt.clear())
  bus.on("ship", (id, state) => {
    if (state === "lit") {
      const last = litAt.get(id)
      if (last !== undefined && clock.now - last < LIT_GAP) return
      litAt.set(id, clock.now)
      haptic("selection", "lit")
    } else if (state === "docked") haptic("success", "docked")
    else if (state === "wrecked") haptic("heavy", "wrecked")
  })
  bus.on("warn", () => haptic("warning", "warn"))
  bus.on("lightning", () => haptic("thud", "lightning"))
  bus.on("crank", () => haptic("light", "crank"))
  bus.on("reply", (id) => haptic(id === null ? "tick" : "medium", "reply")) // вспышка: ответил — плотнее
  bus.on("wipe", () => haptic("soft", "wipe")) // мах по стеклу
  bus.on("page", () => haptic("soft", "page")) // листнули стопку записок на рассвете
}
