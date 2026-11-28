// Горизонт и небо (#135): залив в большом мире. За игровой зоной, у самого горизонта, медленно ползут
// огни неигровых судов (без корпусов — только ходовые огни, мельче и дальше кораблей игрока), на кончике
// правого мыса вращает огонь соседний маяк. Небо: звёзды в тихий вечер мерцают и гаснут в тумане и
// дожде; облака — низкополигональные гряды по кругу горизонта, край со стороны луны светлее; в дождь и
// шторм из-за горизонта поднимаются тяжёлые гряды и бегут по ветру быстрее, молния подсвечивает их
// изнутри. Рассвет — звёзды тают, облака розово-тёплые, огни судов гаснут.
// Всё — декорация: дёшево для телефона (звёзды и огни — `InstancedMesh`, облака — четыре сетки с одной
// текстурой-градиентом на слой, без теней). Облака и звёзды — дальше `cutoff` тумана сцены (свой цвет
// по этапу), огни судов и маяк — в тумане сцены и гаснут сами (как огни деревни в `coast.ts`).
// Форма неба — фиксированная (тот же кадр на любом сиде), суда — по сиду ночи.
import { clock } from "../core/clock"
import { bus, evt, type Stage } from "../core/events"
import { flash, nightTime, phase, stage, weather } from "../core/state"
import { rng } from "./bay"
import { ATMOS, CAMERA, MOON_AT, hex } from "./world"

type Rgb = [number, number, number]
type V3 = [number, number, number]

/** Центр неба — камера фонарной комнаты (купол неба `world.ts` стоит там же). */
const CX = CAMERA.at[0]
const CY = CAMERA.at[1]
const CZ = CAMERA.at[2]

/** Шаг обновления, игровые с (как у чаек и воды: 30 Гц). Текстуры облаков — раз в `texEvery` шагов. */
const STEP = 1 / 30
const TEX_EVERY = 3

/** Звёзды: сколько, на каком расстоянии (дальше облаков, внутри купола неба радиусом 1200), сколько из
 *  них — в полосе неба основного кадра (над горизонтом до ~4,5°, спереди ±55°), размер (м, на 1150 м —
 *  2–3 px), мерцание (период, с; глубина 0…1). `show` — видимость по этапу; меняется за `ease` с. */
const STARS = {
  count: 150,
  radius: 1150,
  front: 46,
  frontEl: [0.6, 4.6],
  frontAz: 55,
  skyEl: [4.6, 72],
  size: [6, 10],
  bright: 0.12,
  brightK: 1.6,
  /** Квад звезды — во столько раз шире ядра: лучи «✦» выходят за ядро (ядро — прежние 2–3 px). */
  quad: 4.2,
  /** Наклон креста, ±градусы: не все звёзды стоят ровным «+». */
  roll: 14,
  twinkle: [1.6, 4.5],
  depth: 0.45,
  color: "#eef2ff",
  show: { calm: 1, fog: 0.12, rain: 0, storm: 0, dawn: 0 } as Record<Stage, number>,
  ease: 5,
}

/** Слои облаков: `wisps` — тонкие гряды над горизонтом (всегда), `high` — кучевые выше кадра игры
 *  (видны на проездах вступления и финала; низ не тонет в горизонте — `haze`), `banks` — гряды у горизонта (туман, дождь,
 *  рассвет), `storm` — тяжёлые и высокие (дождь — половина, шторм). Сколько, радиус (м; ближе луны 1100,
 *  дальше тумана 980), основание и высота (° над горизонтом от камеры; ниже −1° — за краем воды),
 *  ширина (°), колонок в гряде (низкополигональный край), толщина светлой кромки (°), скорость дрейфа
 *  (°/с при ветре 0 и прибавка при ветре 1), тон тела (× цвет этапа). `weight` — по этапу: 0 — гряда
 *  опущена за горизонт и скрыта, 1 — во весь рост; поднимается за `ease` с. */
const CLOUDS = {
  ease: 7,
  /** Узел слоёв ниже воды: при опускании (`weight` → 0) гряды уходят за край моря. */
  nodeY: -12,
  layers: [
    {
      name: "wisps", count: 12, radius: [1052, 1070], base: [1.1, 3.0], height: [0.25, 0.75], width: [10, 26],
      cols: [6, 9], rim: 0.2, drift: [0.06, 0.35], tone: 1.1, haze: 1, front: 2,
      weight: { calm: 1, fog: 0.9, rain: 1, storm: 1, dawn: 1 } as Record<Stage, number>,
    },
    {
      name: "high", count: 18, radius: [1036, 1066], base: [6, 13], height: [1.8, 4.5], width: [9, 20],
      cols: [7, 10], rim: 0.5, drift: [0.05, 0.3], tone: 1, haze: 0.45, front: 3,
      weight: { calm: 1, fog: 1, rain: 1, storm: 1, dawn: 1 } as Record<Stage, number>,
    },
    {
      name: "banks", count: 12, radius: [1022, 1046], base: [-2.0, -0.3], height: [1.6, 3.2], width: [14, 34],
      cols: [8, 12], rim: 0.3, drift: [0.1, 0.6], tone: 0.95, haze: 1, front: 2,
      weight: { calm: 0.6, fog: 0.75, rain: 1, storm: 1, dawn: 0.7 } as Record<Stage, number>,
    },
    {
      name: "storm", count: 10, radius: [992, 1016], base: [-2.2, -1.2], height: [3.4, 7], width: [18, 42],
      cols: [9, 14], rim: 0.45, drift: [0.15, 1.1], tone: 0.72, haze: 1, front: 2,
      weight: { calm: 0, fog: 0, rain: 0.55, storm: 1, dawn: 0 } as Record<Stage, number>,
    },
  ],
  /** Текстура слоя: столбцов по азимуту (360°) и рядов снизу вверх; `rimV` — где начинается кромка. */
  texW: 128,
  texH: 16,
  rimV: 0.8,
}

/** Цвет облаков по этапу (sRGB): тело, кромка, сколько кромка у луны (`moon`) и везде (`ambient`), ширина
 *  пятна у луны (°). Низ гряды тонет в цвете горизонта этапа (`ATMOS[].horizon`) — край не виден. */
const CLOUD_LOOK = {
  calm: { body: [40, 52, 98], rim: [210, 222, 248], moon: 1, ambient: 0.12 },
  fog: { body: [82, 100, 150], rim: [190, 202, 232], moon: 0.45, ambient: 0.18 },
  rain: { body: [46, 58, 98], rim: [112, 132, 182], moon: 0.1, ambient: 0.1 },
  storm: { body: [22, 27, 52], rim: [74, 90, 140], moon: 0, ambient: 0.06 },
  dawn: { body: [168, 122, 146], rim: [255, 204, 178], moon: 0.3, ambient: 0.85 },
} as Record<Stage, { body: Rgb; rim: Rgb; moon: number; ambient: number }>
const MOON_SPREAD = 38
/** Молния: облака светятся изнутри — у места удара (± `spread`°, азимут по сиду) и чуть везде (`base`).
 *  `gain` — удар средней силы (`flash` ~0,6) уже светит облака почти во всю силу (#137). */
const CLOUD_FLASH = { color: [214, 222, 255] as Rgb, spread: 28, base: 0.35, az: [-40, 40], gain: 1.6 }

/** Дальние суда: сколько, где (z, м — далеко за `BAY.far` −80, между мысами и дальше), ход вдоль
 *  горизонта по X (м) и скорость (м/с; за пределами X — за мысом, переходит на другую сторону). Огни:
 *  белый на мачте, тёплый у рубки (смещение по X, высота, м), размер; яркость — HDR под bloom. Мигают:
 *  раз в `blinkGap` с одно судно трижды гасит топовый огонь. */
const VESSELS = {
  count: 3,
  z: [-350, -470],
  x: [-260, 260],
  speed: [0.6, 1.3],
  mast: { y: 9, size: 4.5 },
  cabin: { dx: 5, y: 4, size: 3.6 },
  white: [8, 8.2, 9] as Rgb,
  warm: [10, 4.6, 1.3] as Rgb,
  blinkGap: [9, 18],
  blinkTime: 1.6,
}

/** Соседний маяк на дальнем конце правого мыса (`coast.ts`: zTip −310, xTip 84; у самого кончика суша
 *  уходит в воду — ставим чуть ближе и вглубь, на склон). Башня (м), цвет силуэта ночью / на рассвете
 *  (светлый камень в луне), огонь: оборот за `period` с — вспышка, когда луч
 *  смотрит на нас (`pulse` — ширина, рад); луч-лопасть (длина, полуширина, м, альфа у основания). */
const NEIGHBOR = {
  at: [95, 0, -262] as V3,
  tower: { height: 16, radius: 2.3, top: 1.6 },
  night: [78, 88, 122] as Rgb,
  dawn: [196, 168, 170] as Rgb,
  lamp: [7, 5.4, 2.4] as Rgb,
  idle: 0.18,
  period: 6,
  pulse: 0.28,
  glow: [5, 26],
  beam: { length: 90, half: 7, alpha: 0.28, color: [255, 236, 190] as Rgb },
}

/** Огни гаснут в тумане (как в `coast.ts`): с какой плотности, до какой и насколько; на рассвете (с
 *  `dawnFrom` с ночи за `dawnTime` с) — огни судов гаснут совсем, маяк — до `dawnLamp`. */
const DIM = { fogFrom: 0.3, fogTo: 0.65, fogDim: 0.95, dawnFrom: 156, dawnTime: 8, dawnLamp: 0.12 }

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
const range = (r: () => number, [a, b]: number[]): number => lerp(a, b, r())
const RAD = Math.PI / 180
/** Угол между азимутами, °, 0…180. */
const angDist = (a: number, b: number): number => {
  const d = Math.abs((((a - b) % 360) + 540) % 360 - 180)
  return d
}
/** Детерминированный шум 0…1 (форма неба одна на любом сиде). */
const hash = (i: number, j: number, s: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}
/** Линейный цвет для `set('emissive')` из HDR-оттенка в sRGB × множитель. */
const linear = (c: Rgb): number[] => {
  const peak = Math.max(...c)
  return c.map((v) => peak * Math.pow(v / peak, 2.2))
}

/** Азимут луны (° от −Z к +X), с камеры. */
const MOON_AZ = Math.atan2(MOON_AT[0] - CX, -(MOON_AT[2] - CZ)) / RAD

type Layer = {
  spec: (typeof CLOUDS.layers)[number]
  node: Mesh
  px: Uint8Array
  tex: Texture
  weight: number
  yaw: number
  shown: number
}

type Vessel = { x0: number; z: number; v: number; dir: number; blinkAt: number; blinkEnd: number }

/** Скретч для сеттеров (SDK копирует компоненты сразу). */
const P: V3 = [0, 0, 0]
const at = (x: number, y: number, z: number): V3 => {
  P[0] = x
  P[1] = y
  P[2] = z
  return P
}

/** Горизонт и небо. Читает `stage`, `weather`, `flash`, `nightTime`, `phase`; на `night` — суда по сиду
 *  и `[evt] horizon …`, на `lightning` — место вспышки в облаках. Подключает `src/boot.ts`. */
export class Horizon extends System<"horizon"> {
  private t = 0
  private acc = 0
  private steps = 0
  // звёзды
  private stars!: InstancedMesh
  private starAt: { p: V3; s: number; w: number; ph: number; e: V3 }[] = []
  private starShow = STARS.show.calm
  private starKey = -1
  // облака
  private layers: Layer[] = []
  private look = { body: [...CLOUD_LOOK.calm.body], rim: [...CLOUD_LOOK.calm.rim], moon: 1, ambient: 0.12, horizon: [...ATMOS.calm.horizon] }
  private flashAz = 0
  private flashRng: () => number = rng(5)
  private lastFlash = 0
  // суда
  private vessels: Vessel[] = []
  private vesselRng: () => number = rng(3)
  private whites!: InstancedMesh
  private warms!: InstancedMesh
  private whiteMat!: Material
  private warmMat!: Material
  private lightKey = -1
  // соседний маяк
  private lamp!: Material
  private lampGlow!: Mesh
  private lampGlowMat!: Material
  private beam!: Node
  private beamMat!: Material
  private tower!: Material
  private towerKey = ""
  private lampKey = -1

  protected onAttach(): void {
    this.buildStars()
    this.buildClouds()
    this.buildVessels()
    this.buildNeighbor()
    this.reset(1)
    this.paintClouds(0)
    bus.on("night", (s) => {
      this.reset(s)
      evt("horizon", "ships=" + this.vessels.length, "stars=" + STARS.count, "clouds=" + CLOUDS.layers.reduce((n, l) => n + l.count, 0))
    })
    bus.on("lightning", () => {
      this.flashAz = range(this.flashRng, CLOUD_FLASH.az)
    })
  }

  // ——— звёзды ———

  private buildStars(): void {
    const r = rng(91)
    for (let i = 0; i < STARS.count; i++) {
      const front = i < STARS.front
      const az = front ? range(r, [-STARS.frontAz, STARS.frontAz]) : r() * 360 - 180
      // выше — реже: по высоте равномерно по синусу
      const el = front ? range(r, STARS.frontEl) : Math.asin(lerp(Math.sin(STARS.skyEl[0] * RAD), Math.sin(STARS.skyEl[1] * RAD), r())) / RAD
      const R = STARS.radius
      const p: V3 = [CX + R * Math.cos(el * RAD) * Math.sin(az * RAD), CY + R * Math.sin(el * RAD), CZ - R * Math.cos(el * RAD) * Math.cos(az * RAD)]
      const big = r() < STARS.bright
      const s = range(r, STARS.size) * (big ? STARS.brightK : 1)
      // квад смотрит в фонарную комнату (камера неподвижна): нормаль +Z → на центр купола
      const e: V3 = [el, -az, (r() * 2 - 1) * STARS.roll]
      this.starAt.push({ p, s: s * STARS.quad, w: (Math.PI * 2) / range(r, STARS.twinkle), ph: r() * Math.PI * 2, e })
    }
    this.stars = new InstancedMesh(Geometry.plane({ normal: [0, 0, 1] }), STARS.count, {
      name: "horizon-stars",
      castShadows: false,
    })
    this.stars.material = Material.unlit({ color: STARS.color, map: starTexture(), transparent: true, doubleSided: true })
    this.scene.add(this.stars)
  }

  private paintStars(): void {
    const show = this.starShow
    if (show < 0.01) {
      if (this.starKey !== 0) {
        this.starKey = 0
        this.stars.visible = false
      }
      return
    }
    if (this.starKey !== 1) {
      this.starKey = 1
      this.stars.visible = true
    }
    // мерцание — масштабом: дешевле, чем цвет на звезду, и звезда гаснет без подбора цвета неба
    for (let i = 0; i < this.starAt.length; i++) {
      const s = this.starAt[i]
      const tw = 1 - STARS.depth * (0.5 + 0.5 * Math.sin(this.t * s.w + s.ph)) * (0.6 + 0.4 * Math.sin(this.t * s.w * 0.37 + s.ph * 2))
      this.stars.setAt(i, { position: s.p, eulerAngles: s.e, scale: s.s * show * tw })
    }
    this.stars.commit()
  }

  // ——— облака ———

  private buildClouds(): void {
    CLOUDS.layers.forEach((spec, li) => {
      const verts: number[] = []
      const uvs: number[] = []
      const idx: number[] = []
      const yOff = CY - CLOUDS.nodeY
      for (let c = 0; c < spec.count; c++) {
        const h = (k: number): number => hash(c, k, li * 13 + 7)
        // каждая `front`-я гряда — спереди (в кадре), остальные — по кругу (проезды смотрят и вбок)
        const az0 = c % spec.front === 0 ? lerp(-65, 65, (c / spec.count + h(1) * 0.15) % 1) : h(2) * 360 - 180
        const width = lerp(spec.width[0], spec.width[1], h(3))
        const base = lerp(spec.base[0], spec.base[1], h(4))
        const height = lerp(spec.height[0], spec.height[1], h(5))
        const R = lerp(spec.radius[0], spec.radius[1], (c + h(6)) / spec.count)
        const cols = Math.round(lerp(spec.cols[0], spec.cols[1], h(7)))
        const first = verts.length / 3
        for (let i = 0; i <= cols; i++) {
          const t = i / cols
          const az = az0 + (t - 0.5) * width
          const env = Math.pow(Math.sin(Math.PI * t), 0.55)
          // бугры гряды: два «кучевых» горба и неровный край
          const bump = 0.55 + 0.3 * Math.sin(t * Math.PI * 2 * (1 + h(8)) + h(9) * 6) + 0.25 * hash(c, i, li * 31 + 3)
          const top = base + height * env * Math.min(1.1, bump)
          const rimH = Math.min(spec.rim, (top - base) * 0.4)
          const els = [base, top - rimH, top]
          const vs = [0, CLOUDS.rimV, 1]
          const u = (((az + 180) % 360) + 360) % 360 / 360
          for (let k = 0; k < 3; k++) {
            verts.push(R * Math.sin(az * RAD), yOff + R * Math.tan(els[k] * RAD), -R * Math.cos(az * RAD))
            uvs.push(u, vs[k])
          }
        }
        for (let i = 0; i < cols; i++) {
          const a = first + i * 3
          const b = a + 3
          idx.push(a, b, b + 1, a, b + 1, a + 1, a + 1, b + 1, b + 2, a + 1, b + 2, a + 2)
        }
      }
      const n = verts.length / 3
      const normals = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) normals[i * 3 + 2] = 1
      const geo = new Geometry(new Float32Array(verts), normals, new Uint16Array(idx), new Float32Array(uvs))
      const px = new Uint8Array(CLOUDS.texW * CLOUDS.texH * 4)
      const tex = Texture.fromPixels(CLOUDS.texW, CLOUDS.texH, px)
      const node = Mesh.from(geo, {
        name: "horizon-clouds-" + spec.name,
        material: Material.unlit({ map: tex, doubleSided: true }),
        castShadows: false,
      })
      node.culling = false
      node.position = at(CX, CLOUDS.nodeY, CZ)
      this.scene.add(node)
      const w = spec.weight.calm
      this.layers.push({ spec, node, px, tex, weight: w, yaw: 0, shown: -1 })
    })
  }

  /** Перекраска текстур слоёв: низ — в цвет горизонта, тело, кромка светлее у луны; вспышка — изнутри. */
  private paintClouds(fl: number): void {
    const L = this.look
    const W = CLOUDS.texW
    const H = CLOUDS.texH
    for (const layer of this.layers) {
      if (layer.shown === 0) continue
      const tone = layer.spec.tone
      const px = layer.px
      for (let i = 0; i < W; i++) {
        const azWorld = (i + 0.5) / W * 360 - 180 - layer.yaw
        const md = angDist(azWorld, MOON_AZ) / MOON_SPREAD
        const rimK = Math.min(1, L.ambient + L.moon * Math.exp(-md * md))
        const fd = angDist(azWorld, this.flashAz) / CLOUD_FLASH.spread
        const flashK = Math.min(1, fl * CLOUD_FLASH.gain) * Math.min(1, CLOUD_FLASH.base + Math.exp(-fd * fd))
        for (let j = 0; j < H; j++) {
          // на desktop v = 0 — последний ряд данных
          const v = 1 - (j + 0.5) / H
          const o = (j * W + i) * 4
          // кромка подсвечивает и верх тела у луны — кромка не отрезана линией
          const inner = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, v * 1.1))
          for (let c = 0; c < 3; c++) {
            const body = L.body[c] * tone
            let col: number
            if (v < CLOUDS.rimV) {
              const t = smooth(v / CLOUDS.rimV)
              col = lerp(lerp(body, L.horizon[c] * 0.92, layer.spec.haze), body, Math.pow(t, 0.6))
              col = lerp(col, L.rim[c], rimK * 0.22 * t * t)
            } else {
              const t = (v - CLOUDS.rimV) / (1 - CLOUDS.rimV)
              col = lerp(lerp(body, L.rim[c], rimK * 0.22), L.rim[c], rimK * (0.45 + 0.55 * t))
            }
            col = lerp(col, CLOUD_FLASH.color[c], flashK * inner * 0.9)
            px[o + c] = Math.max(0, Math.min(255, Math.round(col)))
          }
          px[o + 3] = 255
        }
      }
      layer.tex.update(0, 0, W, H, px)
    }
  }

  // ——— суда ———

  private buildVessels(): void {
    const geo = Geometry.sphere({ radius: 0.5, widthSegments: 6, heightSegments: 4 })
    this.whites = new InstancedMesh(geo, VESSELS.count, { name: "horizon-mast-lights", castShadows: false })
    this.warms = new InstancedMesh(geo, VESSELS.count, { name: "horizon-cabin-lights", castShadows: false })
    this.whiteMat = Material.lit({ color: "#000000", emissive: VESSELS.white })
    this.warmMat = Material.lit({ color: "#000000", emissive: VESSELS.warm })
    this.whites.material = this.whiteMat
    this.warms.material = this.warmMat
    this.scene.add(this.whites, this.warms)
  }

  private placeVessels(): void {
    const [x0, x1] = VESSELS.x
    const span = x1 - x0
    for (let i = 0; i < this.vessels.length; i++) {
      const v = this.vessels[i]
      const x = x0 + ((((v.x0 - x0 + v.dir * v.v * this.t) % span) + span) % span)
      const blinking = this.t >= v.blinkAt && this.t < v.blinkEnd
      const off = blinking && Math.floor(((this.t - v.blinkAt) / VESSELS.blinkTime) * 6) % 2 === 0
      // топ — над рубкой, тёплый огонь — к корме (по ходу судна позади)
      this.whites.setAt(i, { position: at(x, VESSELS.mast.y, v.z), scale: off ? 0 : VESSELS.mast.size })
      this.warms.setAt(i, { position: at(x - v.dir * VESSELS.cabin.dx, VESSELS.cabin.y, v.z), scale: VESSELS.cabin.size })
      if (this.t >= v.blinkEnd) {
        v.blinkAt = this.t + range(this.vesselRng, VESSELS.blinkGap) * this.vessels.length
        v.blinkEnd = v.blinkAt + VESSELS.blinkTime
      }
    }
    this.whites.commit()
    this.warms.commit()
  }

  // ——— соседний маяк ———

  private buildNeighbor(): void {
    const T = NEIGHBOR.tower
    const [x, y, z] = NEIGHBOR.at
    this.tower = Material.lit({ color: hex(NEIGHBOR.night), roughness: 1 })
    const body = Mesh.cylinder({ name: "horizon-neighbor", radiusBottom: T.radius, radiusTop: T.top, edges: 8, material: this.tower, castShadows: false })
    body.scale = [1, T.height, 1]
    body.position = [x, y + T.height / 2, z]
    const cap = Mesh.cylinder({ name: "horizon-neighbor-cap", radiusBottom: T.top * 1.4, radiusTop: 0, edges: 8, material: this.tower, castShadows: false })
    cap.scale = [1, 1.6, 1]
    cap.position = [x, y + T.height + 2.2, z]
    this.lamp = Material.lit({ color: "#000000", emissive: NEIGHBOR.lamp })
    const lamp = Mesh.sphere({ name: "horizon-neighbor-lamp", radius: 1.1, widthSegments: 8, heightSegments: 6, material: this.lamp, castShadows: false })
    lamp.position = [x, y + T.height + 0.9, z]
    // ореол огня — плоскость к камере
    this.lampGlowMat = Material.unlit({ color: "#ffe2a8", map: radial(), transparent: true })
    this.lampGlow = Mesh.plane({ name: "horizon-neighbor-glow", normal: [0, 0, 1], material: this.lampGlowMat, castShadows: false })
    const d = Math.hypot(CX - x, CZ - z)
    this.lampGlow.position = [x + ((CX - x) / d) * 3, y + T.height + 0.9, z + ((CZ - z) / d) * 3]
    this.lampGlow.lookAt([CX, CY, CZ], "z")
    // луч — две скрещённые лопасти (видно и сбоку, и сверху), альфа гаснет к концу
    const B = NEIGHBOR.beam
    this.beamMat = Material.unlit({ color: hex(B.color) + "ff", map: beamTexture(B.alpha), transparent: true, doubleSided: true })
    const blade = (vertical: boolean): Mesh => {
      const vv = vertical
        ? [0, 0, 0, B.length, B.half, 0, B.length, -B.half, 0]
        : [0, 0, 0, B.length, 0, B.half, B.length, 0, -B.half]
      const g = new Geometry(new Float32Array(vv), new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), new Uint16Array([0, 1, 2]), new Float32Array([0, 0.5, 1, 0, 1, 1]))
      return Mesh.from(g, { name: "horizon-neighbor-beam", material: this.beamMat, castShadows: false })
    }
    this.beam = new Node()
    this.beam.name = "horizon-neighbor-beam"
    this.beam.position = [x, y + T.height + 0.9, z]
    this.beam.add(blade(false), blade(true))
    this.scene.add(body, cap, lamp, this.lampGlow, this.beam)
  }

  // ——— ночь ———

  private reset(seed: number): void {
    const r = rng(seed * 4813 + 29)
    this.vesselRng = rng(seed * 2711 + 3)
    this.flashRng = rng(seed * 977 + 41)
    this.vessels = []
    for (let i = 0; i < VESSELS.count; i++) {
      // по рядам z, чтобы огни не сливались
      const z = lerp(VESSELS.z[0], VESSELS.z[1], (i + r() * 0.6) / VESSELS.count)
      const x0 = lerp(-120, 120, (i + r()) / VESSELS.count)
      const blinkAt = range(r, VESSELS.blinkGap) * (i + 1)
      this.vessels.push({ x0, z, v: range(r, VESSELS.speed), dir: r() < 0.5 ? -1 : 1, blinkAt, blinkEnd: blinkAt + VESSELS.blinkTime })
    }
    this.t = 0
    this.acc = 0
    this.placeVessels()
  }

  update(): void {
    // пауза: ночь встала — небо и огни стоят (часы `clock` в паузе идут)
    if (phase.value === "paused") return
    this.acc += clock.dt
    if (this.acc < STEP - 1e-6) return
    const dt = Math.min(this.acc, 0.5)
    this.acc = 0
    this.t += dt
    this.steps++

    const st = stage.value
    const w = weather.value
    const fl = clamp01(flash.value)
    const ph = phase.value
    const dawn = ph === "dawn" ? 1 : smooth((nightTime.value - DIM.dawnFrom) / DIM.dawnTime)

    // звёзды: видимость по этапу, мягко
    const kStar = 1 - Math.exp(-dt / STARS.ease)
    this.starShow = lerp(this.starShow, STARS.show[st] * (1 - dawn), kStar)
    this.paintStars()

    // облака: цвета этапа, рост слоёв, дрейф по ветру
    const kc = 1 - Math.exp(-dt / CLOUDS.ease)
    const target = CLOUD_LOOK[st]
    const hz = ATMOS[st].horizon
    for (let c = 0; c < 3; c++) {
      this.look.body[c] = lerp(this.look.body[c], target.body[c], kc)
      this.look.rim[c] = lerp(this.look.rim[c], target.rim[c], kc)
      this.look.horizon[c] = lerp(this.look.horizon[c], hz[c], kc)
    }
    this.look.moon = lerp(this.look.moon, target.moon, kc)
    this.look.ambient = lerp(this.look.ambient, target.ambient, kc)
    for (const layer of this.layers) {
      const s = layer.spec
      layer.weight = lerp(layer.weight, s.weight[st], kc)
      layer.yaw = (layer.yaw + (s.drift[0] + s.drift[1] * w.wind) * dt) % 360
      const shown = layer.weight > 0.02 ? 1 : 0
      if (shown !== layer.shown) {
        layer.shown = shown
        layer.node.visible = shown === 1
      }
      if (shown) {
        layer.node.scale = at(1, smooth(layer.weight), 1)
        layer.node.eulerAngles = at(0, layer.yaw, 0)
      }
    }
    if (fl > 0 || this.lastFlash > 0 || this.steps % TEX_EVERY === 0) this.paintClouds(fl)
    this.lastFlash = fl

    // огни судов и маяка: гаснут в тумане, на вспышке тонут в её свете, на рассвете гаснут
    const fogDim = 1 - DIM.fogDim * smooth((w.fog - DIM.fogFrom) / (DIM.fogTo - DIM.fogFrom))
    this.placeVessels()
    const k = Math.round(fogDim * (1 - dawn) * (1 - fl) * 50) / 50
    if (k !== this.lightKey) {
      this.lightKey = k
      this.whiteMat.set("emissive", linear(VESSELS.white).map((c) => c * k))
      this.warmMat.set("emissive", linear(VESSELS.warm).map((c) => c * k))
      const vis = k > 0.01
      this.whites.visible = vis
      this.warms.visible = vis
    }

    // соседний маяк: луч вращается, вспышка — когда смотрит на нас
    const [nx, , nz] = NEIGHBOR.at
    const a = (this.t / NEIGHBOR.period) * Math.PI * 2
    this.beam.eulerAngles = at(0, (a / RAD) % 360, 0)
    // направление лопасти после поворота на a вокруг Y: (cos a, −sin a) в XZ; камера — от маяка
    const toCam = Math.atan2(-(CZ - nz), CX - nx)
    const dA = Math.atan2(Math.sin(a - toCam), Math.cos(a - toCam))
    const pulse = Math.exp(-((dA / NEIGHBOR.pulse) ** 2))
    const lampK = fogDim * lerp(1, DIM.dawnLamp, dawn) * (1 - fl)
    const lk = Math.round(lampK * (NEIGHBOR.idle + (1 - NEIGHBOR.idle) * pulse) * 40) / 40
    if (lk !== this.lampKey) {
      this.lampKey = lk
      this.lamp.set("emissive", linear(NEIGHBOR.lamp).map((c) => c * lk))
      const g = lerp(NEIGHBOR.glow[0], NEIGHBOR.glow[1], pulse)
      this.lampGlow.scale = at(g, g, 1)
      this.lampGlowMat.color = "#ffe2a8" + Math.round(255 * clamp01(lk)).toString(16).padStart(2, "0")
      this.lampGlow.visible = lk > 0.02
      this.beamMat.color = hex(NEIGHBOR.beam.color) + Math.round(255 * clamp01(lampK)).toString(16).padStart(2, "0")
      this.beam.visible = lampK > 0.02
    }
    // силуэт башни — как мысы: ночь → рассвет, в тумане тонет в его оттенке, на вспышке — чёрный
    const sink = 0.7 * smooth((w.fog - DIM.fogFrom) / (DIM.fogTo - DIM.fogFrom))
    const tint = ATMOS[st].fog
    const col = NEIGHBOR.night.map((c, i) => {
      const base = lerp(c, NEIGHBOR.dawn[i], dawn)
      return lerp(base, tint[i], sink) * (1 - 0.85 * Math.round(fl * 10) / 10)
    })
    const key = hex(col)
    if (key !== this.towerKey) {
      this.towerKey = key
      this.tower.color = key
    }
  }
}

/** Ореол огня: радиальный градиент. */
/** Звезда «✦»: яркое ядро, мягкий ореол и четыре тонких луча, сходящих на нет к краю квада. */
const starTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i + 0.5) / N - 0.5) * 2
      const v = ((j + 0.5) / N - 0.5) * 2
      const d = Math.hypot(u, v)
      // ядро ~ 1/quad ширины квада — как прежняя сфера
      const core = Math.exp(-Math.pow(d / 0.17, 2))
      const halo = 0.35 * Math.exp(-Math.pow(d / 0.36, 2))
      // луч вдоль оси: тонкий, к концу сужается и гаснет
      const ray = (a: number, b: number): number => {
        const t = Math.abs(a)
        if (t >= 1) return 0
        const w = 0.07 * (1 - t) + 0.012
        return Math.exp(-Math.pow(b / w, 2)) * Math.pow(1 - t, 1.6)
      }
      const rays = Math.max(ray(u, v), ray(v, u))
      const a = Math.min(1, core + halo + 0.9 * rays)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * a)
    }
  return Texture.fromPixels(N, N, px)
}

const radial = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 236
      px[k + 2] = 200
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.2))
    }
  return Texture.fromPixels(N, N, px)
}

/** Луч соседа: u — вдоль (0 у огня → 1 на конце), альфа гаснет к концу. */
const beamTexture = (alpha: number): Texture => {
  const W = 32
  const px = new Uint8Array(W * 4)
  for (let i = 0; i < W; i++) {
    const u = (i + 0.5) / W
    px[i * 4] = 255
    px[i * 4 + 1] = 255
    px[i * 4 + 2] = 255
    px[i * 4 + 3] = Math.round(255 * alpha * Math.pow(1 - u, 1.6))
  }
  return Texture.fromPixels(W, 1, px)
}
