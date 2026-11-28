// Заводная рукоять: круговой свайп заводит привод линзы (`lamp` → 1), завод убывает за `CRANK.charge` с.
// Единственный писатель `lamp`; шлёт `crank` (каждый полный оборот), `lampLow` (долго нет касаний).
// Экран держит `app.setKeepAwake`; рукоять — ритм ночи: один оборот — полный завод на `CRANK.charge` с.
//
// Облик «Шпиль» (тема «Лоция», #131): барабан кабестана у правого нижнего края под большой палец —
// тёмно-синий диск в тонкой кремовой обводке, короткие зубья наружу; завод — янтарная дуга внутри
// барабана (доля `lamp`); ручка — линия из центра с кружком на конце, за краем барабана, идёт за пальцем.
// Завод — храповик: заводит поворот в любую сторону; направление — куда пошёл палец, обратный ход не
// заводит, но больше `REVERSE` подряд — переключает направление (дрожь при касании его не запирает).
// Касание рукояти забирает палец у сцены (`onTouchStart`) — пятно не прыгает.
// Пока `inputKind` = `script`, завод не убывает (воспроизводимая ночь). Вне `phase` = `night` скрыта.
// Подсказка (точка бежит по кругу вокруг барабана) — только при заводе ниже `CRANK.low` и ~4 с в начале ночи, пока ни разу не крутили.
// Ниже `CRANK.low` барабан дышит — севшая лампа читается без текста. Пока палец на рукояти — `cranking`.
import { clock, Clock } from "../core/clock"
import { CRANK } from "../core/controls"
import { bus, evt } from "../core/events"
import { cranking, inputKind, lamp, phase } from "../core/state"
import { C } from "./theme"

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
/** рад (~30°) — столько обратного хода подряд переключают храповик на другое направление: в любую
 *  сторону заводит, а покачивание туда-обратно — нет. */
const REVERSE = 0.5
const TAU = Math.PI * 2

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
const low = computed(() => phase.value === "night" && lamp.value < CRANK.low)
/** Подсказка «крути» видна: при низком заводе и коротко в начале первой ночи. */
const hintOn = computed(() => phase.value === "night" && (introOn.value || low.value))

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
}

/** Убывание завода и страховка `lampLow`. Тикает после `Clock`. */
class Crank extends System<"crank"> {
  static after = [Clock]
  update(): void {
    if (phase.value !== "night") return
    const dt = clock.dt
    if (introLeft > 0) {
      introLeft = Math.max(0, introLeft - dt)
      if (introLeft === 0) introOn.value = false
    }
    if (hintOn.value) orbitT.value += dt
    if (low.value) breathT.value += dt
    if (nudging.value) shakeT.value += dt
    if (inputKind.value === "script") return
    if (lamp.value > 0) lamp.value = Math.max(0, lamp.value - dt / CRANK.charge)
    idle += dt
    if (!lowSent && idle >= CRANK.nudgeAfter) {
      lowSent = true
      bus.emit("lampLow")
      evt("lamp-low", "charge=" + lamp.value.toFixed(2))
    }
  }
}

/** Барабан с зубьями, кольцами и янтарной дугой завода `q` (0..1) — перерисовка только при смене `q`. */
const drawDrum = (c: Canvas, q: number): void => {
  c.reset()
  // мягкий янтарный свет лампы вокруг барабана — сильнее при полном заводе
  const glow = c.createRadialGradient(MID, MID, DRUM_R - 4, MID, MID, MID)
  glow.addColorStop(0, `rgba(242,184,75,${(0.08 + 0.3 * q).toFixed(2)})`).addColorStop(1, "rgba(242,184,75,0)")
  c.fillStyle = glow
  c.beginPath().arc(MID, MID, MID, 0, TAU).fill()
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
  // завод — янтарная дуга по кольцу от верха по часовой
  c.globalAlpha = 1
  if (q > 0.001) {
    c.strokeStyle = C.amber
    c.lineWidth = 4
    c.beginPath().arc(MID, MID, RING_R, -Math.PI / 2, -Math.PI / 2 + q * TAU).stroke()
  }
  c.update()
}

/** Виджет рукояти и убывание завода. Подключает `src/boot.ts`. */
export const mountCrank = (scene: Scene): void => {
  scene.system(Crank)

  // `lamp` убывает каждый кадр — барабан перерисовывается по срезу завода ступенями по 0,02
  const lampQ = computed(() => Math.round(lamp.value * 50) / 50)
  const drum = new Canvas(BOX, BOX, { pixelRatio: 2 })
  drawDrum(drum, lampQ.value)
  effect(() => drawDrum(drum, lampQ.value))
  const drumImg = UIImage(drum).style({ position: "absolute", left: 0, top: 0, width: BOX, height: BOX })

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
  const dial = UIBox(drumImg, arm, hub).style({ position: "absolute", left: 0, top: 0, width: BOX, height: BOX })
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
  const widget = UIWidget(crank)
    .style({
      right: `max(comfort-right, ${RIGHT}px)`, bottom: `max(safe-bottom, ${BOTTOM}px)`,
      display: () => (phase.value === "night" ? "flex" : "none"),
    })
    .onTouchStart((ev) => {
      if (phase.value !== "night") return
      touched()
      cranking.value = true
      const box = crank.getBoundingClientRect()
      const [sw, sh] = scene.camera.displaySize
      const cx = box ? box.left + box.width / 2 : (sw > 0 ? sw : 844) - RIGHT - MID
      const cy = box ? box.top + box.height / 2 : (sh > 0 ? sh : 390) - BOTTOM - MID
      let prev: number | null = null
      let dir = 0
      /** рад — обратный ход подряд; дольше `REVERSE` — палец крутит в другую сторону, храповик переключается. */
      let back = 0
      const step = (x: number, y: number): void => {
        const dx = x - cx
        const dy = y - cy
        if (Math.hypot(dx, dy) < MIN_R) {
          prev = null
          return
        }
        const a = Math.atan2(dy, dx)
        setArm((a * 180) / Math.PI + 90)
        if (prev === null) {
          prev = a
          return
        }
        const d = wrapPi(a - prev)
        prev = a
        if (dir === 0 && Math.abs(d) > 0.05) dir = Math.sign(d)
        if (dir === 0) return
        if (Math.sign(d) !== dir) {
          // дрожь при касании или смена руки не запирают направление: уверенный обратный ход — новое направление
          back += Math.abs(d)
          if (back < REVERSE) return
          dir = -dir
          back = 0
        } else back = 0
        touched()
        cranked()
        lamp.value = Math.min(1, lamp.value + (Math.abs(d) / TAU) * CRANK.perTurn)
        turned += Math.abs(d)
        while (turned >= TAU) {
          turned -= TAU
          bus.emit("crank", lamp.value)
          evt("crank", "charge=" + lamp.value.toFixed(2))
          dial.animateTo({ transform: ["scale(1)", "scale(1.12)", "scale(1)"], duration: 260 })
        }
      }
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
    setArm(armDeg)
  })
  bus.on("resume", () => touched())
  bus.on("lampLow", () => {
    shakeT.value = 0
    nudging.value = true
  })

  scene.widgets.append(widget)
}
