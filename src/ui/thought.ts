// Мысль героя на привале: мягко проявляется внизу экрана, гаснет при уходе с привала.
// Центр экрана — тап «взял / положил», верх — HUD, поэтому мысль в нижней трети. Текст без
// кнопок и onTouchStart — касания по нему проходят в сцену (docs: runtime/touch.md).
// Слушает только `bus` "thought" / "mode"; в ИИ и в игру не лезет.
import { bus } from "../core/events"
import { THEME } from "./theme"

/** Небольшая пауза перед появлением: мысль не «выстреливает» вместе с переходом. */
const SHOW_DELAY_MS = 150
const FADE_IN_MS = 900
const FADE_OUT_MS = 400

export const mountThought = (scene: Scene): void => {
  const lines = signal<string[]>([])

  const text = UIText(() => lines.value.join("\n"))
    .named("thought-text")
    .style({
      color: THEME.text,
      fontSize: THEME.font.body,
      fontStyle: "italic",
      textAlign: "center",
      lineHeight: "1.4em",
    })

  const bubble = UIColumn(text)
    .named("thought-bubble")
    .style({
      alignSelf: "center",
      maxWidth: 320,
      bgColor: THEME.panel,
      borderRadius: THEME.radius,
      px: THEME.pad + 4,
      py: 12,
    })

  const box = UIWidget(bubble)
    .named("thought")
    .style({
      left: THEME.pad * 2,
      right: THEME.pad * 2,
      bottom: "safe-bottom",
      pb: 96, // над жестовой полосой и будущими нижними кнопками
      alignItems: "center",
      opacity: 0,
      display: "none",
    })
  scene.widgets.append(box)

  let shown = 0 // номер показа: прячем только свой
  bus.on("thought", (next) => {
    shown++
    lines.value = next
    box.style.opacity = 0
    box.style.transform = "translateY(12px)"
    box.show()
    box.animateTo({ opacity: 1, transform: "translateY(0px)", delay: SHOW_DELAY_MS, duration: FADE_IN_MS })
  })

  bus.on("mode", (to) => {
    if (to === "camp" || lines.peek().length === 0) return
    const mine = shown
    box.animateTo({ opacity: 0, duration: FADE_OUT_MS }).finished.then(() => {
      if (mine !== shown) return // за это время пришла новая мысль
      lines.value = []
      box.hide()
    })
  })
}
