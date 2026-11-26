// Костёр привала. Не стоит вдоль тропы заранее: появляется, когда человек взял телефон, у того места,
// где герой остановится, и гаснет, когда положил. Заглушка из примитивов: камни кругом, шалаш из
// брёвен, угли, огонь/искры/дым частицами, тёплый мерцающий точечный свет.
// Место — `campSpot(d)` от тропы (`trailPoint` / `trailDirection` / `groundHeight`); зажигает и гасит
// герой (`hero.ts`), он знает, где остановится. Камера берёт `campfirePosition()`.
// Логи: `[evt] camp fire x=… z=…`, `[evt] camp relight`, `[evt] camp embers`, `[evt] camp gone`.
//
// Ветка (#38): по `bus "toss"` (тап по огню — `fireHit`; кнопки нет, костёр и есть кнопка) из-под
// нижнего края кадра под пальцем, «из руки» человека, вылетает ветка и дугой падает в огонь — настоящим телом физики, если она есть на хосте, иначе
// той же баллистикой вручную. Под костром — невидимое ложе и бортики по кольцу камней: ветка ложится в
// угли и не скатывается в песок (у земли коллайдера нет). Упала — сноп искр, огонь и свет на ~2,6 с
// разгораются, `bus "flare"` (звук и вибрация — у своих областей). В огне ветка темнеет, листик
// сгорает первым, потом она тлеет и оседает в угли — не исчезает разом. Каждая горящая ветка держит
// пламя чуть выше (FUEL). В огне не больше MAX_BRANCHES: следующая подгоняет самую старую — та быстро
// оседает, а не пропадает.
// Логи: `[evt] branch toss n=…`, `[evt] branch land n=…`, `[evt] camp flare`, `[evt] branch burnt n=…`.
import { bus, evt } from "../core/events"
import { distance, fireHit, mode } from "../core/state"
import { campFocus } from "./shots"
import { dusk } from "./world"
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
const LIGHT_RANGE = 8 // м — вечером (`dusk`) свет костра должен доставать до героя и земли вокруг
/** Вечером в лагере огонь ярче во столько раз (поверх мерцания): главный свет кадра. */
const DUSK_BOOST = 2.4
const FIRE_COLOR = "#ff9440"

const COLORS = {
  stone: "#8d929b",
  stone2: "#a7a3a0",
  log: "#7a4a2b",
  logEnd: "#c98d55",
  ember: "#3a1d12",
}

const TOSS_TIME = 0.8 // с — полёт ветки: лёгкий навес, дугу видно
const TOSS_FROM = [0.74, 0.99] // доля экрана — откуда вылетает без точки касания: снизу справа, где рука
const TOSS_UNDER = 0.08 // доля ширины — с тапа: из-под нижнего края чуть правее пальца (рука под ним)
const TOSS_DEPTH = 2.4 // м от камеры по этому лучу
const GRAVITY = 9.81
const BURN_TIME = 7 // с — ветка в огне от падения до конца
const SINK_TIME = 2.5 // с — последние: тлеет, оседает в угли и истончается
const HURRY_TIME = 0.8 // с — так быстро оседает самая старая, когда в огне уже MAX_BRANCHES
const SETTLE_TIME = 0.9 // с после падения — физика укладывает ветку, дальше её ведёт костёр
const FLARE_TIME = 2.6 // с — вспышка от ветки спадает
const FUEL = 0.09 // каждая горящая ветка — столько постоянной «вспышки» (до FUEL_MAX)
const FUEL_MAX = 0.45
const MAX_BRANCHES = 6
// тап по огню — цилиндр вокруг оси костра. В ландшафте 844×390 на плане привала (огонь в ~5,2 м,
// fov 42°) 1 м ≈ 100 pt: радиус 0,6 м ≈ ±60 pt — кнопки нет, костёр и есть кнопка, поэтому зона
// касания заметно шире кольца камней и выше пламени; герой (сиденье в 1 м от огня) и всё правее —
// уже «положил»
const HIT_RADIUS = 0.6 // м — по горизонтали от центра костра
const HIT_LOW = -0.3 // м — и по высоте от земли: камни …
const HIT_HIGH = 1.4 // … и языки пламени с запасом
const SETTLED = 0.9 // с после «сел» — камера на плане привала (переход 2,2 с, садится на ~1,3 с)

type Branch = {
  n: number
  node: Node
  stick: Mesh
  twig: Mesh
  leaf: Mesh
  age: number // с с броска
  burn: number // с с падения, −1 — ещё летит
  sinkAt: number // с с падения — когда начинает оседать
  sinkDur: number
  rest: Vec3 | null // где улеглась (снимается, когда начинает оседать)
  from: Vec3
  v: Vec3 // начальная скорость
  spin: Vec3 // °/с
  phys: boolean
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
  private smokeEve = false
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
  private burst!: Particles // сноп искр от ветки
  private bed: Node[] = [] // невидимое ложе и бортики под ветки
  private branches: Branch[] = []
  private tossed = 0
  private boost = 0 // 1 → 0 — вспышка от ветки
  private roaring = false // огонь сейчас поднят вспышкой (скорость языков)
  private seatedAt = -1 // `time`, когда герой сел у огня (`bus "sit"`); −1 — не сидит
  private mats!: { bark: Material; bark2: Material; leaf: Material; scorch: Material; char: Material }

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

    // сноп от ветки: искры веером вверх и в стороны, крупнее и быстрее обычных
    this.burst = new Particles({
      blend: "add",
      render: "stretch",
      stretch: 0.08,
      emissive: 1,
      rate: 0,
      maxParticles: 240,
      shape: { type: "circle", center: [0, 0.2, 0], radius: 0.18 },
      startVelocity: { dir: [0, 1, 0], speed: { min: 2.2, max: 4.6 }, spread: 0.8 },
      acceleration: [0, -1.2, 0],
      drag: 1.1,
      lifetime: { min: 0.6, max: 1.4 },
      size: curve(0.05).to(0.3),
      color: colorCurve("#ffffff").from("#fff0b0").via(0.4, "#ffae3a").to("#ff4a00"),
      noise: { strength: 0.9, frequency: 1.8, speed: 1.2, ramp: 1 },
    })

    this.mats = {
      bark: Material.lit({ color: COLORS.log, roughness: 0.9 }),
      bark2: Material.lit({ color: "#8f5a33", roughness: 0.9 }),
      leaf: Material.lit({ color: "#7fb24a", roughness: 0.8 }),
      scorch: Material.lit({ color: "#3b2416", roughness: 1 }),
      char: Material.lit({ color: "#2a140c", roughness: 1, emissive: "#ff6a20", emissiveNits: 1800 }),
    }

    this.glow = Light.point({ intensity: 0, color: FIRE_COLOR, range: LIGHT_RANGE, baked: false })

    // частицы и свет — прямо в сцену, не детьми root: на desktop-хосте (2.2.8) Particles внутри
    // узла не рисуются (проверено стендом), поэтому их позиции ведёт `place()`
    this.root.add(this.body)
    this.fx = [this.flames, this.core, this.sparks, this.smoke, this.burst, this.glow]
    // ложе под ветки: плита в углях + четыре бортика по кольцу камней (статика, невидимо)
    if (Physics.supported) {
      const slab = (hx: number, hy: number, hz: number): Node => {
        const n = new Node()
        n.name = "campfire-bed"
        return n.aspect(Shape, { box: [hx, hy, hz], raycast: false }).aspect(Physics, { motion: "static", friction: 0.9 })
      }
      this.bed = [slab(0.5, 0.06, 0.5), slab(0.05, 0.14, 0.5), slab(0.05, 0.14, 0.5), slab(0.5, 0.14, 0.05), slab(0.5, 0.14, 0.05)]
    }

    fireHit.test = (x, y) => this.hits(x, y)
    bus.on("toss", (x) => this.toss(x))
    // тап по огню ловим, только когда герой сидит и камера долетела (SETTLED с): пока она летит на
    // план привала, огонь проплывает по экрану — тап там значит «положил», а не «ветку»
    bus.on("sit", (s) => { this.seatedAt = s ? this.time : -1 })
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
    const BED = [[0, 0.02, 0], [0.5, 0.1, 0], [-0.5, 0.1, 0], [0, 0.1, 0.5], [0, 0.1, -0.5]]
    this.bed.forEach((n, i) => { n.position = [p.x + BED[i][0], p.y + BED[i][1], p.z + BED[i][2]] })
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
      this.scene.add(this.root, ...this.fx, ...this.bed)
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
    // ветка: огонь поднимается и плавно опадает (квадрат — быстрый пик, долгий хвост)
    this.boost = Math.max(0, this.boost - dt / FLARE_TIME)
    const b = Math.max(this.boost * this.boost, Math.min(FUEL_MAX, FUEL * this.burning()))
    this.glow.intensity = LIGHT * (1 + DUSK_BOOST * dusk.w) * (h * flicker * flare * (1 + 2 * b) + smolder * 0.3)
    const c = this.center
    this.glow.position = [c.x + 0.04 * Math.sin(tt * 5.1), c.y + 0.55 + 0.05 * Math.sin(tt * 7.9), c.z + 0.04 * Math.cos(tt * 4.3)]
    this.flames.rate = 75 * h * (1 + 2.2 * b)
    this.core.rate = 40 * h * (1 + 2 * b)
    this.sparks.rate = 7 * h * flicker * (1 + 6 * b)
    this.smoke.rate = 1.5 + 2.5 * h + 5 * b
    // вечером светлый дым светится в сумерках — темнее и прозрачнее (меняется только на пороге)
    const eve = dusk.w > 0.5
    if (eve !== this.smokeEve) {
      this.smokeEve = eve
      this.smoke.color = eve ? "#6e625c" : "#d9d4cc"
      this.smoke.opacity = curve(eve ? 0.09 : 0.22).fade(0.15, 0.6)
    }
    this.roar(b > 0.12)
    this.updateBranches(dt)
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

  /** Тап (x, y) по экрану попадает в костёр: луч из камеры проходит у его оси (цилиндр вокруг огня). */
  private hits(x: number, y: number): boolean {
    if (this.phase !== "burning" || this.seatedAt < 0 || this.time - this.seatedAt < SETTLED) return false
    const ray = this.scene.camera.getRay(x, y)
    const o = ray.origin
    const d = ray.dir
    const c = this.center
    const hh = d.x * d.x + d.z * d.z
    if (hh < 1e-6) return false
    const t = ((c.x - o.x) * d.x + (c.z - o.z) * d.z) / hh // ближайшая к оси точка луча по горизонтали
    if (t <= 0) return false
    const px = o.x + d.x * t - c.x
    const pz = o.z + d.z * t - c.z
    const py = o.y + d.y * t - c.y
    return Math.hypot(px, pz) < HIT_RADIUS && py > HIT_LOW && py < HIT_HIGH
  }

  /** Ветка: палка, сучок, листик — те же тёплые цвета, что у брёвен костра. Длина ~0,42 м вдоль X. */
  private makeBranch(): { node: Node; stick: Mesh; twig: Mesh; leaf: Mesh } {
    const node = new Node()
    node.name = "branch"
    const stick = Mesh.cylinder({
      radius: 0.03,
      edges: 6,
      eulerAngles: [0, 0, 90],
      scale: [1, 0.42, 1],
      material: this.mats.bark,
      castShadows: true,
    })
    const twig = Mesh.cylinder({
      radius: 0.016,
      edges: 5,
      position: [0.07, 0.05, 0],
      eulerAngles: [0, 0, -50],
      scale: [1, 0.16, 1],
      material: this.mats.bark2,
    })
    const leaf = Mesh.sphere({
      radius: 0.045,
      widthSegments: 6,
      heightSegments: 4,
      position: [0.14, 0.11, 0],
      scale: [1.5, 0.35, 0.9],
      eulerAngles: [0, 20, 30],
      material: this.mats.leaf,
    })
    node.add(stick, twig, leaf)
    return { node, stick, twig, leaf }
  }

  /** Бросок по `bus "toss"`: только пока огонь горит на привале. */
  private toss(x?: number): void {
    if (this.phase !== "burning" || mode.value !== "camp") return
    const cam = this.scene.camera
    const [w, h] = cam.displaySize
    if (!w || !h) return
    if (this.branches.length >= MAX_BRANCHES) this.hurry()
    const n = ++this.tossed
    const fx = x === undefined ? w * TOSS_FROM[0] : Math.min(w * 0.95, x + w * TOSS_UNDER)
    const from = cam.getRay(fx, h * TOSS_FROM[1]).getPoint(TOSS_DEPTH)
    // в угли, каждый раз чуть в другое место — ветки ложатся вразнобой
    const a = n * 2.4
    const c = this.center
    const to = new Vec3(c.x + 0.09 * Math.cos(a), c.y + 0.2, c.z + 0.09 * Math.sin(a))
    const T = TOSS_TIME
    const v = new Vec3((to.x - from.x) / T, (to.y - from.y) / T + 0.5 * GRAVITY * T, (to.z - from.z) / T)
    // кувырок через себя поперёк полёта + немного вокруг вертикали
    const hl = Math.hypot(v.x, v.z) || 1
    const spin = new Vec3((v.z / hl) * 560, 120 * (n % 2 ? 1 : -1), (-v.x / hl) * 560)

    const { node, stick, twig, leaf } = this.makeBranch()
    node.position = [from.x, from.y, from.z]
    node.eulerAngles = [0, (a * 180) / Math.PI, 20]
    const phys = this.bed.length > 0
    const br: Branch = {
      n, node, stick, twig, leaf, age: 0, burn: -1, sinkAt: BURN_TIME - SINK_TIME, sinkDur: SINK_TIME, rest: null, from, v, spin, phys,
    }
    if (phys) {
      const body = node.aspect(Shape, { box: [0.21, 0.035, 0.035], raycast: false }).aspect(Physics, { mass: 0.4, friction: 0.8 })
      node.addEventListener("enter", (other: Node) => {
        if (br.burn < 0 && other.name === "campfire-bed") this.land(br)
      })
      this.scene.add(node)
      body.physics.velocity = [v.x, v.y, v.z]
      body.physics.angularVelocity = [spin.x, spin.y, spin.z]
    } else this.scene.add(node)
    this.branches.push(br)
    evt("branch", `toss n=${n}`)
  }

  private land(br: Branch): void {
    br.burn = 0
    this.boost = 1
    this.burst.spawn(110)
    this.sparks.spawn(30)
    evt("branch", `land n=${br.n}`)
    evt("camp", "flare")
    bus.emit("flare")
  }

  private updateBranches(dt: number): void {
    const c = this.center
    for (const br of [...this.branches]) {
      br.age += dt
      if (br.burn < 0) {
        if (br.phys) {
          // страховка, если контакт не пришёл: долетела до огня — считаем, что упала
          const p = br.node.position
          const near = Math.hypot(p.x - c.x, p.z - c.z) < 0.5 && p.y < c.y + 0.3
          if (br.age > TOSS_TIME * 0.7 && near) this.land(br)
          else if (br.age > 3) this.dropBranch(br) // улетела мимо — убрать молча
        } else {
          const t = Math.min(br.age, TOSS_TIME)
          br.node.position = [
            br.from.x + br.v.x * t,
            br.from.y + br.v.y * t - 0.5 * GRAVITY * t * t,
            br.from.z + br.v.z * t,
          ]
          const e = br.node.eulerAngles
          br.node.eulerAngles = [e.x + br.spin.x * dt, e.y + br.spin.y * dt, e.z + br.spin.z * dt]
          if (br.age >= TOSS_TIME) this.land(br)
        }
        continue
      }
      const was = br.burn
      br.burn += dt
      const at = (t: number): boolean => was < t && br.burn >= t
      if (at(0.35)) br.stick.material = br.twig.material = this.mats.scorch // занялась
      if (at(0.5)) br.leaf.scale = [0.01, 0.01, 0.01] // листик сгорел первым
      if (at(1.4)) br.stick.material = br.twig.material = this.mats.char // тлеет
      if (br.phys && br.burn >= Math.min(SETTLE_TIME, br.sinkAt)) this.unphys(br)
      if (br.burn >= br.sinkAt) {
        if (!br.rest) {
          this.unphys(br)
          const p = br.node.position
          br.rest = new Vec3(p.x, p.y, p.z)
        }
        // оседает в угли: вниз и тоньше, к концу — почти точка
        const g = Math.min(1, (br.burn - br.sinkAt) / br.sinkDur)
        const e = g * g * (3 - 2 * g)
        const r = br.rest
        br.node.position = [r.x, r.y - 0.12 * e, r.z]
        const sc = Math.max(0.01, 1 - 0.95 * e)
        br.node.scale = [sc, Math.max(0.01, 1 - 0.7 * e), sc]
        if (g >= 1) {
          evt("branch", `burnt n=${br.n}`)
          this.dropBranch(br)
        }
      }
    }
  }

  /** Сколько веток сейчас в огне (упали и ещё не осели до конца). */
  private burning(): number {
    let n = 0
    for (const br of this.branches) if (br.burn >= 0 && br.burn < br.sinkAt) n++
    return n
  }

  /** Огонь полон: самая старая ветка быстро оседает (вместо того чтобы пропасть). */
  private hurry(): void {
    const old = this.branches.find((br) => br.burn >= 0 && br.burn < br.sinkAt)
    if (!old) {
      const flying = this.branches[0]
      if (flying) this.dropBranch(flying)
      return
    }
    old.sinkAt = old.burn
    old.sinkDur = HURRY_TIME
  }

  /** Ветка улеглась: дальше её ведёт костёр, а не физика (иначе оседать сквозь ложе нельзя). */
  private unphys(br: Branch): void {
    if (!br.phys) return
    br.phys = false
    br.node.removeAspect(Physics)
    br.node.removeAspect(Shape)
  }

  /** Поднять / опустить языки пламени на время вспышки (две записи на ветку, не каждый кадр). */
  private roar(on: boolean): void {
    if (this.roaring === on) return
    this.roaring = on
    this.flames.startVelocity = { dir: [0, 1, 0], speed: on ? { min: 0.9, max: 1.7 } : { min: 0.55, max: 1.0 }, spread: 0.25 }
  }

  private dropBranch(br: Branch): void {
    const i = this.branches.indexOf(br)
    if (i >= 0) this.branches.splice(i, 1)
    this.scene.remove(br.node)
  }

  private unload(): void {
    for (const br of [...this.branches]) this.dropBranch(br)
    this.boost = 0
    this.roar(false)
    if (this.attached) for (const n of [this.root, ...this.fx, ...this.bed]) this.scene.remove(n)
    this.attached = false
    this.phase = "none"
    this.heat = 0
    this.glow.intensity = 0
    firePos = null
    evt("camp", "gone")
  }
}
