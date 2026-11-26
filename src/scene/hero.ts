// Герой. Заглушка до модели (#25): капсула с рюкзаком идёт по тропе в «идёт» и стоит в «привале».
// Только трансформы: плавный старт/остановка, покачивание шага, дыхание на месте, поворот по тропе.
// Контракт: Hero — единственный, кто пишет `distance`; отдаёт `position` / `heading` камере.
// Позиция — только через `trailPoint` / `trailDirection` / `groundHeight` (настоящая тропа — #16).
// Логи для тестов: `[evt] hero go d=…`, `[evt] hero stop d=…`, `[evt] hero m=10` (каждые 10 м).
import { clock, speed } from "../core/clock"
import { evt } from "../core/events"
import { distance, mode } from "../core/state"
import { groundHeight, trailDirection, trailPoint } from "./trail"

/** Скорость шага, м/с игрового времени (≈ 4 км/ч — спокойным шагом). */
export const WALK_SPEED = 1.1

const HEIGHT = 1.4 // м, капсула от земли до макушки
const RADIUS = 0.3

const START_TIME = 0.8 // с (реальные) — разгон с места до шага
const STOP_TIME = 0.6 // с — остановка
const TURN_RATE = 4 // 1/с — как быстро поворот догоняет тропу
const LOOK_AHEAD = 1.5 // м — смотрит чуть вперёд по тропе, поворот начинается заранее
const STEP_HZ = 0.9 // шагов-пар в секунду (≈ 1.8 шага/с)
const BOB = 0.05 // м — подпрыгивание на каждом шаге
const ROLL = 4 // ° — покачивание с ноги на ногу
const LEAN = 6 // ° — наклон вперёд на ходу
const SQUASH = 0.035 // доля — сжатие-растяжение в шаге
const BREATH = 0.015 // доля — дыхание на месте
const MARK = 10 // м — шаг лога `hero m=`

const COLORS = {
  body: "#f2784b",
  eye: "#2b2320",
  pack: "#f4b942",
  flap: "#e08a3c",
  roll: "#3d9a8b",
}

const smoothstep = (g: number): number => g * g * (3 - 2 * g)
const wrapDeg = (a: number): number => ((((a + 180) % 360) + 360) % 360) - 180
/** Угол поворота вокруг Y (°), при котором «перёд» героя (−Z) смотрит вдоль `dir`. */
const yawOf = (dir: Vec3): number => (Math.atan2(-dir.x, -dir.z) * 180) / Math.PI

export class Hero extends System<"hero"> {
  private root!: Node // у ног, поворот по тропе
  private rig!: Node // покачивание, наклон, дыхание (опора — у ног)
  private pack!: Node

  private gait = 0 // 0 — стоит, 1 — идёт полным шагом; меняется линейно, скорость — smoothstep
  private yaw = 0 // °, сглаженный
  private phase = 0 // фаза шага, рад
  private time = 0 // реальные секунды, для дыхания
  private moving = false
  private stoppedAt: number | null = null
  private lastMark = 0

  onAttach(): void {
    const lit = (color: string) => Material.lit({ color, roughness: 0.7 })
    this.root = new Node()
    this.root.name = "hero"
    this.rig = new Node()
    this.rig.name = "hero-rig"
    const body = Mesh.capsule({
      name: "hero-body",
      radius: RADIUS,
      length: HEIGHT - 2 * RADIUS,
      position: [0, HEIGHT / 2, 0],
      material: lit(COLORS.body),
      castShadows: true,
    })
    const eye = (x: number) =>
      Mesh.sphere({ radius: 0.045, position: [x, 1.13, -0.27], material: lit(COLORS.eye) })
    this.pack = new Node()
    this.pack.name = "hero-pack"
    this.pack.position = [0, 0.82, 0.33]
    this.pack.add(
      Mesh.box({ size: [0.44, 0.5, 0.26], material: lit(COLORS.pack), castShadows: true }),
      Mesh.box({ size: [0.46, 0.16, 0.28], position: [0, 0.18, 0.005], material: lit(COLORS.flap) }),
      Mesh.cylinder({
        radius: 0.1,
        position: [0, 0.34, 0.02],
        eulerAngles: [0, 0, 90],
        scale: [1, 0.56, 1],
        material: lit(COLORS.roll),
        castShadows: true,
      }),
    )
    this.rig.add(body, eye(-0.1), eye(0.1), this.pack)
    this.root.add(this.rig)
    this.scene.add(this.root)

    this.yaw = yawOf(trailDirection(distance.value + LOOK_AHEAD))
    this.lastMark = Math.floor(distance.value / MARK)
    this.place(0)
  }

  /** Где герой сейчас (у ног), мировые координаты; высота — по земле. */
  get position(): Vec3 {
    const p = trailPoint(distance.value)
    return new Vec3(p.x, groundHeight(p.x, p.z), p.z)
  }

  /** Куда смотрит герой (сглаженный поворот), единичный вектор в плоскости XZ. */
  get heading(): Vec3 {
    const r = (this.yaw * Math.PI) / 180
    return new Vec3(-Math.sin(r), 0, -Math.cos(r))
  }

  /** 0 — стоит, 1 — идёт полным шагом (между — разгон/остановка). Для камеры и звука шагов. */
  get pace(): number { return smoothstep(this.gait) }

  update(dt: number): void {
    // dt — реальные секунды кадра (плавность — в реальном времени); путь — в игровом `clock.dt`
    this.time += dt
    const walking = mode.value === "walk"
    if (walking && !this.moving) this.onGo()
    const was = this.moving
    this.gait = walking
      ? Math.min(1, this.gait + dt / START_TIME)
      : Math.max(0, this.gait - dt / STOP_TIME)
    this.moving = walking || this.gait > 0
    if (was && !this.moving) this.onStop()

    const pace = this.pace
    if (pace > 0) {
      distance.value += WALK_SPEED * pace * clock.dt
      const mark = Math.floor(distance.value / MARK)
      if (mark > this.lastMark) {
        this.lastMark = mark
        evt("hero", `m=${mark * MARK}`)
      }
      // на ускорении ноги семенят чаще, но не в 60 раз
      this.phase += dt * 2 * Math.PI * STEP_HZ * Math.min(2, Math.sqrt(speed.value)) * pace
    }
    this.place(dt)
  }

  private onGo(): void {
    const d = distance.value.toFixed(2)
    const rest = this.stoppedAt === null ? "" : ` camp=+${(distance.value - this.stoppedAt).toFixed(2)}`
    this.stoppedAt = null
    evt("hero", `go d=${d}${rest}`)
  }

  private onStop(): void {
    this.stoppedAt = distance.value
    evt("hero", `stop d=${distance.value.toFixed(2)}`)
  }

  private place(dt: number): void {
    const p = this.position
    this.root.position = [p.x, p.y, p.z]

    const target = yawOf(trailDirection(distance.value + LOOK_AHEAD))
    this.yaw = wrapDeg(this.yaw + wrapDeg(target - this.yaw) * (1 - Math.exp(-TURN_RATE * dt)))
    this.root.quaternion = Quat.fromEuler(0, this.yaw, 0)

    const pace = this.pace
    const step = Math.abs(Math.sin(this.phase)) // 0 — опора на две ноги, 1 — середина шага
    const breath = Math.sin(this.time * 1.7) * BREATH * (1 - pace)
    const s = 1 + (step - 0.5) * 2 * SQUASH * pace + breath
    const side = 1 / Math.sqrt(s) // объём сохраняется
    this.rig.position = [0, BOB * step * pace, 0]
    this.rig.quaternion = Quat.fromEuler(-LEAN * pace, 0, ROLL * Math.sin(this.phase) * pace)
    this.rig.scale = [side, s, side]
    // рюкзак чуть запаздывает за телом
    this.pack.position = [0, 0.82 + 0.025 * Math.sin(2 * this.phase - 0.9) * pace, 0.33]
  }
}
