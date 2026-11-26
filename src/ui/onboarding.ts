// Онбординг в один экран: «Положи телефон — он пойдёт. Возьми — вы отдохнёте» + необязательное
// поле «над чем работаю» (с пометкой, что текст уходит в модель) + «В путь». Карточка снизу,
// сцена видна над ней. Контракт: `onStart(task)` — ровно один раз на показ; «Закончить» в HUD
// показывает онбординг снова (boot).
import { distance } from "../core/state"
import { THEME } from "./theme"

/** С какого пути показывать «Пройдено вместе» (м): при первом запуске строки нет. */
const TOTAL_FROM = 50

/** Всего пройдено, по-русски: «0,07 км», «3,25 км», «12,4 км». */
export const formatTotalKm = (meters: number): string => {
  const km = meters / 1000
  return km.toFixed(km < 10 ? 2 : 1).replace(".", ",") + " км"
}

type Onboarding = { widget: UIWidget; input: UIInput; button: UIButton }

const cards = new WeakMap<Scene, Onboarding>()
let pending: ((task: string) => void) | null = null

const hint = (icon: SvgSource, text: string): UIRow =>
  UIRow(
    UIColumn(UIImage(icon).style({ width: 20, height: 20, tintColor: THEME.accent })).style({
      width: 36,
      height: 36,
      borderRadius: 18,
      bgColor: THEME.field,
      alignItems: "center",
      justifyContent: "center",
    }),
    UIText(text).style({
      fontFamily: THEME.family.body,
      fontWeight: 600,
      fontSize: THEME.font.body,
      color: THEME.text,
      flexShrink: 1,
    }),
  ).style({ gap: 12, alignItems: "center" })

const build = (): Onboarding => {
  const input = UIInput()
    .named("task")
    .style({
      height: 48,
      px: 14,
      borderRadius: 12,
      bgColor: THEME.field,
      border: `1px solid ${THEME.fieldLine}`,
      color: THEME.text,
      fontFamily: THEME.family.body,
      fontSize: THEME.font.body,
      placeholder: "например, дописать главу",
      placeholderColor: THEME.textFaint,
      enterKey: "go",
      $focused: { border: `1px solid ${THEME.accent}`, duration: THEME.ms.swap },
    })
    .onSubmit(() => start())

  const button = UIButton(
    UIText("В путь").style({
      fontFamily: THEME.family.body,
      fontWeight: 800,
      fontSize: 18,
      color: THEME.onAccent,
    }),
    UIImage(assetIcon("lucide:footprints")).style({ width: 20, height: 20, tintColor: THEME.onAccent }),
  )
    .named("start")
    .style({
      height: 54,
      gap: 10,
      borderRadius: 27,
      bgColor: THEME.accent,
      $pressed: { transform: "scale(0.96)", bgColor: THEME.ember, duration: THEME.ms.press },
    })
    .onClick(() => start())

  // Общие километры — тихо, под названием: тропа одна на все сессии.
  const total = UIRow(
    UIImage(assetIcon("lucide:route")).style({ width: 14, height: 14, tintColor: THEME.textFaint }),
    UIText(() => "Пройдено вместе: " + formatTotalKm(distance.value))
      .named("total-km")
      .style({
        fontFamily: THEME.family.body,
        fontWeight: 600,
        fontSize: THEME.font.small,
        color: THEME.textDim,
      }),
  )
    .named("total")
    .style({ gap: 6, alignItems: "center", display: () => (distance.value >= TOTAL_FROM ? "flex" : "none") })

  const widget = UIWidget(
    UIColumn(
      UIText("Потихоньку").style({
        fontFamily: THEME.family.display,
        fontWeight: 700,
        fontSize: THEME.font.big,
        color: THEME.accent,
      }),
      total,
    ).style({ gap: 4 }),
    UIColumn(
      hint(assetIcon("lucide:footprints"), "Положи телефон — он пойдёт."),
      hint(assetIcon("lucide:flame"), "Возьми — вы отдохнёте."),
    ).style({ gap: 10 }),
    UIColumn(
      UIText("Над чем работаю — если хочется").style({
        fontFamily: THEME.family.body,
        fontWeight: 700,
        fontSize: THEME.font.small,
        color: THEME.textDim,
      }),
      input,
      UIText("Текст уйдёт в языковую модель — из него герой сложит мысли на привале.").style({
        fontFamily: THEME.family.body,
        fontSize: THEME.font.tiny,
        color: THEME.textFaint,
      }),
    ).style({ gap: 6 }),
    button,
  )
    .named("onboarding")
    .style({
      left: THEME.pad,
      right: THEME.pad,
      bottom: "comfort-bottom",
      p: 20,
      gap: 18,
      borderRadius: 24,
      bgColor: THEME.panelSolid,
    })

  return { widget, input, button }
}

let current: Onboarding | null = null

/** «В путь»: одна отправка на показ, потом карточка уезжает вниз. */
const start = (): void => {
  const cb = pending
  if (!cb || !current) return
  pending = null
  const { widget, input } = current
  const taskText = input.value.trim()
  input.blur()
  device.vibrate("light")
  widget
    .animateTo({ opacity: 0, transform: "translateY(40px)", duration: THEME.ms.exit, commit: false })
    .finished.then(() => {
      if (pending === null) widget.hide() // если за время анимации его не показали снова
    })
  cb(taskText)
}

/** Показать онбординг поверх сцены; `onStart` — ровно один раз, когда человек нажал «В путь». */
export const showOnboarding = (scene: Scene, onStart: (task: string) => void): void => {
  let card = cards.get(scene)
  if (!card) {
    card = build()
    cards.set(scene, card)
    scene.widgets.append(card.widget)
  }
  current = card
  pending = onStart
  card.input.value = ""
  card.widget.style({ opacity: 1, transform: "translateY(0px)" })
  card.widget.show()
  card.widget.animateFrom({ opacity: 0, transform: "translateY(40px)", duration: THEME.ms.enter })
}
