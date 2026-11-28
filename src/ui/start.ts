// Загрузка, вступление и экран старта — в теме «Лоция» (#131).
// Загрузка (`loading`): слева знак МАЯК с тёмным фонарём и шкала по реальным шагам (`loadStep`, пишет
// `scene/intro.ts`), справа — телефон в руках и «Держи телефон перед собой и наклоняй». Готово — в «А»
// зажигается фонарь с лучами, вместо шкалы «▷ коснись, чтобы зажечь» (`light`): касание снимает `loading`
// (пролог начинается, звук разблокирован). Вступление (`intro`): знак «Луч» внизу слева, подпись огня,
// касание — пропуск (`endIntro("skip")`). Старт (`start`): одна фраза поверх плана ночи; касание → `startNight()`.
import { endIntro, startNight } from "../core/night"
import { best, loadStep, loading, phase, portrait } from "../core/state"
import { MayakSign } from "./sign"
import { C, FONT, ICON, Shaded, SIZE, TEXT, TRACK, W, caps } from "./theme"

// Без плашек и ореолов: радиальный градиент desktop-хост рисует прямоугольником. Подписи держат тень
// текста (`Shaded` темы) и линейные градиенты во всю ширину кадра.

/** Тёплое свечение за знаком на загрузке: вложенные эллипсы вместо радиального градиента — гаснет к краям
 *  мелкими ступенями, без видимой рамки на любом хосте. */
const GLOW = SvgSource(
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="190" viewBox="0 0 300 190"><g fill="#f2b84b">` +
    Array.from({ length: 16 }, (_, i) => {
      const k = 1 - i / 16
      return `<ellipse cx="150" cy="95" rx="${(150 * k).toFixed(1)}" ry="${(95 * k).toFixed(1)}" fill-opacity="0.02"/>`
    }).join("") +
    `</g></svg>`,
)

/** Фраза шага загрузки по доле `loadStep`: модели берега → шейдеры → пробный кадр. */
const stepPhrase = (k: number): string =>
  k < 0.5 ? "ставим корабли на рейд…" : k < 0.8 ? "протираем линзу…" : "подливаем масла в лампу…"

/** Делений на шкале загрузки. */
const TICKS = 12

/** Телефон в руках со стрелками наклона — геометрия из макета «Лоция» (300×220). */
const PHONE = SvgSource(
  // width/height в разметке обязательны: без них растеризатор берёт 300×150 и режет картинку
  `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="220" viewBox="0 0 300 220">` +
    `<g fill="none" stroke="${C.paper}" stroke-linecap="round" stroke-linejoin="round">` +
    `<rect x="70" y="60" width="160" height="88" rx="14" stroke-width="2.4" fill="rgba(9,22,46,0.6)" transform="rotate(-8 150 104)"/>` +
    `<path d="M100 98 q50 -30 100 0" stroke="${C.amber}" stroke-width="2" transform="rotate(-8 150 104)"/>` +
    `<circle cx="176" cy="92" r="9" fill="rgba(242,184,75,0.35)" stroke="${C.amber}" stroke-width="1.6" transform="rotate(-8 150 104)"/>` +
    `<path d="M58 150 q-14 -40 14 -66 M242 136 q16 -40 -12 -66" stroke-width="2.2" stroke-opacity="0.7"/>` +
    `<path d="M40 40 a120 120 0 0 1 60 -24 M96 10 l6 6 -8 3" stroke="${C.amber}" stroke-width="1.8"/>` +
    `<path d="M260 40 a120 120 0 0 0 -60 -24 M204 10 l-6 6 8 3" stroke="${C.amber}" stroke-width="1.8"/>` +
    `</g></svg>`,
)

/** Виджеты загрузки, вступления и старта поверх сцены. Подключает `src/boot.ts` (последним — сверху). */
export const mountStart = (scene: Scene): void => {
  // ── вступление: знак «Луч» внизу слева, подпись огня, касание — пропуск ──
  const light = UIRow(
    Shaded(caps("Пр Б 14с"), { ...TEXT.label, fontSize: SIZE.caption, color: C.amber, letterSpacing: TRACK.wide }).box,
    Shaded(caps(" · Ночь у залива"), { ...TEXT.label, fontSize: SIZE.caption, letterSpacing: TRACK.wide }).box,
  ).style({ mt: 2 })
  // без плашки: знак держит нижний градиент кадра, подписи — своя тень
  const plate = UIColumn(MayakSign({ size: SIZE.sign, lit: true }), light).style({
    alignItems: "flex-start", opacity: 0,
  })
  const skip = Shaded("коснись, чтобы пропустить", { ...TEXT.caption, color: C.paper }, { opacity: 0 }).box
  const intro = UIButton(
    plate,
    UIBox().style({ flex: 1 }),
    UIColumn(skip).style({ alignItems: "flex-end", mb: 8 }),
  )
    .named("intro")
    .style({
      flex: 1, flexDirection: "row", alignItems: "flex-end",
      pl: "max(comfort-left, 48px)", pr: "max(comfort-right, 48px)", pb: "max(comfort-bottom, 22px)",
      // низ кадра чуть темнее — подложка под знак, сцена над горизонтом не тронута
      bgGradient: "linear-gradient(to top, rgba(6,12,32,0.6), rgba(6,12,32,0.3) 25%, rgba(6,12,32,0) 50%)",
    })
    .onClick(() => endIntro("skip"))
  scene.widgets.append(
    UIWidget(intro).style({
      top: 0, left: 0, right: 0, bottom: 0,
      // на загрузке кнопки пропуска нет: пропуск под непрогретой сценой — тот же рывок, только в ночи
      display: () => (phase.value === "intro" && !loading.value ? "flex" : "none"),
    }),
  )
  // подпись музыки (CC BY, ASSETS.md) — мелко в углу, пока звучит тема вступления
  const credit = UIText("музыка: «Gymnopedie No 1» — Kevin MacLeod (incompetech.com), CC BY 4.0")
    .named("music-credit")
    .style({ ...TEXT.caption, opacity: 0 })
  scene.widgets.append(
    UIWidget(credit).style({
      right: "max(comfort-right, 48px)", bottom: "max(comfort-bottom, 6px)",
      display: () => (phase.value === "intro" ? "flex" : "none"),
    }),
  )

  // ── загрузка: знак и шкала по шагам слева, телефон в руках справа; готово — «коснись, чтобы зажечь» ──
  const ready = computed(() => loadStep.value >= 1)
  const ticks = Array.from({ length: TICKS }, (_, i) =>
    UIBox().style({
      flex: 1, height: 6,
      bgColor: () => ((i + 1) / TICKS <= loadStep.value + 1e-6 ? C.amber : "rgba(242,184,75,0.22)"),
    }),
  )
  const bar = UIRow(...ticks).style({ gap: 3, alignSelf: "stretch", mt: 14 })
  const phrase = UIText(() => stepPhrase(loadStep.value)).style({
    ...TEXT.caption, fontSize: SIZE.body, textAlign: "center", alignSelf: "stretch", mt: 10,
  })
  const progress = UIColumn(bar, phrase).style({ alignSelf: "stretch", display: () => (ready.value ? "none" : "flex") })
  const cta = UIRow(
    UIImage(ICON.play).style({ objectFit: "fill", width: 16, height: 16, tintColor: C.amber, mr: 8 }),
    UIText(caps("коснись, чтобы зажечь")).style({ ...TEXT.label, fontSize: SIZE.body }),
  )
    .named("light")
    .style({
      alignSelf: "stretch", justifyContent: "center", alignItems: "center", mt: 12, py: 8,
      borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.faint, opacity: 0,
      display: () => (ready.value ? "flex" : "none"),
    })
  const glow = UIImage(GLOW).style({
    position: "absolute", left: -40, top: -70, width: 300, height: 190, opacity: 0, objectFit: "fill",
  })
  const left = UIColumn(glow, MayakSign({ size: 80, lit: () => ready.value }), progress, cta).style({
    alignItems: "flex-start",
  })
  const phone = UIImage(PHONE).style({ objectFit: "fill", width: 280, height: 205 })
  const sway = phone.animateTo({
    transform: ["rotate(-4deg)", "rotate(4deg)"], duration: 1400, easing: "inOutSine", loop: true,
  })
  const right = UIColumn(
    phone,
    UIText("Держи телефон перед собой и наклоняй — луч пойдёт следом").style({
      ...TEXT.body, fontSize: SIZE.label, textAlign: "center", maxWidth: 320, mt: -22, // низ рисунка телефона пустой
    }),
    UIRow(
      UIImage(ICON.sound).style({ objectFit: "fill", width: 16, height: 16, tintColor: C.muted, mr: 6 }),
      UIText("со звуком лучше").style({ ...TEXT.caption }),
    ).style({ alignItems: "center", mt: 4 }),
  ).style({ alignItems: "center" })
  const sea = UIBox().style({
    position: "absolute", left: 0, right: 0, bottom: 0, height: 70,
    bgGradient: "linear-gradient(to bottom, #21406f, #0d1c3c)", borderTopWidth: 1, borderColor: C.faint,
  })
  const veil = UIButton(
    sea,
    left,
    right,
  )
    .named("loading")
    .style({
      flex: 1,
      flexDirection: () => (portrait.value ? "column" : "row"),
      alignItems: "center", justifyContent: () => (portrait.value ? "center" : "space-between"),
      pl: () => (portrait.value ? "max(comfort-left, 28px)" : "max(comfort-left, 70px)"), pr: () => (portrait.value ? "max(comfort-right, 28px)" : "max(comfort-right, 60px)"), pb: 40,
      gap: () => (portrait.value ? 48 : 0),
      bgGradient: "linear-gradient(to bottom, #0b1838, #16295a 80%)",
    })
    .onClick(() => {
      if (!ready.value || !loading.value) return
      // касание «зажечь» — жест, разрешающий звук на iOS и в вебе: `audio/cues.ts` ловит `loading` = false
      loading.value = false
    })
  const veiled = signal(true)
  scene.widgets.append(
    UIWidget(veil).style({
      top: 0, left: 0, right: 0, bottom: 0,
      display: () => (veiled.value ? "flex" : "none"),
      // пока тает — касания уже проходят к сцене и кнопкам под ней
      pointerEvents: () => (loading.value ? "all" : "none"),
    }),
  )
  // загрузка кончилась — фонарь «А» зажигается (лучи — в `MayakSign`), свечение и «коснись» проявляются
  let lit = false
  effect(() => {
    if (!ready.value || lit) return
    lit = true
    void glow.animateTo({ opacity: 1, duration: 900, easing: "outCubic" })
    void cta.animateTo({ opacity: 1, duration: 500, delay: 400, easing: "outCubic" })
  })
  // зажгли — вуаль тает, знак вступления проявляется, пока камера летит над заливом
  let revealed = false
  effect(() => {
    if (loading.value || revealed) return
    revealed = true
    void veil.animateTo({ opacity: 0, duration: 450, easing: "outCubic" }).finished.then(() => {
      veiled.value = false
      sway.cancel() // бесконечное покачивание не крутится под скрытой вуалью
    })
    Timeline()
      .add(plate, { opacity: [0, 0, 1], transform: ["translateY(10px)", "translateY(10px)", "translateY(0px)"], duration: 1600, easing: "outCubic" })
      .add(skip, { opacity: [0, 0.9], duration: 600 }, { at: 1200 })
      .add(credit, { opacity: [0, 0.6], duration: 600 }, { at: 1400 })
      .play()
  })

  // ── старт: одна фраза поверх плана ночи ──
  const startPhrase = Shaded("Держи телефон перед собой — ты светишь", {
    fontFamily: FONT, fontWeight: W.medium, fontSize: () => (portrait.value ? 28 : 34), color: C.paper,
    letterSpacing: TRACK.tight, textAlign: "center",
  }, { maxWidth: 720 }).box
  const hint = UIRow(
    UIImage(ICON.play).style({ objectFit: "fill", width: 14, height: 14, tintColor: C.amber, mr: 8 }),
    Shaded(caps("коснись, чтобы начать ночь"), { ...TEXT.label, fontSize: SIZE.body, color: C.amber }).box,
  ).style({ alignItems: "center", mt: 14, opacity: 0 })
  // в портрете (предпросмотр, веб) залив режется по бокам — просим повернуть; на телефоне ориентацию держит `app`
  const turn = Shaded("поверни телефон боком — залив откроется целиком", { ...TEXT.caption, textAlign: "center" }, {
    mt: 12, display: () => (portrait.value ? "flex" : "none"),
  })
  turn.label.named("start-turn")
  const record = Shaded(() => (best.value > 0 ? caps(`лучшая ночь · спасено ${best.value}`) : ""), {
    ...TEXT.label, fontSize: SIZE.caption, color: C.muted, textAlign: "center",
  }, { mt: 8, display: () => (best.value > 0 ? "flex" : "none") })
  // без плашки: фраза читается над светлым горизонтом на своей тени и виньетке кадра
  const words = UIColumn(startPhrase, hint, turn.box, record.box).style({
    alignItems: "center", px: 70, py: 44,
  })
  const tap = UIButton(words)
    .named("start")
    .style({
      flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center",
      pl: () => (portrait.value ? "max(comfort-left, 28px)" : "max(comfort-left, 48px)"),
      pr: () => (portrait.value ? "max(comfort-right, 28px)" : "max(comfort-right, 48px)"),
      // лёгкая виньетка: центр — залив под фразой, края темнее
      bgGradient: "radial-gradient(circle at 50% 45%, rgba(10,20,48,0.3), rgba(6,12,32,0.62))",
    })
    .onClick(() => startNight())

  scene.widgets.append(
    UIWidget(tap).style({
      top: 0, left: 0, right: 0, bottom: 0,
      display: () => (phase.value === "start" ? "flex" : "none"),
    }),
  )
  // фраза проявляется, когда камера встала на план; подсказка — следом
  let shown = false
  effect(() => {
    if (phase.value !== "start" || shown) return
    shown = true
    Timeline()
      .add(startPhrase, { opacity: [0, 1], transform: ["translateY(12px)", "translateY(0px)"], duration: 700, easing: "outCubic" })
      .add(hint, { opacity: [0, 1], duration: 500 }, { at: 450 })
      .play()
  })
}
