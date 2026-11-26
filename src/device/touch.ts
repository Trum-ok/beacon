// Источник «взял / положил» по касанию: тап по свободной части сцены переключает «держит».
// Фоллбэк там, где нет датчиков (симулятор, веб, headless). Тапы по кнопкам HUD сюда не
// доходят: UIButton забирает касание себе (docs: runtime/touch.md, «Taps on a HUD over a scene»).
import { mode, holding, setHolding } from "../core/state"

export const installTouchHolding = (scene: Scene): void => {
  scene.addEventListener("click", () => {
    if (mode.value === "start" || mode.value === "finish") return // онбординг или лагерь на экране
    setHolding(!holding.value, "touch")
  })
}
