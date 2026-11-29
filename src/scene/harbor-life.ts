// Жизнь гавани (#134): гавань обжита с начала ночи — рыбацкие лодки у молов и на берегу, флаг на
// флагштоке причала и сети на шестах колышутся по ветру, огни фарватера мигают от моря к воротам.
// Декорация: корабли (`ships.ts`) их не учитывают, на механику не влияют. Модели — тот же пак, что у
// `bay.ts` / `ships.ts` (`fishing_boat`, `rowboat`, `buoy_channel`). Без теней, ~30 узлов.
import { HARBOR, SHORE } from "../core/controls"
import { bus, evt } from "../core/events"
import { daylight, nightTime, phase, weather } from "../core/state"
import { waveAt, type WavePoint } from "../core/wave"
import { kit, modelParts, type Kit } from "./bay"
import { boatHull } from "./ships"
import { waveTime } from "./weather"
import { fogVeil } from "./world"

/** Волна под лодкой и буем — один объект; поля забираем сразу после `waveAt`. */
const wp: WavePoint = { y: 0, pitch: 0, roll: 0 }

/** Верх причала и молов (`bay.ts`: низ блока −0,1 + 1,2). */
const QUAY_TOP = 1.1
/** Половина расстояния между осями молов (`bay.ts`: `HARBOR.width / 2 + 0.8`), полуширина мола. */
const MOLE_HALF = HARBOR.width / 2 + 0.8
const MOLE_W = 0.8

/** Лодка гавани: модель, где стоит (x, z), курс (°, нос модели — +z), масштаб; `moored` — на воде у мола
 *  (качается, на рассвете уходит в море), иначе вытащена на берег (крен `heel`°). `away` — м вбок по x,
 *  на которые лодка на рассвете сначала отворачивает, прежде чем идти в море (0 — прямо в море). */
type BoatSpot = { model: "fishing" | "row"; x: number; z: number; yaw: number; scale: number; moored: boolean; heel: number; away: number }

/** Лодка 1,7 × 3,7 м (×`scale`); у наружных боков молов, носом в море — не в бассейне гавани (места
 *  спасённых — `ships.ts` `DOCK_SLOTS`) и не в воротах; шлюпка — на гальке у причала справа.
 *  Правая стоит за наружным причалом `ships.ts` `OUTER` mole-right (корабль там — прямо по её курсу в море):
 *  на рассвете она сперва отворачивает от мола (`away`), иначе прошла бы сквозь спасённого. Левая уходит
 *  прямо: её сосед на mole-left — борт о борт снаружи, с зазором ~1 м. */
const BOATS: BoatSpot[] = [
  { model: "fishing", x: HARBOR.x - MOLE_HALF - MOLE_W - 2.1, z: HARBOR.z + 3.1, yaw: 176, scale: 1, moored: true, heel: 0, away: 0 },
  { model: "fishing", x: HARBOR.x + MOLE_HALF + MOLE_W + 1.9, z: HARBOR.z + 5.4, yaw: 186, scale: 1, moored: true, heel: 0, away: 3.2 },
  { model: "row", x: HARBOR.x + HARBOR.width / 2 + 5.1, z: SHORE.z + 1.1, yaw: 160, scale: 1.5, moored: false, heel: 16, away: 0 },
  { model: "fishing", x: HARBOR.x - HARBOR.width / 2 - 10, z: SHORE.z + 0.3, yaw: -82, scale: 0.9, moored: false, heel: -14, away: 0 },
]

/** Пришвартованные — темнее и холоднее кораблей игрока, без ходовых огней; на мачте тусклый фонарь. */
const BOAT_LOOK = {
  hull: "#8590a6",
  /** HDR (оттенок sRGB × множитель): чуть выше порога bloom — маленький тёплый ореол, тусклее огней
   *  кораблей игрока (`ships.ts` `LAMP_HDR` 5…9). */
  lantern: [3, 2.2, 1.1] as [number, number, number],
  /** Фонарь на мачте в метрах модели (как `ships.ts` `RIG.lantern`). */
  lanternAt: [0, 3.2, 0.3] as [number, number, number],
  /** Рассвет: м/с от причала в море, с до начала растворения, с растворения. */
  leaveSpeed: 1.4,
  leaveFor: 12,
  dissolve: 4,
  /** с — задержка второй лодки (уходят не разом). */
  leaveGap: 2.5,
  /** с — за столько нос доворачивает со стоянки на курс пути (на старте лодка едва движется). */
  leaveTurn: 2,
}

/** Путь ухода на рассвете: отворот на `away` м вбок (кривая Безье — почти поперёк, потом к морю), дальше
 *  прямо в море (−z). Точки с накопленной длиной — позиция по пройденным метрам без перекоса скорости. */
type LeavePath = { x: number[]; z: number[]; d: number[] }

const leavePath = (s: BoatSpot): LeavePath => {
  const p: LeavePath = { x: [s.x], z: [s.z], d: [0] }
  if (s.away === 0) return p
  // P0 = стоянка; P1 — почти вбок; P2, P3 — уже на новой линии, нос в море
  const ax = [0, 0.7, 1, 1], az = [0, -0.3, -1.5, -4]
  const N = 24
  for (let i = 1; i <= N; i++) {
    const t = i / N, u = 1 - t
    const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    const x = s.x + s.away * (w[1] * ax[1] + w[2] * ax[2] + w[3] * ax[3])
    const z = s.z + w[1] * az[1] + w[2] * az[2] + w[3] * az[3]
    const k = p.x.length - 1
    p.d.push(p.d[k] + Math.hypot(x - p.x[k], z - p.z[k]))
    p.x.push(x)
    p.z.push(z)
  }
  return p
}

/** Точка пути через `d` м и курс там (°, как `yaw`: нос модели +z); за концом кривой — прямо к морю. */
const alongPath = (p: LeavePath, d: number, out: { x: number; z: number; yaw: number }): void => {
  const n = p.d.length - 1
  if (d >= p.d[n]) {
    out.x = p.x[n]
    out.z = p.z[n] - (d - p.d[n])
    out.yaw = 180
    return
  }
  let i = 1
  while (p.d[i] < d) i++
  const k = (d - p.d[i - 1]) / (p.d[i] - p.d[i - 1])
  const dx = p.x[i] - p.x[i - 1], dz = p.z[i] - p.z[i - 1]
  out.x = p.x[i - 1] + dx * k
  out.z = p.z[i - 1] + dz * k
  out.yaw = deg(Math.atan2(dx, dz))
}

/** Позиция ухода на кадр — один объект. */
const at = { x: 0, z: 0, yaw: 0 }

/** Огни фарватера: пары буёв от ворот в море, сбоку от линии подхода (красный слева, зелёный справа —
 *  как фонари входа `bay.ts`). `dx` — от оси ворот, `dz` — от ворот в море (−z). */
const FAIRWAY = {
  pairs: [
    { dx: 6.2, dz: 6.5 },
    { dx: 8.2, dz: 13.5 },
  ],
  scale: 1.35,
  /** Огонь на топе буя (модель 1,5 м) — над ним, м (до масштаба). */
  lightY: 1.45,
  ball: 0.22,
  halo: 0.8,
  /** HDR (линейный) — под bloom. */
  /** HDR: ×2 к прежним 5,5 / 5 — огонь фарватера светится ореолом bloom, а не плоской точкой */
  red: [11, 1.8, 1.2],
  green: [1.4, 10, 2.8],
  /** Мигание: период, с; вспышка — доля периода; сдвиг фазы на пару — огонь «бежит» от моря к воротам. */
  period: 2.2,
  on: 0.32,
  lag: 0.28,
  /** Туман гасит огонь до этой доли (видно тускло). */
  fogDim: 0.45,
  /** Рассвет: с `fadeFrom` с ночи огни гаснут за `fadeFor` с. */
  fadeFrom: 156,
  fadeFor: 4,
}

/** Флаг на флагштоке у причала (правый конец, за фонарём): `segs` пластин по `segW` м; в тихо висит
 *  (угол `droopCalm`° от горизонта), в шторм вытянут (`droopStorm`) и хлопает. */
const FLAG = {
  x: HARBOR.x + HARBOR.width / 2 + 3.6,
  z: SHORE.z - 0.7,
  pole: 5,
  segs: 6,
  segW: 0.34,
  height: 1,
  droopCalm: 65,
  droopStorm: 6,
  /** Хлопанье: амплитуда ° (тихо / шторм), рад/с, рад на сегмент — волна бежит к концу. */
  flapCalm: 4,
  flapStorm: 22,
  rate: 3,
  rateStorm: 11,
  k: 0.9,
  color: "#c8473c",
  glow: "#2a0c08",
}

/** Сети на шестах — три шеста на берегу слева от причала, между ними две провисающие сети из полос. */
const NETS = {
  poles: [-7.1, -5.6, -4.1].map((dx) => HARBOR.x - HARBOR.width / 2 + dx) as number[],
  z: SHORE.z + 1.1,
  pole: 2.4,
  /** Полос на сеть, провис посередине (м), длина полосы у шеста (м). */
  strips: 5,
  sag: 0.45,
  drop: 1.35,
  /** Качание, °: тихо / шторм; рад/с тихо / шторм. */
  swayCalm: 3,
  swayStorm: 28,
  rate: 1.1,
  rateStorm: 4.5,
  color: "#7d7058",
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
const deg = (r: number): number => (r * 180) / Math.PI

/** Сеть: квадратная ячейка, прозрачные дыры. */
const netTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const line = i % 8 < 2 || j % 8 < 2
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = line ? 230 : 0
    }
  return Texture.fromPixels(N, N, px)
}

/** Мягкий ореол огня. */
const haloTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2))
    }
  return Texture.fromPixels(N, N, px)
}

type BoatView = { spot: BoatSpot; node: Node; lamp: Mesh | null; leaveAt: number; path: LeavePath }
type BuoyView = { x: number; z: number; node: Node; light: Mesh; halo: Mesh; mat: Material; color: number[]; pair: number; key: number }
type NetStrip = { mesh: Mesh; x: number; topY: number; len: number; phase: number }

/** Лодки у молов и на берегу, флаг и сети по ветру, огни фарватера. Только читает `weather`,
 *  `nightTime`, `phase`; на `night` всё на место, на `dawn` лодки уходят в море. Подключает `src/boot.ts`. */
export class HarborLife extends System<"harbor-life"> {
  private boats: BoatView[] = []
  private buoys: BuoyView[] = []
  private flag: Mesh[] = []
  private strips: NetStrip[] = []
  /** Свои часы флага и сетей — стоят на паузе. */
  private t = 0
  /** с с события `dawn` (−1 — ночь). */
  private dawnT = -1

  protected onAttach(): void {
    const boatKit = kit(Model.load(asset("../../assets/models/fishing_boat.glb")))
    const rowKit = kit(Model.load(asset("../../assets/models/rowboat.glb")))
    const buoyKit = kit(Model.load(asset("../../assets/models/buoy_channel.glb")))
    this.buildBoats(boatKit, rowKit)
    this.buildFairway(buoyKit)
    this.buildFlag()
    this.buildNets()
    bus.on("night", () => this.reset())
    bus.on("dawn", () => {
      this.dawnT = 0
    })
    this.reset()
  }

  private buildBoats(boatKit: Kit, rowKit: Kit): void {
    const hull = boatHull()
    hull.color = BOAT_LOOK.hull
    const lampMat = Material.lit({ color: "#000000", roughness: 1, emissive: BOAT_LOOK.lantern })
    BOATS.forEach((spot, i) => {
      const node = new Node()
      node.name = "harbor-life-boat"
      this.scene.add(node)
      let lamp: Mesh | null = null
      if (spot.moored && spot.model === "fishing") {
        lamp = Mesh.sphere({ name: "harbor-life-lantern", radius: 0.09, position: BOAT_LOOK.lanternAt, material: lampMat, castShadows: false })
        node.add(lamp)
      }
      ;(spot.model === "row" ? rowKit : boatKit).use((m) => {
        m.castShadows = true // тень — только у солнца рассвета (`finale.ts`)
        if (spot.model === "fishing") for (const p of modelParts(m)) p.setMaterial(hull)
        node.add(m)
      })
      this.boats.push({ spot, node, lamp, leaveAt: i * BOAT_LOOK.leaveGap, path: leavePath(spot) })
    })
  }

  private buildFairway(buoyKit: Kit): void {
    const halo = haloTexture()
    FAIRWAY.pairs.forEach((p, pair) => {
      for (const side of [-1, 1]) {
        const x = HARBOR.x + side * p.dx
        const z = HARBOR.z - p.dz
        const color = side < 0 ? FAIRWAY.red : FAIRWAY.green
        const node = new Node()
        node.name = "harbor-fairway-buoy"
        node.position = [x, 0, z]
        node.scale = FAIRWAY.scale
        buoyKit.use((m) => {
          m.castShadows = false
          node.add(m)
        })
        const mat = Material.lit({ color: "#000000", emissive: color as [number, number, number] })
        const light = Mesh.sphere({ name: "harbor-fairway-light", radius: FAIRWAY.ball, position: [0, FAIRWAY.lightY, 0], material: mat, castShadows: false })
        const glow = Mesh.plane({
          name: "harbor-fairway-glow",
          normal: [0, 0, 1],
          position: [0, FAIRWAY.lightY, 0.05],
          scale: FAIRWAY.halo * 2,
          material: Material.unlit({ color: (side < 0 ? "#ff8a70" : "#8affa8") + "00", map: halo, transparent: true, depthWrite: false }),
          castShadows: false,
        })
        node.add(light, glow)
        this.scene.add(node)
        const peak = Math.max(...color)
        const linear = color.map((c) => peak * Math.pow(c / peak, 2.2))
        this.buoys.push({ x, z, node, light, halo: glow, mat, color: linear, pair, key: -1 })
      }
    })
  }

  private buildFlag(): void {
    const wood = Material.lit({ color: "#d8cfbd", roughness: 0.8, emissive: "#14110c" })
    this.scene.add(
      Mesh.cylinder({ name: "harbor-flagpole", radius: 0.06, edges: 6, position: [FLAG.x, QUAY_TOP + FLAG.pole / 2, FLAG.z], scale: [1, FLAG.pole, 1], material: wood, castShadows: false }),
      Mesh.sphere({ name: "harbor-flagpole-top", radius: 0.1, position: [FLAG.x, QUAY_TOP + FLAG.pole + 0.05, FLAG.z], material: wood, castShadows: false }),
    )
    const cloth = Material.lit({ color: FLAG.color, roughness: 0.9, emissive: FLAG.glow, doubleSided: true })
    const stripe = Material.lit({ color: "#efe6d2", roughness: 0.9, emissive: "#1a1812", doubleSided: true })
    for (let i = 0; i < FLAG.segs; i++) {
      const m = Mesh.box({ name: "harbor-flag", scale: [FLAG.segW * 1.08, FLAG.height, 0.03], material: i % 3 === 1 ? stripe : cloth, castShadows: false })
      this.flag.push(m)
      this.scene.add(m)
    }
  }

  private buildNets(): void {
    const wood = Material.lit({ color: "#7a5434", roughness: 0.9 })
    for (const x of NETS.poles)
      this.scene.add(
        Mesh.cylinder({ name: "harbor-net-pole", radius: 0.07, edges: 6, position: [x, SHORE.height + NETS.pole / 2, NETS.z], scale: [1, NETS.pole, 1], material: wood, castShadows: false }),
      )
    const mat = Material.unlit({ color: NETS.color + "a0", map: netTexture(), transparent: true, doubleSided: true })
    for (let n = 0; n + 1 < NETS.poles.length; n++) {
      const a = NETS.poles[n] + 0.08
      const b = NETS.poles[n + 1] - 0.08
      const w = (b - a) / NETS.strips
      for (let i = 0; i < NETS.strips; i++) {
        const u = (i + 0.5) / NETS.strips
        // верёвка провисает к середине — полоса там короче сверху
        const topY = SHORE.height + NETS.pole - 0.1 - NETS.sag * 4 * u * (1 - u)
        const len = NETS.drop - NETS.sag * 2 * u * (1 - u)
        const mesh = Mesh.plane({ name: "harbor-net", normal: [0, 0, 1], scale: [w * 1.02, len, 1], material: mat, castShadows: false })
        this.strips.push({ mesh, x: a + (i + 0.5) * w, topY, len, phase: n * 1.7 + i * 0.6 })
        this.scene.add(mesh)
      }
    }
  }

  /** Новая ночь: лодки у молов и на берегу, огни фарватера горят. */
  private reset(): void {
    this.dawnT = -1
    for (const b of this.boats) {
      b.node.visible = true
      b.node.scale = b.spot.scale
      if (b.lamp) b.lamp.visible = true
    }
    const moored = this.boats.filter((b) => b.spot.moored).length
    evt("harbor-life", "boats=" + this.boats.length, "moored=" + moored, "buoys=" + this.buoys.length)
  }

  update(dt: number): void {
    const ph = phase.value
    const step = ph === "paused" ? 0 : Math.min(dt, 0.1)
    this.t += step
    if (this.dawnT >= 0) this.dawnT += step
    const wind = weather.value.wind
    const tw = waveTime()
    // лодки: пришвартованные качаются на волне, на рассвете отходят в море и растворяются
    // утром фонари на мачтах погашены
    const lampOn = !daylight.value && this.dawnT < 0
    for (const b of this.boats) {
      const s = b.spot
      if (b.lamp && b.lamp.visible !== lampOn) b.lamp.visible = lampOn
      if (!s.moored) {
        b.node.position = [s.x, SHORE.height + 0.15, s.z]
        b.node.eulerAngles = [2, s.yaw, s.heel]
        continue
      }
      let x = s.x
      let z = s.z
      let yaw = s.yaw
      let sink = 0
      let sc = s.scale
      if (this.dawnT >= 0) {
        const lt = Math.max(0, this.dawnT - b.leaveAt)
        // трогается медленно, потом ровный ход; по своему пути — мимо спасённых у наружных причалов
        const run = lt < 3 ? (lt * lt) / 6 : lt - 1.5
        alongPath(b.path, BOAT_LOOK.leaveSpeed * run, at)
        x = at.x
        z = at.z
        const turn = Math.min(1, lt / BOAT_LOOK.leaveTurn)
        let dy = at.yaw - s.yaw
        while (dy > 180) dy -= 360
        while (dy < -180) dy += 360
        yaw = s.yaw + dy * turn * turn * (3 - 2 * turn)
        const d = Math.max(0, Math.min(1, (lt - BOAT_LOOK.leaveFor) / BOAT_LOOK.dissolve))
        sink = 1.2 * d
        sc = s.scale * (1 - 0.7 * d)
        b.node.visible = d < 1
        if (d >= 1) continue
      }
      waveAt(x, z, tw, wind, wp)
      b.node.position = [x, wp.y - 0.05 - sink, z]
      b.node.eulerAngles = [deg(wp.pitch), yaw, deg(wp.roll)]
      b.node.scale = sc
    }
    // огни фарватера: вспышка бежит от дальней пары к воротам; туман гасит до тусклого, рассвет — совсем
    const fogK = fogVeil(weather.value.fog)
    const fade = Math.max(0, Math.min(1, (nightTime.value - FAIRWAY.fadeFrom) / FAIRWAY.fadeFor))
    const dawnOff = this.dawnT >= 0 || ph === "dawn" ? 1 : fade
    const dim = (1 - FAIRWAY.fogDim * fogK) * (1 - dawnOff)
    const np = FAIRWAY.pairs.length
    for (const v of this.buoys) {
      waveAt(v.x, v.z, tw, wind, wp)
      v.node.position = [v.x, wp.y - 0.1, v.z]
      v.node.eulerAngles = [deg(wp.pitch) * 1.6, 0, deg(wp.roll) * 1.6]
      const cyc = (this.t / FAIRWAY.period + (np - 1 - v.pair) * -FAIRWAY.lag + 10) % 1
      const pulse = cyc < FAIRWAY.on ? Math.sin((cyc / FAIRWAY.on) * Math.PI) : 0
      const level = (0.25 + 0.75 * pulse) * dim
      const key = Math.round(level * 24)
      if (key === v.key) continue
      v.key = key
      const k = key / 24
      v.mat.set("emissive", v.color.map((c) => c * k))
      v.light.visible = k > 0
      v.halo.visible = k > 0.02
      v.halo.material.color = (v.color[0] > v.color[1] ? "#ff8a70" : "#8affa8") + hex2(200 * k)
      v.halo.scale = FAIRWAY.halo * 2 * (0.8 + 0.6 * k + 0.6 * fogK)
    }
    // флаг: висит в тихо, вытянут и хлопает в шторм; на молнии — та же поза (силуэт даёт свет `weather.ts`)
    const droop = ((FLAG.droopCalm + (FLAG.droopStorm - FLAG.droopCalm) * Math.sqrt(wind)) * Math.PI) / 180
    const flap = ((FLAG.flapCalm + (FLAG.flapStorm - FLAG.flapCalm) * wind) * Math.PI) / 180
    const rate = FLAG.rate + (FLAG.rateStorm - FLAG.rate) * wind
    let px = FLAG.x + 0.06
    let py = QUAY_TOP + FLAG.pole - FLAG.height / 2 - 0.05
    let pz = FLAG.z
    for (let i = 0; i < this.flag.length; i++) {
      const u = (i + 0.5) / this.flag.length
      // угол сегмента вниз от горизонта: висящий конец свисает сильнее; хлопок растёт к концу
      const a = droop * (0.55 + 0.45 * u) + flap * (0.3 + u) * Math.sin(this.t * rate - i * FLAG.k)
      const yaw = flap * 0.9 * u * Math.cos(this.t * rate * 1.3 - i * FLAG.k)
      const cx = Math.cos(a) * Math.cos(yaw)
      const cy = -Math.sin(a)
      const cz = Math.cos(a) * Math.sin(yaw)
      const h = FLAG.segW / 2
      const m = this.flag[i]
      m.position = [px + cx * h, py + cy * h, pz + cz * h]
      m.eulerAngles = [0, -deg(yaw), -deg(a)]
      px += cx * FLAG.segW
      py += cy * FLAG.segW
      pz += cz * FLAG.segW
    }
    // сети: полосы качаются вокруг верёвки (к морю и обратно) и чуть вбок
    const sway = NETS.swayCalm + (NETS.swayStorm - NETS.swayCalm) * wind
    const srate = NETS.rate + (NETS.rateStorm - NETS.rate) * wind
    for (const s of this.strips) {
      const ax = (sway * (0.6 + 0.4 * Math.sin(this.t * srate * 0.7 + s.phase)) * (0.5 + 0.5 * Math.sin(this.t * srate + s.phase)))
      const az = sway * 0.25 * Math.sin(this.t * srate * 1.4 + s.phase * 1.3)
      const r = (ax * Math.PI) / 180
      // верх полосы на верёвке, низ отходит к морю (−z) на порыве
      s.mesh.position = [s.x, s.topY - (s.len / 2) * Math.cos(r), NETS.z - (s.len / 2) * Math.sin(r)]
      s.mesh.eulerAngles = [ax, 0, az]
    }
  }
}
