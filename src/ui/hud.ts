// HUD поверх 3D: режим и километры. Кнопки «закончить» и ускорение — #20 (UIButton забирает тап
// себе, поэтому не конфликтует с касанием по сцене в `device/touch.ts`).
// HUD только читает signal'ы ядра, в игру не лезет.
import type { Mode } from "../core/events"
import { distance, mode } from "../core/state"
import { THEME } from "./theme"

const MODE_LABEL: Record<Mode, string> = { start: "старт", walk: "идёт", camp: "привал" }

/** Километры для показа: «0.00 км». */
export const formatKm = (meters: number): string => (meters / 1000).toFixed(2) + " км"

export const mountHud = (scene: Scene): void => {
  const hud = UIWidget(
    UIRow(
      UIText(() => MODE_LABEL[mode.value])
        .named("hud-mode")
        .style({ color: THEME.text, fontSize: THEME.font.body }),
      UIText(() => formatKm(distance.value))
        .named("hud-km")
        .style({ color: THEME.text, fontSize: THEME.font.body }),
    ).style({
      justifyContent: "space-between",
      alignItems: "center",
      bgColor: THEME.panel,
      borderRadius: THEME.radius,
      px: THEME.pad,
      py: 10,
    }),
  )
    .named("hud")
    .style({ top: "safe-top", left: THEME.pad, right: THEME.pad })
  scene.widgets.append(hud)
}
