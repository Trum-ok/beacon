// Костёр привала. Не стоит вдоль тропы заранее: появляется, когда человек взял телефон, у того места,
// где герой остановится, и гаснет, когда положил. Заглушка из примитивов: камни кругом, шалаш из
// брёвен, угли, огонь/искры/дым частицами, тёплый мерцающий точечный свет.
// Место — `campSpot(d)` от тропы (`trailPoint` / `trailDirection` / `groundHeight`); зажигает и гасит
// герой (`hero.ts`), он знает, где остановится. Камера берёт `campfirePosition()`.
// Логи: `[evt] camp fire x=… z=…`, `[evt] camp relight`, `[evt] camp embers`, `[evt] camp gone`.
import { evt } from "../core/events"
import { distance } from "../core/state"
import { campFocus } from "./shots"
import { groundHeight, onOriginShift, trailDirection, trailPoint } from "./trail"

/** Место привала у тропы. `anchor` — точка тропы, `seat` — где сидит герой, `fire` — центр костра. */
export type CampSpot = { d: number; anchor: Vec3; seat: Vec3; fire: Vec3 }

// близко к месту остановки: от «взял» до «сидит у огня» — ~1,3 с (шаг ~0,8 м), костёр сразу в кадре
const SEAT_SIDE = 0.8 // м — сиденье сбоку от оси тропы (у края утоптанной полосы, TRAIL_WIDTH / 2)
const SEAT_AHEAD = 0.25 // м — и чуть впереди: герой сходит с тропы по диагонали
const FIRE_GAP = 1.0 // м — от сиденья до центра костра (за краем тропы)

const GROW_TIME = 0.55 // с — костёр «вырастает» с отскоком
const DIE_TIME = 3 // с — огонь опадает до углей
const EMBERS_TIME = 40 // с — угли тлеют, потом костёр выгружается
const UNLOAD_BEHIND = 60 // м — или раньше, если герой ушёл так далеко

const LIGHT = 220000 // лм — под дневным солнцем (100 клк) огонь иначе не греет цветом
const LIGHT_RANGE = 6 // м
const FIRE_COLOR = "#ff9440"

const COLORS = {
  stone: "#8d929b",
  stone2: "#a7a3a0",
  log: "#7a4a2b",
  logEnd: "#c98d55",
  ember: "#3a1d12",
}

/** Свечение углей, нит: горит / опадает / тлеет. Материал меняется только на смене ступени. */
const EMBER_NITS = { hot: 2600, warm: 1200, cold: 350 }

let firePos: Vec3 | null = null

/** Центр горящего костра (у земли) или null, если сейчас огня нет. Для плана камеры привала. */
export const campfirePosition = (): Vec3 | null => (firePos ? new Vec3(firePos) : null)

// план камеры привала строится между героем и огнём
campFocus.get = campfirePosition

const onGround = (x: number, z: number): Vec3 => new Vec3(x, groundHeight(x, z), z)

/** Привал на дистанции `d`: сиденье справа от тропы — со стороны дюн, подальше от воды
 *  (`trailOffset` > 0), костёр ещё правее. */
export const campSpot = (d: number): CampSpot => {
  const a = trailPoint(d)
  const f = trailDirection(d)
  const right = new Vec3(-f.z, 0, f.x) // справа по ходу — дюны
  const sx = a.x + right.x * SEAT_SIDE + f.x * SEAT_AHEAD
  const sz = a.z + right.z * SEAT_SIDE + f.z * SEAT_AHEAD
  return {
    d,
    anchor: onGround(a.x, a.z),
    seat: onGround(sx, sz),
    fire: onGround(sx + right.x * FIRE_GAP, sz + right.z * FIRE_GAP),
  }
}

type Phase = "none" | "burning" | "dying" | "embers"

const backOut = (x: number): number => {
  const c = 2.2
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2)
}

export class Campfire extends System<"campfire"> {
  private root!: Node // у земли в центре костра
  private body!: Node // камни + брёвна, «вырастают» при появлении
  private flames!: Particles
  private core!: Particles
  private sparks!: Particles
  private smoke!: Particles
  private glow!: Light
  private ember!: Mesh

  private phase: Phase = "none"
  private age = 0 // с в текущей фазе (реальные)
  private time = 0
  private heat = 0 // 0 — холодный, 1 — горит в полную силу; огонь и свет — от него
  private spotD = 0
  private attached = false
  private center = new Vec3(0, 0, 0) // где стоит костёр, координаты сцены
  private fx: Node[] = []
  private unshift: (() => void) | null = null
  private emberLevel: keyof typeof EMBER_NITS | "" = ""

  onAttach(): void {
    this.root = new Node()
    this.root.name = "campfire"
    this.body = new Node()
    this.body.name = "campfire-body"
    const lit = (color: string, roughness = 0.85) => Material.lit({ color, roughness })

    // камни кругом: сплюснутые шары двух оттенков, чуть разного размера
    const STONES = 9
    for (let i = 0; i < STONES; i++) {
      const a = (i / STONES) * Math.PI * 2 + 0.3
      const r = 0.44 + 0.03 * Math.sin(i * 2.3)
      const s = 0.1 + 0.025 * Math.sin(i * 1.7 + 1)
      this.body.add(
        Mesh.sphere({
          radius: s,
          widthSegments: 8,
          heightSegments: 6,
          position: [Math.sin(a) * r, s * 0.45, Math.cos(a) * r],
          scale: [1.25, 0.7, 1.1],
          eulerAngles: [0, (a * 180) / Math.PI, 0],
          material: lit(i % 3 === 0 ? COLORS.stone2 : COLORS.stone),
          castShadows: true,
        }),
      )
    }
    // шалаш из четырёх брёвен, верхушки сходятся над углями
    const LOGS = 4
    for (let i = 0; i < LOGS; i++) {
      const spoke = new Node()
      spoke.eulerAngles = [0, (i / LOGS) * 360 + 20, 0]
      spoke.add(
        Mesh.cylinder({
          radius: 0.055,
          edges: 7,
          position: [0, 0.2, 0.14],
          eulerAngles: [-38, 0, 0],
          scale: [1, 0.5, 1],
          material: lit(COLORS.log),
          castShadows: true,
        }),
      )
      this.body.add(spoke)
    }
    // два бревна лежат крест-накрест под шалашом
    for (const yaw of [35, -55]) {
      this.body.add(
        Mesh.cylinder({
          radius: 0.06,
          edges: 7,
          position: [0, 0.06, 0],
          eulerAngles: [90, yaw, 0],
          scale: [1, 0.62, 1],
          material: lit(COLORS.log),
        }),
      )
    }
    // угли: тёмная лепёшка со своим свечением (гаснет вместе с огнём)
    this.ember = Mesh.sphere({
      name: "campfire-ember",
      radius: 0.24,
      widthSegments: 10,
      heightSegments: 6,
      position: [0, 0.02, 0],
      scale: [1, 0.25, 1],
    })
    this.body.add(this.ember)

    // огонь: оранжевые языки + жёлтое ядро; alpha, не add — днём на песке аддитив выгорает в белое
    this.flames = new Particles({
      blend: "alpha",
      emissive: 0.3,
      rate: 0,
      maxParticles: 260,
      shape: { type: "circle", center: [0, 0.08, 0], radius: 0.16 },
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.55, max: 1.0 }, spread: 0.25 },
      acceleration: [0, 0.6, 0],
      drag: 0.6,
      lifetime: { min: 0.45, max: 0.85 },
      size: curve({ min: 0.42, max: 0.58 }).from(0.6).via(0.25, 1).to(0.2),
      color: colorCurve("#ffffff").from("#ffc23a").via(0.45, "#ff5a14").to("#c01800"),
      opacity: curve(1).fade(0.08, 0.45),
      noise: { strength: 0.25, frequency: 2, speed: 1.5, ramp: 1 },
    })
    this.core = new Particles({
      blend: "alpha",
      emissive: 0.6,
      order: 1, // ядро поверх языков
      rate: 0,
      maxParticles: 120,
      shape: { type: "circle", center: [0, 0.1, 0], radius: 0.08 },
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.4, max: 0.7 }, spread: 0.15 },
      lifetime: { min: 0.3, max: 0.5 },
      size: curve({ min: 0.18, max: 0.26 }).to(0.3),
      color: colorCurve("#ffffff").from("#fff3a0").to("#ffb020"),
      opacity: curve(1).fade(0.1, 0.5),
    })
    // искры: тонкие штрихи вверх, кружат и гаснут
    this.sparks = new Particles({
      blend: "add",
      render: "stretch",
      stretch: 0.06,
      emissive: 0.8,
      rate: 0,
      maxParticles: 200,
      shape: { type: "circle", center: [0, 0.25, 0], radius: 0.12 },
      startVelocity: { dir: [0, 1, 0], speed: { min: 1.2, max: 2.6 }, spread: 0.45 },
      acceleration: [0, 0.4, 0],
      drag: 0.9,
      lifetime: { min: 0.9, max: 1.8 },
      size: curve(0.035).to(0.2),
      color: colorCurve("#ffffff").from("#ffd77a").via(0.6, "#ff7a2a").to("#ff3a00"),
      noise: { strength: 0.7, frequency: 1.5, speed: 1, ramp: 1 },
    })
    // дымок: редкий, светлый, лениво поднимается — читается и днём
    this.smoke = new Particles({
      rate: 0,
      maxParticles: 60,
      shape: { type: "circle", center: [0, 0.6, 0], radius: 0.1 },
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.35, max: 0.55 }, spread: 0.2 },
      acceleration: [0.08, 0, 0],
      lifetime: { min: 2.5, max: 3.5 },
      size: curve({ min: 0.3, max: 0.4 }).to(4),
      color: "#d9d4cc",
      opacity: curve(0.22).fade(0.15, 0.6),
      noise: { strength: 0.5, frequency: 0.6, speed: 0.4, ramp: 1 },
    })

    this.glow = Light.point({ intensity: 0, color: FIRE_COLOR, range: LIGHT_RANGE, baked: false })

    // частицы и свет — прямо в сцену, не детьми root: на desktop-хосте (2.2.8) Particles внутри
    // узла не рисуются (проверено стендом), поэтому их позиции ведёт `place()`
    this.root.add(this.body)
    this.fx = [this.flames, this.core, this.sparks, this.smoke, this.glow]
    this.unshift = onOriginShift((dx, dz) => {
      if (this.phase === "none") return
      const c = this.center
      this.place(new Vec3(c.x + dx, c.y, c.z + dz))
      if (firePos) firePos = new Vec3(this.center)
    })
  }

  onDetach(): void {
    this.unshift?.()
    if (this.attached) this.unload()
  }

  /** Поставить костёр (узел с камнями и эмиттеры) в точку сцены `p` у земли. */
  private place(p: Vec3): void {
    this.center = new Vec3(p)
    this.root.position = [p.x, p.y, p.z]
    for (const fx of this.fx) if (fx !== this.glow) fx.position = [p.x, p.y, p.z]
    this.glow.position = [p.x, p.y + 0.55, p.z]
  }

  /** Огонь сейчас есть (горит или опадает) — то, что видит человек. */
  get lit(): boolean { return this.phase === "burning" }

  /** Разжечь костёр на месте `spot`. Тот же костёр ещё тлеет — раздуть его, а не ставить новый. */
  ignite(spot: CampSpot): void {
    const p = spot.fire
    const here = this.attached
      && Math.hypot(p.x - this.center.x, p.z - this.center.z) < 0.5
    this.spotD = spot.d
    firePos = new Vec3(p)
    if (here && this.phase === "burning") return
    if (here) {
      this.phase = "burning"
      this.age = GROW_TIME // не «вырастает» заново, только вспыхивает
      this.setEmber("hot")
      this.sparks.spawn(25)
      evt("camp", "relight")
      return
    }
    this.place(p)
    if (!this.attached) {
      this.scene.add(this.root, ...this.fx)
      this.attached = true
    }
    this.phase = "burning"
    this.age = 0
    this.heat = 0
    this.body.scale = [0.01, 0.01, 0.01]
    this.setEmber("hot")
    this.sparks.spawn(40)
    evt("camp", `fire x=${p.x.toFixed(2)} z=${p.z.toFixed(2)}`)
  }

  /** Человек положил телефон: огонь опадает до углей, потом костёр выгружается сам. */
  douse(): void {
    if (this.phase !== "burning") return
    this.phase = "dying"
    this.age = 0
    firePos = null
    evt("camp", "embers")
  }

  /** Сразу убрать (сброс сессии). */
  clear(): void {
    if (this.phase === "none") return
    this.unload()
  }

  update(dt: number): void {
    if (this.phase === "none") return
    this.time += dt
    this.age += dt

    if (this.phase === "burning") {
      this.heat = Math.min(1, this.heat + dt / 0.8)
      const g = Math.min(1, this.age / GROW_TIME)
      const s = Math.max(0.01, backOut(g))
      this.body.scale = [s, s, s]
    } else if (this.phase === "dying") {
      this.heat = Math.max(0, this.heat - dt / DIE_TIME)
      if (this.heat < 0.5) this.setEmber("warm")
      if (this.heat === 0) {
        this.setEmber("cold")
        this.phase = "embers"
        this.age = 0
      }
    }
    // угли дотлели или герой ушёл далеко — выгрузить
    const far = Math.abs(distance.value - this.spotD) > UNLOAD_BEHIND
    if ((this.phase === "embers" && this.age > EMBERS_TIME) || (this.phase !== "burning" && far)) {
      this.unload()
      return
    }

    // мерцание: сумма несоизмеримых синусов — живое, но без рывков
    const tt = this.time
    const flicker = 0.82 + 0.1 * Math.sin(tt * 11.3) + 0.06 * Math.sin(tt * 6.7 + 1.3) + 0.05 * Math.sin(tt * 23.1 + 0.4)
    const h = this.heat
    // в первые полсекунды — вспышка, чтобы появление костра читалось сразу
    const flare = this.phase === "burning" ? 1 + 0.9 * Math.max(0, 1 - this.age / 0.6) : 1
    const smolder = this.phase === "embers" ? 0.12 + 0.05 * Math.sin(tt * 1.3) : 0
    this.glow.intensity = LIGHT * (h * flicker * flare + smolder * 0.3)
    const c = this.center
    this.glow.position = [c.x + 0.04 * Math.sin(tt * 5.1), c.y + 0.55 + 0.05 * Math.sin(tt * 7.9), c.z + 0.04 * Math.cos(tt * 4.3)]
    this.flames.rate = 75 * h
    this.core.rate = 40 * h
    this.sparks.rate = 7 * h * flicker
    this.smoke.rate = 1.5 + 2.5 * h
  }

  private setEmber(level: keyof typeof EMBER_NITS): void {
    if (this.emberLevel === level) return
    this.emberLevel = level
    this.ember.material = Material.lit({
      color: COLORS.ember,
      roughness: 1,
      emissive: "#ff5a1f",
      emissiveNits: EMBER_NITS[level],
    })
  }

  private unload(): void {
    if (this.attached) for (const n of [this.root, ...this.fx]) this.scene.remove(n)
    this.attached = false
    this.phase = "none"
    this.heat = 0
    this.glow.intensity = 0
    firePos = null
    evt("camp", "gone")
  }
}
