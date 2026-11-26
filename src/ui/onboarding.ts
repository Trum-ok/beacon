// Онбординг в один экран: «Положи телефон — он пойдёт. Возьми — вы отдохнёте» + необязательное
// поле «над чем работаю» (с пометкой, что текст уходит в модель) + «В путь». Приложение горизонтальное:
// карточка справа во всю высоту экрана (по центру), герой на тропе и море — слева от неё (план `START`).
// Как и мысль на привале и итог в лагере: текст справа, мир слева. В портрете (не основной) — карточка
// снизу во всю ширину. Контракт: `onStart(task)` — ровно один раз на показ; «Закончить» в HUD
// показывает онбординг снова (boot).
import { distance } from "../core/state"
import { formatDistance } from "./format"
import { THEME } from "./theme"

/** С какого пути показывать «Пройдено вместе» (м): при первом запуске строки нет. */
const TOTAL_FROM = 50

type Onboarding = { widget: UIWidget; input: UIInput; button: UIButton }

const cards = new WeakMap<Scene, Onboarding>()
let pending: ((task: string) => void) | null = null

const hint = (icon: SvgSource, text: string): UIRow =>
  UIRow(
    UIColumn(UIImage(icon).style({ width: 20, height: 20, tintColor: THEME.accent })).style({
      width: 32,
      height: 32,
      borderRadius: 16,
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
  ).style({ gap: 10, alignItems: "center" })

const build = (): Onboarding => {
  const input = UIInput()
    .named("task")
    .style({
      height: THEME.touch,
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
      height: 50,
      gap: 10,
      borderRadius: 25,
      bgColor: THEME.accent,
      $pressed: { transform: "scale(0.96)", bgColor: THEME.ember, duration: THEME.ms.press },
    })
    .onClick(() => start())

  // Общий путь — под названием, тем же акцентом: единственный итог прошлых сессий, тропа одна на всех.
  // Заметно, но тише заголовка: тело, а не display, и на ступень мельче.
  const total = UIRow(
    UIImage(assetIcon("lucide:route")).style({ width: 18, height: 18, tintColor: THEME.accent }),
    UIText(() => "Пройдено вместе: " + formatDistance(distance.value))
      .named("total-km")
      .style({
        fontFamily: THEME.family.body,
        fontWeight: 700,
        fontSize: THEME.font.body,
        color: THEME.accent,
      }),
  )
    .named("total")
    .style({ gap: 6, alignItems: "center", display: () => (distance.value >= TOTAL_FROM ? "flex" : "none") })

  const card = UIColumn(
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
    ).style({ gap: 6 }),
    UIColumn(
      UIText("Над чем работаю — если хочется").style({
        fontFamily: THEME.family.body,
        fontWeight: 700,
        fontSize: THEME.font.small,
        color: THEME.textDim,
      }),
      input,
      // честно: текст уходит в ИИ (DESIGN.md → «Роль ИИ»), но сказано тепло, не оговоркой
      UIText("Он вспомнит об этом у костра. Текст уйдёт в языковую модель.").style({
        fontFamily: THEME.family.body,
        fontWeight: 600,
        fontSize: THEME.font.hint,
        lineHeight: "1.3em",
        color: THEME.textDim,
      }),
    ).style({ gap: 6 }),
    button,
  )
    .named("onboarding-card")
    .style({ p: 18, gap: 14, borderRadius: 24, bgColor: THEME.panelSolid })

  // Колонка во всю высоту, карточка в ней по центру; сама колонка прозрачна (на старте тапы по сцене
  // ничего не делают — `device/touch.ts`).
  const widget = UIWidget(card)
    .named("onboarding")
    .style({
      right: "comfort-right",
      top: "comfort-top",
      bottom: "comfort-bottom",
      width: THEME.side,
      justifyContent: "center",
      $portrait: { left: THEME.pad, width: "auto", justifyContent: "flex-end" },
    })

  return { widget, input, button }
}

let current: Onboarding | null = null

/** «В путь»: одна отправка на показ, потом карточка уезжает вправо. */
const start = (): void => {
  const cb = pending
  if (!cb || !current) return
  pending = null
  const { widget, input } = current
  const taskText = input.value.trim()
  input.blur()
  device.vibrate("light")
  widget
    .animateTo({ opacity: 0, transform: "translateX(40px)", duration: THEME.ms.exit, commit: false })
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
  card.widget.style({ opacity: 1, transform: "translateX(0px)" })
  card.widget.show()
  card.widget.animateFrom({ opacity: 0, transform: "translateX(40px)", duration: THEME.ms.enter })
}
