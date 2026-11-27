// Рассвет: «спасено N из M» сразу (из `report`), записки капитанов и журнал смотрителя догружаются
// (`dawnNotes`; пока их нет — заранее написанная строка журнала); «Ещё ночь» → `startNight()` с новым сидом.
// Пока камера пролетает над заливом к пейзажу с маяком (`scene/finale.ts`), виден только счёт; села
// (`landscape`) — слева проявляются тёплая вуаль, журнал и «Ещё ночь», справа остаётся пейзаж.
import { bus } from "../core/events"
import { startNight } from "../core/night"
import { best, dawnNotes, phase, portrait, report } from "../core/state"

const title = font("lora", { weights: [700], italic: true })
const body = font("nunito")

const INK = "#3a2c4a"
const SOFT = "#6b5a78"

/** Сколько записок помещается рядом с итогом на 844×390; остальные — за кнопкой «и ещё N». */
const NOTES_SHOWN = 3
const NOTES_CHARS = 240
/** В альбоме журнал делит экран с пейзажем — записок меньше. */
const NOTES_SHOWN_WIDE = 2
const NOTES_CHARS_WIDE = 170

/** мс — за сколько проявляется счёт (на `dawn`) и журнал с кнопкой (на `landscape`). */
const FADE_MS = 1400

/** Строка журнала, пока ИИ не ответил (или не ответит). */
const keeperLine = (saved: number, of: number): string =>
  of === 0
    ? "Ночь прошла тихо: фонарь горел до утра, залив спал."
    : saved === of
      ? "Все до одного дома. Фонарь можно гасить."
      : saved > 0
        ? "Кто-то дома, кто-то пережидает в бухте — утро всех соберёт."
        : "Этой ночью шторм был сильнее, но все целы и ждут утра."

/** Какая страница записок открыта (листает «и ещё N»). */
const notePage = signal(0)

/** Корабль итога по имени записки (`report` — исход, камни, сколько терял луч). */
const shipOf = (name: string) => report.value?.ships.find((s) => s.name === name)
const fromLifeboat = (name: string): boolean => shipOf(name)?.outcome === "wrecked"

/** Порядок показа записок: первой — команда из шлюпки, дальше — с камнями, которых ещё не было,
 *  и с исходом, которого ещё не было (терял луч / прошёл без приключений); остальные — следом по флоту. */
const pickOrder = <T extends { ship: string }>(notes: T[]): T[] => {
  const kind = (x: T): string => {
    const s = shipOf(x.ship)
    return !s ? "clean" : s.outcome === "wrecked" ? "wreck" : s.lostTimes > 0 ? "lost" : "clean"
  }
  const left = [...notes]
  const out: T[] = []
  const kinds = new Set<string>()
  const rocksSeen = new Set<string>()
  const score = (x: T): number => {
    const k = kind(x)
    const rock = shipOf(x.ship)?.nearMiss?.trim() ?? ""
    return (k === "wreck" && !kinds.has(k) ? 4 : 0) + (rock && !rocksSeen.has(rock) ? 2 : 0) + (!kinds.has(k) ? 1 : 0)
  }
  while (left.length) {
    let bi = 0
    for (let i = 1; i < left.length; i++) if (score(left[i]) > score(left[bi])) bi = i
    const x = left.splice(bi, 1)[0]
    out.push(x)
    kinds.add(kind(x))
    const rock = shipOf(x.ship)?.nearMiss?.trim()
    if (rock) rocksSeen.add(rock)
  }
  return out
}

const word = (k: number): string =>
  k % 10 === 1 && k % 100 !== 11 ? "записка" : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 12 || k % 100 > 14) ? "записки" : "записок"

/** Виджет итога поверх сцены (виден в `phase` = `dawn`). Подключает `src/boot.ts`. */
export const mountDawn = (scene: Scene): void => {
  const saved = () => report.value?.ships.filter((s) => s.outcome === "docked").length ?? 0
  const of = () => report.value?.ships.length ?? 0

  // во время пролёта (`scene/finale.ts`) — только счёт; сел на пейзаж (`landscape`) — журнал и «Ещё ночь»
  const again = UIButton(UIText("Ещё ночь").style({ fontFamily: body, fontSize: 17, fontWeight: 700, color: "#fff8ec" }))
    .named("again")
    .style({ height: 42, px: 24, borderRadius: 21, bgColor: "#d9733f", justifyContent: "center", alignItems: "center" })
    .onClick(() => startNight())

  const score = UIColumn(
    UIText("Рассвет").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 30, color: INK }),
    UIText(() => `спасено ${saved()} из ${of()}`)
      .named("dawn-saved")
      .style({ fontFamily: body, fontSize: 26, fontWeight: 700, color: "#c2552e", mt: 2 }),
    UIText(() => (best.value > 0 ? `лучшая ночь: спасено ${best.value}` : "")).style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 2 }),
  ).style({ alignItems: "flex-start" })

  // журнал смотрителя и записки капитанов: ответ ИИ / фоллбэк, а до него — строка журнала
  const notes = UIColumn(() => {
    const n = dawnNotes.value
    const head = UIText("Журнал смотрителя").style({ fontFamily: title, fontStyle: "italic", fontSize: 16, color: INK })
    if (!n) {
      return [
        head,
        UIText(keeperLine(saved(), of())).named("dawn-log").style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 4 }),
        ...(saved() > 0
          ? [UIText("Капитаны пишут записки…").named("dawn-wait").style({ fontFamily: title, fontStyle: "italic", fontSize: 14, color: SOFT, mt: 8, opacity: 0.8 })]
          : []),
      ]
    }
    // страницы (в альбоме рядом с пейзажем — меньше записок; хотя бы одна) в порядке `pickOrder`:
    // сначала разные исходы и камни, потом остальные; «и ещё N» листает дальше, с последней — к первой
    const max = portrait.value ? NOTES_SHOWN : NOTES_SHOWN_WIDE
    const cap = portrait.value ? NOTES_CHARS : NOTES_CHARS_WIDE
    const all = pickOrder(n.notes)
    const pages: (typeof all)[] = []
    for (let i = 0; i < all.length; ) {
      const page: typeof all = []
      let chars = 0
      while (i < all.length && page.length < max && (page.length === 0 || chars + all[i].text.length <= cap)) {
        chars += all[i].text.length
        page.push(all[i++])
      }
      pages.push(page)
    }
    const p = pages.length ? notePage.value % pages.length : 0
    const shown = pages[p] ?? []
    const more = all.length - pages.slice(0, p + 1).reduce((a, pg) => a + pg.length, 0)
    return [
      head,
      UIText(n.log).named("dawn-log").style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 3 }),
      ...shown.map((x, i) =>
        UIColumn(
          UIText(x.text).style({ fontFamily: title, fontStyle: "italic", fontSize: 14, color: INK }),
          UIText(fromLifeboat(x.ship) ? `— команда «${x.ship}», из шлюпки` : `— капитан «${x.ship}»`)
            .style({ fontFamily: body, fontSize: 14, fontWeight: 700, color: "#c2552e", mt: 1 }),
        ).named(`dawn-note-${i}`).style({ mt: 6, pl: 10, borderLeftWidth: 2, borderColor: "rgba(194,85,46,0.45)" }),
      ),
      ...(pages.length > 1
        ? [
            // кнопка — внизу панели постоянной высоты: при листании не прыгает
            UIBox().style({ flex: 1 }),
            UIButton(
              UIText(more > 0 ? `и ещё ${more} ${word(more)} ›` : "‹ к первым запискам").style({
                fontFamily: body, fontSize: 14, fontWeight: 700, color: "#b04a26",
              }),
            )
              .named("dawn-more")
              .style({
                mt: 6, height: 36, px: 14, borderRadius: 18, alignSelf: "flex-start", justifyContent: "center",
                bgColor: "rgba(194,85,46,0.16)", borderWidth: 1.5, borderColor: "rgba(194,85,46,0.55)",
              })
              .onClick(() => (notePage.value = more > 0 ? p + 1 : 0)),
          ]
        : []),
    ]
  }).style({
    alignSelf: "stretch", bgColor: "rgba(255,248,236,0.9)", borderRadius: 14, px: 14, py: 10, mt: 10,
    maxHeight: () => (portrait.value ? 420 : 236),
    // в альбоме высота постоянная — страницы записок разной длины, панель не скачет
    height: () => (portrait.value ? "auto" : 236),
  })

  // «на стену» — записки ночи в фонарную комнату (`scene/notes-wall.ts` по событию `pin`): видна, когда
  // кто-то спасён; активна, когда записки пришли; после нажатия — «на стене»
  const pinned = signal(false)
  const hasNotes = () => (dawnNotes.value?.notes.length ?? 0) > 0
  const pin = UIButton(
    UIText(() => (pinned.value ? "На стене" : "Записки на стену")).style({
      fontFamily: body, fontSize: 16, fontWeight: 700, color: () => (pinned.value ? SOFT : "#8a3a1c"),
    }),
  )
    .named("pin-notes")
    .style({
      height: 42, px: 18, ml: 10, borderRadius: 21, borderWidth: 2, justifyContent: "center", alignItems: "center",
      borderColor: () => (pinned.value ? "rgba(107,90,120,0.35)" : "#d9733f"),
      bgColor: () => (pinned.value ? "rgba(255,248,236,0.5)" : "rgba(255,248,236,0.85)"),
      opacity: () => (dawnNotes.value ? 1 : 0.45),
      display: () => (hasNotes() || (!dawnNotes.value && saved() > 0) ? "flex" : "none"),
    })
    .onClick(() => {
      if (pinned.value || !hasNotes()) return
      pinned.value = true
      bus.emit("pin")
    })

  // журнал и кнопки — после посадки камеры; счёт — сразу
  const after = UIColumn(notes, UIRow(again, pin).style({ mt: 10, alignItems: "center" })).style({ alignSelf: "stretch" })

  // слева — итог (под ним тёплая вуаль), справа — пейзаж с маяком (`scene/finale.ts`)
  const column = UIColumn(score, after).style({
    alignItems: "flex-start", justifyContent: "center",
    width: () => (portrait.value ? "100%" : 400),
  })
  const veil = UIColumn().style({
    position: "absolute", top: 0, bottom: 0, left: 0, right: 0,
    bgGradient: () =>
      portrait.value
        ? "linear-gradient(to bottom, rgba(255,226,190,0.82), rgba(255,220,190,0.7))"
        : "linear-gradient(to right, rgba(255,226,190,0.8), rgba(255,220,190,0.55) 40%, rgba(255,214,186,0) 62%)",
  })
  const panel = UIRow(veil, column).style({
    flex: 1, alignItems: "center", py: 16,
    pl: () => (portrait.value ? "max(comfort-left, 24px)" : "max(comfort-left, 48px)"),
    pr: () => (portrait.value ? "max(comfort-right, 24px)" : "max(comfort-right, 48px)"),
  })
  bus.on("dawn", () => {
    notePage.value = 0
    pinned.value = false
    score.style.opacity = 0
    score.animateTo({ opacity: 1, duration: FADE_MS })
    for (const x of [after, veil]) x.style.opacity = 0
  })
  bus.on("landscape", () => {
    for (const x of [after, veil]) x.animateTo({ opacity: 1, duration: FADE_MS })
  })

  const widget = UIWidget(panel).named("dawn").style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "dawn" ? "flex" : "none"),
  })
  scene.widgets.append(widget)
}
