// Выбор источника «взял / положил». Все источники пишут только через `setHolding` (core/state).
// #24: если есть device.motion — подключить детектор (свой файл `device/motion.ts`), касание
// оставить как запасной путь. Остальные области от этого не меняются.
import { installTouchHolding } from "./touch"

export const installHoldingSource = (scene: Scene): void => {
  installTouchHolding(scene)
}
