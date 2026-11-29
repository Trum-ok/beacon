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
/** Тревога у скал — не чаще раза в столько игровых секунд на весь залив (как и гудок, `audio/cues.ts`). */
const WARN_GAP = 6

/** Вибрация на события шины (docs/DESIGN.md, «Звук и вибрация»). Подключает `src/boot.ts`. */
export const installHaptics = (): void => {
  const litAt = new Map<number, number>()
  let warnAt = -Infinity
  bus.on("night", () => {
    litAt.clear()
    warnAt = -Infinity
  })
  bus.on("ship", (id, state) => {
    if (state === "lit") {
      const last = litAt.get(id)
      if (last !== undefined && clock.now - last < LIT_GAP) return
      litAt.set(id, clock.now)
      haptic("selection", "lit")
    } else if (state === "docked") haptic("success", "docked")
    else if (state === "wrecked") haptic("heavy", "wrecked")
  })
  bus.on("warn", () => {
    if (clock.now - warnAt < WARN_GAP) return
    warnAt = clock.now
    haptic("warning", "warn")
  })
  bus.on("lightning", () => haptic("thud", "lightning"))
  bus.on("crank", () => haptic("light", "crank"))
  bus.on("reply", () => haptic("medium", "reply")) // луч поймал мигающего — маяк ответил
  bus.on("wipe", () => haptic("soft", "wipe")) // мах по стеклу
  bus.on("page", () => haptic("soft", "page")) // листнули стопку записок на рассвете
  bus.on("share", () => haptic("soft", "share")) // открытка ночи — в «Поделиться»
}
