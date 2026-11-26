// Кнопка привала «Ветку в костёр» (#38): внизу слева, напротив «Закончить», только на привале. Явная
// подсказка, что костёр живой: то же делает тап по огню (`device/touch.ts`). Шлёт `bus "toss"` —
// ветку бросает сцена; отклик (полёт, искры, треск, вибрация) — у своих областей.
import { bus } from "../core/events"
import { mode } from "../core/state"
import { THEME } from "./theme"

export const mountCampActions = (scene: Scene): void => {
  const toss = UIButton(
    UIImage(assetIcon("lucide:flame")).style({ width: 18, height: 18, tintColor: THEME.accent }),
    UIText("Ветку в костёр").style({
      fontFamily: THEME.family.body,
      fontWeight: 700,
      fontSize: THEME.font.small,
      color: THEME.text,
    }),
  )
    .named("toss")
    .style({
      bgColor: THEME.panel,
      borderRadius: 999,
      height: THEME.touch,
      alignItems: "center",
      px: 16,
      gap: 8,
      $pressed: { transform: "scale(0.92)", bgColor: THEME.ember, duration: THEME.ms.press },
    })
    .onClick(() => bus.emit("toss"))

  const box = UIWidget(toss)
    .named("camp-actions")
    .style({
      bottom: "comfort-bottom",
      left: "comfort-left",
      display: () => (mode.value === "camp" ? "flex" : "none"),
    })

  // появляется не вместе с переходом, а когда герой уже у огня
  bus.on("mode", (to) => {
    if (to === "camp") box.animateFrom({ opacity: 0, transform: "translateY(10px)", delay: 700, duration: THEME.ms.enter })
  })

  scene.widgets.append(box)
}
