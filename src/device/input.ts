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
// Сценарий включает клавиша: `Digit1`…`Digit9` — сценарий из `SCRIPTS` по номеру, `Digit0` — назад к
// живому вводу (flow: `{ "key": "Digit1", "ms": 20 }`). Код — `playScript(script)`.
import { clock, Clock } from "../core/clock"
import { BAY, FINGER, SMOOTH, TILT } from "../core/controls"
import { bus, evt } from "../core/events"
import { startNight } from "../core/night"
import { inputKind, spot, type InputKind } from "../core/state"
import { onKeyDown } from "./keys"
import { aim, deadzone, startMotion, wrapDeg } from "./tilt"
import { VIDEO_AIM, VIDEO_SEED } from "./video-night"

/** Нормированная точка прицела: u — вправо, v — к горизонту, обе в −1…1. */
export type Aim = { u: number; v: number }

/** Источник ввода. `read` зовётся раз в кадр; `null` — источник сейчас ничего не говорит (палец не
 *  касается) — пятно стоит на месте. */
export interface AimSource {
  /** Что сейчас ведёт пятно (у живого ввода меняется: палец / наклон). */
  readonly kind: InputKind
  /** Включить; `false` — источник недоступен на этом хосте (нет датчиков). */
  start(): Promise<boolean>
  read(dt: number): Aim | null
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
  },
  // `tests/beam.flow.json`: пятно стоит в середине залива, ночь по кадрам — туман и молния в кадре
  { name: "hold", seed: 7, fps: 60, aim: [{ f: 0, u: 0, v: 0 }] },
  // `tests/ships.flow.json`: пятно ведёт корабль 1 в обход скал в гавань, корабль 2 — на скалу,
  // потом уходит в угол — корабль 3 остаётся без луча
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
      { f: 2350, u: 0.324, v: 0.778 },
      { f: 2520, u: 0.324, v: 0.778 },
      { f: 2640, u: 0.412, v: 0.556 },
      { f: 2790, u: 0.382, v: 0.206 },
      { f: 2990, u: 0.265, v: -0.206 },
      { f: 3140, u: 0.176, v: -0.365 },
    ],
  },
  // `tests/video-night.flow.json` и кадры ролика: целая ночь сида 42 — 15 кораблей в гавань в обход
  // скал, корабль 2 — на скалу (шлюпка), шторм с молниями, рассвет. Ключи запёк автопилот
  // (`_raw/video/README.md`) — при правке кораблей, скал, гавани или луча перепечь.
  {
    name: "video",
    seed: VIDEO_SEED,
    fps: 60,
    aim: VIDEO_AIM.map(([f, u, v]) => ({ f, u, v })),
    logAim: true,
  },
]

/** м — сдвиг пятна, после которого пишется `[evt] spot`; и ближе этого к цели пятно встаёт на цель. */
const LOG_STEP = 2
const SNAP = 0.01

const clamp1 = (x: number): number => Math.max(-1, Math.min(1, x))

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
  read(dt: number): Aim | null {
    const m = device.motion
    if (!m.enabled) return null
    const q = m.attitude
    const a = aim(q)
    const noData = q.x === 0 && q.y === 0 && q.z === 0 && q.w === 1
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
    if (device.motion.enabled) device.motion.recenter()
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
  /** Любое касание сцены (даже когда палец не ведёт пятно) — повод ещё раз включить датчик. */
  onTouch: (() => void) | null = null
  constructor(private readonly scene: Scene) {
    scene.addEventListener("touchstart", (ev) => {
      this.onTouch?.()
      if (!this.on) return
      this.point(ev.clientX, ev.clientY)
      ev.track({ onMove: (p) => this.point(p.clientX, p.clientY), onEnd: (p) => this.point(p.clientX, p.clientY) })
    })
  }
  private point(x: number, y: number): void {
    const [w0, h0] = this.scene.camera.displaySize
    const w = w0 > 0 ? w0 : 844
    const h = h0 > 0 ? h0 : 390
    this.at = { u: clamp1(((x / w) * 2 - 1) * FINGER.reach), v: clamp1((1 - (y / h) * 2) * FINGER.reach) }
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
  }
}

/** Живой ввод: наклон и палец сразу. Палец главнее — пока касается и ещё `FINGER_HOLD` с после, пятно
 *  ведёт он; потом снова наклон. Так пятно двигается, даже если датчик есть, но молчит (нет данных,
 *  телефон плашмя), и палец работает на телефоне без отдельного переключателя. */
const FINGER_HOLD = 1.5

class LiveSource implements AimSource {
  kind: InputKind = "finger"
  private tiltOn = false
  private sinceFinger = Infinity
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
  read(dt: number): Aim | null {
    const f = this.finger.read()
    if (f) {
      this.sinceFinger = 0
      this.kind = "finger"
      return f
    }
    this.sinceFinger += dt
    if (this.sinceFinger < FINGER_HOLD || !this.tiltOn) return null
    const t = this.tilt.read(dt)
    if (t) this.kind = "tilt"
    return t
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
      if (this.source instanceof ScriptSource) this.source.restart()
    })
    onKeyDown((code) => {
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
    if (a) this.target = toBay(a)
    this.follow(dt)
    if (a && this.source instanceof ScriptSource && this.source.script.logAim) logAim(a)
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
