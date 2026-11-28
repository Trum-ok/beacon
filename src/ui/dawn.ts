// Рассвет в стиле «Лоция» (#131): «спасено N из M» сразу (из `report`), журнал смотрителя и записки
// капитанов догружаются (`dawnNotes`; пока их нет — заранее написанная строка журнала); «Ещё ночь» →
// `startNight()` с новым сидом. Записки — бумага разной формы (`ui/dawn-notes.ts`): судовой журнал из
// настоящих событий корабля (`ui/shiplog.ts`), телеграмма, изредка рисунок юнги.
// Пока камера пролетает над заливом к пейзажу с маяком (`scene/finale.ts`), виден только счёт; села
// (`landscape`) — слева проявляются тёплая вуаль, журнал, записки и кнопки, справа остаётся пейзаж.
import { bus } from "../core/events"
import { startNight } from "../core/night"
import { best, dawnNotes, phase, portrait, report } from "../core/state"
import { formsOf, noteSheet } from "./dawn-notes"
import { installShipLog } from "./shiplog"
import { C, FONT, SIZE, TRACK, W, caps } from "./theme"

/** Сколько записок на странице: в альбоме записка делит экран с пейзажем — одна, в портрете — две. */
const NOTES_SHOWN = 2
const NOTES_SHOWN_WIDE = 1
/** px — высота прокрутки журнала и записки в альбоме: счёт + прокрутка + кнопки + отступы = 390. */
const NOTES_H_WIDE = 262
/** px — ширина колонки итога в альбоме (справа — пейзаж). */
const COLUMN_W = 430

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

/** Порядок показа записок: первой — команда из шлюпки, дальше — с камнями, которых ещё не было,
 *  и с исходом, которого ещё не было (терял луч / прошёл без приключений); рисунок юнги (`kid`) — в первых
 *  двух, его не листать до конца; остальные — следом по флоту. */
const pickOrder = <T extends { ship: string }>(notes: T[], kid: string | null): T[] => {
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
    return (k === "wreck" && !kinds.has(k) ? 4 : 0) + (x.ship === kid && out.length < 2 ? 3 : 0) + (rock && !rocksSeen.has(rock) ? 2 : 0) + (!kinds.has(k) ? 1 : 0)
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

/** Подпись прописными вразрядку на светлом (рассвет — чернила по бумаге). */
const label = (s: string | (() => string), color: string = C.amberInk, size: number = SIZE.caption) =>
  UIText(typeof s === "string" ? caps(s) : () => caps(s())).style({
    fontFamily: FONT, fontSize: size, fontWeight: W.medium, letterSpacing: TRACK.caps, color,
  })

/** Кнопка «в линию» на светлом: тонкая обводка чернилами, без заливки; `primary` — янтарная. */
const inkButton = (primary: boolean) => ({
  height: 44, px: 18, borderWidth: 1, borderRadius: 2, justifyContent: "center" as const, alignItems: "center" as const,
  borderColor: primary ? C.amberInk : "rgba(43,42,58,0.45)",
  bgColor: primary ? "rgba(242,184,75,0.22)" : "rgba(243,234,210,0.55)",
})

/** Виджет итога поверх сцены (виден в `phase` = `dawn`). Подключает `src/boot.ts`. */
export const mountDawn = (scene: Scene): void => {
  installShipLog()
  const saved = () => report.value?.ships.filter((s) => s.outcome === "docked").length ?? 0
  const of = () => report.value?.ships.length ?? 0

  const again = UIButton(label("Ещё ночь", C.amberInk, SIZE.label))
    .named("again")
    .style(inkButton(true))
    .onClick(() => startNight())

  // счёт: «РАССВЕТ», крупно «спасено N из M», рекорд — тише, в ту же строку
  const record = UIText(() => caps(`лучшая · ${best.value}`))
    .named("dawn-best")
    .style({
      fontFamily: FONT, fontSize: SIZE.caption, fontWeight: W.medium, letterSpacing: TRACK.caps, color: C.ink, opacity: 0.75,
      ml: 14, mb: 5, flexShrink: 0, display: () => (best.value > 0 ? "flex" : "none"),
    })
  const score = UIRow(
    UIText(caps("Рассвет")).style({ fontFamily: FONT, fontSize: SIZE.card, fontWeight: W.medium, letterSpacing: TRACK.wide, color: C.ink, flexShrink: 0 }),
    UIText(() => `спасено ${saved()} из ${of()}`)
      .named("dawn-saved")
      .style({ fontFamily: FONT, fontSize: 30, fontWeight: W.bold, color: C.amberInk, ml: 14, flexShrink: 0 }),
    record,
  ).style({ alignItems: "flex-end" })

  // страницы записок в порядке `pickOrder`: сначала разные исходы и камни, потом остальные; «и ещё N»
  // листает дальше, с последней — к первой
  type Note = NonNullable<typeof dawnNotes.value>["notes"][number]
  const pagesOf = (notes: Note[]): Note[][] => {
    const max = portrait.value ? NOTES_SHOWN : NOTES_SHOWN_WIDE
    const forms = formsOf(notes, report.value)
    const all = pickOrder(notes, [...forms].find(([, f]) => f === "kid")?.[0] ?? null)
    const pages: Note[][] = []
    for (let i = 0; i < all.length; i += max) pages.push(all.slice(i, i + max))
    return pages
  }
  const pageInfo = () => {
    const n = dawnNotes.value
    if (!n) return { shown: [] as Note[], more: 0, pages: 0, p: 0 }
    const pages = pagesOf(n.notes)
    const all = pages.flat()
    const p = pages.length ? notePage.value % pages.length : 0
    const more = all.length - pages.slice(0, p + 1).reduce((a, pg) => a + pg.length, 0)
    return { shown: pages[p] ?? [], more, pages: pages.length, p }
  }

  // журнал смотрителя и записки капитанов: ответ ИИ / фоллбэк, а до него — строка журнала. Прокрутка:
  // журнал над запиской, на низком экране (safe-bottom) ужимается, текст не режется
  const head = () => label("Журнал смотрителя")
  const notes = UIColumn(() => {
    const n = dawnNotes.value
    if (!n) {
      return [
        head(),
        UIText(keeperLine(saved(), of())).named("dawn-log").style({ fontFamily: FONT, fontSize: SIZE.body, color: C.ink, mt: 2 }),
        ...(saved() > 0
          ? [label("Капитаны пишут записки…", C.ink).named("dawn-wait").style({ mt: 10, opacity: 0.7 })]
          : []),
      ]
    }
    const { shown } = pageInfo()
    const forms = formsOf(n.notes, report.value)
    return [
      UIScrollable(
        head(),
        UIText(n.log).named("dawn-log").style({ fontFamily: FONT, fontSize: SIZE.body, color: C.ink, mt: 2 }),
        ...shown.map((x, i) =>
          UIColumn(noteSheet(x, forms.get(x.ship) ?? "log", report.value)).named(`dawn-note-${i}`).style({ mt: 10, mr: 8, mb: 6 }),
        ),
      ).style({ flexGrow: 1, flexShrink: 1, minHeight: 0, alignSelf: "stretch", showScrollbar: false }),
    ]
  }).style({
    alignSelf: "stretch", mt: 8,
    // в альбоме высота постоянная: страницы разной длины, кнопки под ней не скачут
    height: () => (!portrait.value && dawnNotes.value ? NOTES_H_WIDE : "auto"),
    maxHeight: () => (portrait.value ? 520 : NOTES_H_WIDE),
    flexShrink: 1, minHeight: 60,
  })

  // «и ещё N записок ›» — в ряд с кнопками: листает записки
  const more = UIButton(
    UIText(() => {
      const { more: m } = pageInfo()
      return caps(m > 0 ? `и ещё ${m} ${word(m)} ›` : "‹ к первым запискам")
    }).style({ fontFamily: FONT, fontSize: SIZE.body, fontWeight: W.medium, letterSpacing: TRACK.caps, color: C.ink }),
  )
    .named("dawn-more")
    .style({ ...inkButton(false), ml: 10, px: 14, display: () => (pageInfo().pages > 1 ? "flex" : "none") })
    .onClick(() => {
      const { more: m, p } = pageInfo()
      notePage.value = m > 0 ? p + 1 : 0
    })

  // «на стену» — записки ночи в фонарную комнату (`scene/notes-wall.ts` по событию `pin`): видна, когда
  // кто-то спасён; активна, когда записки пришли; после нажатия — «на стене»
  const pinned = signal(false)
  const hasNotes = () => (dawnNotes.value?.notes.length ?? 0) > 0
  // галочка — нарисована рамкой (в шрифте может не быть «✓»), в цвет надписи
  const tick = UIBox().style({
    width: 6, height: 12, mr: 8, mb: 3, borderRightWidth: 2, borderBottomWidth: 2, borderColor: C.amberInk,
    transform: "rotate(45deg)",
    display: () => (pinned.value ? "flex" : "none"),
  })
  const pin = UIButton(
    UIRow(
      tick,
      UIText(() => caps(pinned.value ? "На стене" : "Записки на стену")).style({
        fontFamily: FONT, fontSize: SIZE.body, fontWeight: W.medium, letterSpacing: TRACK.caps,
        color: () => (pinned.value ? C.amberInk : C.ink),
        opacity: () => (pinned.value || dawnNotes.value ? 1 : 0.5),
      }),
    ).style({ alignItems: "center" }),
  )
    .named("pin-notes")
    .style({
      ...inkButton(false),
      borderColor: () => (pinned.value ? C.amberInk : dawnNotes.value ? "rgba(43,42,58,0.45)" : "rgba(43,42,58,0.2)"),
      bgColor: () => (pinned.value ? "rgba(242,184,75,0.3)" : "rgba(243,234,210,0.55)"),
    })
    .onClick(() => {
      if (pinned.value || !hasNotes()) return
      pinned.value = true
      bus.emit("pin")
      // отклик в ту же секунду: кнопка вспыхивает, бумажка записки улетает вверх — к стене фонарной
      pin.animateTo({ transform: ["scale(1)", "scale(1.1)", "scale(1)"], duration: 360, easing: "outBack" })
      paper.animateTo({
        opacity: [0, 1, 1, 0],
        transform: [
          "translate(0px, 0px) rotate(-6deg) scale(1)",
          "translate(6px, -34px) rotate(4deg) scale(0.95)",
          "translate(18px, -96px) rotate(14deg) scale(0.7)",
          "translate(26px, -150px) rotate(22deg) scale(0.45)",
        ],
        duration: 1000, easing: "outCubic",
      })
    })
  // бумажка-записка: листок со строчками, прячется за кнопкой до нажатия
  const line = (w: number) => UIBox().style({ width: w, height: 1.5, bgColor: "rgba(43,42,58,0.45)", mt: 3 })
  const paper = UIColumn(line(16), line(20), line(12)).style({
    position: "absolute", left: 22, top: 4, width: 28, height: 32, px: 4, pt: 4,
    bgColor: C.sheet, borderWidth: 1, borderColor: C.amberInk,
    opacity: 0, transform: "translate(0px, 0px) rotate(-6deg) scale(1)", pointerEvents: "none",
  })
  const pinWrap = UIBox(pin, paper).style({
    ml: 10,
    display: () => (hasNotes() || (!dawnNotes.value && saved() > 0) ? "flex" : "none"),
  })

  // журнал, записки и кнопки — после посадки камеры; счёт — сразу
  const after = UIColumn(notes, UIRow(again, pinWrap, more).style({ mt: 10, alignItems: "center", flexShrink: 0 }))
    .style({ alignSelf: "stretch", flexShrink: 1, minHeight: 0 })

  // слева — итог (под ним тёплая вуаль), справа — пейзаж с маяком (`scene/finale.ts`). Колонка — во всю
  // высоту панели (за вычетом safe-отступов): не переполняется, ужимается прокрутка
  const column = UIColumn(score, after).style({
    alignItems: "flex-start", justifyContent: "center", alignSelf: "stretch",
    width: () => (portrait.value ? "100%" : COLUMN_W),
  })
  // под колонкой (до ~52 % ширины в альбоме) — плотная бумага, правее — быстрый переход к пейзажу
  const veil = UIColumn().style({
    position: "absolute", top: 0, bottom: 0, left: 0, right: 0,
    bgGradient: () =>
      portrait.value
        ? "linear-gradient(to bottom, rgba(246,236,214,0.92), rgba(244,230,206,0.88))"
        : "linear-gradient(to right, rgba(246,236,214,0.95), rgba(244,230,206,0.92) 52%, rgba(244,230,206,0.55) 60%, rgba(244,230,206,0) 72%)",
  })
  // низ — над home-indicator: кнопки на safe-bottom + 16 px от края
  const panel = UIRow(veil, column).style({
    flex: 1, alignItems: "center", pt: "calc(safe-top + 8px)", pb: "calc(safe-bottom + 16px)",
    pl: () => (portrait.value ? "max(comfort-left, 24px)" : "max(comfort-left, 40px)"),
    pr: () => (portrait.value ? "max(comfort-right, 24px)" : "max(comfort-right, 40px)"),
  })
  // проявление — на игровых часах, как и полёт камеры (`scene/finale.ts`): UI-`animateTo` идёт по
  // настенным, и в `render --desktop` (кадры быстрее реального времени) колонка оставалась полупрозрачной
  const showScore = Timeline({ clock: "game" }).add(score, { opacity: [0, 1], duration: FADE_MS })
  const showRest = Timeline({ clock: "game" }).add([after, veil], { opacity: [0, 1], duration: FADE_MS })
  bus.on("dawn", () => {
    notePage.value = 0
    pinned.value = false
    showRest.cancel()
    for (const x of [after, veil]) x.style.opacity = 0
    showScore.play()
  })
  bus.on("landscape", () => showRest.play())

  const widget = UIWidget(panel).named("dawn").style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "dawn" ? "flex" : "none"),
  })
  scene.widgets.append(widget)
}
