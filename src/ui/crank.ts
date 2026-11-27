// Заводная рукоять: круговой свайп заводит привод линзы (`lamp` → 1), завод убывает за `CRANK.charge` с.
// Единственный писатель `lamp`; шлёт `crank` (каждый полный оборот), `lampLow` (долго нет касаний).
// Экран держит `app.setKeepAwake`; рукоять — ритм ночи: один оборот — полный завод на `CRANK.charge` с.
//
// Рукоять — круглый диск у правого нижнего края, под большой палец в горизонтальном хвате. Ручка
// идёт за пальцем; завод — храповик: считается поворот в одну сторону (ту, куда пошёл палец), обратный
// ход не заводит. Касание диска забирает палец у сцены (`onTouchStart`) — пятно не прыгает.
// Пока `inputKind` = `script`, завод не убывает (воспроизводимая ночь). Вне `phase` = `night` скрыта.
// Подсказка (точка бежит по кругу вокруг диска) — только при заводе ниже `CRANK.low` и ~4 с в начале ночи, пока ни разу не крутили.
// Ниже `CRANK.low` диск пульсирует — севшая лампа читается без текста. Пока палец на диске — `cranking`.
import { clock, Clock } from "../core/clock"
import { CRANK } from "../core/controls"
import { bus, evt } from "../core/events"
import { cranking, inputKind, lamp, phase } from "../core/state"

/** Размеры диска, px. */
const DIAL = 96
const KNOB = 28
/** px — круг, по которому бежит точка-подсказка (чуть шире диска). */
const ORBIT = DIAL + 26
/** px — ближе к центру угол пальца шумит, такие сдвиги не считаем. */
const MIN_R = 6
/** Делений завода по ободу. */
const TICKS = 10
const TAU = Math.PI * 2

const GOLD = "#ffd58a"
const DIM = "rgba(255,213,138,0.18)"

/** px — отступ рукояти от правого и нижнего края без выреза; с вырезом — `comfort-right` / `safe-bottom`. */
const RIGHT = 48
const BOTTOM = 14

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
/** Подсказка «крути» видна: при низком заводе и коротко в начале первой ночи. */
/** с — часы бега точки-подсказки вокруг диска; идут, пока подсказка видна. */
const orbitT = signal(0)
const low = computed(() => phase.value === "night" && lamp.value < CRANK.low)
const hintOn = computed(() => phase.value === "night" && (introOn.value || low.value))

const wrapPi = (a: number): number => {
  while (a > Math.PI) a -= TAU
  while (a < -Math.PI) a += TAU
  return a
}

const touched = (): void => {
  idle = 0
  lowSent = false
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

/** Виджет рукояти и убывание завода. Подключает `src/boot.ts`. */
export const mountCrank = (scene: Scene): void => {
  scene.system(Crank)

  // `lamp` убывает каждый кадр — привязки читают квантованные срезы: сколько делений горит и завод
  // ступенями по 0,02 (обод и свечение)
  const litTicks = computed(() => {
    let n = 0
    for (let i = 0; i < TICKS; i++) if (lamp.value > i / TICKS + 0.001) n++
    return n
  })
  const lampQ = computed(() => Math.round(lamp.value * 50) / 50)

  // деления завода по ободу: горят по `lamp`
  const ticks = Array.from({ length: TICKS }, (_, i) => {
    const a = (i / TICKS) * TAU - Math.PI / 2
    const r = DIAL / 2 - 9
    return UIBox().style({
      position: "absolute", width: 6, height: 6, borderRadius: 3,
      left: DIAL / 2 + Math.cos(a) * r - 3 - 3, top: DIAL / 2 + Math.sin(a) * r - 3 - 3,
      bgColor: () => (litTicks.value > i ? GOLD : DIM),
    })
  })

  // ручка: плечо от оси к ободу и набалдашник; вся рамка крутится вокруг центра диска
  const arm = UIBox(
    UIBox().style({
      position: "absolute", left: DIAL / 2 - 3 - 5, top: 14, width: 10, height: DIAL / 2 - 14,
      borderRadius: 5, bgColor: "#c9a46a",
    }),
    UIBox().style({
      position: "absolute", left: DIAL / 2 - 3 - KNOB / 2, top: 6 - KNOB / 2 + 8, width: KNOB, height: KNOB,
      borderRadius: KNOB / 2, bgGradient: "radial-gradient(circle at 35% 35%, #fff1cf, #e7b766 60%, #a77a3c)",
      boxShadow: "0 2px 4px rgba(0,0,0,0.45)",
    }),
  ).style({ position: "absolute", left: 0, top: 0, width: DIAL - 6, height: DIAL - 6 })

  const hub = UIBox().style({
    position: "absolute", left: DIAL / 2 - 3 - 9, top: DIAL / 2 - 3 - 9, width: 18, height: 18, borderRadius: 9,
    bgGradient: "radial-gradient(circle at 40% 40%, #fff6dd, #d9a654)",
  })

  // подсказка без слов: светлая точка бежит по кругу вокруг диска — «крути так». Проявляется и тает
  const orbitDot = UIBox().style({
    position: "absolute", left: ORBIT / 2 - 7, top: 0, width: 14, height: 14, borderRadius: 7,
    bgGradient: "radial-gradient(circle, #fff6dd, #ffd58a 55%, rgba(255,213,138,0) 100%)",
    boxShadow: "0 0 10px rgba(255,213,138,0.9)",
  })
  const orbitTrail = UIBox().style({
    position: "absolute", left: ORBIT / 2 - 5 - 16, top: 4, width: 10, height: 10, borderRadius: 5,
    bgColor: "rgba(255,213,138,0.4)",
  })
  const orbit = UIBox(orbitTrail, orbitDot).named("crank-hint").style({
    position: "absolute", left: (DIAL - ORBIT) / 2, top: (DIAL - ORBIT) / 2, width: ORBIT, height: ORBIT, opacity: 0,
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

  const dial = UIBox(...ticks, arm, hub)
    .named("crank")
    .style({
      width: DIAL, height: DIAL, borderRadius: DIAL / 2, borderWidth: 3,
      borderColor: () => `rgba(255,213,138,${(0.35 + 0.6 * lampQ.value).toFixed(2)})`,
      bgGradient: "radial-gradient(circle at 50% 40%, #2a3f73, #121f42 70%, #0b1430)",
      boxShadow: () => `0 0 ${Math.round(6 + 22 * lampQ.value)}px rgba(255,205,120,${(0.2 + 0.55 * lampQ.value).toFixed(2)})`,
    })

  // севшая лампа: диск дышит, пока не заведут
  let pulsing = false
  effect(() => {
    const on = low.value
    if (on === pulsing) return
    pulsing = on
    if (on) dial.animateTo({ transform: ["scale(1)", "scale(1.1)", "scale(1)"], duration: 900, loop: true })
    else dial.animateTo({ transform: "scale(1)", duration: 150 })
  })

  let armDeg = 0
  const setArm = (deg: number): void => {
    armDeg = deg
    arm.style.transform = `rotate(${deg.toFixed(1)}deg)`
  }
  setArm(0)

  // точка-подсказка — соседом диска, а не внутри: рамка диска (центр рукояти для пальца) не растёт
  const shake = UIBox(dial, orbit).style({ width: DIAL, height: DIAL })
  const widget = UIWidget(shake)
    .style({
      right: `max(comfort-right, ${RIGHT}px)`, bottom: `max(safe-bottom, ${BOTTOM}px)`,
      display: () => (phase.value === "night" ? "flex" : "none"),
    })
    .onTouchStart((ev) => {
      if (phase.value !== "night") return
      touched()
      cranking.value = true
      shake.animateTo({ transform: "translateX(0px)", duration: 120 })
      const box = dial.getBoundingClientRect()
      const [sw, sh] = scene.camera.displaySize
      const cx = box ? box.left + box.width / 2 : (sw > 0 ? sw : 844) - RIGHT - DIAL / 2
      const cy = box ? box.top + box.height / 2 : (sh > 0 ? sh : 390) - BOTTOM - DIAL / 2
      let prev: number | null = null
      let dir = 0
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
        if (dir === 0 || Math.sign(d) !== dir) return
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
    turned = 0
    introLeft = everCranked ? 0 : INTRO_HINT
    introOn.value = !everCranked
    setArm(armDeg)
  })
  bus.on("resume", () => touched())
  bus.on("lampLow", () => {
    shake.animateTo({
      transform: ["translateX(0px)", "translateX(-5px)", "translateX(5px)", "translateX(-3px)", "translateX(0px)"],
      duration: 700, loop: true,
    })
  })

  scene.widgets.append(widget)
}
