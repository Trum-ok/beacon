// Карточка итога в лагере (финиш): км сессии, биомы, задача, запись журнала (заголовок и текст),
// общие км «Пройдено вместе» и «Ещё путь». Появляется снизу, когда герой сел у костра (`bus` "sit"),
// — компактная, верх экрана с героем у огня остаётся видно. Запись журнала приходит по
// `bus` "journal" (ИИ или заготовка, `ai/journal.ts`); пока её нет — тихое «пишу…», карточку это
// не задерживает. Стиль — как у онбординга (`theme.ts`). Лог: `[evt] finish card`.
// Контракт: `onAgain()` — ровно один раз на показ, когда человек нажал «Ещё путь».
import { BIOME_NAMES } from "../core/biomes"
import { bus, evt } from "../core/events"
import { distance, mode, sessionBiomes, sessionDistance, task } from "../core/state"
import { formatDistance } from "./format"
import { THEME } from "./theme"

/** Сел — пауза перед карточкой: сначала видно, как он устроился у огня. */
const AFTER_SIT_MS = 500
/** Не сел за это время (что-то пошло не так) — карточка всё равно появляется. */
const SIT_WAIT_MS = 6000

const text = (size: number, weight: number, color: string = THEME.text) => ({
  fontFamily: THEME.family.body,
  fontWeight: weight,
  fontSize: size,
  color,
})

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]

/** «26 ноября» — дата записи в журнале. */
const dayWords = (d: Date): string => `${d.getDate()} ${MONTHS[d.getMonth()]}`

/** Иконка + подпись, одной строкой. */
const fact = (icon: SvgSource, content: UIText | UIColumn): UIRow =>
  UIRow(UIImage(icon).style({ width: 16, height: 16, tintColor: THEME.accent }), content).style({
    gap: 6,
    alignItems: "center",
    flexShrink: 1,
  })

export const mountFinish = (scene: Scene, onAgain: () => void): void => {
  const title = signal("")
  const body = signal("")
  const ready = computed(() => body.value !== "")
  const day = signal("")

  const km = UIText(() => formatDistance(sessionDistance.value))
    .named("finish-km")
    .style({ ...text(THEME.font.big, 700, THEME.accent), fontFamily: THEME.family.display })
  const biomes = UIText(() =>
    sessionBiomes.value.map((b) => BIOME_NAMES[b]).filter((b) => b).join(", ") || "тропа",
  )
    .named("finish-biomes")
    .style(text(THEME.font.small, 700, THEME.textDim))

  const date = UIRow(
    UIImage(assetIcon("lucide:notebook-pen")).style({ width: 14, height: 14, tintColor: THEME.textFaint }),
    UIText(() => day.value).style(text(THEME.font.hint, 700, THEME.textFaint)),
  ).style({ gap: 4, alignItems: "center", marginLeft: "auto" })

  // одна строка: путь сессии, где шли, дата записи справа
  const head = UIRow(km, fact(assetIcon("lucide:map-pin"), biomes), date).style({
    gap: 12,
    alignItems: "center",
  })

  const taskRow = fact(
    assetIcon("lucide:pencil-line"),
    UIText(() => task.value)
      .named("finish-task")
      .style({ ...text(THEME.font.small, 600, THEME.textDim), textWrap: "nowrap", flexShrink: 1 }),
  ).style({ display: () => (task.value ? "flex" : "none") })

  const entryTitle = UIText(() => (ready.value ? title.value : "Пишу в журнал…"))
    .named("journal-title")
    .style({ ...text(19, 800), color: () => (ready.value ? THEME.text : THEME.textFaint) })
  const entryText = UIText(() => body.value)
    .named("journal-text")
    .style({
      ...text(15, 600, THEME.textDim),
      lineHeight: "1.4em",
      display: () => (ready.value ? "flex" : "none"),
    })
  const entry = UIColumn(entryTitle, entryText)
    .named("journal")
    .style({ gap: 4, pl: 12, borderLeft: `2px solid ${THEME.accent}` })

  // общие км — все сессии на одной тропе: подпись над числом, рядом с кнопкой
  const total = fact(
    assetIcon("lucide:route"),
    UIColumn(
      UIText("Пройдено вместе").style(text(THEME.font.hint, 700, THEME.textDim)),
      UIText(() => formatDistance(distance.value))
        .named("finish-total")
        .style(text(THEME.font.body, 800, THEME.accent)),
    ),
  )

  const button = UIButton(
    UIText("Ещё путь").style(text(17, 800, THEME.onAccent)),
    UIImage(assetIcon("lucide:footprints")).style({ width: 18, height: 18, tintColor: THEME.onAccent }),
  )
    .named("again")
    .style({
      height: 48,
      px: 20,
      gap: 8,
      borderRadius: 24,
      bgColor: THEME.accent,
      $pressed: { transform: "scale(0.96)", bgColor: THEME.ember, duration: THEME.ms.press },
    })

  // Компактно: карточка в нижней трети, герой у огня над ней остаётся в кадре.
  const card = UIWidget(
    UIColumn(head, taskRow).style({ gap: 4 }),
    entry,
    UIRow(total, button).style({ justifyContent: "space-between", alignItems: "center", gap: 10 }),
  )
    .named("finish-card")
    .style({
      left: THEME.pad,
      right: THEME.pad,
      bottom: "comfort-bottom",
      px: 18,
      py: 16,
      gap: 12,
      borderRadius: 24,
      bgColor: THEME.panelSolid,
      opacity: 0,
      display: "none",
    })
  scene.widgets.append(card)

  let shown = false
  let seated = false
  let pending: ReturnType<typeof setTimeout> | undefined

  const show = (): void => {
    clearTimeout(pending)
    if (shown || mode.peek() !== "finish") return
    shown = true
    evt("finish", "card")
    card.style({ opacity: 0, transform: "translateY(48px)" })
    card.show()
    card.animateTo({ opacity: 1, transform: "translateY(0px)", duration: 700 })
  }
  const showSoon = (ms: number): void => {
    clearTimeout(pending)
    pending = setTimeout(show, ms)
  }

  const hide = (): void => {
    clearTimeout(pending)
    if (!shown) return
    shown = false
    card.animateTo({ opacity: 0, transform: "translateY(48px)", duration: THEME.ms.exit }).finished.then(() => {
      if (!shown) card.hide()
    })
  }

  button.onClick(() => {
    if (!shown) return
    device.vibrate("light")
    hide()
    onAgain()
  })

  bus.on("sit", (s) => {
    seated = s
    if (s && mode.peek() === "finish") showSoon(AFTER_SIT_MS)
  })

  bus.on("journal", (e) => {
    title.value = e.title
    body.value = e.text
    if (shown) entry.animateFrom({ opacity: 0, transform: "translateY(6px)", duration: THEME.ms.enter })
  })

  bus.on("mode", (to) => {
    if (to !== "finish") {
      hide()
      return
    }
    title.value = ""
    body.value = ""
    day.value = dayWords(new Date())
    // уже сидел у огня (финиш с привала) — карточка сразу; иначе — когда сядет
    showSoon(seated ? AFTER_SIT_MS : SIT_WAIT_MS)
  })
}
