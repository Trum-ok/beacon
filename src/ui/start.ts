// Экран старта в одну фразу: «Держи телефон перед собой — ты светишь». Касание → `startNight()`.
// Виден в `phase` = `start`; проезд камерой до него — задача «Вступление».
import { startNight } from "../core/night"
import { best, phase } from "../core/state"

const title = font("lora", { weights: [700], italic: true })
const body = font("nunito")

/** Виджет старта поверх сцены (виден в `phase` = `start`). Подключает `src/boot.ts`. */
export const mountStart = (scene: Scene): void => {
  const hint = UIText("коснись, чтобы зажечь фонарь").style({
    fontFamily: body, fontSize: 15, color: "#ffe3a8", mt: 22, opacity: 0.85,
  })
  const tap = UIButton(
    UIText("Маяк").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 44, color: "#ffe3a8" }),
    UIText("Держи телефон перед собой — ты светишь").style({
      fontFamily: body, fontSize: 24, fontWeight: 700, color: "#f2f5ff", mt: 10, textAlign: "center",
    }),
    hint,
    UIText(() => (best.value > 0 ? `лучшая ночь: спасено ${best.value}` : "")).style({
      fontFamily: body, fontSize: 13, color: "#b9c8ea", mt: 8,
    }),
  )
    .named("start")
    .style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", px: 32,
      bgGradient: "radial-gradient(circle at 50% 50%, rgba(12,24,52,0.35), rgba(8,16,38,0.82))",
    })
    .onClick(() => startNight())

  const widget = UIWidget(tap).style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "start" ? "flex" : "none"),
  })
  scene.widgets.append(widget)
}
