// Касания по сцене (фоллбэк «взял / положил» там, где нет датчиков: симулятор, веб, headless) и жесты
// привала (#38). Тапы по кнопкам HUD сюда не доходят: UIButton забирает касание себе (docs:
// runtime/touch.md, «Taps on a HUD over a scene»).
//
// Как различаются (один палец, один жест):
// - палец сдвинулся больше SWIPE_PX — это свайп: на привале он поворачивает взгляд (`look.ts`), в пути
//   ничего не делает; клик, которым хост заканчивает любой жест, после свайпа игнорируется;
// - тап по костру на привале (`fireHit` — область огня на экране, её считает сцена) — ветка в огонь;
// - любой другой тап — переключить «держит» (на привале — «положил», в пути — «взял»).
import { bus } from "../core/events"
import { fireHit, holding, mode, setHolding } from "../core/state"
import { endSwipeLook, swipeLook } from "./look"

/** pt — палец уехал дальше: уже не тап. Меньше 10 — дрожь пальца ломает тапы на телефоне. */
const SWIPE_PX = 14

export const installTouchHolding = (scene: Scene): void => {
  let moved = 0 // наибольший сдвиг пальца в текущем жесте, pt

  scene.addEventListener("touchstart", (ev) => {
    moved = 0
    const camp = mode.value === "camp"
    const end = (): void => { if (camp) endSwipeLook() }
    ev.track({
      onMove: (p) => {
        const dx = p.clientX - ev.clientX
        const dy = p.clientY - ev.clientY
        moved = Math.max(moved, Math.hypot(dx, dy))
        if (camp && moved > SWIPE_PX && mode.value === "camp") swipeLook(dx, dy)
      },
      onEnd: end,
      onCancel: end,
    })
  })

  scene.addEventListener("click", (ev) => {
    if (mode.value === "start" || mode.value === "finish") return // онбординг или лагерь на экране
    if (moved > SWIPE_PX) return // конец свайпа, не тап
    if (mode.value === "camp" && fireHit.test(ev.clientX, ev.clientY)) {
      bus.emit("toss", ev.clientX)
      return
    }
    setHolding(!holding.value, "touch")
  })
}
