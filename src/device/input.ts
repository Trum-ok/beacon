// Ввод луча: три источника за одним интерфейсом → одно сглаженное пятно на заливе (`spot`).
//
// - `tilt` — наклон телефона (`device.motion.attitude` от позы старта, `recenter()`), основной;
// - `finger` — палец по экрану (симулятор, веб, разработка; где нет датчиков);
// - `script` — записанный ввод по кадрам (headless-тесты и видео): тот же сид + сценарий → та же ночь.
//
// Источник отдаёт нормированную точку (u, v) ∈ [−1, 1]²: u — вправо, v — к горизонту. Система `Input`
// выбирает источник, сглаживает (`SMOOTH`) и отображает в акваторию (`BAY`) — пишет `spot` и
// `inputKind`. Все числа — `core/controls.ts`. Рукоять — не здесь (`ui/crank.ts`): она про завод, не про пятно.
//
// Кроме прицела источник отдаёт жесты кадра (`Gesture`): мах (протирка стекла, #90). Палец распознаёт
// его сам (пороги — `GLASS`), сценарий — по кадрам `wipes`, наклон жестов не даёт. `Input` шлёт их на
// шину (`wipe`) только в ночи. Тапа нет: на сигнал корабля отвечает луч (`scene/ships.ts`).
// Зоны жестов — `device/README.md`.
//
// Сценарий включает клавиша: `Digit1`…`Digit9` — сценарий из `SCRIPTS` по номеру, `Digit0` — назад к
// живому вводу (flow: `{ "key": "Digit1", "ms": 20 }`). Код — `playScript(script)`.
import { clock, Clock } from "../core/clock"
import { BAY, FINGER, GLASS, SMOOTH, TILT } from "../core/controls"
import { bus, evt } from "../core/events"
import { startNight } from "../core/night"
import { inputKind, phase, spot, type InputKind } from "../core/state"
import { onKeyDown } from "./keys"
import { aim, deadzone, startMotion, wrapDeg } from "./tilt"
import { VIDEO_AIM, VIDEO_SEED } from "./video-night"

/** Нормированная точка прицела: u — вправо, v — к горизонту, обе в −1…1. */
export type Aim = { u: number; v: number }

/** Жест кадра: `wipe` — мах по стеклу. */
export type Gesture = { kind: "wipe" }

/** Источник ввода. `read` зовётся раз в кадр; `null` — источник сейчас ничего не говорит (палец не
 *  касается) — пятно стоит на месте. */
export interface AimSource {
  /** Что сейчас ведёт пятно (у живого ввода меняется: палец / наклон). */
  readonly kind: InputKind
  /** Включить; `false` — источник недоступен на этом хосте (нет датчиков). */
  start(): Promise<boolean>
  read(dt: number): Aim | null
  /** Жесты с прошлого вызова (зовётся раз в кадр после `read`); нет у наклона. */
  gestures?(): Gesture[]
  /** Принять текущую позу за центр (только `tilt`; остальные — no-op). */
  recenter(): void
  stop(): void
}

/** Сценарий ввода — записанная ночь для тестов и видео. Ключевые кадры прицела интерполируются
 *  линейно; кадры — от старта ночи, шаг часов фиксированный (`clock.setFixedStep(1 / fps)`).
 *  Пока `inputKind` = `script`, завод лампы не убывает (`ui/crank.ts`). */
export type InputScript = {
  name: string
  seed: number
  fps: number
  aim: { f: number; u: number; v: number }[]
  /** Махи по стеклу (протирка, #90): кадр каждого маха. */
  wipes?: { f: number }[]
  /** Каждый кадр — `[evt] aim …`: прицел, наклон телефона, которому он равен, и пятно (видео). */
  logAim?: boolean
}

/** Сценарии по клавишам `Digit1`… (индекс + 1). Первый — `probe` для `tests/input.flow.json`:
 *  за левый край у горизонта, за правый край у берега (оба зажимаются в углы акватории), центр; второй — `hold` для `tests/beam.flow.json`, третий — `guide` для `tests/ships.flow.json`,
 *  четвёртый — `video`, целая ночь для ролика (`tests/video-night.flow.json`, `_raw/video/`). */
export const SCRIPTS: InputScript[] = [
  {
    name: "probe",
    seed: 7,
    fps: 60,
    aim: [
      { f: 0, u: -1, v: 1.5 },
      { f: 150, u: -1, v: 1.5 },
      { f: 160, u: 2, v: -1 },
      { f: 320, u: 2, v: -1 },
      { f: 330, u: 0, v: 0 },
    ],
    // жесты сценария: два маха
    wipes: [{ f: 120 }, { f: 130 }],
  },
  // `tests/beam.flow.json`: пятно стоит в середине залива, ночь по кадрам — туман и молния в кадре
  { name: "hold", seed: 7, fps: 60, aim: [{ f: 0, u: 0, v: 0 }] },
  // `tests/ships.flow.json`: пятно ведёт корабль 1 в обход скал в гавань, корабль 2 — на скалу,
  // корабль 3 — справа в гавань, корабль 4 — слева, как первый
  {
    name: "guide",
    seed: 7,
    fps: 60,
    aim: [
      { f: 0, u: -0.35, v: 0.905 },
      { f: 60, u: -0.35, v: 0.905 },
      { f: 260, u: -0.279, v: 0.429 },
      { f: 420, u: -0.279, v: 0.048 },
      { f: 640, u: 0.059, v: -0.333 },
      { f: 700, u: 0.059, v: -0.333 },
      { f: 730, u: -0.462, v: 0.905 },
      { f: 800, u: -0.462, v: 0.905 },
      { f: 900, u: -0.353, v: 0.619 },
      { f: 1050, u: -0.176, v: 0.302 },
      { f: 1250, u: -0.029, v: -0.079 },
      { f: 1600, u: -0.029, v: -0.079 },
      { f: 1640, u: 0.559, v: 0.841 },
      { f: 1700, u: 0.559, v: 0.841 },
      { f: 1800, u: 0.412, v: 0.556 },
      { f: 1950, u: 0.382, v: 0.206 },
      { f: 2150, u: 0.265, v: -0.206 },
      { f: 2300, u: 0.176, v: -0.365 },
      // корабль 4 появляется слева (после крушения — не в колонке разбитого): путь как у корабля 1
      { f: 2350, u: -0.294, v: 0.81 },
      { f: 2520, u: -0.294, v: 0.81 },
      { f: 2720, u: -0.279, v: 0.429 },
      { f: 2880, u: -0.279, v: 0.048 },
      { f: 3100, u: 0.059, v: -0.333 },
      { f: 3200, u: 0.059, v: -0.333 },
    ],
  },
  // `tests/video-night.flow.json` и кадры ролика: целая ночь сида 777 — 15 кораблей в гавань в обход
  // скал, корабль 2 — на скалу (шлюпка), шторм с молниями, рассвет. Ключи запёк автопилот
  // (`_raw/video/README.md`) — при правке кораблей, скал, гавани или луча перепечь.
  {
    name: "video",
    seed: VIDEO_SEED,
    fps: 60,
    aim: VIDEO_AIM.map(([f, u, v]) => ({ f, u, v })),
    logAim: true,
    // протирка стекла (#90): пара махов через ~80 кадров после каждого `glass wet` — залило, протёр, чисто
    wipes: [5631, 5647, 6974, 6990, 7900, 7916, 8796, 8812].map((f) => ({ f })),
  },
  // `tests/flash.flow.json` (#89): пятно у ворот, корабль 1 без луча мигает; тап мимо, тап по нему —
  // отвечает и идёт за пятном в середину залива и в гавань; тап в небо
  {
    name: "flash",
    seed: 7,
    fps: 60,
    aim: [
      { f: 0, u: 0.059, v: -0.333 },
      { f: 430, u: 0.059, v: -0.333 },
      { f: 560, u: -0.35, v: 0.905 },
      { f: 700, u: -0.35, v: 0.905 },
      { f: 1000, u: -0.279, v: 0.429 },
      { f: 1250, u: -0.279, v: 0.048 },
      { f: 1500, u: 0.059, v: -0.333 },
    ],
  },
  // `tests/glass.flow.json`: пятно в центре, ночь ускоряют до шторма (стекло залито), три маха протирают
  { name: "glass", seed: 7, fps: 60, aim: [{ f: 0, u: 0, v: 0 }], wipes: [{ f: 400 }, { f: 430 }, { f: 460 }] },
  // `tests/berths.flow.json`: путь `guide`, но корабль 1 пятно ставит к наружному причалу левого мола,
  // корабль 3 — правого (не через ворота)
  {
    name: "berths",
    seed: 7,
    fps: 60,
    aim: [
      { f: 0, u: -0.35, v: 0.905 },
      { f: 60, u: -0.35, v: 0.905 },
      { f: 260, u: -0.279, v: 0.429 },
      { f: 420, u: -0.279, v: 0.048 },
      { f: 640, u: -0.121, v: -0.473 },
      { f: 700, u: -0.121, v: -0.473 },
      { f: 730, u: -0.462, v: 0.905 },
      { f: 800, u: -0.462, v: 0.905 },
      { f: 900, u: -0.353, v: 0.619 },
      { f: 1050, u: -0.176, v: 0.302 },
      { f: 1250, u: -0.029, v: -0.079 },
      { f: 1600, u: -0.029, v: -0.079 },
      { f: 1640, u: 0.559, v: 0.841 },
      { f: 1700, u: 0.559, v: 0.841 },
      { f: 1800, u: 0.412, v: 0.556 },
      { f: 1950, u: 0.382, v: 0.206 },
      { f: 2150, u: 0.368, v: -0.3 },
      { f: 2300, u: 0.368, v: -0.441 },
    ],
  },
]

/** м — сдвиг пятна, после которого пишется `[evt] spot`; и ближе этого к цели пятно встаёт на цель. */
const LOG_STEP = 2
const SNAP = 0.01

const clamp1 = (x: number): number => Math.max(-1, Math.min(1, x))

/** Подставной наклон (`KeyT`, только тесты — в headless датчика нет): рыскание по секундам от включения.
 *  Окна под `tests/tilt.flow.json`: вправо — только пока крутят рукоять (#117), влево — пока палец ведёт
 *  по воде вправо (касание при живом наклоне пятно не трогает), вправо — только на паузе. */
const FAKE_TILT: { from: number; yaw: number }[] = [
  { from: 0, yaw: 0 },
  { from: 1.5, yaw: 22 },
  { from: 4.0, yaw: 0 },
  { from: 5.8, yaw: -22 },
  { from: 6.8, yaw: 0 },
  { from: 8.5, yaw: 22 },
  { from: 10.5, yaw: 0 },
]
const fakeYaw = (t: number): number => {
  let y = 0
  for (const k of FAKE_TILT) if (t >= k.from) y = k.yaw
  return y
}

/** Наклон: поза в момент «ноля» — центр, `TILT.range*` градусов — край. До «ноля» молчит. */
class TiltSource implements AimSource {
  readonly kind = "tilt" as const
  private zero: { yaw: number; pitch: number } | null = null
  private settle = TILT.settle
  async start(): Promise<boolean> {
    const ok = await startMotion()
    this.recenter()
    return ok
  }
  /** с подряд без годного отсчёта (нет данных / «плашмя») — для лога `[evt] tilt idle …`. */
  private idle = 0
  private idleLogged = false
  /** Подставной наклон для тестов (клавиша `KeyT`): поза по времени от включения вместо датчика. */
  private fake: { t: number } | null = null
  /** Включить подставной наклон (`FAKE_TILT`); «ноль» снимается заново, как после старта. */
  fakeOn(): void {
    this.fake = { t: 0 }
    this.zero = null
    this.settle = TILT.settle
  }
  get faked(): boolean {
    return this.fake !== null
  }
  private pose(dt: number): { a: { yaw: number; pitch: number; flat: boolean }; noData: boolean } | null {
    if (this.fake) {
      this.fake.t += dt
      return { a: { yaw: fakeYaw(this.fake.t), pitch: 0, flat: false }, noData: false }
    }
    const m = device.motion
    if (!m.enabled) return null
    const q = m.attitude
    return { a: aim(q), noData: q.x === 0 && q.y === 0 && q.z === 0 && q.w === 1 }
  }
  read(dt: number): Aim | null {
    const p = this.pose(dt)
    if (!p) return null
    const { a, noData } = p
    if (noData || a.flat) {
      this.idle += dt
      if (this.idle > 2 && !this.idleLogged) {
        this.idleLogged = true
        evt("tilt", "idle", noData ? "no-data" : "flat")
      }
    } else {
      this.idle = 0
      this.idleLogged = false
    }
    if (noData) return null
    if (this.settle > 0) {
      this.settle -= dt
      if (this.settle > 0 || a.flat) return null
      this.zero = { yaw: a.yaw, pitch: a.pitch }
      evt("tilt", "zero")
    }
    if (!this.zero || a.flat) return null
    const dy = deadzone(wrapDeg(a.yaw - this.zero.yaw), TILT.deadzone)
    const dp = deadzone(a.pitch - this.zero.pitch, TILT.deadzone)
    return { u: clamp1(dy / TILT.rangeYaw), v: clamp1(dp / TILT.rangePitch) }
  }
  recenter(): void {
    if (device.motion.enabled && !this.fake) device.motion.recenter()
    this.zero = null
    this.settle = TILT.settle
  }
  stop(): void {
    this.zero = null
  }
}

/** Палец: пятно под пальцем, экран целиком = акватория (верх — горизонт). Касание тоже наводит. */
class FingerSource implements AimSource {
  readonly kind = "finger" as const
  private at: Aim | null = null
  private on = false
  /** с реального времени — часы для порогов жестов (касания приходят между кадрами). */
  private now = 0
  private found: Gesture[] = []
  /** Сколько пальцев сейчас на сцене: неподвижный палец событий не шлёт, но пятно держит. */
  private down = 0
  get pressed(): boolean {
    return this.down > 0
  }
  /** Любое касание сцены (даже когда палец не ведёт пятно) — повод ещё раз включить датчик. */
  onTouch: (() => void) | null = null
  constructor(private readonly scene: Scene) {
    scene.addEventListener("touchstart", (ev) => {
      this.onTouch?.()
      // жесты — и когда палец не ведёт пятно (на телефоне пятно ведёт наклон, палец свободен)
      const g = new Stroke(ev.clientX, this.now)
      if (this.on) this.point(ev.clientX, ev.clientY)
      this.down++
      ev.track({
        onMove: (p) => {
          if (this.on) this.point(p.clientX, p.clientY)
          if (g.move(p.clientX, this.now, this.size()[0])) this.found.push({ kind: "wipe" })
        },
        onCancel: () => {
          this.down = Math.max(0, this.down - 1)
        },
        onEnd: (p) => {
          this.down = Math.max(0, this.down - 1)
          if (this.on) this.point(p.clientX, p.clientY)
          if (g.move(p.clientX, this.now, this.size()[0])) this.found.push({ kind: "wipe" })
        },
      })
    })
  }
  private size(): [number, number] {
    const [w0, h0] = this.scene.camera.displaySize
    return [w0 > 0 ? w0 : 844, h0 > 0 ? h0 : 390]
  }
  private point(x: number, y: number): void {
    const [w, h] = this.size()
    this.at = { u: clamp1(((x / w) * 2 - 1) * FINGER.reach), v: clamp1((1 - (y / h) * 2) * FINGER.reach) }
  }
  /** Часы жестов: `LiveSource` зовёт каждый кадр с реальным dt, даже когда пятно ведёт наклон. */
  tick(dt: number): void {
    this.now += dt
  }
  gestures(): Gesture[] {
    const g = this.found
    this.found = []
    return g
  }
  async start(): Promise<boolean> {
    this.on = true
    return true
  }
  read(): Aim | null {
    const a = this.at
    this.at = null
    return a
  }
  recenter(): void {}
  stop(): void {
    this.on = false
    this.at = null
    this.down = 0
  }
}

/** Одно касание: махи по горизонтали (протирка). Мах — проход не короче
 *  `GLASS.wipeFrac` ширины экрана быстрее `GLASS.wipeTime` с; разворот пальца начинает следующий мах —
 *  туда-обратно = два маха. Медленное ведение (прицел `finger`) махом не считается. */
class Stroke {
  /** Начало текущего прохода: x и время. */
  private fromX: number
  private fromT: number
  private lastX: number
  private dir = 0
  private wiped = false
  constructor(x0: number, t: number) {
    this.fromX = x0
    this.fromT = t
    this.lastX = x0
  }
  /** Палец сдвинулся; `true` — засчитан новый мах. */
  move(x: number, t: number, w: number): boolean {
    const d = x - this.lastX
    const dir = Math.sign(d)
    if (dir !== 0 && dir !== this.dir) {
      // разворот (или первый сдвиг) — новый проход отсюда
      this.dir = dir
      this.fromX = this.lastX
      this.fromT = t
      this.wiped = false
    }
    this.lastX = x
    if (this.wiped || t - this.fromT > GLASS.wipeTime) return false
    if (Math.abs(x - this.fromX) < GLASS.wipeFrac * w) return false
    this.wiped = true
    return true
  }
}

/** Живой ввод: наклон и палец сразу. Пока наклон даёт данные (и ещё `FINGER.silent` с после), пятно
 *  ведёт только он — касание сцены пятно не трогает, палец делает лишь жесты (мах по стеклу) и рукоять.
 *  Палец ведёт пятно, только где датчика нет или он молчит (нет данных, телефон плашмя); заговорил —
 *  пятно за `FINGER.blend` с плавно переходит от точки пальца к наклону. Наклон читается каждый кадр. */
class LiveSource implements AimSource {
  kind: InputKind = "finger"
  private tiltOn = false
  /** с без данных наклона. */
  private sinceTilt = Infinity
  /** с с тех пор, как наклон снова повёл пятно, — ход перехода от пальца. */
  private blendT = 0
  /** Последняя точка пальца — откуда начинается переход к наклону. */
  private lastFinger: Aim | null = null
  private starting = false
  constructor(
    private readonly tilt: TiltSource,
    private readonly finger: FingerSource,
  ) {
    finger.onTouch = () => {
      // на вебе разрешение датчика дают только по жесту — пробуем ещё раз на касании
      if (!this.tiltOn && device.motion.available && !device.motion.enabled) void this.startTilt()
    }
  }
  private async startTilt(): Promise<void> {
    if (this.starting) return
    this.starting = true
    const m = device.motion
    const ok = await this.tilt.start()
    this.starting = false
    this.tiltOn = ok
    evt("tilt", ok ? "on" : "off", "available=" + m.available, "enabled=" + m.enabled)
  }
  async start(): Promise<boolean> {
    await this.finger.start()
    void this.startTilt()
    return true
  }
  /** Тесты: подставной наклон вместо датчика (`KeyT`). */
  fakeTilt(): void {
    this.tilt.fakeOn()
    this.tiltOn = true
    evt("tilt", "on", "fake")
  }
  read(dt: number): Aim | null {
    this.finger.tick(dt)
    const t = this.tiltOn ? this.tilt.read(dt) : null
    const f = this.finger.read()
    this.sinceTilt = t ? 0 : this.sinceTilt + dt
    if (this.sinceTilt > FINGER.silent) {
      // датчика нет или молчит — ведёт палец
      this.blendT = 0
      if (!f) return null
      this.lastFinger = f
      this.kind = "finger"
      return f
    }
    // наклон живой: касание пятно не трогает (и короткая пауза датчика — тоже не повод)
    if (!t) return null
    this.kind = "tilt"
    this.blendT += dt
    const from = this.lastFinger
    const k = FINGER.blend > 0 ? Math.min(1, this.blendT / FINGER.blend) : 1
    if (!from || k >= 1) {
      this.lastFinger = null
      return t
    }
    const s = k * k * (3 - 2 * k)
    return { u: from.u + (t.u - from.u) * s, v: from.v + (t.v - from.v) * s }
  }
  gestures(): Gesture[] {
    return this.finger.gestures()
  }
  recenter(): void {
    this.tilt.recenter()
  }
  stop(): void {
    this.finger.stop()
  }
}

/** Сценарий: ключевые кадры по `clock.frame` от старта (или от события `night`). */
class ScriptSource implements AimSource {
  readonly kind = "script" as const
  private base = 0
  constructor(readonly script: InputScript) {}
  async start(): Promise<boolean> {
    clock.setFixedStep(1 / this.script.fps)
    this.base = clock.frame
    startNight(this.script.seed)
    return true
  }
  /** Ночь (пере)началась — кадр 0 сценария. */
  restart(): void {
    this.base = clock.frame
    this.sent = -1
  }
  /** Кадр сценария, до которого жесты уже отданы. */
  private sent = -1
  gestures(): Gesture[] {
    const f = clock.frame - this.base
    const from = this.sent
    this.sent = f
    const out: Gesture[] = []
    for (const w of this.script.wipes ?? []) if (w.f > from && w.f <= f) out.push({ kind: "wipe" })
    return out
  }
  read(): Aim | null {
    const keys = this.script.aim
    if (keys.length === 0) return null
    const f = clock.frame - this.base
    let i = 0
    while (i + 1 < keys.length && keys[i + 1].f <= f) i++
    const a = keys[i]
    const b = keys[i + 1]
    if (!b || f <= a.f) return { u: a.u, v: a.v }
    const t = (f - a.f) / (b.f - a.f)
    return { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t }
  }
  recenter(): void {}
  stop(): void {
    clock.setFixedStep(0)
  }
}

/** Точка (u, v) → мировая точка в `BAY` (за край не выходит). */
const toBay = (a: Aim): { x: number; z: number } => ({
  x: BAY.left + ((clamp1(a.u) + 1) / 2) * (BAY.right - BAY.left),
  z: BAY.near + ((clamp1(a.v) + 1) / 2) * (BAY.far - BAY.near),
})

/** `[evt] aim u=… v=… yaw=… pitch=… x=… z=…`: прицел сценария, наклон телефона от позы старта, который
 *  дал бы тот же прицел (°, обратное к `TiltSource`, без мёртвой зоны), и пятно после сглаживания (м) —
 *  для телефона, нарисованного в ролике рядом с кадром. */
const logAim = (a: Aim): void => {
  const u = clamp1(a.u)
  const v = clamp1(a.v)
  evt(
    "aim",
    "u=" + u.toFixed(3),
    "v=" + v.toFixed(3),
    "yaw=" + (u * TILT.rangeYaw).toFixed(1),
    "pitch=" + (v * TILT.rangePitch).toFixed(1),
    "x=" + spot.value.x.toFixed(1),
    "z=" + spot.value.z.toFixed(1),
  )
}

let requested: InputScript | null | undefined

/** Включить сценарий ввода (`null` — назад к живому вводу: наклон, иначе палец). Применяется в
 *  ближайшем кадре системы `Input`. */
export const playScript = (script: InputScript | null): void => {
  requested = script
}

/** Пишет `spot` из выбранного источника. Подключает `src/boot.ts` после `Clock`, до сцены. */
export class Input extends System<"input"> {
  static after = [Clock]
  private source: AimSource | null = null
  private liveSource: AimSource | null = null
  private target = { ...spot.value }
  /** Махов за ночь — номер в событии `wipe`. */
  private wipes = 0
  private logged = { ...spot.value }

  onAttach(): void {
    const tilt = new TiltSource()
    const finger = new FingerSource(this.scene)
    // живой ввод — сразу, не дожидаясь датчика: палец работает с первого кадра, наклон подключится сам
    this.liveSource = new LiveSource(tilt, finger)
    if (!this.source) void this.use(this.liveSource)
    bus.on("recenter", () => this.source?.recenter())
    bus.on("resume", () => {
      if (this.source === this.liveSource && device.motion.available && !device.motion.enabled) void startMotion()
    })
    bus.on("night", () => {
      this.wipes = 0
      if (this.source instanceof ScriptSource) this.source.restart()
    })
    onKeyDown((code) => {
      // тесты: подставной наклон вместо датчика (`FAKE_TILT`), в headless его нет
      if (code === "KeyT" && this.liveSource instanceof LiveSource) {
        this.liveSource.fakeTilt()
        return
      }
      const m = /^Digit(\d)$/.exec(code)
      if (!m) return
      const n = Number(m[1])
      if (n === 0) playScript(null)
      else if (SCRIPTS[n - 1]) playScript(SCRIPTS[n - 1])
    })
  }

  private async use(next: AimSource): Promise<void> {
    if (this.source === next) return
    this.source?.stop()
    this.source = next
    inputKind.value = next.kind
    evt("input", next.kind + (next instanceof ScriptSource ? " " + next.script.name : ""))
    await next.start()
  }

  update(realDt: number): void {
    if (requested !== undefined) {
      const r = requested
      requested = undefined
      if (r) void this.use(new ScriptSource(r))
      else if (this.liveSource) void this.use(this.liveSource)
    }
    if (!this.source) return
    const dt = this.source.kind === "script" ? clock.dt : realDt
    const a = this.source.read(dt)
    if (inputKind.value !== this.source.kind) {
      inputKind.value = this.source.kind
      evt("input", this.source.kind)
    }
    // пауза: ночь стоит — и пятно тоже, что бы ни делали телефон и палец (ввод читаем вхолостую)
    const paused = phase.value === "paused"
    if (paused !== (this.pausedAt !== null)) this.onPause(paused)
    if (paused) return
    // рукоять наклону не мешает (#117): палец на диске забран UI, пятно ведёт наклон
    if (a) this.target = toBay(a)
    this.follow(dt)
    const gs = this.source.gestures?.() ?? []
    if (phase.value === "night") for (const g of gs) this.gesture(g)
    if (a && this.source instanceof ScriptSource && this.source.script.logAim) logAim(a)
  }

  /** Пятно на входе в паузу. */
  private pausedAt: { x: number; z: number } | null = null
  /** Вход в паузу / выход: на выходе `[evt] spot held moved=…` — на сколько м сдвинулось пятно за паузу
   *  (должно быть 0). Жесты паузы выбрасываем, цель — с того места, где стояло пятно. */
  private onPause(on: boolean): void {
    if (on) {
      this.pausedAt = { ...spot.value }
      return
    }
    const p = this.pausedAt
    this.pausedAt = null
    if (!p) return
    const moved = Math.hypot(spot.value.x - p.x, spot.value.z - p.z)
    evt("spot", "held", "moved=" + moved.toFixed(1))
    this.target = { ...spot.value }
  }

  /** Жест → шина: `wipe` с номером маха. */
  private gesture(_g: Gesture): void {
    this.wipes++
    evt("wipe", "n=" + this.wipes)
    bus.emit("wipe", this.wipes)
  }

  /** Сглаживание: малый сдвиг — `SMOOTH.slow` (тремор), большой — `SMOOTH.fast`. */
  private follow(dt: number): void {
    const cur = spot.value
    const dx = this.target.x - cur.x
    const dz = this.target.z - cur.z
    const d = Math.hypot(dx, dz)
    if (d === 0) return
    let next: { x: number; z: number }
    if (d < SNAP) next = { ...this.target }
    else {
      const frac = Math.min(1, d / (BAY.right - BAY.left) / SMOOTH.fastFrom)
      const rate = SMOOTH.slow + (SMOOTH.fast - SMOOTH.slow) * frac
      const k = 1 - Math.exp(-rate * dt)
      next = { x: cur.x + dx * k, z: cur.z + dz * k }
    }
    spot.value = next
    const moved = Math.hypot(next.x - this.logged.x, next.z - this.logged.z)
    const arrived = next.x === this.target.x && next.z === this.target.z
    if (moved > LOG_STEP || (arrived && moved > 0)) {
      this.logged = { ...next }
      evt("spot", "x=" + next.x.toFixed(1), "z=" + next.z.toFixed(1))
    }
  }
}
