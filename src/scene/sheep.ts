// Овечки на рассвете: с наступлением утра (`daylight`) на лугу острова перед маяком пасётся отара,
// одна овца с ягнёнком. Пасутся — голова у травы, кивает; раз в несколько секунд поднимает голову,
// плавно разворачивается на месте и делает несколько шагов к новому пучку травы (ноги переступают по
// пройденному пути, без скольжения). Корпус ложится по склону — ноги не уходят в бугры. Ночью их нет;
// утром остров под камерой фонарной — овцы видны на пейзаже рассвета (`finale.ts`), не «выскакивают».
// Места — на открытом лугу, в стороне от домиков хутора и тропы; бродят в пределах `roam` от места.
// Дёшево: шерсть и тёмные голова/уши/ноги — две `InstancedMesh`, без теней. Шаг 30 Гц игрового
// времени, выбор по хешу без `Math.random`: тот же ввод — тот же кадр.
import { clock } from "../core/clock"
import { bus, evt } from "../core/events"
import { daylight, phase } from "../core/state"
import { hash2 } from "./flora"
import { headlandY } from "./shore"

type V2 = [number, number]

/** Овца: место выпаса `at` (x, z) на лугу острова, размер `size` (1 — взрослая; ягнёнок меньше),
 *  `follow` — ягнёнок держится у овцы с этим номером. */
type Sheep = { at: V2; size: number; follow?: number }

/** Отара на лугу перед маяком (между башней и хутором `HAMLET`, ≥ 4 м от домиков). Размер — сказочный,
 *  крупнее настоящего: на пейзаже рассвета (~45 м) овца — пятнышко в десяток пикселей. */
const FLOCK: Sheep[] = [
  { at: [5.5, -1.2], size: 1.3 },
  { at: [8.4, 0.6], size: 1.25 },
  { at: [3.2, -2.6], size: 1.2 },
  { at: [-5.0, -1.8], size: 1.3 },
  { at: [-2.6, -3.0], size: 1.2 },
  { at: [10.3, 0.2], size: 1.2 },
  { at: [-8.0, -0.6], size: 1.25 },
  { at: [6.4, -2.4], size: 0.72, follow: 0 },
]

/** Ход: выпас `graze` с (от…до), разворот `turn` рад/с, шаг `speed` м/с (× размер), длина шага `stride`
 *  м (× размер) — ноги по пройденному пути; новый пучок — в пределах `roam` м от места, не ближе `hop` м
 *  от текущей точки; голова встаёт/опускается за `head` с; кивок у травы — `nod` Гц. */
const GAIT = { graze: [4, 9] as V2, turn: 2.2, speed: 0.42, stride: 0.5, roam: 1.3, hop: 0.6, head: 0.45, nod: 1.4 }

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

/** Шаг обновления, игровые с; большой кадр ускоренной ночи режется на шаги (не больше `MAX_STEPS`). */
const STEP = 1 / 30
const MAX_STEPS = 12

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}
/** Угол в (−π, π]. */
const wrap = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2
  while (a <= -Math.PI) a += Math.PI * 2
  return a
}

type Mode = "graze" | "turn" | "walk"
type State = { x: number; z: number; yaw: number; mode: Mode; timer: number; tx: number; tz: number; head: number; gait: number; cyc: number }

/** Отара на рассвете. Читает `daylight`, `phase`; на `night` — сброс. Лог `[evt] sheep out <n>`. */
export class SheepFlock extends System<"sheep"> {
  private wool!: InstancedMesh
  private dark!: InstancedMesh
  private st: State[] = []
  private acc = 0
  private t = 0
  private out = false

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
    this.acc = 0
    this.out = false
    this.st = FLOCK.map((s, i) => ({
      x: s.at[0],
      z: s.at[1],
      yaw: hash2(i, 1, 51) * Math.PI * 2,
      mode: "graze" as Mode,
      timer: GAIT.graze[0] + (GAIT.graze[1] - GAIT.graze[0]) * hash2(i, 2, 51),
      tx: s.at[0],
      tz: s.at[1],
      head: 0,
      gait: 0,
      cyc: 0,
    }))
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
    this.acc += clock.dt
    let n = 0
    while (this.acc >= STEP - 1e-6 && n < MAX_STEPS) {
      this.acc -= STEP
      this.t += STEP
      this.st.forEach((s, i) => this.step(s, i))
      n++
    }
    if (n === MAX_STEPS) this.acc = 0
    if (n > 0) this.draw()
  }

  /** Следующий пучок травы: у своего места (ягнёнок — у овцы), не ближе `hop` от текущей точки. */
  private pick(s: State, i: number): void {
    const f = FLOCK[i]
    const home = f.follow !== undefined ? this.st[f.follow] : { x: f.at[0], z: f.at[1] }
    const roam = f.follow !== undefined ? 1.4 : GAIT.roam
    for (let k = 0; k < 6; k++) {
      s.cyc++
      const a = hash2(i, s.cyc, 52) * Math.PI * 2
      const r = roam * Math.sqrt(hash2(i, s.cyc, 53))
      const tx = home.x + Math.sin(a) * r, tz = home.z + Math.cos(a) * r
      if (Math.hypot(tx - s.x, tz - s.z) >= GAIT.hop || k === 5) {
        s.tx = tx
        s.tz = tz
        return
      }
    }
  }

  private step(s: State, i: number): void {
    const size = FLOCK[i].size
    const dt = STEP
    // голова: на выпасе опущена, на развороте и шаге поднята
    const up = s.mode === "graze" ? 0 : 1
    s.head += Math.sign(up - s.head) * Math.min(Math.abs(up - s.head), dt / GAIT.head)
    if (s.mode === "graze") {
      s.timer -= dt
      if (s.timer <= 0) {
        this.pick(s, i)
        s.mode = "turn"
      }
    } else if (s.mode === "turn") {
      const want = Math.atan2(s.tx - s.x, s.tz - s.z)
      const d = wrap(want - s.yaw)
      const k = Math.min(Math.abs(d), GAIT.turn * dt)
      s.yaw = wrap(s.yaw + Math.sign(d) * k)
      // переступает на месте, пока разворачивается
      s.gait += k * 0.25
      if (Math.abs(d) < 0.03 && s.head > 0.8) s.mode = "walk"
    } else {
      const dx = s.tx - s.x, dz = s.tz - s.z
      const dist = Math.hypot(dx, dz)
      const v = GAIT.speed * size * dt
      if (dist <= v) {
        s.x = s.tx
        s.z = s.tz
        s.mode = "graze"
        s.timer = GAIT.graze[0] + (GAIT.graze[1] - GAIT.graze[0]) * hash2(i, s.cyc, 54)
      } else {
        s.x += (dx / dist) * v
        s.z += (dz / dist) * v
        // мягко доворачивает по ходу
        s.yaw = wrap(s.yaw + wrap(Math.atan2(dx, dz) - s.yaw) * Math.min(1, dt * 4))
        s.gait += v / (GAIT.stride * size)
      }
    }
  }

  private draw(): void {
    this.st.forEach((s, i) => {
      const sz = FLOCK[i].size
      const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw)
      // земля под передними и задними ногами — корпус по склону
      const reach = 0.32 * sz
      const yF = headlandY(s.x + sn * reach, s.z + cs * reach)
      const yB = headlandY(s.x - sn * reach, s.z - cs * reach)
      const y0 = Math.max(yF, yB) - 0.04
      const pitch = Math.atan2(yF - yB, 2 * reach)
      const pc = Math.cos(pitch), ps = Math.sin(pitch)
      const ph = s.gait * Math.PI * 2
      const moving = s.mode !== "graze"
      const bob = moving ? 0.03 * Math.abs(Math.sin(ph)) : 0
      const yC = (yF + yB) / 2
      const lift = y0 - yC
      const q = Quat.fromEuler(0, (s.yaw * 180) / Math.PI, 0)
      const w = (lx: number, ly: number, lz: number): [number, number, number] => {
        // наклон по склону вокруг поперечной оси, потом поворот по курсу
        const yy = ly * pc + lz * ps
        const zz = lz * pc - ly * ps
        return [s.x + (lx * cs + zz * sn) * sz, yC + lift * 0.5 + yy * sz, s.z + (-lx * sn + zz * cs) * sz]
      }
      WOOL.forEach((p, j) => {
        this.wool.setAt(i * WOOL.length + j, {
          position: w(p.at[0], p.at[1] + bob, p.at[2]),
          rotation: q,
          scale: p.scale.map((v) => v * sz) as [number, number, number],
        })
      })
      // голова: поднята — 0,78 м, у травы — 0,36 м и кивает
      const h = smooth(s.head)
      const nod = (1 - h) * 0.035 * Math.sin(this.t * GAIT.nod * Math.PI * 2 + i * 1.7)
      const hy = 0.36 + (0.78 - 0.36) * h + nod + bob
      const hz = 0.72 + (0.62 - 0.72) * h
      let k = i * DARK_PER
      this.dark.setAt(k++, { position: w(0, hy, hz), rotation: q, scale: [0.3 * sz, 0.32 * sz, 0.42 * sz] })
      for (const side of [-1, 1])
        this.dark.setAt(k++, { position: w(side * 0.17, hy + 0.08, hz - 0.08), rotation: q, scale: [0.18 * sz, 0.07 * sz, 0.1 * sz] })
      // ноги: диагональные пары вместе, шаг вперёд-назад и чуть вверх у поднятой
      LEGS.forEach(([lx, lz], j) => {
        const p = ph + (j === 0 || j === 3 ? 0 : Math.PI)
        const swing = moving ? 0.07 * Math.sin(p) : 0
        const raise = moving ? 0.04 * Math.max(0, Math.cos(p)) : 0
        this.dark.setAt(k++, { position: w(lx, 0.22 + raise, lz + swing), rotation: q, scale: [0.12 * sz, 0.44 * sz, 0.12 * sz] })
      })
    })
    this.wool.commit()
    this.dark.commit()
  }
}
