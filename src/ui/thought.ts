// Мысль героя на привале: облачко над его головой, мягко проявляется и гаснет при уходе с привала.
// Облачко привязано к герою в мире, а не к экрану: камера пишет, где его макушка на экране
// (`heroHead`, ядро), и низ хвоста стоит чуть правее-выше неё — при облёте камеры (наклон, свайп)
// пузырь едет вместе с героем. Две точки-«пузырька» ведут от облачка вниз-влево к голове — как мысль в
// комиксе: читается репликой героя, а не уведомлением. У краёв кадра облачко прижимается внутрь и под
// HUD не заходит. Пока точки нет — старое место (правее-выше героя в центре кадра). В портрете (не
// основной) — внизу, без точек. Текст без кнопок и onTouchStart — касания по нему проходят в сцену
// (docs: runtime/touch.md). Слушает только `bus` "thought" / "mode" и `heroHead`; в ИИ и в игру не лезет.
import { bus } from "../core/events"
import { heroHead } from "../core/state"
import { THEME } from "./theme"

/** Небольшая пауза перед появлением: мысль не «выстреливает» вместе с переходом. */
const SHOW_DELAY_MS = 150
const FADE_IN_MS = 900
const FADE_OUT_MS = 400
const WIDTH = 300
/** Сдвиг левого края облачка вправо от макушки: нижняя точка хвоста — над головой. */
const TAIL_DX = 10
const HUD_TOP = 60 // pt — облачко не заходит под HUD сверху
const BUBBLE_H = 95 // pt — примерная высота облачка с хвостом (для прижима у верха)

/** Точка-«пузырёк» хвоста мысли: `dx` — сдвиг влево от края облачка, к голове героя. */
const puff = (size: number, dx: number): UIColumn =>
  UIColumn().style({
    width: size,
    height: size,
    borderRadius: size / 2,
    bgColor: THEME.panel,
    transform: `translateX(${dx}px)`,
  })

export const mountThought = (scene: Scene): void => {
  const lines = signal<string[]>([])

  const text = UIText(() => lines.value.join("\n"))
    .named("thought-text")
    .style({
      fontFamily: THEME.family.body,
      fontWeight: 600,
      color: THEME.text,
      fontSize: THEME.font.body,
      textAlign: "left",
      lineHeight: "1.35em",
    })

  const bubble = UIColumn(text)
    .named("thought-bubble")
    .style({
      maxWidth: 290,
      bgColor: THEME.panel,
      borderRadius: 18,
      px: THEME.pad,
      py: 10,
    })

  // хвост: от нижнего левого угла облачка — к голове героя
  const tail = UIColumn(puff(11, -4), puff(7, -14))
    .named("thought-tail")
    .style({ gap: 3, $portrait: { display: "none" } })

  const box = UIWidget(UIColumn(bubble, tail).style({ gap: 3, alignItems: "flex-start" }))
    .named("thought")
    .style({
      // низ хвоста — чуть выше и правее головы героя; облачко растёт вверх, под HUD не заходит
      left: () => {
        const p = heroHead.value
        if (!p) return "52%"
        return Math.max(THEME.pad, Math.min(device.width - WIDTH - THEME.pad, p.x + TAIL_DX))
      },
      bottom: () => {
        const p = heroHead.value
        if (!p) return "53%"
        return Math.max(THEME.pad, Math.min(device.height - HUD_TOP - BUBBLE_H, device.height - p.y))
      },
      width: WIDTH,
      alignItems: "flex-start",
      $portrait: { left: THEME.pad * 2, right: THEME.pad * 2, width: "auto", bottom: 96 },
      opacity: 0,
      display: "none",
    })
  scene.widgets.append(box)

  let shown = 0 // номер показа: прячем только свой
  bus.on("thought", (next) => {
    shown++
    lines.value = next
    box.style.opacity = 0
    box.style.transform = "translateY(8px) scale(0.96)"
    box.show()
    box.animateTo({ opacity: 1, transform: "translateY(0px) scale(1)", delay: SHOW_DELAY_MS, duration: FADE_IN_MS })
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
