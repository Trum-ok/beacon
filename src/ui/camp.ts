// Подсказка привала: костёр — сам «кнопка», видимой кнопки нет (ветка — тапом по огню, `device/touch.ts`).
// Пока человек ни разу не подбросил ветку, на каждом привале, когда герой сел и камера долетела, под
// костром (левая треть кадра, снизу) проступает тихая строка «Коснись огня — подбросишь ветку». Первая
// ветка в огне (`bus "flare"`) — строка уходит и больше не появляется (`localStorage` `trail.tossed`).
// Касания не ловит (`pointerEvents: "none"`): тап по ней — это тап по сцене.
// Лог: `[evt] hint fire show` / `[evt] hint fire hide`.
import { bus, evt } from "../core/events"
import { mode } from "../core/state"
import { THEME } from "./theme"

const KEY = "trail.tossed"
const DELAY = 900 // мс после «сел» — тогда же костёр начинает ловить тап (`scene/camp.ts`, SETTLED)

const known = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "1"
  } catch {
    return false
  }
}

export const mountCampHint = (scene: Scene): void => {
  const shown = signal(false)
  let tossed = known()
  let timer: ReturnType<typeof setTimeout> | null = null

  const hint = UIWidget(
    UIImage(assetIcon("lucide:flame")).style({ width: 16, height: 16, tintColor: THEME.accent }),
    UIText("Коснись огня — подбросишь ветку").style({
      fontFamily: THEME.family.body,
      fontWeight: 600,
      fontSize: THEME.font.hint,
      color: THEME.textDim,
    }),
  )
    .named("camp-hint")
    .style({
      bottom: "comfort-bottom",
      left: "comfort-left",
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      px: 12,
      py: 8,
      borderRadius: 999,
      bgColor: THEME.panel,
      pointerEvents: "none",
      display: () => (shown.value && mode.value === "camp" ? "flex" : "none"),
    })

  const hide = (): void => {
    if (timer) clearTimeout(timer)
    timer = null
    if (!shown.peek()) return
    shown.value = false
    evt("hint", "fire hide")
  }

  bus.on("sit", (s) => {
    if (!s) return hide()
    if (tossed) return
    timer = setTimeout(() => {
      timer = null
      if (tossed || mode.peek() !== "camp") return
      shown.value = true
      evt("hint", "fire show")
      hint.animateFrom({ opacity: 0, transform: "translateY(8px)", duration: THEME.ms.enter })
    }, DELAY)
  })
  bus.on("flare", () => {
    hide()
    if (tossed) return
    tossed = true
    try {
      localStorage.setItem(KEY, "1")
    } catch {
      // нет хранилища — подсказка вернётся при следующем запуске, не страшно
    }
  })
  bus.on("mode", (to) => { if (to !== "camp") hide() })

  scene.widgets.append(hint)
}
