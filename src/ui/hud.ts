// HUD поверх 3D: сверху — режим и километры слева, ускорение ×1 / ×10 / ×60 справа; снизу справа —
// «Закончить». Центр экрана свободен: тап по сцене — «взял / положил» (`device/touch.ts`), а
// UIButton забирает тап себе. Пока телефон лежит (идёт), HUD приглушён; на привале — в полную силу.
// HUD читает signal'ы ядра; ускорение — `setSpeed`, конец сессии — колбэк `onFinish` из boot.
// Зона касания каждой кнопки — не меньше THEME.touch (44 pt): у ускорения кнопка 44×44 прозрачная,
// а видимый «чип» внутри компактнее; пилюли HUD — высотой 44.
import { setSpeed, speed } from "../core/clock"
import type { Mode } from "../core/events"
import { bus } from "../core/events"
import { mode, sessionDistance } from "../core/state"
import { formatKm } from "./format"
import { THEME } from "./theme"

const MODE_LABEL: Record<Mode, string> = { start: "старт", walk: "идёт", camp: "привал" }

/** Множители ускорения в переключателе. */
export const SPEEDS = [1, 10, 60] as const

const label = (size: number, weight = 700) => ({
  fontFamily: THEME.family.body,
  fontWeight: weight,
  fontSize: size,
  color: THEME.text,
})

/** Пилюля HUD: подложка и мягкий край. */
const pill = {
  bgColor: THEME.panel,
  borderRadius: 999,
  height: THEME.touch,
  alignItems: "center" as const,
}

/** Кнопка ускорения: зона касания 44×44, внутри видимый чип 40×32 (класс `on` каскадом красит чип). */
const speedButton = (x: number): UIButton =>
  UIButton(
    UIRow(
      UIText("×" + x).style({
        ...label(THEME.font.small, 800),
        color: THEME.textDim,
        $on: { color: THEME.onAccent, duration: THEME.ms.swap },
      }),
    )
      .named("speed-" + x + "-chip")
      .style({
        height: 32,
        minWidth: 40,
        px: 8,
        borderRadius: 16,
        justifyContent: "center",
        alignItems: "center",
        bgColor: "transparent",
        $on: { bgColor: THEME.accent, duration: THEME.ms.swap },
        $pressed: { transform: "scale(0.9)", duration: THEME.ms.press },
      }),
  )
    .named("speed-" + x)
    .style({ height: THEME.touch, minWidth: THEME.touch, bgColor: "transparent" })
    .class({ on: () => speed.value === x })
    .onClick(() => {
      if (speed.value === x) return
      setSpeed(x)
      device.vibrate("selection")
    })

export const mountHud = (scene: Scene, onFinish: () => void): void => {
  const modeText = UIText(() => MODE_LABEL[mode.value])
    .named("hud-mode")
    .style({ ...label(THEME.font.small, 600), color: THEME.textDim })
  const km = UIText(() => formatKm(sessionDistance.value)) // за эту сессию; всего — на онбординге
    .named("hud-km")
    .style({ ...label(THEME.font.body, 800), fontFamily: THEME.family.display })
  const dot = UIColumn().style({
    width: 8,
    height: 8,
    borderRadius: 4,
    bgColor: THEME.accent,
    $camp: { bgColor: THEME.ember, duration: THEME.ms.swap },
  })

  const stats = UIRow(dot, km, modeText)
    .named("hud-stats")
    .style({ ...pill, px: 14, gap: 8 })

  const speeds = UIRow(SPEEDS.map(speedButton))
    .named("hud-speed")
    .style({ ...pill, px: 2, gap: 0 })

  const finish = UIButton(
    UIImage(assetIcon("lucide:tent")).style({ width: 16, height: 16, tintColor: THEME.text }),
    UIText("Закончить").style(label(THEME.font.small, 700)),
  )
    .named("finish")
    .style({
      ...pill,
      px: 16,
      gap: 8,
      $pressed: { transform: "scale(0.94)", bgColor: THEME.ember, duration: THEME.ms.press },
    })
    .onClick(() => {
      device.vibrate("medium")
      onFinish()
    })

  const visible = () => (mode.value === "start" ? "none" : "flex")
  const resting = { opacity: 0.7, duration: 600 }

  const top = UIWidget(
    UIRow(stats, speeds).style({ justifyContent: "space-between", alignItems: "center", gap: 8 }),
  )
    .named("hud")
    .style({ top: "comfort-top", left: THEME.pad, right: THEME.pad, display: visible, $resting: resting })
    .class({ resting: () => mode.value === "walk" })

  const bottom = UIWidget(finish)
    .named("hud-bottom")
    .style({ bottom: "comfort-bottom", right: THEME.pad, display: visible, $resting: resting })
    .class({ resting: () => mode.value === "walk" })

  dot.class({ camp: () => mode.value === "camp" })

  // Отклик на смену режима: подпись мягко въезжает заново.
  bus.on("mode", (to) => {
    if (to === "start") return
    modeText.animateFrom({ opacity: 0, transform: "translateY(6px)", duration: THEME.ms.enter })
    stats.animateFrom({ transform: "scale(1.06)", duration: THEME.ms.enter })
  })

  scene.widgets.append(top)
  scene.widgets.append(bottom)
}
