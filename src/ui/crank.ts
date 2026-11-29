// Заводная рукоять: круговой свайп заводит привод линзы (`lamp` → 1), завод убывает за `CRANK.charge` с.
// Единственный писатель `lamp`; шлёт `crank` (каждый полный оборот), `lampLow` (долго нет касаний).
// Экран держит `app.setKeepAwake`; рукоять — ритм ночи: один оборот — полный завод на `CRANK.charge` с.
//
// Облик «Шпиль» (тема «Лоция», #131): барабан кабестана у правого нижнего края под большой палец —
// тёмно-синий диск в тонкой кремовой обводке, короткие зубья наружу; завод — янтарная дуга внутри
// барабана (доля `lamp`); ручка — линия из центра с кружком на конце, за краем барабана, идёт за пальцем.
// Завод — храповик только по часовой (как бежит точка-подсказка): ход против часовой не заводит, ручка
// на нём стоит.
// Касание рукояти забирает палец у сцены (`onTouchStart`) — пятно не прыгает.
// Пока `inputKind` = `script`, завод не убывает (воспроизводимая ночь) — кроме окна `cranks` сценария
// (`lampDrain`, трейлер): там сценарий и крутит — `crankScript` ведёт палец по кругу, `[evt] crank touch x= y=`
// каждый кадр жеста (пиксели экрана, для пальца в монтаже). Вне `phase` = `night` и утром (`daylight`, этап `dawn`) скрыта.
// Подсказка (точка бежит по кругу вокруг барабана) — только при заводе ниже `CRANK.low` и ~4 с в начале ночи, пока ни разу не крутили.
// Ниже `CRANK.low` барабан дышит — севшая лампа читается без текста. Пока палец на рукояти — `cranking`.
// Долго не крутят (`SAY_AFTER` с без касаний) при севшей лампе или так и не крутили за запуск — над
// барабаном по центру проявляется «КРУТИ ↻» (`crank-say`), гаснет на касании; лог `[evt] crank hint on low|start charge=…` / `… off charge=…`.
import { clock, Clock } from "../core/clock"
import { CRANK } from "../core/controls"
import { bus, evt } from "../core/events"
import { cranking, daylight, inputKind, lamp, lampDrain, phase } from "../core/state"
import { C, ICON, SIZE, Shaded, TEXT, caps } from "./theme"

/** px — рамка рукояти (зона пальца) и её центр; размеры барабана — по макету «Шпиль» на кадре 844×390. */
const BOX = 124
const MID = BOX / 2
/** px — радиус барабана, кольца завода, пунктира у оси. */
const DRUM_R = 41
const RING_R = 35
const AXLE_R = 20
/** px — зубья: от / до (по оси зуба), штук. */
const TOOTH_IN = 40
const TOOTH_OUT = 49
const TEETH = 8
/** px — длина ручки от оси до центра набалдашника и радиус набалдашника. */
const ARM = 56
const KNOB_R = 9
/** px — круг, по которому бежит точка-подсказка (чуть шире зубьев). */
const ORBIT = 116
/** px — ближе к центру угол пальца шумит, такие сдвиги не считаем. */
const MIN_R = 6
const TAU = Math.PI * 2
/** рад — сценарий (`crankScript`) проводит палец на оборот и ещё столько. */
const SCRIPT_OVER = 0.35

/** Тёмная заливка барабана и «прорезь» зубьев — сказочно-синий лоции чуть светлее `C.navy`. */
const DRUM = "rgba(9,22,46,0.92)"
const SLOT = "#09162e"

/** px — отступ рамки рукояти от правого и нижнего края без выреза (центр — там же, где у прежнего
 *  диска: 48 + 48 и 14 + 48 px от края); с вырезом — `comfort-right` / `safe-bottom`. */
const RIGHT = 48 + 48 - MID
const BOTTOM = 14 + 48 - MID

/** с без касаний рукояти (игровые). */
let idle = 0
let lowSent = false
/** рад — поворот с последнего полного оборота (копится между касаниями: полный оборот можно
 *  докрутить в несколько свайпов). */
let turned = 0
/** с (игровые) — подсказка в начале ночи, пока игрок ни разу не крутил. */
const INTRO_HINT = 4
/** Игрок хоть раз крутил рукоять (за запуск) — вводная подсказка больше не нужна. */
let everCranked = false
/** с — сколько ещё держать вводную подсказку. */
let introLeft = 0
const introOn = signal(false)
/** с — часы бега точки-подсказки вокруг барабана; идут, пока подсказка видна. */
const orbitT = signal(0)
/** с — часы дыхания при севшей лампе и дрожи после `lampLow`; идут, только пока нужны. */
const breathT = signal(0)
const shakeT = signal(0)
/** После `lampLow` рукоять подрагивает, пока её не тронут. */
const nudging = signal(false)
/** Рукоять в деле: идёт ночь и ещё не утро (на этапе `dawn` фонарь погашен — рукоять прячется). */
const active = computed(() => phase.value === "night" && !daylight.value)
const low = computed(() => active.value && lamp.value < CRANK.low)
/** с без касаний рукояти — после стольких при севшей лампе (или если за запуск так и не крутили) рядом с
 *  барабаном проявляется надпись «Крути». */
const SAY_AFTER = 3
/** Надпись «Крути» видна. */
const sayOn = signal(false)
const setSay = (on: boolean): void => {
  if (sayOn.value === on) return
  sayOn.value = on
  // `on low` — села лампа, `on start` — за запуск так и не крутили
  const why = on ? ["on", low.value ? "low" : "start"] : ["off"]
  evt("crank", "hint", ...why, "charge=" + lamp.value.toFixed(2))
}
/** Подсказка «крути» видна: при низком заводе и коротко в начале первой ночи. */
const hintOn = computed(() => active.value && (introOn.value || low.value || sayOn.value))

const wrapPi = (a: number): number => {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

const touched = (): void => {
  idle = 0
  lowSent = false
  if (nudging.value) nudging.value = false
}

/** Палец повернул рукоять — вводная подсказка больше не показывается. */
const cranked = (): void => {
  everCranked = true
  introLeft = 0
  if (introOn.value) introOn.value = false
  setSay(false)
}

/** Убывание завода и страховка `lampLow`. Тикает после `Clock`. */
class Crank extends System<"crank"> {
  static after = [Clock]
  update(): void {
    if (!active.value) {
      setSay(false)
      return
    }
    const dt = clock.dt
    if (introLeft > 0) {
      introLeft = Math.max(0, introLeft - dt)
      if (introLeft === 0) introOn.value = false
    }
    if (hintOn.value) orbitT.value += dt
    if (low.value) breathT.value += dt
    if (nudging.value) shakeT.value += dt
    if (inputKind.value === "script" && !lampDrain.value) return
    if (lamp.value > 0) lamp.value = Math.max(0, lamp.value - dt / CRANK.charge)
    idle += dt
    setSay(idle >= SAY_AFTER && !cranking.value && (low.value || !everCranked))
    if (!lowSent && idle >= CRANK.nudgeAfter) {
      lowSent = true
      bus.emit("lampLow")
      evt("lamp-low", "charge=" + lamp.value.toFixed(2))
    }
  }
}

/** Свет лампы вокруг барабана в полную силу (`GLOW_MAX`); слабее — прозрачностью слоя, без перерисовки. */
const GLOW_MIN = 0.08
const GLOW_MAX = 0.38
/** Шаг дуги завода: 1/720 — пол-градуса, меньше пикселя по кольцу. Завод убывает за 14 с, значит дуга
 *  перерисовывается ~51 раз в секунду — по сути каждый кадр, без ступенек. */
const ARC_STEPS = 720

/** Мягкий янтарный свет лампы вокруг барабана — рисуется один раз, силу задаёт `opacity` слоя. */
const drawGlow = (c: Canvas): void => {
  c.reset()
  const glow = c.createRadialGradient(MID, MID, DRUM_R - 4, MID, MID, MID)
  glow.addColorStop(0, `rgba(242,184,75,${GLOW_MAX})`).addColorStop(1, "rgba(242,184,75,0)")
  c.fillStyle = glow
  c.beginPath().arc(MID, MID, MID, 0, TAU).fill()
  c.update()
}

/** Янтарная дуга завода `q` (0..1) по кольцу от верха по часовой — отдельный слой поверх барабана. */
const drawArc = (c: Canvas, q: number): void => {
  c.reset()
  if (q > 0.001) {
    c.strokeStyle = C.amber
    c.lineWidth = 4
    c.lineCap = "butt"
    c.beginPath().arc(MID, MID, RING_R, -Math.PI / 2, -Math.PI / 2 + q * TAU).stroke()
  }
  c.update()
}

/** Барабан с зубьями и кольцами — статичный, рисуется один раз. */
const drawDrum = (c: Canvas): void => {
  c.reset()
  // зубья: кремовый контур и тёмная прорезь
  c.lineCap = "butt"
  for (let i = 0; i < TEETH; i++) {
    const a = ((i + 0.5) / TEETH) * TAU - Math.PI / 2
    const x = Math.cos(a)
    const y = Math.sin(a)
    c.strokeStyle = C.paper
    c.globalAlpha = 0.85
    c.lineWidth = 8
    c.beginPath().moveTo(MID + x * TOOTH_IN, MID + y * TOOTH_IN).lineTo(MID + x * TOOTH_OUT, MID + y * TOOTH_OUT).stroke()
    c.globalAlpha = 1
    c.strokeStyle = SLOT
    c.lineWidth = 5
    c.beginPath().moveTo(MID + x * (TOOTH_IN + 1), MID + y * (TOOTH_IN + 1)).lineTo(MID + x * (TOOTH_OUT - 1), MID + y * (TOOTH_OUT - 1)).stroke()
  }
  // барабан
  c.fillStyle = DRUM
  c.strokeStyle = C.paper
  c.lineWidth = 1
  c.globalAlpha = 1
  c.beginPath().arc(MID, MID, DRUM_R, 0, TAU).fill()
  c.globalAlpha = 0.8
  c.stroke()
  // кольцо-шкала завода и пунктир у оси
  c.globalAlpha = 0.25
  c.beginPath().arc(MID, MID, RING_R, 0, TAU).stroke()
  c.globalAlpha = 0.3
  c.setLineDash([2, 3])
  c.beginPath().arc(MID, MID, AXLE_R, 0, TAU).stroke()
  c.setLineDash([])
  c.globalAlpha = 1
  c.update()
}

/** Виджет рукояти и убывание завода. Подключает `src/boot.ts`. */
export const mountCrank = (scene: Scene): void => {
  scene.system(Crank)

  // `lamp` убывает каждый кадр — и шкала с ним: барабан и свет статичны (свет — `opacity` слоя), каждый
  // кадр перерисовывается только тонкая дуга завода (шаг `ARC_STEPS` — меньше пикселя, без ступенек)
  const glow = new Canvas(BOX, BOX, { pixelRatio: 2 })
  drawGlow(glow)
  const drum = new Canvas(BOX, BOX, { pixelRatio: 2 })
  drawDrum(drum)
  const arcQ = computed(() => Math.round(lamp.value * ARC_STEPS) / ARC_STEPS)
  const arc = new Canvas(BOX, BOX, { pixelRatio: 2 })
  drawArc(arc, arcQ.value)
  effect(() => drawArc(arc, arcQ.value))
  const layer = { position: "absolute", left: 0, top: 0, width: BOX, height: BOX } as const
  const glowImg = UIImage(glow).style({
    ...layer,
    opacity: () => ((GLOW_MIN + (GLOW_MAX - GLOW_MIN) * Math.max(0, Math.min(1, lamp.value))) / GLOW_MAX),
  })
  const drumImg = UIImage(drum).style(layer)
  const arcImg = UIImage(arc).style(layer)

  // ручка: линия из оси за край барабана и набалдашник; вся рамка крутится вокруг центра
  const arm = UIBox(
    UIBox().style({
      position: "absolute", left: MID - 2.5, top: MID - ARM, width: 5, height: ARM, borderRadius: 2.5, bgColor: C.paper,
    }),
    UIBox(
      UIBox().style({ width: 6, height: 6, borderRadius: 3, bgColor: SLOT }),
    ).style({
      position: "absolute", left: MID - KNOB_R, top: MID - ARM - KNOB_R, width: KNOB_R * 2, height: KNOB_R * 2,
      borderRadius: KNOB_R, bgColor: C.paper, borderWidth: 2, borderColor: SLOT,
      alignItems: "center", justifyContent: "center",
    }),
  ).style({ position: "absolute", left: 0, top: 0, width: BOX, height: BOX })

  const hub = UIBox().style({
    position: "absolute", left: MID - 6, top: MID - 6, width: 12, height: 12, borderRadius: 6,
    bgColor: SLOT, borderWidth: 1.5, borderColor: C.paper,
  })

  // подсказка без слов: янтарная точка бежит по кругу вокруг барабана — «крути так». Проявляется и тает
  const orbitDot = UIBox().style({
    position: "absolute", left: ORBIT / 2 - 6, top: 0, width: 12, height: 12, borderRadius: 6,
    bgColor: C.amber, boxShadow: "0 0 10px rgba(242,184,75,0.9)",
  })
  const orbitTrail = UIBox().style({
    position: "absolute", left: ORBIT / 2 - 4 - 16, top: 3, width: 8, height: 8, borderRadius: 4,
    bgColor: "rgba(242,184,75,0.4)",
  })
  const orbit = UIBox(orbitTrail, orbitDot).named("crank-hint").style({
    position: "absolute", left: (BOX - ORBIT) / 2, top: (BOX - ORBIT) / 2, width: ORBIT, height: ORBIT, opacity: 0,
  })
  // оборот за 1,3 с — от часов игры (`orbitT`), а не `animateTo({ loop })`: бесконечная анимация в headless
  // растягивает шаги flow
  orbit.style({ transform: () => `rotate(${(((orbitT.value / 1.3) * 360) % 360).toFixed(1)}deg)` })
  let hintShown = false
  effect(() => {
    const on = hintOn.value
    if (on === hintShown) return
    hintShown = on
    orbit.animateTo({ opacity: on ? 1 : 0, duration: on ? 260 : 400 })
  })

  // барабан с ручкой; пульс на обороте — `animateTo` у него, дыхание севшей лампы — у обёртки (от часов)
  const dial = UIBox(glowImg, drumImg, arcImg, arm, hub).style({ position: "absolute", left: 0, top: 0, width: BOX, height: BOX })
  const breath = UIBox(dial).style({
    position: "absolute", left: 0, top: 0, width: BOX, height: BOX,
    transform: () => (low.value ? `scale(${(1 + 0.05 * (1 - Math.cos((breathT.value / 0.9) * TAU))).toFixed(3)})` : "scale(1)"),
  })

  let armDeg = 0
  const setArm = (deg: number): void => {
    armDeg = deg
    arm.style.transform = `rotate(${deg.toFixed(1)}deg)`
  }
  setArm(0)

  // подсказка — соседом барабана: рамка рукояти (центр для пальца) не растёт; дрожь после `lampLow` — от часов
  const crank = UIBox(breath, orbit).named("crank").style({
    width: BOX, height: BOX,
    transform: () => {
      if (!nudging.value) return "translateX(0px)"
      const t = shakeT.value % 0.7
      return `translateX(${(t < 0.45 ? Math.sin((t / 0.45) * TAU * 2) * 5 * (1 - t / 0.45) : 0).toFixed(1)}px)`
    },
  })
  /** Центр рукояти на экране, px. */
  const center = (): [number, number] => {
    const box = crank.getBoundingClientRect()
    const [sw, sh] = scene.camera.displaySize
    const cx = box ? box.left + box.width / 2 : (sw > 0 ? sw : 844) - RIGHT - MID
    const cy = box ? box.top + box.height / 2 : (sh > 0 ? sh : 390) - BOTTOM - MID
    return [cx, cy]
  }
  /** Ход пальца одного касания вокруг (`cx`, `cy`): ручка за пальцем, по часовой — завод. */
  const turner = (cx: number, cy: number): ((x: number, y: number) => void) => {
    let prev: number | null = null
    return (x: number, y: number): void => {
      const dx = x - cx
      const dy = y - cy
      if (Math.hypot(dx, dy) < MIN_R) {
        prev = null
        return
      }
      // экран: y вниз, поэтому рост угла `atan2` — ход по часовой
      const a = Math.atan2(dy, dx)
      if (prev === null) {
        prev = a
        return
      }
      const d = wrapPi(a - prev)
      prev = a
      // храповик: против часовой ручка стоит и не заводит
      if (d <= 0) return
      setArm((a * 180) / Math.PI + 90)
      touched()
      cranked()
      lamp.value = Math.min(1, lamp.value + (d / TAU) * CRANK.perTurn)
      turned += d
      while (turned >= TAU) {
        turned -= TAU
        bus.emit("crank", lamp.value)
        evt("crank", "charge=" + lamp.value.toFixed(2))
        dial.animateTo({ transform: ["scale(1)", "scale(1.12)", "scale(1)"], duration: 260 })
      }
    }
  }
  const widget = UIWidget(crank)
    .style({
      right: `max(comfort-right, ${RIGHT}px)`, bottom: `max(safe-bottom, ${BOTTOM}px)`,
      display: () => (active.value ? "flex" : "none"),
    })
    .onTouchStart((ev) => {
      if (!active.value) return
      touched()
      cranking.value = true
      const step = turner(...center())
      step(ev.clientX, ev.clientY)
      ev.track({
        claim: true,
        onMove: (p) => step(p.clientX, p.clientY),
        onEnd: (p) => {
          step(p.clientX, p.clientY)
          cranking.value = false
        },
        onCancel: () => { cranking.value = false },
      })
    })

  bus.on("night", () => {
    lamp.value = 1
    cranking.value = false
    idle = 0
    lowSent = false
    nudging.value = false
    turned = 0
    introLeft = everCranked ? 0 : INTRO_HINT
    introOn.value = !everCranked
    setSay(false)
    setArm(armDeg)
  })
  // сценарий крутит (трейлер): палец по кругу набалдашника от верха по часовой, оборот с запасом
  // `SCRIPT_OVER` — полный оборот точно засчитан
  let scriptStep: ((x: number, y: number) => void) | null = null
  bus.on("crankScript", (k, ph) => {
    if (!active.value) return
    const [cx, cy] = center()
    if (ph === "start") {
      touched()
      cranking.value = true
      scriptStep = turner(cx, cy)
    }
    const a = -Math.PI / 2 + k * (TAU + SCRIPT_OVER)
    const x = cx + Math.cos(a) * ARM
    const y = cy + Math.sin(a) * ARM
    evt("crank", "touch", "x=" + x.toFixed(0), "y=" + y.toFixed(0))
    scriptStep?.(x, y)
    if (ph === "end") {
      cranking.value = false
      scriptStep = null
    }
  })
  bus.on("resume", () => touched())
  bus.on("lampLow", () => {
    shakeT.value = 0
    nudging.value = true
  })

  // надпись «Крути» по центру над барабаном — когда игрок долго не крутит (`SAY_AFTER`); касаний не ловит,
  // проявляется и тает, чуть покачивается вверх-вниз в такт бегущей точке. Колонка той же ширины, что
  // рамка рукояти, и с тем же правым краем — центр надписи над осью; низ — над набалдашником ручки
  // (`ARM + KNOB_R` от оси) и бегущей точкой, барабан не перекрывает
  const sayText = Shaded(caps("Крути"), { ...TEXT.label, fontSize: SIZE.title, color: C.amber })
  sayText.label.named("crank-say")
  const say = UIRow(
    sayText.box,
    UIImage(ICON.turn).style({ objectFit: "fill", width: 20, height: 20, tintColor: C.amber, ml: 6 }),
  ).style({
    alignItems: "center", opacity: 0,
    transform: () => `translateY(${(-2 * Math.sin((orbitT.value / 1.3) * TAU)).toFixed(1)}px)`,
  })
  const SAY_GAP = ARM + KNOB_R - MID + 6
  const sayW = UIWidget(UIBox(say).style({ width: BOX, alignItems: "center" })).style({
    right: `max(comfort-right, ${RIGHT}px)`,
    bottom: `calc(max(safe-bottom, ${BOTTOM}px) + ${BOX + SAY_GAP}px)`,
    display: () => (active.value ? "flex" : "none"), pointerEvents: "none",
  })
  let sayShown = false
  effect(() => {
    const on = sayOn.value && active.value
    if (on === sayShown) return
    sayShown = on
    say.animateTo({ opacity: on ? 1 : 0, duration: on ? 450 : 300 })
  })

  scene.widgets.append(sayW)
  scene.widgets.append(widget)
}
