// Рассвет в стиле «Лоция» (#131, #148): один главный фокус — «спасено N из M» (из `report`, сразу); под ним
// стопка листов: обложка — журнал смотрителя, под ней записки капитанов (`dawnNotes`; пока их нет — заранее
// написанная строка журнала). Записки — бумага разной формы (`ui/dawn-notes.ts`): судовой журнал из настоящих
// событий корабля (`ui/shiplog.ts`), телеграмма, изредка рисунок юнги. Листают ярлыком «›» на краю стопки или
// свайпом влево: лист уходит под низ стопки, `page`. Внизу — «Ещё ночь» (с луной, как «Новая ночь» в паузе) →
// `againNight()`: итог гаснет, камера летит обратно к фонарю (`scene/finale.ts`), ночь — с новым сидом; рядом
// «Поделиться» — открытка ночи (`ui/postcard.ts`) в системное меню; и тише «Записки на стену». Пока камера пролетает над заливом к пейзажу с маяком (`scene/finale.ts`), виден только
// счёт (стопки, вуали и кнопок до того нет и в раскладке — `display`); села (`landscape`) и записки пришли —
// слева разом проявляются тёплая вуаль, стопка и кнопки, правая половина — чистый пейзаж.
import { bus, evt } from "../core/events"
import { againNight } from "../core/night"
import { best, dawnNotes, phase, portrait, report } from "../core/state"
import { firstSentences, formsOf, noteSheet } from "./dawn-notes"
import { drawPostcard, pickPostcardNote } from "./postcard"
import { installShipLog } from "./shiplog"
import { C, FONT, ICON, SIZE, TRACK, W, caps } from "./theme"

/** px — высота стопки (с краями нижних листов): в альбоме счёт + стопка + кнопки + отступы ≤ 390; в портрете — выше. */
const STACK_H_WIDE = 230
const STACK_H_TALL = 340
/** px — ширина колонки итога в альбоме: с отступом 40 кончается до середины кадра (справа — пейзаж). */
const COLUMN_W = 378
/** px — ширина ярлыка «›» на краю стопки. */
const TAB_W = 46
/** Листы, что выглядывают из-под верхнего: сдвиг вправо-вниз (px) и поворот (°) — у каждого свой. */
const UNDER = [
  { x: 5, y: 5, rot: 1.6 },
  { x: 10, y: 9, rot: -1.2 },
  { x: 14, y: 13, rot: 2.4 },
] as const
/** px — сдвиг пальцем влево, после которого лист уходит (свайп). */
const SWIPE_PX = 48
/** мс — лист съезжает в сторону и уходит под стопку. */
const FLIP_MS = 560
/** Бумага листов по форме: обложка-журнал смотрителя, судовой журнал, телеграмма, рисунок юнги. */
const PAPER = { cover: "#ead6a8", log: "#f3ead2", tele: "#ddcfae", kid: "#fbf6ea" } as const
const SHEET_SHADOW = "0 6px 16px rgba(70,45,20,0.28)"
/** Журнал смотрителя на обложке — не длиннее (знаков, целыми фразами): 2–3 строки. */
const COVER_CHARS = 120

/** мс — за сколько итог гаснет на «Ещё ночь» (пролёт к фонарю — `scene/finale.ts`). */
const AWAY_MS = 700
/** мс — за сколько проявляется счёт (на `dawn`) и стопка с кнопками (на `landscape`). */
const FADE_MS = 1400
/** мс игры после посадки: столько стопка ждёт записки, дальше проявляется с заготовкой журнала. Записки
 *  приходят за ≤ 8 с от `dawn` (`ai/dawn.ts`), пролёт — 8,2 с, так что это страховка, а не обычный путь. */
const NOTES_GRACE_MS = 4000

/** Строка журнала, пока ИИ не ответил (или не ответит). */
const keeperLine = (saved: number, of: number): string =>
  of === 0
    ? "Ночь прошла тихо: фонарь горел до утра, залив спал."
    : saved === of
      ? "Все до одного дома. Фонарь можно гасить."
      : saved > 0
        ? "Кто-то дома, кто-то пережидает в бухте — утро всех соберёт."
        : "Этой ночью шторм был сильнее, но все целы и ждут утра."

/** Какой лист стопки сверху: 0 — обложка (журнал смотрителя), дальше — записки по `pickOrder`. */
const sheetAt = signal(0)
/** Лист, который только что ушёл под стопку (летит поверх и гаснет); `null` — никакой. */
const leaving = signal<number | null>(null)
/** Рекорд побит этой ночью (сравнение с `best` до ночи). */
const newRecord = signal(false)

/** Корабль итога по имени записки (`report` — исход, камни, сколько терял луч). */
const shipOf = (name: string) => report.value?.ships.find((s) => s.name === name)

/** Порядок листов после обложки: первой — команда из шлюпки, дальше — с камнями, которых ещё не было,
 *  и с исходом, которого ещё не было (терял луч / прошёл без приключений), остальные — следом по флоту;
 *  рисунок юнги (`kid`) — последним: награда тому, кто долистал. */
const pickOrder = <T extends { ship: string }>(notes: T[], kid: string | null): T[] => {
  const kind = (x: T): string => {
    const s = shipOf(x.ship)
    return !s ? "clean" : s.outcome === "wrecked" ? "wreck" : s.lostTimes > 0 ? "lost" : "clean"
  }
  const kidNote = notes.find((x) => x.ship === kid)
  const left = notes.filter((x) => x !== kidNote)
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
  if (kidNote) out.push(kidNote)
  return out
}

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
  // стопка, ярлык и кнопки до проявления не просто прозрачны, а скрыты (`display`; место в раскладке держат
  // их рамки): прозрачность ведёт `Timeline`, и на телефоне журнал смотрителя бывал виден уже в начале
  // пролёта (#170). Проявляются все разом — когда камера села и записки пришли
  const shown = signal(false)
  const onShown = () => (shown.value ? "flex" : "none")

  // ── стопка: обложка — журнал смотрителя, под ней записки в порядке `pickOrder` ──
  type Note = NonNullable<typeof dawnNotes.value>["notes"][number]
  const order = (): Note[] => {
    const n = dawnNotes.value
    if (!n) return []
    const forms = formsOf(n.notes, report.value)
    return pickOrder(n.notes, [...forms].find(([, f]) => f === "kid")?.[0] ?? null)
  }
  const total = () => 1 + order().length
  const top = () => sheetAt.value % total()
  const atLast = () => total() > 1 && top() === total() - 1
  const paperOf = (i: number): string => {
    const n = dawnNotes.value
    const x = order()[i - 1]
    return i === 0 || !n || !x ? PAPER.cover : PAPER[formsOf(n.notes, report.value).get(x.ship) ?? "log"]
  }

  // обложка: один тихий заголовок, журнал 2–3 строки (целыми фразами), пока записок нет — «пишут…»
  const cover = (): UINode => {
    const n = dawnNotes.value
    return UIColumn(
      label("Журнал смотрителя").style({ opacity: 0.8 }),
      UIText(firstSentences(n ? n.log : keeperLine(saved(), of()), COVER_CHARS))
        .named("dawn-log")
        .style({ fontFamily: FONT, fontSize: SIZE.title, color: C.ink, mt: 8 }),
      UIBox().style({ flexGrow: 1 }),
      ...(!n && saved() > 0 ? [label("Капитаны пишут записки…", C.ink).named("dawn-wait").style({ opacity: 0.65 })] : []),
    ).style({ flexGrow: 1, alignSelf: "stretch", bgColor: PAPER.cover, px: 18, pt: 14, pb: 14, borderTopWidth: 4, borderColor: C.amberInk })
  }
  const sheet = (i: number): UINode => {
    const n = dawnNotes.value
    const x = order()[i - 1]
    if (i === 0 || !n || !x) return cover()
    return noteSheet(x, formsOf(n.notes, report.value).get(x.ship) ?? "log", report.value).style({ flexGrow: 1 })
  }
  const fill = { position: "absolute" as const, top: 0, left: 0, right: 0, bottom: 0 }

  // анимации внутри итога (лист улетает, ярлык, вспышка «Ещё ночь», бумажка «на стену») — на «Ещё ночь»
  // их замораживаем: ни одна не должна менять картинку, пока итог гаснет
  const fx: Animation[] = []
  /** «Ещё ночь» нажата, итог гаснет: листание и «на стену» больше не отзываются. */
  let fading = false
  const play = (a: Animation): void => {
    fx.push(a)
    if (fx.length > 8) fx.shift()
  }

  // ушедший лист: летит поверх в сторону и гаснет — «под низ стопки»
  const flying = UIColumn(() => (leaving.value === null ? [] : [sheet(leaving.value)])).style({
    ...fill, opacity: 0, pointerEvents: "none", boxShadow: SHEET_SHADOW,
  })

  const turn = (fromX = 0): void => {
    const n = total()
    if (fading || n < 2) return
    const was = top()
    const next = (was + 1) % n
    leaving.value = was
    sheetAt.value = next
    bus.emit("page", next, n)
    evt("page", "i=" + next, "n=" + n)
    play(flying.animateTo({
      opacity: [1, 1, 0.85, 0],
      transform: [
        `translate(${fromX}px, 0px) rotate(${(fromX / 40).toFixed(1)}deg) scale(1)`,
        `translate(${Math.min(fromX, 0) - 140}px, 6px) rotate(-7deg) scale(1)`,
        "translate(-230px, 14px) rotate(-11deg) scale(0.96)",
        "translate(-40px, 14px) rotate(-3deg) scale(0.92)",
      ],
      duration: FLIP_MS, easing: "outCubic",
    }))
    play(tab.animateTo({ transform: ["translateX(0px)", "translateX(5px)", "translateX(0px)"], duration: 280, easing: "outBack" }))
    if (next === n - 1) {
      // последний лист: «Ещё ночь» вспыхивает янтарём — дальше читать нечего, пора в новую ночь
      play(again.animateTo({
        transform: ["scale(1)", "scale(1.12)", "scale(1)", "scale(1.08)", "scale(1)"],
        opacity: [1, 0.55, 1, 0.7, 1],
        duration: 1400, easing: "inOutSine",
      }))
    }
  }

  // верхний лист целиком, из-под него — края следующих (дальние ниже); верхний ведёт палец: влево — уходит
  const stackInner = UIBox(() => {
    const t = top()
    const n = total()
    const edges = UNDER.slice(0, Math.min(UNDER.length, n - 1))
      .map((u, k) => ({ u, i: (t + 1 + k) % n }))
      .reverse()
      .map(({ u, i }) =>
        UIBox().style({
          ...fill, bgColor: paperOf(i), boxShadow: "0 3px 8px rgba(70,45,20,0.25)", borderWidth: 1, borderColor: "rgba(90,60,30,0.3)",
          transform: `translate(${u.x}px, ${u.y}px) rotate(${u.rot}deg)`,
        }),
      )
    const node: UIButton = UIButton(UIColumn(sheet(t)).style({ flexGrow: 1, alignSelf: "stretch" }))
      .named(`dawn-note-${t}`)
      .style({ ...fill, flexDirection: "column", alignItems: "stretch", justifyContent: "flex-start", boxShadow: SHEET_SHADOW, overflow: "hidden" })
      .onTouchStart((ev) => {
        if (fading || total() < 2) return
        const x0 = ev.clientX
        const dxOf = (x: number) => Math.min(0, x - x0)
        const follow = (dx: number) => { node.style.transform = `translate(${dx.toFixed(0)}px, 0px) rotate(${(dx / 40).toFixed(1)}deg)` }
        ev.track({
          claim: true,
          onMove: (p) => follow(dxOf(p.clientX)),
          onEnd: (p) => {
            const dx = dxOf(p.clientX)
            follow(0)
            if (dx <= -SWIPE_PX) turn(dx)
          },
          onCancel: () => follow(0),
        })
      })
    return [...edges, node]
  }).style({ ...fill })

  // ярлык на краю стопки: маленький счётчик «2 / 5» и «›» (на последнем — «« сначала»); место держит и до
  // записок — ничего не скачет
  const count = UIText(() => `${top() + 1} / ${total()}`)
    .named("dawn-count")
    .style({ fontFamily: FONT, fontSize: SIZE.caption, color: C.ink, opacity: 0.7, mb: 6 })
  const tab = UIButton(
    UIColumn(
      UIText(() => (atLast() ? "«" : "›")).style({ fontFamily: FONT, fontSize: 32, fontWeight: W.medium, color: C.amberInk, mt: -4 }),
      UIText(() => (atLast() ? "сначала" : "далее")).style({ fontFamily: FONT, fontSize: SIZE.caption, color: C.ink, mt: -4 }),
    ).style({ alignItems: "center" }),
  )
    .named("dawn-next")
    .style({
      width: TAB_W, height: 72, borderWidth: 1, borderLeftWidth: 0, borderColor: "rgba(43,42,58,0.4)", borderRadius: 2,
      bgColor: "rgba(243,234,210,0.75)", justifyContent: "center", alignItems: "center",
    })
    .onClick(() => turn())
  const rail = UIColumn(count, tab).style({
    width: TAB_W, flexShrink: 0, alignItems: "center", justifyContent: "center",
    opacity: () => (total() > 1 ? 1 : 0), pointerEvents: () => (total() > 1 ? "all" : "none"), display: onShown,
  })

  const stack = UIRow(
    UIBox(UIBox(stackInner, flying).named("dawn-stack").style({ ...fill, display: onShown })).style({
      position: "relative", flex: 1, minWidth: 0, alignSelf: "stretch", mr: 16, mb: 14,
    }),
    rail,
  ).style({
    alignSelf: "stretch", mt: 10, flexShrink: 1, minHeight: 120,
    height: () => (portrait.value ? STACK_H_TALL : STACK_H_WIDE),
  })

  // ── счёт: крупно «спасено N из M»; «новый рекорд» — только когда побит ──
  const record = UIText("новый рекорд")
    .named("dawn-best")
    .style({
      fontFamily: FONT, fontSize: SIZE.body, fontWeight: W.medium, color: C.amberInk,
      ml: 14, mb: 6, px: 8, py: 1, borderWidth: 1, borderColor: C.amberInk, borderRadius: 2, flexShrink: 0,
      display: () => (newRecord.value ? "flex" : "none"),
    })
  const score = UIRow(
    UIText(() => `спасено ${saved()} из ${of()}`)
      .named("dawn-saved")
      .style({ fontFamily: FONT, fontSize: SIZE.hero, fontWeight: W.bold, color: C.amberInk, flexShrink: 0 }),
    record,
  ).style({ alignItems: "flex-end" })

  // ── кнопки: «Ещё ночь» — главная; на последнем листе — янтарная заливка и ореол (плюс вспышка в `turn`) ──
  const again = UIButton(
    UIRow(
      UIImage(ICON.moon).style({ width: 18, height: 18, tintColor: C.amberInk, objectFit: "fill", mr: 8 }),
      label("Ещё ночь", C.amberInk, SIZE.label),
    ).style({ alignItems: "center" }),
  )
    .named("again")
    .style({
      ...inkButton(true),
      display: onShown,
      bgColor: () => (atLast() ? "rgba(242,184,75,0.62)" : "rgba(242,184,75,0.22)"),
      boxShadow: () => (atLast() ? "0 0 16px 4px rgba(242,184,75,0.75)" : "0 0 0px 0px rgba(242,184,75,0)"),
    })
    .onClick(() => againNight())

  // «на стену» — тише главной: без рамки, записки ночи в фонарную комнату (`scene/notes-wall.ts` по событию
  // `pin`); видна, когда кто-то спасён; активна, когда записки пришли; после нажатия — «на стене»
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
      UIText(() => (pinned.value ? "на стене" : "записки на стену")).style({
        fontFamily: FONT, fontSize: SIZE.label, color: () => (pinned.value ? C.amberInk : C.ink),
        opacity: () => (pinned.value ? 1 : dawnNotes.value ? 0.8 : 0.4),
        borderBottomWidth: 1, borderColor: () => (pinned.value ? "rgba(0,0,0,0)" : "rgba(43,42,58,0.35)"),
      }),
    ).style({ alignItems: "center" }),
  )
    .named("pin-notes")
    .style({ height: 44, px: 6, justifyContent: "center", alignItems: "center" })
    .onClick(() => {
      if (fading || pinned.value || !hasNotes()) return
      pinned.value = true
      bus.emit("pin")
      // отклик в ту же секунду: надпись вспыхивает, бумажка записки улетает вверх — к стене фонарной
      play(pin.animateTo({ transform: ["scale(1)", "scale(1.1)", "scale(1)"], duration: 360, easing: "outBack" }))
      play(paper.animateTo({
        opacity: [0, 1, 1, 0],
        transform: [
          "translate(0px, 0px) rotate(-6deg) scale(1)",
          "translate(6px, -34px) rotate(4deg) scale(0.95)",
          "translate(18px, -96px) rotate(14deg) scale(0.7)",
          "translate(26px, -150px) rotate(22deg) scale(0.45)",
        ],
        duration: 1000, easing: "outCubic",
      }))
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
    display: () => (shown.value && (hasNotes() || (!dawnNotes.value && saved() > 0)) ? "flex" : "none"),
  })

  // «Поделиться» — открытка ночи (`ui/postcard.ts`) в системное меню; на касание её миниатюра вылетает из
  // кнопки вверх — отклик картинкой, даже где меню нет (headless, веб-плеер скачивает файл молча)
  const card = signal<Canvas | null>(null)
  let sharing = false
  const thumb = UIColumn(() => (card.value ? [UIImage(card.value).style({ width: 132, height: 88, objectFit: "fill" })] : []))
    .named("postcard")
    .style({
      position: "absolute", left: -8, bottom: 40, width: 140, height: 96, p: 4, bgColor: C.sheet,
      boxShadow: SHEET_SHADOW, opacity: 0, transform: "translate(0px, 0px) rotate(-4deg) scale(0.6)", pointerEvents: "none",
    })
  const shareBtn = UIButton(
    UIRow(
      UIImage(ICON.share).style({ width: 16, height: 16, tintColor: C.ink, objectFit: "fill", mr: 6 }),
      label("Поделиться", C.ink, SIZE.label),
    ).style({ alignItems: "center" }),
  )
    .named("share-night")
    .style({ ...inkButton(false), px: 12 })
    .onClick(async () => {
      if (fading || sharing || !report.value) return
      sharing = true
      const n = dawnNotes.value
      const pc = drawPostcard({
        saved: saved(), of: of(), seed: report.value.seed,
        note: n ? pickPostcardNote(n.notes, n.log, report.value, firstSentences) : { text: keeperLine(saved(), of()), ship: null },
      })
      card.value = pc
      bus.emit("share")
      play(shareBtn.animateTo({ transform: ["scale(1)", "scale(1.08)", "scale(1)"], duration: 300, easing: "outBack" }))
      play(thumb.animateTo({
        opacity: [0, 1, 1, 0],
        transform: [
          "translate(0px, 0px) rotate(-4deg) scale(0.6)",
          "translate(4px, -20px) rotate(3deg) scale(1)",
          "translate(4px, -26px) rotate(3deg) scale(1)",
          "translate(10px, -70px) rotate(8deg) scale(0.8)",
        ],
        duration: 1600, easing: "outCubic",
      }))
      try {
        const file = await pc.toFile(`mayak-night-${report.value.seed}.png`)
        share(file, `Маяк: этой ночью спасено ${saved()} из ${of()}. https://cs2lky0e.le.codes`)
        evt("share", "ok", `saved=${saved()}`, `of=${of()}`)
      } catch (e) {
        // без художника (сервер) `toFile` отказывает — открытка видна миниатюрой, игра идёт дальше
        evt("share", "fail", String(e).slice(0, 60).replace(/\s+/g, "_"))
      } finally {
        sharing = false
      }
    })
  const shareWrap = UIBox(shareBtn, thumb).style({ ml: 10, display: onShown })

  // стопка и кнопки — после посадки камеры; счёт — сразу
  const after = UIColumn(stack, UIRow(again, shareWrap, pinWrap).style({ mt: 12, minHeight: 44, alignItems: "center", flexShrink: 0 }))
    .style({ alignSelf: "stretch", flexShrink: 1, minHeight: 0 })

  // слева — итог (под ним тёплая вуаль), правая половина — пейзаж с маяком (`scene/finale.ts`). Колонка — во
  // всю высоту панели (за вычетом safe-отступов): не переполняется, ужимается стопка
  const column = UIColumn(score, after).style({
    alignItems: "flex-start", justifyContent: "center", alignSelf: "stretch",
    width: () => (portrait.value ? "100%" : COLUMN_W),
  })
  // под колонкой — плотная бумага, к середине кадра быстро сходит на нет: правая половина — чистый пейзаж
  const veil = UIColumn().style({
    position: "absolute", top: 0, bottom: 0, left: 0, right: 0, display: onShown,
    bgGradient: () =>
      portrait.value
        ? "linear-gradient(to bottom, rgba(246,236,214,0.92), rgba(244,230,206,0.88))"
        : "linear-gradient(to right, rgba(246,236,214,0.95), rgba(244,230,206,0.92) 46%, rgba(244,230,206,0.45) 53%, rgba(244,230,206,0) 62%)",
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
  const landed = signal(false)
  const graceOver = signal(false)
  let revealed = false
  const grace = Timeline({ clock: "game" }).call(NOTES_GRACE_MS, () => { graceOver.value = true })
  // «Ещё ночь»: итог гаснет, пока камера летит к фонарю — к вспышке экран уже чистый. Одно затухание до нуля,
  // и до следующего `dawn` итог не возвращается: проявление (`showScore` / `showRest`), ожидание записок и
  // анимации внутри итога (`fx`) замирают, прозрачность панели пишем сами и только вниз, а погасшую панель
  // снимаем из раскладки (`away`) — ничего из пролёта её уже не покажет
  const away = signal(false)
  let awayOpacity = 1
  const hide = Timeline({ clock: "game" })
    .animate({ from: 1, to: 0, duration: AWAY_MS, easing: "inOutSine", onUpdate: (v: number) => {
      awayOpacity = Math.min(awayOpacity, Math.max(0, v))
      panel.style.opacity = awayOpacity
    } })
    .call(AWAY_MS, () => {
      awayOpacity = 0
      panel.style.opacity = 0
      away.value = true
      evt("summary", "away")
    })
  /** Замершие на «Ещё ночь» анимации листов и кнопок: доигрываем до конца на следующем `dawn`. */
  let frozen: Animation[] = []
  bus.on("again", () => {
    if (fading) return
    fading = true
    for (const a of [showScore, showRest, grace, ...fx]) a.pause()
    frozen = fx.splice(0)
    // отклик на касание — только масштабом, прозрачность кнопки не трогаем
    again.animateTo({ transform: ["scale(1)", "scale(1.08)", "scale(1)"], duration: 300, easing: "outBack" })
    awayOpacity = 1
    hide.play()
  })
  // рекорд до ночи: `core/night.ts` пишет новый `best` раньше события `dawn`
  let bestBefore = best.value
  bus.on("night", () => { bestBefore = best.value })
  bus.on("dawn", () => {
    newRecord.value = saved() > 0 && saved() > bestBefore
    bestBefore = best.value
    sheetAt.value = 0
    leaving.value = null
    pinned.value = false
    landed.value = false
    graceOver.value = false
    revealed = false
    shown.value = false
    grace.cancel()
    showRest.cancel()
    hide.cancel()
    for (const a of frozen) a.finish()
    frozen = []
    fading = false
    away.value = false
    awayOpacity = 1
    panel.style.opacity = 1
    for (const x of [after, veil]) x.style.opacity = 0
    showScore.play()
  })
  bus.on("landscape", () => {
    landed.value = true
    grace.play()
  })
  // стопка проявляется, когда камера села И записки пришли: иначе сначала была одна обложка с заготовкой,
  // а через миг резко появлялись листы под ней, счётчик и другой текст журнала
  // сигналы читаются до проверки `revealed`: effect следит только за тем, что прочёл в последний раз, и с
  // `revealed ||` первым после первой ночи не следил ни за чем — со второй ночи стопка не появлялась (#170)
  effect(() => {
    const ready = landed.value && (!!dawnNotes.value || graceOver.value)
    if (revealed || !ready || fading) return
    revealed = true
    for (const x of [after, veil]) x.style.opacity = 0
    shown.value = true
    showRest.play()
  })

  const widget = UIWidget(panel).named("dawn").style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "dawn" && !away.value ? "flex" : "none"),
  })
  scene.widgets.append(widget)
}
