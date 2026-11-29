// Овечки на рассвете: с наступлением утра (`daylight`) отара выходит вдоль берега к домикам правой
// стороны деревни, ещё несколько пасутся на лугу острова у маяка; одна овца с ягнёнком. Пасутся —
// голова к траве, покачивается; раз в несколько секунд переходят на шаг-другой. Ночью их нет.
// Видны на пейзаже рассвета (`finale.ts`) — в кадре плана ночи берег у домов под поручнем.
// Дёшево: шерсть и тёмные голова/ноги — две `InstancedMesh`, без теней. Ход — по времени с начала
// утра и хешу, без `Math.random`: кадр тот же на любом сиде.
import { clock } from "../core/clock"
import { SHORE } from "../core/controls"
import { bus, evt } from "../core/events"
import { daylight, phase } from "../core/state"
import { hash2 } from "./flora"
import { headlandY } from "./shore"

type V2 = [number, number]

/** Овца: место выпаса `at` (x, z), откуда выходит утром `from` (нет — пасётся с начала), задержка
 *  выхода `delay` с, размер `size` (1 — взрослая; ягнёнок меньше), земля — берег или луг острова. */
type Sheep = { at: V2; from?: V2; delay?: number; size: number; isle?: boolean }

/** Отара. Береговые выходят из-за крайнего дома справа (x ≈ 34) по кромке берега к своим местам
 *  перед домиками; островные — на лугу перед маяком, между башней и хутором. Размер — сказочный,
 *  крупнее настоящего: на пейзаже рассвета (≈ 40 м до берега) овца — пятнышко в десяток пикселей. */
const FLOCK: Sheep[] = [
  { at: [16.6, -20.7], from: [35, -20.6], delay: 0, size: 1.3 },
  { at: [19.8, -21.0], from: [35, -20.9], delay: 2.2, size: 1.25 },
  { at: [20.9, -20.5], from: [35, -20.5], delay: 3.0, size: 0.75 },
  { at: [24.6, -20.9], from: [35, -20.8], delay: 4.6, size: 1.3 },
  { at: [28.8, -20.7], from: [35, -20.7], delay: 6.4, size: 1.2 },
  { at: [5.5, -1.2], size: 1.3, isle: true },
  { at: [8.4, 0.6], size: 1.25, isle: true },
  { at: [3.2, -2.6], size: 1.2, isle: true },
  { at: [-5.0, -1.8], size: 1.3, isle: true },
]

/** Ход: шаг `speed` м/с; цикл выпаса `period` с (± `spread`), из них последние `walk` с — переход на
 *  `roam` м от места; голова на траве качается с частотой `nod` Гц. Ягнёнок держится у овцы перед ним. */
const GAIT = { speed: 0.9, period: 7, spread: 3, walk: 2, roam: 1.1, nod: 1.6, step: 3.2 }

/** Вид: шерсть кремовая, морда и ноги тёмные. */
const LOOK = { wool: "#ece4d6", dark: "#3a3036", roughness: 1 }

/** Шерсть — три шара; тёмные части — голова, два уха, четыре ноги (система овцы: +z — вперёд). */
type Part = { at: [number, number, number]; scale: [number, number, number] }
const WOOL: Part[] = [
  { at: [0, 0.62, 0], scale: [0.75, 0.6, 1.05] },
  { at: [0, 0.86, -0.1], scale: [0.6, 0.4, 0.75] },
  { at: [0, 0.8, 0.3], scale: [0.52, 0.36, 0.45] },
]
const LEGS: V2[] = [[-0.2, 0.3], [0.2, 0.3], [-0.2, -0.3], [0.2, -0.3]]
const DARK_PER = 1 + 2 + LEGS.length

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))

export class SheepFlock extends System<"sheep"> {
  private wool!: InstancedMesh
  private dark!: InstancedMesh
  private t = 0
  private out = false
  /** Где каждая стоит и куда смотрит (рад) — направление последнего шага. */
  private yaw: number[] = []

  protected onAttach(): void {
    const ball = Geometry.sphere({ radius: 0.5, widthSegments: 10, heightSegments: 7 })
    const wool = Material.lit({ color: LOOK.wool, roughness: LOOK.roughness })
    const dark = Material.lit({ color: LOOK.dark, roughness: LOOK.roughness })
    this.wool = new InstancedMesh(ball, FLOCK.length * WOOL.length, { name: "sheep-wool", material: wool, castShadows: false })
    this.dark = new InstancedMesh(ball, FLOCK.length * DARK_PER, { name: "sheep-dark", material: dark, castShadows: false })
    this.scene.add(this.wool, this.dark)
    this.reset()
    bus.on("night", () => this.reset())
  }

  private reset(): void {
    this.t = 0
    this.out = false
    this.yaw = FLOCK.map((s, i) => (s.from ? Math.atan2(s.at[0] - s.from[0], s.at[1] - s.from[1]) : hash2(i, 1, 51) * Math.PI * 2))
    this.show(false)
  }

  private show(v: boolean): void {
    if (this.wool.visible !== v) this.wool.visible = v
    if (this.dark.visible !== v) this.dark.visible = v
  }

  update(): void {
    if (phase.value === "paused") return
    // утро: на этапе рассвета ночи и на итоге; во вступлении (пролёт ночью) — нет
    const day = daylight.value && phase.value !== "intro"
    if (!day) {
      if (this.out) this.reset()
      return
    }
    if (!this.out) {
      this.out = true
      evt("sheep", "out", FLOCK.length)
    }
    this.show(true)
    this.t += Math.min(0.1, clock.dt)
    this.draw()
  }

  /** Точка выпаса `i`-й овцы в цикле `c`: место + сдвиг по хешу (нулевой цикл — само место). */
  private spot(i: number, c: number): V2 {
    const s = FLOCK[i]
    if (c <= 0) return s.at
    const a = hash2(i, c, 52) * Math.PI * 2
    const r = GAIT.roam * (0.4 + 0.6 * hash2(i, c, 53))
    return [s.at[0] + Math.sin(a) * r, s.at[1] + Math.cos(a) * r]
  }

  private draw(): void {
    FLOCK.forEach((s, i) => {
      // выход: от `from` к месту шагом, после задержки; потом — цикл выпаса
      let x = s.at[0], z = s.at[1]
      let walking = false
      let t = this.t
      if (s.from) {
        const d = Math.hypot(s.at[0] - s.from[0], s.at[1] - s.from[1])
        const k = clamp01((t - (s.delay ?? 0)) / (d / GAIT.speed))
        x = s.from[0] + (s.at[0] - s.from[0]) * k
        z = s.from[1] + (s.at[1] - s.from[1]) * k
        walking = k > 0 && k < 1
        t -= (s.delay ?? 0) + d / GAIT.speed
      }
      if (t > 0) {
        const period = GAIT.period + GAIT.spread * (hash2(i, 0, 54) - 0.5)
        const tt = t + hash2(i, 2, 54) * period
        const c = Math.floor(tt / period)
        const f = tt - c * period
        const a = this.spot(i, c), b = this.spot(i, c + 1)
        const k = clamp01((f - (period - GAIT.walk)) / GAIT.walk)
        const e = k * k * (3 - 2 * k)
        x = a[0] + (b[0] - a[0]) * e
        z = a[1] + (b[1] - a[1]) * e
        walking = k > 0 && k < 1
        if (walking) this.yaw[i] = Math.atan2(b[0] - a[0], b[1] - a[1])
      }
      const y = s.isle ? headlandY(x, z) - 0.05 : SHORE.height
      const r = this.yaw[i]
      const cs = Math.cos(r), sn = Math.sin(r)
      const sz = s.size
      const q = Quat.fromEuler(0, (r * 180) / Math.PI, 0)
      const ph = this.t * GAIT.step * Math.PI * 2 + i
      const bob = walking ? 0.04 * Math.abs(Math.sin(ph)) : 0
      const w = (lx: number, ly: number, lz: number): [number, number, number] => [
        x + (lx * cs + lz * sn) * sz,
        y + (ly + bob) * sz,
        z + (-lx * sn + lz * cs) * sz,
      ]
      WOOL.forEach((p, j) => {
        this.wool.setAt(i * WOOL.length + j, { position: w(p.at[0], p.at[1], p.at[2]), rotation: q, scale: p.scale.map((v) => v * sz) as [number, number, number] })
      })
      // голова: на шаге поднята, на выпасе — у травы и чуть кивает
      const nod = walking ? 0 : 0.04 * Math.sin(this.t * GAIT.nod * Math.PI * 2 + i * 1.7)
      const hy = walking ? 0.78 : 0.36 + nod
      const hz = walking ? 0.62 : 0.72
      let k = i * DARK_PER
      this.dark.setAt(k++, { position: w(0, hy, hz), rotation: q, scale: [0.3 * sz, 0.32 * sz, 0.42 * sz] })
      for (const side of [-1, 1])
        this.dark.setAt(k++, { position: w(side * 0.17, hy + 0.08, hz - 0.08), rotation: q, scale: [0.18 * sz, 0.07 * sz, 0.1 * sz] })
      LEGS.forEach(([lx, lz], j) => {
        const swing = walking ? 0.08 * Math.sin(ph + (j % 2 === (j < 2 ? 0 : 1) ? 0 : Math.PI)) : 0
        this.dark.setAt(k++, { position: w(lx, 0.2 - bob, lz + swing), rotation: q, scale: [0.12 * sz, 0.42 * sz, 0.12 * sz] })
      })
    })
    this.wool.commit()
    this.dark.commit()
  }
}
