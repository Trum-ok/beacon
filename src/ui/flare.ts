// Подпись сигнальной ракеты крушения (#131): рядом со звездой в заливе — «„Имя“ на камнях» и ниже
// «◎ ВСЕ В ШЛЮПКЕ». Без плашки; гаснет вместе со звездой. Где звезда и
// насколько видна — отметка ракеты (`scene/flare.ts` → `flareMark`, передаёт `src/boot.ts`).
import { fleet, phase, viewport } from "../core/state"
import { C, caps, FONT, Shaded, SIZE, TRACK, W } from "./theme"

/** Отметка звезды на экране: logical px и прозрачность подписи 0…1. */
type Mark = { id: number; x: number; y: number; k: number }

/** Ширина подписи, отступ от центра звезды вбок и подъём над ней, px. */
const LABEL = { w: 230, pad: 14, gap: 12, lift: 26 }

const lifebuoy = assetIcon("tabler:lifebuoy")

/** Виджет подписи поверх сцены. Подключает `src/boot.ts` (рядом с `mountHud`). */
export const mountFlare = (scene: Scene, mark: { readonly value: Mark | null }): void => {
  const at = () => mark.value
  // у правого края подпись уходит влево от звезды и выравнивается по правому краю
  const flip = () => {
    const m = at()
    const w = viewport.value.w || 844
    return !!m && m.x + LABEL.gap + LABEL.w > w - 16
  }
  const name = Shaded(() => {
    const m = at()
    const n = (m && fleet.value.find((s) => s.id === m.id)?.name) || "Корабль"
    return `«${n}» на камнях`
  }, { fontFamily: FONT, fontSize: SIZE.title, fontWeight: W.bold, letterSpacing: TRACK.tight, color: C.paper })
  name.label.named("hud-wreck")
  const crewText = Shaded(caps("все в шлюпке"), {
    fontFamily: FONT, fontSize: SIZE.caption, fontWeight: W.medium, letterSpacing: TRACK.caps, color: C.paper,
  })
  crewText.label.named("hud-wreck-crew")
  const crew = UIRow(
    UIImage(lifebuoy).style({ width: 15, height: 15, objectFit: "fill", tintColor: C.flare, mr: 6 }),
    crewText.box,
  ).style({ alignItems: "center", mt: 1 })
  const label = UIColumn(name.box, crew).style({
    width: LABEL.w,
    alignItems: () => (flip() ? "flex-end" : "flex-start"),
    // без подложки: `SOFT_SHADOW` на прозрачном боксе даёт «окно», радиальный градиент desktop рисует
    // прямоугольником — у текста своя тень (`Shaded`)
    px: LABEL.pad, py: 10,
    opacity: () => at()?.k ?? 0,
  })
  scene.widgets.append(
    UIWidget(label).style({
      left: () => {
        const m = at()
        if (!m) return -400
        return flip() ? m.x - LABEL.gap - LABEL.w : m.x + LABEL.gap
      },
      top: () => (at()?.y ?? -400) - LABEL.lift,
      display: () => (at() && (phase.value === "night" || phase.value === "paused") ? "flex" : "none"),
    }),
  )
}
