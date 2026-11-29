// Загрузка, вступление и экран старта — в теме «Лоция» (#131).
// Загрузка (`loading`): ночной горизонт — звёзды, волны, маяк на мысу (его фонарь разгорается по
// `loadStep`, пишет `scene/intro.ts`); в центре знак МАЯК и шкала по шагам, внизу — пиктограмма «наклон →
// пятно» и «Поворачивай телефон — луч пойдёт следом». Готово — в «А» зажигается фонарь, луч мыса ходит, вместо
// шкалы «▷ коснись, чтобы зажечь» (`light`): касание снимает `loading` (пролог начинается, звук
// разблокирован) — лучи знака вытягиваются через кадр, вспышка, вуаль тает. Вступление (`intro`): знак «Луч» внизу слева, «Ночь у залива»,
// касание — пропуск (`endIntro("skip")`). Старт (`start`): инструкция в две строки поверх плана ночи
// (`start-phrase` — «поворачивай — луч скользит», ниже цель — гавань); касание → `startNight()`.
import { endIntro, startNight } from "../core/night"
import { best, loadStep, loading, phase, portrait } from "../core/state"
import { VIDEO } from "../core/video"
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

/** Загрузка в ролике (`VIDEO.quiet`): сколько мыс и знак тёмные после готовности, как долго разгораются,
 *  период качания луча мыса (в игре — `BEAM_MS`). */
const QUIET = { darkMs: 2000, fadeMs: 1000, beamMs: 5000 }
/** Луч мыса в игре: туда-обратно, мс. */
const BEAM_MS = 2500

// ── картинки загрузки: width/height в разметке обязательны (без них растеризатор берёт 300×150) ──
const svg = (w: number, h: number, body: string) =>
  SvgSource(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)

/** Звёзды над заливом — два набора, мерцают попеременно; позиции детерминированы (кадр в кадр). */
const starsXml = (seed: number): string => {
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  return Array.from({ length: 22 }, () =>
    `<circle cx="${(rnd() * 844).toFixed(0)}" cy="${(rnd() * 230).toFixed(0)}" r="${(0.8 + rnd() * 0.8).toFixed(1)}" fill="${C.paper}" fill-opacity="${(0.45 + rnd() * 0.5).toFixed(2)}"/>`,
  ).join("")
}
const STARS = [svg(844, 240, starsXml(7)), svg(844, 240, starsXml(4242))]

/** Полоса волн: шаг 30 — сдвиг на 60 px зациклен без шва. */
const WAVE = svg(964, 14,
  `<path d="M0 7${" q15 -6 30 0 t30 0".repeat(16)}" fill="none" stroke="${C.paper}" stroke-width="1.5"/>`)

/** Маяк на мысу справа (силуэт), фонарь — отдельными картинками поверх: тёмный и горящий. */
const CAPE = svg(140, 100,
  `<path d="M40 100 Q55 78 70 76 Q95 74 110 100z" fill="#0d1b3e"/>` +
  `<path d="M63 78 L66 30 L74 30 L77 78z" fill="#1a2a52"/><rect x="62" y="24" width="16" height="6" fill="#1a2a52"/>` +
  `<path d="M64 24 L70 14 L76 24z" fill="#1a2a52"/><circle cx="70" cy="22" r="4" fill="#3a4a6e"/>`)
const CAPE_LAMP = svg(24, 24,
  `<circle cx="12" cy="12" r="11" fill="${C.amber}" fill-opacity="0.18"/><circle cx="12" cy="12" r="4.5" fill="${C.amber}"/>`)
/** Луч мыса: от фонаря (левый край) вправо, гаснет к концу. */
const CAPE_BEAM = svg(160, 36,
  `<defs><linearGradient id="b" x1="0" y1="0" x2="160" y2="0" gradientUnits="userSpaceOnUse">` +
  `<stop offset="0" stop-color="${C.amber}" stop-opacity="0.7"/><stop offset="1" stop-color="${C.amber}" stop-opacity="0"/></linearGradient></defs>` +
  `<path d="M0 18 L160 2 V34z" fill="url(#b)"/>`)

/** Пиктограмма «наклон → пятно»: телефон, конус света от него и пятно на воде — двигаются в такт. */
const PICT = {
  phone: svg(70, 38,
    `<rect x="1.2" y="1.2" width="67.6" height="35.6" rx="7" fill="rgba(9,22,46,0.7)" stroke="${C.paper}" stroke-width="2"/>` +
    `<circle cx="35" cy="19" r="3.5" fill="${C.amber}"/>`),
  cone: svg(36, 68, `<path d="M18 0 L0 68 H36z" fill="${C.amber}" fill-opacity="0.16"/>`),
  spot: svg(40, 12, `<ellipse cx="20" cy="6" rx="19" ry="5.5" fill="${C.amber}" fill-opacity="0.85"/>`),
}
/** Такт пиктограммы: телефон ходит, как фонарик (сдвиг, px), пятно — дальше (px). Конус едет с телефоном
 *  (вершина в его фонаре) и поворачивается ровно на пятно: угол — atan((spot − phone) / 68), длина
 *  растянута на 1/cos — низ конуса в крайних точках не отрывается от пятна. */
const TILT = { ms: 1400, phone: 9, spot: 30 }
const CONE_DEG = (Math.atan((TILT.spot - TILT.phone) / 68) * 180) / Math.PI
const CONE_K = 1 / Math.cos((CONE_DEG * Math.PI) / 180)

/** Виджеты загрузки, вступления и старта поверх сцены. Подключает `src/boot.ts` (последним — сверху). */
export const mountStart = (scene: Scene): void => {
  // ── вступление: знак «Луч» внизу слева, «Ночь у залива», касание — пропуск ──
  const light = UIRow(
    Shaded(caps("Ночь у залива"), { ...TEXT.label, fontSize: SIZE.caption, letterSpacing: TRACK.wide }).box,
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
      // ролик с мостика (`core/video.ts`): надписей нет — титры у ролика свои
      display: () => (phase.value === "intro" && !loading.value && !VIDEO.quiet ? "flex" : "none"),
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
    // по центру знака (шапка шириной со шкалу, 280)
    position: "absolute", left: -10, top: -70, width: 300, height: 190, opacity: 0, objectFit: "fill",
  })
  // ролик (`core/video.ts`): знак загорается вместе с фонарём мыса — через `QUIET.darkMs` после готовности
  const signLit = signal(false)
  const head = UIColumn(
    glow,
    MayakSign({ size: 84, lit: () => (VIDEO.quiet ? signLit.value : ready.value), burst: () => !loading.value }).style({ alignSelf: "center" }),
    // ролик: ни шкалы, ни «коснись» — знак один по центру (ширина шапки та же — свечение по центру знака)
    UIColumn(progress, cta).style({ width: 280, mt: 6, display: VIDEO.quiet ? "none" : "flex" }),
  ).style({ alignItems: "center", width: VIDEO.quiet ? 280 : undefined })
  // бесконечные анимации загрузки — все гасятся, когда вуаль скрыта (иначе стопорят flow, skill lecodes)
  const loops: Animation[] = []
  const loop = (el: UIImage, spec: Parameters<UIImage["animateTo"]>[0]) => loops.push(el.animateTo(spec))
  // ночной горизонт: звёзды мерцают попеременно, волны плывут, маяк на мысу
  const stars = STARS.map((src, i) => {
    const img = UIImage(src).style({ objectFit: "fill", position: "absolute", left: 0, right: 0, top: 0, height: "62%", opacity: i ? 0.3 : 1 })
    loop(img, { opacity: i ? [0.3, 1] : [1, 0.3], duration: 2600, easing: "inOutSine", loop: true })
    return img
  })
  const waves = ([["73%", 0.18, 7000], ["84%", 0.12, 10000]] as const).map(([top, op, ms]) => {
    const img = UIImage(WAVE).style({ objectFit: "fill", position: "absolute", left: -60, top, width: 964, height: 14, opacity: op })
    loop(img, { transform: ["translateX(0px)", "translateX(60px)"], duration: ms, easing: "linear", loop: true, loopMode: "restart" })
    return img
  })
  const capeBeam = UIImage(CAPE_BEAM).style({
    objectFit: "fill", position: "absolute", left: 70, top: 4, width: 160, height: 36, opacity: 0, transformOrigin: "0% 50%",
  })
  // фонарь мыса разгорается по шагам загрузки; в ролике — тёмный, пока не зажжётся вместе со знаком
  const capeLamp = UIImage(CAPE_LAMP).style({
    objectFit: "fill", position: "absolute", left: 58, top: 10, width: 24, height: 24,
    opacity: VIDEO.quiet ? 0 : () => loadStep.value,
  })
  const cape = UIBox(
    capeBeam,
    UIImage(CAPE).style({ objectFit: "fill", position: "absolute", left: 0, top: 0, width: 140, height: 100 }),
    capeLamp,
  ).style({ position: "absolute", right: "6%", bottom: "31%", width: 140, height: 100 })
  // пиктограмма «наклон → пятно» и подпись — внизу, на воде
  // центр пиктограммы — x = 60: телефон, вершина конуса в его фонаре, пятно под конусом
  const phone = UIImage(PICT.phone).style({ objectFit: "fill", position: "absolute", left: 25, top: 0, width: 70, height: 38 })
  const cone = UIImage(PICT.cone).style({ objectFit: "fill", position: "absolute", left: 42, top: 19, width: 36, height: 68, transformOrigin: "50% 0%" })
  const spot = UIImage(PICT.spot).style({ objectFit: "fill", position: "absolute", left: 40, top: 82, width: 40, height: 12 })
  const tilt = { duration: TILT.ms, easing: "inOutSine", loop: true } as const
  // не «руль» (rotate): телефон ведут за пятном, как фонарик
  loop(phone, { ...tilt, transform: [`translateX(-${TILT.phone}px)`, `translateX(${TILT.phone}px)`] })
  const coneAt = (s: 1 | -1) =>
    `translateX(${s * TILT.phone}px) rotate(${(-s * CONE_DEG).toFixed(2)}deg) scaleY(${CONE_K.toFixed(3)})`
  loop(cone, { ...tilt, transform: [coneAt(-1), coneAt(1)] })
  loop(spot, { ...tilt, transform: [`translateX(-${TILT.spot}px)`, `translateX(${TILT.spot}px)`] })
  const howTo = UIRow(
    UIBox(cone, phone, spot).style({ width: 120, height: 96, mr: 10 }),
    UIColumn(
      UIText("Поворачивай телефон — луч пойдёт следом").style({ ...TEXT.body, fontSize: SIZE.title }),
      UIRow(
        UIImage(ICON.sound).style({ objectFit: "fill", width: 16, height: 16, tintColor: C.muted, mr: 6 }),
        UIText("со звуком лучше").style({ ...TEXT.caption, fontSize: SIZE.body }),
      ).style({ alignItems: "center", mt: 2 }),
    ),
  ).style({ alignItems: "center", opacity: VIDEO.quiet ? 0 : 1, display: VIDEO.quiet ? "none" : "flex" })
  // ролик: знак по центру кадра — распорки сверху и снизу поровну, пиктограммы нет
  const veil = UIButton(
    ...stars,
    ...waves,
    cape,
    UIBox().style({ flex: 1, display: VIDEO.quiet ? "flex" : "none" }),
    head,
    UIBox().style({ flex: 1 }),
    howTo,
  )
    .named("loading")
    .style({
      flex: 1, flexDirection: "column", alignItems: "center",
      pl: "max(comfort-left, 28px)", pr: "max(comfort-right, 28px)",
      pt: VIDEO.quiet ? 0 : 38, pb: VIDEO.quiet ? 0 : 16,
      // небо → светлый горизонт (≈ 69 %) → вода
      bgGradient:
        "linear-gradient(to bottom, #0a1636 0%, #15295c 55%, #3a5a9a 69%, #2a4680 70%, #1a3166 80%, #0d1c3c 100%)",
    })
    .onClick(() => {
      if (!ready.value || !loading.value) return
      // касание «зажечь» — жест, разрешающий звук на iOS и в вебе: `audio/cues.ts` ловит `loading` = false
      loading.value = false
    })
  /** Вспышка касания «зажечь» — поверх вуали, касаний не ловит. */
  const flash = UIBox().style({ flex: 1, bgColor: "#fff3d6", opacity: 0 })
  const veiled = signal(true)
  scene.widgets.append(
    UIWidget(veil).style({
      top: 0, left: 0, right: 0, bottom: 0,
      display: () => (veiled.value ? "flex" : "none"),
      // пока тает — касания уже проходят к сцене и кнопкам под ней
      pointerEvents: () => (loading.value ? "all" : "none"),
    }),
    UIWidget(flash).style({
      top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "none",
      display: () => (veiled.value ? "flex" : "none"),
    }),
  )
  // загрузка кончилась — фонарь «А» зажигается (лучи — в `MayakSign`), свечение и «коснись» проявляются,
  // луч маяка на мысу начинает ходить
  let lit = false
  effect(() => {
    if (!ready.value || lit) return
    lit = true
    if (VIDEO.quiet) {
      // ролик (`core/video.ts`): мыс и знак ещё `QUIET.darkMs` тёмные, потом загораются вместе; «коснись» нет,
      // касание экрана работает. Таймер — анимация свечения (оно и так 0).
      void glow.animateTo({ opacity: 0, duration: QUIET.darkMs }).finished.then(() => {
        if (!veiled.value) return
        signLit.value = true
        void glow.animateTo({ opacity: 1, duration: QUIET.fadeMs, easing: "outCubic" })
        void capeLamp.animateTo({ opacity: [0, 1], duration: QUIET.fadeMs, easing: "outCubic" })
        void capeBeam.animateTo({ opacity: 0.9, duration: QUIET.fadeMs, easing: "outCubic" })
        if (loading.value) loop(capeBeam, { transform: ["scaleX(1)", "scaleX(-1)"], duration: QUIET.beamMs, easing: "inOutSine", loop: true })
      })
      return
    }
    void glow.animateTo({ opacity: 1, duration: 900, easing: "outCubic" })
    void cta.animateTo({ opacity: 1, duration: 500, delay: 400, easing: "outCubic" })
    void capeBeam.animateTo({ opacity: 0.9, duration: 700, easing: "outCubic" })
    loop(capeBeam, { transform: ["scaleX(1)", "scaleX(-1)"], duration: BEAM_MS, easing: "inOutSine", loop: true })
  })
  // зажгли — лучи знака вытягиваются через кадр (`burst` в `MayakSign`), вспышка, вуаль тает; знак
  // вступления проявляется, пока камера летит над заливом
  let revealed = false
  effect(() => {
    if (loading.value || revealed) return
    revealed = true
    void flash.animateTo({ opacity: [0, 0, 0.7, 0], times: [0, 0.3, 0.55, 1], duration: 1100, easing: "linear" })
    void veil.animateTo({ opacity: 0, duration: 650, delay: 450, easing: "outCubic" }).finished.then(() => {
      veiled.value = false
      for (const a of loops) a.cancel() // бесконечные анимации не крутятся под скрытой вуалью
    })
    Timeline()
      .add(plate, { opacity: [0, 0, 1], transform: ["translateY(10px)", "translateY(10px)", "translateY(0px)"], duration: 1600, easing: "outCubic" })
      .add(skip, { opacity: [0, 0.9], duration: 600 }, { at: 1200 })
      .play()
  })

  // ── старт: инструкция в две строки поверх плана ночи — что делать (наклон ведёт луч, как на загрузке)
  // и зачем (корабли — в гавань) ──
  const startPhrase = Shaded("Поворачивай телефон — луч скользит по заливу", {
    fontFamily: FONT, fontWeight: W.medium, fontSize: () => (portrait.value ? 28 : 34), color: C.paper,
    letterSpacing: TRACK.tight, textAlign: "center",
  }, { maxWidth: 720 })
  startPhrase.label.named("start-phrase")
  const startGoal = Shaded("Корабли идут на свет — проведи их в гавань", {
    fontFamily: FONT, fontWeight: W.regular, fontSize: () => (portrait.value ? 20 : SIZE.title), color: C.paper,
    letterSpacing: TRACK.tight, textAlign: "center",
  }, { maxWidth: 720, mt: 6, opacity: 0 })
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
  const words = UIColumn(startPhrase.box, startGoal.box, hint,turn.box, record.box).style({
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
      display: () => (phase.value === "start" && !VIDEO.quiet ? "flex" : "none"),
    }),
  )
  // фраза проявляется, когда камера встала на план; подсказка — следом
  let shown = false
  effect(() => {
    if (phase.value !== "start" || shown) return
    shown = true
    Timeline()
      .add(startPhrase.box, { opacity: [0, 1], transform: ["translateY(12px)", "translateY(0px)"], duration: 700, easing: "outCubic" })
      .add(startGoal.box, { opacity: [0, 1], transform: ["translateY(8px)", "translateY(0px)"], duration: 600, easing: "outCubic" }, { at: 300 })
      .add(hint, { opacity: [0, 1], duration: 500 }, { at: 650 })
      .play()
  })
}
