// Рассвет: «спасено N из M» сразу (из `report`), записки капитанов и журнал смотрителя догружаются
// (`dawnNotes`; пока их нет — заранее написанная строка журнала); «Ещё ночь» → `startNight()` с новым сидом.
// Фон полупрозрачный: за итогом светлеет залив (`scene/weather.ts` ведёт небо к рассвету); итог проявляется
// за `FADE_MS`, не одной склейкой.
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

/** мс — за сколько итог проявляется поверх залива. */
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

  const score = UIColumn(
    UIText("Рассвет").style({ fontFamily: title, fontStyle: "italic", fontWeight: 700, fontSize: 34, color: INK }),
    UIText(() => `спасено ${saved()} из ${of()}`)
      .named("dawn-saved")
      .style({ fontFamily: body, fontSize: 30, fontWeight: 700, color: "#c2552e", mt: 4 }),
    UIText(() => (best.value > 0 ? `лучшая ночь: спасено ${best.value}` : "")).style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 6 }),
    UIButton(UIText("Ещё ночь").style({ fontFamily: body, fontSize: 18, fontWeight: 700, color: "#fff8ec" }))
      .named("again")
      .style({ mt: 18, height: 46, px: 28, borderRadius: 23, bgColor: "#d9733f", justifyContent: "center", alignItems: "center" })
      .onClick(() => startNight()),
  ).style({ alignItems: "flex-start", width: () => (portrait.value ? "100%" : 300) })

  // записки капитанов и журнал смотрителя: ответ ИИ / фоллбэк, а до него — строка журнала
  const notes = UIColumn(() => {
    const n = dawnNotes.value
    const head = UIText("Журнал смотрителя").style({ fontFamily: title, fontStyle: "italic", fontSize: 18, color: INK })
    if (!n) {
      return [
        head,
        UIText(keeperLine(saved(), of())).named("dawn-log").style({ fontFamily: body, fontSize: 15, color: SOFT, mt: 4 }),
        ...(saved() > 0
          ? [UIText("Капитаны пишут записки…").named("dawn-wait").style({ fontFamily: title, fontStyle: "italic", fontSize: 14, color: SOFT, mt: 10, opacity: 0.8 })]
          : []),
      ]
    }
    // не больше трёх и не больше NOTES_CHARS символов вместе (длинные — по 3 строки), но хотя бы одна
    const shown: typeof n.notes = []
    let chars = 0
    for (const x of n.notes) {
      if (shown.length >= NOTES_SHOWN || (shown.length > 0 && chars + x.text.length > NOTES_CHARS)) break
      shown.push(x)
      chars += x.text.length
    }
    const more = n.notes.length - shown.length
    return [
      head,
      UIText(n.log).named("dawn-log").style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 4 }),
      ...shown.map((x, i) =>
        UIColumn(
          UIText(x.text).style({ fontFamily: title, fontStyle: "italic", fontSize: 14, color: INK }),
          UIText(`— капитан «${x.ship}»`).style({ fontFamily: body, fontSize: 14, fontWeight: 700, color: "#c2552e", mt: 1 }),
        ).named(`dawn-note-${i}`).style({ mt: 8, pl: 10, borderLeftWidth: 2, borderColor: "rgba(194,85,46,0.45)" }),
      ),
      ...(more > 0
        ? [UIText(`и ещё ${more} ${more === 1 ? "записка" : more < 5 ? "записки" : "записок"}`).style({ fontFamily: body, fontSize: 14, color: SOFT, mt: 6 })]
        : []),
    ]
  }).style({
    // в портрете (предпросмотр) — под счётом, во всю ширину
    flex: () => (portrait.value ? "0 0 auto" : 1), alignSelf: () => (portrait.value ? "stretch" : "center"),
    bgColor: "rgba(255,248,236,0.72)", borderRadius: 16, p: 16,
    ml: () => (portrait.value ? 0 : 28), mt: () => (portrait.value ? 20 : 0), maxHeight: () => (portrait.value ? 420 : 330),
  })

  // тёплая вуаль снизу (под текстом — читается), к верху почти прозрачная: виден светлеющий залив
  const panel = UIRow(score, notes).style({
    flex: 1, alignItems: "center", py: 24,
    flexDirection: () => (portrait.value ? "column" : "row"), justifyContent: "center",
    pl: () => (portrait.value ? "max(comfort-left, 24px)" : "max(comfort-left, 48px)"),
    pr: () => (portrait.value ? "max(comfort-right, 24px)" : "max(comfort-right, 48px)"),
    bgGradient: "linear-gradient(to right, rgba(255,226,190,0.82), rgba(255,214,186,0.55) 45%, rgba(255,214,186,0.18))",
  })
  bus.on("dawn", () => {
    panel.style.opacity = 0
    panel.animateTo({ opacity: 1, duration: FADE_MS })
  })

  const widget = UIWidget(panel).named("dawn").style({
    top: 0, left: 0, right: 0, bottom: 0,
    display: () => (phase.value === "dawn" ? "flex" : "none"),
  })
  scene.widgets.append(widget)
}
