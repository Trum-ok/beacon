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

/** Сколько записок помещается рядом с итогом на 844×390; остальные — строкой «и ещё N». */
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
    // в альбоме рядом с пейзажем — меньше записок; длинные — по 3 строки, но хотя бы одна
    const max = portrait.value ? NOTES_SHOWN : NOTES_SHOWN_WIDE
    const cap = portrait.value ? NOTES_CHARS : NOTES_CHARS_WIDE
    const shown: typeof n.notes = []
    let chars = 0
    for (const x of n.notes) {
      if (shown.length >= max || (shown.length > 0 && chars + x.text.length > cap)) break
      shown.push(x)
      chars += x.text.length
    }
    const more = n.notes.length - shown.length
    return [
      head,
      UIText(n.log).named("dawn-log").style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 3 }),
      ...shown.map((x, i) =>
        UIColumn(
          UIText(x.text).style({ fontFamily: title, fontStyle: "italic", fontSize: 14, color: INK }),
          UIText(`— капитан «${x.ship}»`).style({ fontFamily: body, fontSize: 14, fontWeight: 700, color: "#c2552e", mt: 1 }),
        ).named(`dawn-note-${i}`).style({ mt: 6, pl: 10, borderLeftWidth: 2, borderColor: "rgba(194,85,46,0.45)" }),
      ),
      ...(more > 0
        ? [UIText(`и ещё ${more} ${more === 1 ? "записка" : more < 5 ? "записки" : "записок"}`).style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 5 })]
        : []),
    ]
  }).style({
    alignSelf: "stretch", bgColor: "rgba(255,248,236,0.78)", borderRadius: 14, px: 14, py: 10, mt: 10,
    maxHeight: () => (portrait.value ? 420 : 236),
  })

  // журнал и кнопка — после посадки камеры; счёт — сразу
  const after = UIColumn(notes, UIRow(again).style({ mt: 10 })).style({ alignSelf: "stretch" })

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
