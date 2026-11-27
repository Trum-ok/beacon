// Чайки над заливом: стайка кружит над водой в тихий вечер и на рассвете, с туманом и дождём улетает
// вверх и к горизонту, в шторм их нет. Чайка в луче высветляется, вспархивает (машет чаще, набирает
// высоту) и вскрикивает — событие `gull` на шину, звук — `audio/cues.ts`.
// Форма — простая: тельце-капля и два крыла-пластины на шарнирах (машут по `eulerAngles`), одна
// геометрия на все, без теней. Полёт — круги по сиду и игровым часам: тот же сид → те же чайки.
import { clock } from "../core/clock"
import { beamRadius } from "../core/controls"
import { bus, evt, type Stage } from "../core/events"
import { glass, lamp, phase, spot, stage } from "../core/state"
import { rng } from "./bay"

/** Параметры стайки. */
export const GULLS = {
  /** Сколько чаек всего (больше на заливе не бывает). */
  max: 6,
  /** Сколько над заливом на каждом этапе; лишние улетают, недостающие прилетают. */
  perStage: { calm: 5, fog: 2, rain: 1, storm: 0, dawn: 6 } as Record<Stage, number>,
  /** Центры кругов: X и Z над серединой залива (под лучом, не у горизонта). */
  x: [-18, 18],
  z: [-24, -46],
  /** Радиус круга, м, и высота полёта над водой, м. */
  radius: [5, 10],
  height: [5, 8],
  /** Скорость полёта, м/с. */
  speed: [3.2, 4.6],
  /** Размах крыла, м (стилизация: крупнее настоящей — силуэт читается с маяка). */
  span: 4.2,
  /** Улёт / прилёт, доля в секунду (1 / время перелёта). */
  leave: 0.22,
  /** В луче: радиус пятна × это — «чайка в луче» (только ночью: до старта луч не отзывается); вспорхнуть — на столько метров вверх, за столько с. */
  litRadius: 1.1,
  startleRise: 1.6,
  startleTime: 1.6,
  /** Одна чайка вскрикивает не чаще раза в столько игровых секунд. */
  cryGap: 4,
}

const LOOK = {
  /** Белёсая чайка ночью: светлее воды, чуть светится — читается на синем. */
  body: "#e6edf7",
  glow: "#2c3a58",
  /** В луче — тёплая белая, как сам свет (bloom её подсвечивает). */
  lit: "#fff1cf",
}

type Gull = {
  node: Node
  wings: Node[]
  parts: Mesh[]
  cx: number
  cz: number
  r: number
  y: number
  /** Угловая скорость, рад/с (знак — направление круга), и фаза на круге. */
  w: number
  a0: number
  /** Фазы машущих рывков и покачивания. */
  flapPhase: number
  bob: number
  /** Куда улетает: точка над горизонтом. */
  ex: number
  ez: number
  /** 0 — над заливом, 1 — улетела (скрыта). */
  away: number
  lit: boolean
  /** Вспорхнула: 1 → 0 за `startleTime`. */
  startle: number
  cryAt: number
}

/** Шаг обновления чаек, игровые с (накопитель `acc`). */
const GULL_STEP = 1 / 30
const deg = (r: number): number => (r * 180) / Math.PI
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const range = (r: () => number, [a, b]: number[]): number => lerp(a, b, r())
const smooth = (t: number): number => t * t * (3 - 2 * t)

/** Чайки над заливом. Читает `stage`, `spot`, `lamp`, `seed` (через событие `night`); шлёт `gull`.
 *  Подключает `src/boot.ts` после `Weather`. */
export class Gulls extends System<"gulls"> {
  private gulls: Gull[] = []
  private mats!: { body: Material; lit: Material }
  private want = GULLS.perStage.calm
  private t = 0
  private acc = 0

  protected onAttach(): void {
    this.mats = {
      body: Material.lit({ color: LOOK.body, roughness: 0.9, emissive: LOOK.glow, doubleSided: true }),
      lit: Material.unlit({ color: LOOK.lit, doubleSided: true }),
    }
    for (let i = 0; i < GULLS.max; i++) this.gulls.push(this.build(i))
    this.reset(1, true)
    bus.on("night", (s) => this.reset(s, false))
    bus.on("stage", (s) => this.setWant(GULLS.perStage[s]))
  }

  private build(i: number): Gull {
    const node = new Node()
    node.name = "gull-" + i
    const s = 1.5 // крыло под размах 3 м; весь узел масштабируется до `GULLS.span`
    const body = Mesh.sphere({ name: "gull-body", radius: 0.2, scale: [0.75, 0.6, 1.9], material: this.mats.body, castShadows: false })
    const parts: Mesh[] = [body]
    const wings: Node[] = []
    for (const side of [-1, 1]) {
      const hinge = new Node()
      hinge.position = [0.1 * side, 0.03, 0.04]
      // крыло: внутренняя часть шире, кончик уже и чуть назад — силуэт «галочкой»
      const inner = Mesh.box({ name: "gull-wing", position: [side * s * 0.3, 0, 0], scale: [s * 0.6, 0.04, 0.42], material: this.mats.body, castShadows: false })
      const tip = Mesh.box({ name: "gull-wing", position: [side * s * 0.78, 0, -0.1], scale: [s * 0.44, 0.03, 0.26], material: this.mats.body, castShadows: false })
      tip.eulerAngles = [0, 14 * side, 0]
      hinge.add(inner, tip)
      parts.push(inner, tip)
      wings.push(hinge)
    }
    const tail = Mesh.box({ name: "gull-tail", position: [0, 0, -0.42], scale: [0.26, 0.03, 0.3], material: this.mats.body, castShadows: false })
    parts.push(tail)
    node.add(body, tail, ...wings)
    const k = GULLS.span / 3
    node.scale = [k, k, k]
    this.scene.add(node)
    return {
      node, wings, parts,
      cx: 0, cz: 0, r: 0, y: 0, w: 0, a0: 0, flapPhase: 0, bob: 0, ex: 0, ez: 0,
      away: 1, lit: false, startle: 0, cryAt: -99,
    }
  }

  /** Новая ночь: круги чаек — по сиду; `first` — до старта (вступление): стайка уже над заливом. */
  private reset(seed: number, first: boolean): void {
    const r = rng(seed * 92821 + 5)
    this.gulls.forEach((g, i) => {
      g.cx = range(r, GULLS.x)
      g.cz = range(r, GULLS.z)
      g.r = range(r, GULLS.radius)
      g.y = range(r, GULLS.height)
      g.w = (range(r, GULLS.speed) / g.r) * (r() < 0.5 ? -1 : 1)
      g.a0 = r() * Math.PI * 2
      g.flapPhase = r() * 10
      g.bob = r() * Math.PI * 2
      const side = g.cx < 0 ? -1 : 1
      g.ex = g.cx + side * (30 + 15 * r())
      g.ez = g.cz - 25 - 15 * r()
      g.lit = false
      g.startle = 0
      g.cryAt = -99
      g.away = i < GULLS.perStage.calm ? 0 : 1
      this.paint(g, false)
    })
    this.t = 0
    this.acc = 0
    this.want = -1
    this.setWant(GULLS.perStage[first ? "calm" : stage.value])
  }

  private setWant(n: number): void {
    if (n === this.want) return
    this.want = n
    evt("gulls", "n=" + n)
  }

  private paint(g: Gull, lit: boolean): void {
    const m = lit ? this.mats.lit : this.mats.body
    for (const p of g.parts) p.material = m
  }

  update(): void {
    // 30 Гц игрового времени, как вода: полёт плавный, а трансформов вдвое меньше при 60 FPS
    // (дешевле на телефоне и в headless); при 30 FPS — каждый кадр
    this.acc += clock.dt
    if (this.acc < GULL_STEP - 1e-6) return
    const dt = this.acc
    this.acc = 0
    this.t += dt
    const sp = spot.value
    const litR = beamRadius(lamp.value, glass.value) * GULLS.litRadius
    this.gulls.forEach((g, i) => {
      // прилёт / улёт
      const target = i < this.want ? 0 : 1
      g.away = target > g.away ? Math.min(target, g.away + GULLS.leave * dt) : Math.max(target, g.away - GULLS.leave * dt)
      const hidden = g.away > 0.995
      if (g.node.visible === hidden) g.node.visible = !hidden
      if (hidden) return

      g.startle = Math.max(0, g.startle - dt / GULLS.startleTime)
      const ang = g.a0 + g.w * this.t
      const cx = g.cx + g.r * Math.cos(ang)
      const cz = g.cz + g.r * Math.sin(ang)
      const rise = GULLS.startleRise * Math.sin(Math.PI * smooth(1 - g.startle)) * (g.startle > 0 ? 1 : 0)
      const cy = g.y + 0.5 * Math.sin(this.t * 0.7 + g.bob) + rise
      const k = smooth(g.away)
      const x = lerp(cx, g.ex, k)
      const z = lerp(cz, g.ez, k)
      const y = cy + 18 * k
      g.node.position = [x, y, z]

      // курс — по касательной к кругу (уходя — к точке улёта), крен внутрь круга
      const tx = -Math.sin(ang) * Math.sign(g.w)
      const tz = Math.cos(ang) * Math.sign(g.w)
      const hx = lerp(tx, g.ex - cx, k * 0.9)
      const hz = lerp(tz, g.ez - cz, k * 0.9)
      const bank = -Math.sign(g.w) * 18 * (1 - k)
      g.node.eulerAngles = [-6 - 14 * k - 10 * g.startle, deg(Math.atan2(hx, hz)), bank]

      // крылья: рывками машет, между ними парит; вспорхнула или улетает — машет часто
      const busy = Math.max(g.startle, k)
      const flapping = busy > 0.05 || Math.sin(this.t * 0.45 + g.flapPhase) > 0.35
      const rate = 8 + 6 * busy
      const flap = flapping ? 32 * Math.sin(this.t * rate + g.flapPhase) : 6 + 3 * Math.sin(this.t * 1.3 + g.bob)
      g.wings[0].eulerAngles = [0, 0, -flap]
      g.wings[1].eulerAngles = [0, 0, flap]

      // в луче: высветлить, вспорхнуть, вскрикнуть
      const lit = phase.value === "night" && k < 0.5 && Math.hypot(x - sp.x, z - sp.z) < litR
      if (lit !== g.lit) {
        g.lit = lit
        this.paint(g, lit)
        if (lit) {
          g.startle = 1
          evt("gull", i, "lit")
          if (clock.now - g.cryAt >= GULLS.cryGap) {
            g.cryAt = clock.now
            bus.emit("gull", i)
          }
        }
      }
    })
  }
}
