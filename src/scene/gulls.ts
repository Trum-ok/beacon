// Чайки над заливом: стайка кружит над водой в тихий вечер и на рассвете, с туманом и дождём улетает
// вверх и к горизонту, в шторм их нет. Чайка в луче высветляется, вспархивает (машет чаще, набирает
// высоту) и вскрикивает — событие `gull` на шину, звук — `audio/cues.ts`.
// Иногда одна чайка подлетает к маяку и садится на поручень наружной галереи (нижняя полоса кадра):
// складывает крылья, сидит, потом улетает обратно к стайке. Чаек мало — это фон, не цель.
// Форма — лофт тела и головы по `GULL_SHAPE` (тот же силуэт, что у чайки пролога, грубее), крыло — широкое
// плечо и узкая кисть с тёмным кончиком на шарнирах (машут по `eulerAngles`), хвост веером, без теней. Полёт и посадки — по сиду и игровым часам: тот же сид → те же чайки.
import { clock } from "../core/clock"
import { beamRadius } from "../core/controls"
import { bus, evt, type Stage } from "../core/events"
import { daylight, glass, lamp, phase, stage } from "../core/state"
import { rng } from "./bay"
import { beamAt } from "./beam"
import { glance, GULL_SHAPE, loft, slab } from "./hero"
import { PERCH } from "./world"

/** Параметры стайки. */
export const GULLS = {
  /** Сколько чаек всего (больше на заливе не бывает). */
  max: 3,
  /** Сколько над заливом на каждом этапе; лишние улетают, недостающие прилетают. */
  perStage: { calm: 2, fog: 1, rain: 0, storm: 0, dawn: 3 } as Record<Stage, number>,
  /** Центры кругов: X и Z над серединой залива (под лучом, не у горизонта). */
  x: [-18, 18],
  z: [-24, -46],
  /** Радиус круга, м, и высота полёта над водой, м. */
  radius: [5, 10],
  height: [5, 8],
  /** Скорость полёта, м/с. */
  speed: [3.2, 4.6],
  /** Размах крыла, м: чуть крупнее настоящей, но мелко в кадре — фон, не спорит с лучом и кораблями (#124). */
  span: 1.5,
  /** Улёт / прилёт, доля в секунду (1 / время перелёта). */
  leave: 0.22,
  /** В луче: радиус пятна × это — «чайка в луче» (только ночью: до старта луч не отзывается); вспорхнуть — на столько метров вверх, за столько с. */
  litRadius: 1.1,
  startleRise: 1.6,
  startleTime: 1.6,
  /** Одна чайка вскрикивает не чаще раза в столько игровых секунд. */
  cryGap: 10,
  /** Посадка на поручень: первая — через столько с ночи, потом пауза между посадками, сколько сидит, с;
   *  перелёт туда и обратно, с; масштаб сидящей (настоящий размер — она в паре метров от камеры). */
  perchFirst: [7, 11],
  perchGap: [16, 28],
  perchSit: [9, 15],
  perchFly: 3.6,
  perchScale: 0.26,
  /** На каких этапах садится (в дождь и шторм — нет, сидящая улетает). */
  perchStages: ["calm", "fog"] as Stage[],
}

const LOOK = {
  /** Серо-голубая чайка ночью: чуть светлее воды, едва светится — читается на синем, но не белым пятном. */
  body: "#8c98b0",
  glow: "#141c30",
  /** В луче — тёплая светлая, как сам свет, но ниже порога bloom: не пересвечивается в кляксу. */
  lit: "#d8c9a4",
  beak: "#e7b04a",
  /** Тёмные кончики крыльев и лапы. */
  tip: "#2b2f3a",
  leg: "#b98a80",
}

export type GullMats = { body: Material; lit: Material; beak: Material; tip: Material; leg: Material }

/** Материалы чайки: ночная серо-голубая, в луче — тёплая светлая, клюв, тёмные кончики крыльев, лапы. */
export const gullMaterials = (): GullMats => ({
  body: Material.lit({ color: LOOK.body, roughness: 0.9, emissive: LOOK.glow, doubleSided: true }),
  lit: Material.unlit({ color: LOOK.lit, doubleSided: true }),
  beak: Material.lit({ color: LOOK.beak, roughness: 0.8, emissive: "#3a2508", doubleSided: true }),
  tip: Material.lit({ color: LOOK.tip, roughness: 0.9, emissive: "#05070c", doubleSided: true }),
  leg: Material.lit({ color: LOOK.leg, roughness: 0.9, emissive: "#1a0e0a", doubleSided: true }),
})

/** Риг чайки: `wings` — плечи (машут по `eulerAngles` z, складываются по y), `tips` — локти (кисть крыла,
 *  дочерняя плечу), `head` — голова на шее (вертит ею сидя), `legs` — лапы (выпущены на посадке),
 *  `parts` — меши под смену материала (кончики крыльев и лапы остаются тёмными). */
export type GullRig = { node: Node; head: Node; legs: Node; wings: Node[]; tips: Node[]; parts: Mesh[] }

/** Размах крыла рига в масштабе 1: 3 м (узел масштабируется до `GULLS.span`). */
const WING = 1.5

/** Геометрии стайки — одни на всех чаек: лофт тела и головы по `GULL_SHAPE` пролога, но грубее (птицы мелкие). */
type GullGeo = { body: Geometry; head: Geometry; beak: Geometry; arm: Geometry[]; hand: Geometry[]; tip: Geometry[]; tail: Geometry; leg: Geometry }
let gullGeo: GullGeo | null = null
const geoOf = (): GullGeo => {
  if (gullGeo) return gullGeo
  const S = GULL_SHAPE
  const s = WING
  const both = (f: (k: number) => Geometry): Geometry[] => [f(-1), f(1)]
  gullGeo = {
    body: loft(S.body, 9, S.bodyEnds),
    head: loft(S.head, 7, S.headEnds),
    beak: loft(S.beak, 4, S.beakEnds),
    // внутреннее крыло широкое, кисть узкая и длинная, отогнута назад; кончик — тёмный клин
    arm: both((k) => slab(k, s * 0.5, 0.36, 0.3, 0, -0.03, 0.04)),
    hand: both((k) => slab(k, s * 0.3, 0.3, 0.17, -0.03, -0.1, 0.03)),
    tip: both((k) => slab(k, s * 0.17, 0.17, 0.03, -0.1, -0.17, 0.02)),
    // хвост веером: узкий у корня, широкий на конце
    tail: slab(1, 0.26, 0.09, 0.24, 0, 0, 0.02),
    leg: slab(1, 0.16, 0.025, 0.012, 0, 0, 0.02),
  }
  return gullGeo
}

/** Чайка (нос — +z), масштаб уже под `GULLS.span`; в сцену не добавлена. Тело и голова — гладкий лофт
 *  (обтекаемое тело, шея, голова клином), крыло — плечо и локоть: широкое внутреннее, узкая кисть с тёмным
 *  кончиком идёт за плечом с запаздыванием (`flapWings`) — взмах волной, а не плоской пластиной. Хвост
 *  веером, лапы — только на посадке. 13 мешей, без теней; пролог берёт детальную `heroGull`. */
export const gullRig = (name: string, mats: GullMats): GullRig => {
  const G = geoOf()
  const S = GULL_SHAPE
  const s = WING
  const node = new Node()
  node.name = name
  const m = (g: Geometry, mat: Material, n: string, pos?: [number, number, number], rot?: [number, number, number]): Mesh =>
    Mesh.from(g, { name: n, material: mat, position: pos, eulerAngles: rot, castShadows: false, receiveShadows: false })
  const body = m(G.body, mats.body, "gull-body")
  const head = new Node()
  head.position = S.neck
  const headMesh = m(G.head, mats.body, "gull-head")
  head.add(headMesh, m(G.beak, mats.beak, "gull-beak"))
  const tail = m(G.tail, mats.body, "gull-tail", [0, 0.02, -0.4], [0, -90, 0])
  const parts: Mesh[] = [body, headMesh, tail]
  const wings: Node[] = []
  const tips: Node[] = []
  for (const k of [-1, 1]) {
    const i = k < 0 ? 0 : 1
    const hinge = new Node()
    hinge.position = [0.1 * k, 0.06, 0.05]
    const arm = m(G.arm[i], mats.body, "gull-wing")
    const elbow = new Node()
    elbow.position = [k * s * 0.48, 0, -0.02]
    const hand = m(G.hand[i], mats.body, "gull-wing")
    const tip = m(G.tip[i], mats.tip, "gull-wingtip", [k * s * 0.29, 0, 0])
    elbow.add(hand, tip)
    hinge.add(arm, elbow)
    parts.push(arm, hand)
    wings.push(hinge)
    tips.push(elbow)
  }
  const legs = new Node()
  for (const k of [-1, 1]) legs.add(m(G.leg, mats.leg, "gull-leg", [k * 0.05, -0.06, -0.02], [0, 0, -100]))
  legs.visible = false
  node.add(body, head, tail, legs, ...wings)
  const sc = GULLS.span / 3
  node.scale = [sc, sc, sc]
  return { node, head, legs, wings, parts, tips }
}

/** Взмах крыльев по фазе `ph` (рад, растёт со временем): `amp` — размах плеча, °, `glide` 0…1 — доля
 *  парения (крылья «чайкой»: плечо чуть вверх, кончик вниз). Удар вниз быстрее подъёма, кончик идёт
 *  за плечом с запаздыванием. Возвращает подъём тела −1…1 (тело ходит против крыла). */
export const flapWings = (rig: { wings: Node[]; tips: Node[] }, ph: number, amp: number, glide = 0): number => {
  // быстрый удар вниз: фаза искажена — подъём занимает ~60 % цикла, удар ~40 %
  const w = Math.sin(ph + 0.35 * Math.sin(ph))
  const lag = Math.sin(ph - 0.9 + 0.35 * Math.sin(ph - 0.9))
  const f = 1 - glide
  const sh = amp * w * f + 7 * glide
  const tp = amp * 0.75 * lag * f - 12 * glide
  rig.wings[0].eulerAngles = v3(0, 0, -sh)
  rig.wings[1].eulerAngles = v3(0, 0, sh)
  rig.tips[0].eulerAngles = v3(0, 0, -tp)
  rig.tips[1].eulerAngles = v3(0, 0, tp)
  return -w * f
}

/** Крылья сложены вдоль спины: плечо назад на `fold`°, кончик прижат. */
export const foldWings = (rig: { wings: Node[]; tips: Node[] }, fold: number, droop: number): void => {
  rig.wings[0].eulerAngles = v3(0, -fold, -droop)
  rig.wings[1].eulerAngles = v3(0, fold, droop)
  rig.tips[0].eulerAngles = v3(0, -fold * 0.6, 0)
  rig.tips[1].eulerAngles = v3(0, fold * 0.6, 0)
}

/** Поручень занят чайкой пролога (`intro.ts`): пока `on`, стайка на него не садится. */
export const heldPerch = { on: false }

type Gull = {
  node: Node
  head: Node
  legs: Node
  /** Голова повёрнута (сидя) — в полёте вернуть прямо один раз. */
  headTurned: boolean
  wings: Node[]
  tips: Node[]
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
  /** Посадка: 0 — в стайке, 1 — сидит на поручне; `dir` — +1 подлетает, −1 улетает, 0 — стоит на месте. */
  perch: number
  perchDir: number
  /** Куда села: точка на поручне и куда смотрит (рыскание, °). */
  px: number
  py: number
  pz: number
  pyaw: number
  /** Последний записанный масштаб узла и длина крыльев (по x): геттер `scale` SDK создаёт Vec3 на чтение. */
  scl: number
  wingLen: number
  /** Фаза взмаха (рад) и доля парения 0…1 — сглаженно, без рывков между парением и взмахами. */
  flapAt: number
  glide: number
}

/** Скретч для сеттеров узлов: SDK копирует компоненты сразу (`cx/cy/cz`), массив не хранит. */
const V3: [number, number, number] = [0, 0, 0]
const v3 = (x: number, y: number, z: number): [number, number, number] => {
  V3[0] = x
  V3[1] = y
  V3[2] = z
  return V3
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
  private mats!: GullMats
  private want = GULLS.perStage.calm
  private t = 0
  private acc = 0
  /** Расписание посадок: следующая — в `perchAt` (игровые с ночи), сидящая улетает в `leaveAt`. */
  private perchAt = 0
  private leaveAt = 0
  private perchRng: () => number = rng(7)

  protected onAttach(): void {
    this.mats = gullMaterials()
    for (let i = 0; i < GULLS.max; i++) this.gulls.push(this.build(i))
    this.reset(1, true)
    bus.on("night", (s) => this.reset(s, false))
    bus.on("stage", (s) => this.setWant(GULLS.perStage[s]))
  }

  private build(i: number): Gull {
    const { node, head, legs, wings, tips, parts } = gullRig("gull-" + i, this.mats)
    const k = GULLS.span / 3
    this.scene.add(node)
    return {
      node, head, legs, headTurned: false, wings, tips, parts,
      cx: 0, cz: 0, r: 0, y: 0, w: 0, a0: 0, flapPhase: 0, bob: 0, ex: 0, ez: 0,
      away: 1, lit: false, startle: 0, cryAt: -99,
      perch: 0, perchDir: 0, px: 0, py: 0, pz: 0, pyaw: 0,
      scl: k, wingLen: 1, flapAt: 0, glide: 1,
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
      g.perch = 0
      g.perchDir = 0
      this.paint(g, false)
    })
    this.perchRng = rng(seed * 6151 + 11)
    this.perchAt = range(this.perchRng, GULLS.perchFirst)
    this.leaveAt = 0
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

  /** Посадки: фонарная комната видна только на старте и в ночи (на проездах её нет) — иначе сидящая
   *  сразу возвращается к стайке. Садится одна из чаек над заливом, на этапах `perchStages`. */
  private schedulePerch(): void {
    const ph = phase.value
    const inRoom = ph === "start" || ph === "night" || ph === "paused"
    const sitting = this.gulls.find((g) => g.perch > 0)
    if (!inRoom) {
      if (sitting) {
        for (const g of this.gulls) (g.perch = 0), (g.perchDir = 0)
      }
      return
    }
    const may = GULLS.perchStages.includes(stage.value) && ph !== "paused"
    if (sitting) {
      if (sitting.perchDir === 0 && sitting.perch >= 1 && (!may || this.t >= this.leaveAt)) {
        sitting.perchDir = -1
        this.perchAt = this.t + GULLS.perchFly + range(this.perchRng, GULLS.perchGap)
      }
      return
    }
    if (heldPerch.on) this.perchAt = Math.max(this.perchAt, this.t + 2)
    if (!may || this.t < this.perchAt) return
    const free = this.gulls.filter((g, i) => i < this.want && g.away < 0.01 && g.startle === 0)
    if (!free.length) {
      this.perchAt = this.t + 2
      return
    }
    const r = this.perchRng
    const g = free[Math.floor(r() * free.length) % free.length]
    const spotAt = PERCH.spots[Math.floor(r() * PERCH.spots.length) % PERCH.spots.length]
    g.px = spotAt.x
    g.py = PERCH.y
    g.pz = spotAt.z
    g.pyaw = spotAt.yaw
    g.perchDir = 1
    this.leaveAt = this.t + GULLS.perchFly + range(r, GULLS.perchSit)
    evt("gull", this.gulls.indexOf(g), "perch")
  }

  update(): void {
    // пауза: ночь встала — стайка замирает (часы `clock` в паузе идут, поэтому смотрим на `phase`)
    if (phase.value === "paused") return
    // 30 Гц игрового времени, как вода: полёт плавный, а трансформов вдвое меньше при 60 FPS
    // (дешевле на телефоне и в headless); при 30 FPS — каждый кадр
    this.acc += clock.dt
    if (this.acc < GULL_STEP - 1e-6) return
    const dt = this.acc
    this.acc = 0
    this.t += dt
    const sp = beamAt()
    const litR = daylight.value ? 0 : beamRadius(lamp.value, glass.value) * GULLS.litRadius
    this.schedulePerch()
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i]
      // прилёт / улёт
      const target = i < this.want ? 0 : 1
      g.away = target > g.away ? Math.min(target, g.away + GULLS.leave * dt) : Math.max(target, g.away - GULLS.leave * dt)
      const hidden = g.away > 0.995
      if (g.node.visible === hidden) g.node.visible = !hidden
      if (hidden) continue

      g.startle = Math.max(0, g.startle - dt / GULLS.startleTime)
      const ang = g.a0 + g.w * this.t
      const cx = g.cx + g.r * Math.cos(ang)
      const cz = g.cz + g.r * Math.sin(ang)
      const rise = GULLS.startleRise * Math.sin(Math.PI * smooth(1 - g.startle)) * (g.startle > 0 ? 1 : 0)
      const cy = g.y + 0.5 * Math.sin(this.t * 0.7 + g.bob) + rise
      const k = smooth(g.away)
      let x = lerp(cx, g.ex, k)
      let z = lerp(cz, g.ez, k)
      let y = cy + 18 * k

      // посадка: перелёт дугой от круга к поручню, по дороге уменьшается до настоящего размера
      if (g.perchDir !== 0) {
        g.perch = Math.min(1, Math.max(0, g.perch + (g.perchDir * dt) / GULLS.perchFly))
        if (g.perch >= 1 && g.perchDir > 0) {
          g.perchDir = 0
          evt("gull", i, "perched")
        } else if (g.perch <= 0 && g.perchDir < 0) {
          g.perchDir = 0
          evt("gull", i, "flew")
        }
      }
      const p = smooth(g.perch)
      if (p > 0) {
        x = lerp(x, g.px, p)
        z = lerp(z, g.pz, p)
        y = lerp(y, g.py, p) + 2.5 * Math.sin(Math.PI * p) * (g.perch < 1 ? 1 : 0)
        const s = lerp(GULLS.span / 3, GULLS.perchScale, p)
        g.scl = s
        g.node.scale = s
      } else if (g.scl !== GULLS.span / 3) {
        const s = GULLS.span / 3
        g.scl = s
        g.node.scale = s
      }
      g.node.position = v3(x, y, z)
      // лапы выпущены на подлёте к поручню и сидя
      const legsOut = g.perch > 0.75
      if (g.legs.visible !== legsOut) g.legs.visible = legsOut

      if (g.perch >= 1) {
        // сидит: смотрит вбок на залив, чуть покачивается, изредка встряхивает крыльями
        const shake = Math.max(0, Math.sin(this.t * 0.9 + g.bob) - 0.93) * 14
        g.node.eulerAngles = v3(2 * Math.sin(this.t * 1.7 + g.bob), g.pyaw + 6 * Math.sin(this.t * 0.4 + g.flapPhase), 0)
        // сложенные крылья — вдоль спины и вдвое короче (иначе торчат за хвост плитой)
        const fold = 80 - 40 * shake
        const len = 0.5 + 0.5 * Math.min(1, shake * 2)
        foldWings(g, fold, 8 + 30 * shake * Math.sin(this.t * 18))
        // оглядывается рывками
        const [hp, hy] = glance(this.t, g.bob)
        g.head.eulerAngles = v3(hp, hy, 0)
        g.headTurned = true
        if (g.wingLen !== len) {
          g.wingLen = len
          g.wings[0].scale = v3(len, 1, 1)
          g.wings[1].scale = v3(len, 1, 1)
        }
        if (g.lit) {
          g.lit = false
          this.paint(g, false)
        }
        continue
      }

      // курс — по касательной к кругу (уходя — к точке улёта), крен внутрь круга
      const tx = -Math.sin(ang) * Math.sign(g.w)
      const tz = Math.cos(ang) * Math.sign(g.w)
      let hx = lerp(tx, g.ex - cx, k * 0.9)
      let hz = lerp(tz, g.ez - cz, k * 0.9)
      if (p > 0) {
        // к поручню — носом к нему, обратно — к стайке
        const toX = g.perchDir < 0 ? cx - g.px : g.px - cx
        const toZ = g.perchDir < 0 ? cz - g.pz : g.pz - cz
        const m = Math.hypot(toX, toZ) || 1
        const w = Math.min(1, p * 4)
        hx = lerp(hx, toX / m, w)
        hz = lerp(hz, toZ / m, w)
      }
      const bank = -Math.sign(g.w) * 18 * (1 - k) * (1 - p)
      // перед самым поручнем — гасит скорость: задирает нос, крылья тормозят
      const flare = g.perchDir > 0 ? Math.max(0, (g.perch - 0.8) / 0.2) : 0
      g.node.eulerAngles = v3((-6 - 14 * k - 10 * g.startle) * (1 - p) - 28 * flare, deg(Math.atan2(hx, hz)), bank)
      if (g.headTurned) {
        g.headTurned = false
        g.head.eulerAngles = v3(0, 0, 0)
      }

      // крылья: изредка машет, больше парит; вспорхнула, улетает или садится — машет часто
      const busy = Math.max(g.startle, k, g.perchDir !== 0 ? 1 : 0)
      const flapping = busy > 0.05 || Math.sin(this.t * 0.35 + g.flapPhase) > 0.6
      // фаза копится (частота меняется плавно — без рывка взмаха); парит — крылья «чайкой» и чуть играют
      g.flapAt += dt * (7 + 5 * busy)
      g.glide = lerp(g.glide, flapping ? 0 : 1, Math.min(1, dt * 4))
      const lift = flapWings(g, g.flapAt, 34 + 6 * busy, g.glide * (0.92 + 0.08 * Math.sin(this.t * 1.3 + g.bob)))
      if (g.wingLen !== 1) {
        g.wingLen = 1
        for (const w of g.wings) w.scale = 1
      }
      g.node.position = v3(x, y + 0.12 * lift, z)

      // в луче: высветлить, вспорхнуть, вскрикнуть
      const lit = phase.value === "night" && k < 0.5 && p === 0 && Math.hypot(x - sp.x, z - sp.z) < litR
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
    }
  }
}
