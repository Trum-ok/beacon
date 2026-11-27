// Вибрация: единственное место, где игра трогает `device.vibrate`. Стили семантические (длины нет):
// iOS — UIFeedbackGenerator, Android — системные эффекты, веб — одно «бзз», desktop/headless — no-op.
// Для тестов каждый импульс пишется в лог: `[evt] haptic <стиль> <повод>`.
import { evt } from "../core/events"

/** Один короткий импульс. Никогда не бросает: где вибрации нет — просто лог. */
export const haptic = (style: HapticStyle, why: string): void => {
  try {
    device.vibrate(style)
  } catch {
    // нет хоста / нет моторчика — отклик всё равно есть картинкой
  }
  evt("haptic", style, why)
}

/** Подписки вибрации на шину (`ship`, `crank`, `lightning`…) — задача #64. Подключает `src/boot.ts`. */
export const installHaptics = (): void => {}
