// Берег снаружи маяка и пролёты камеры — общее для вступления (`intro.ts`) и финала (`finale.ts`).
// Ночью камера в фонарной комнате, и этих декораций нет: башня изнутри закрыла бы залив, мыс и
// подложка воды не нужны. Пролёт снаружи включает их (`shore(scene).show(true)`), а на каждом кадре
// пролёта `follow(at)` прячет башню и показывает раму фонарной комнаты, когда камера внутри.
import { HAMLET, LAMP } from "../core/controls"
import { bush, broadleaf, Facets, type FloraCells, hash2, palettePixels, spruce } from "./flora"
import { paletteTexture } from "./ships"
import { ATMOS, setFov, showLantern } from "./world"

export type V3 = [number, number, number]

/** Ключ пролёта: где камера, куда смотрит, вертикальный fov (под 844×390). */
export type Key = { at: V3; look: V3; fov: number }

/** Башня маяка снаружи (`lighthouse.glb`, 1.48×4.26×1.48 м): масштаб и основание; фонарная комната
 *  модели — вокруг `LAMP`. Изнутри её стены закрыли бы залив — ближе `hideWithin` она скрыта. */
const TOWER = { scale: 6, y: -5.2, hideWithin: 4 }

/** Стеклянная лантерна башни снаружи (по вершинам `lighthouse.glb`: галерея до 3,14, стекло 3,14…3,78,
 *  радиус 0,36 в единицах модели): середина стекла по высоте и радиус, м. `LAMP.y` (14) — у пола галереи,
 *  поэтому в ролике снаружи (`VIDEO.outside`) луч выходит отсюда (`beam.ts`), а не из стены под ней. */
export const LANTERN_AT = { y: TOWER.y + 3.46 * TOWER.scale, r: 0.36 * TOWER.scale }

/** Ночью башня — в своей палитре, сдвинутой в лунную синь: каждая клетка × `moon`, потом смешана с
 *  `night` на `blend`. Белые и красные полосы читаются (светлая серо-голубая / приглушённо-винная),
 *  но не выбиваются из синей ночи; на рассвете — родные цвета GLB. */
const TOWER_LOOK = { night: "#4a5574", moon: [0.66, 0.72, 0.9], blend: 0.3, roughness: 0.85 }

/** Палитра пака `CBP_Palette` (8 × 4, как в `lighthouse.glb`): башня — белая `#e8e2d6` и красная `#c8402e`. */
const PACK_PALETTE = [
  "#c49a6c", "#9c7a52", "#6b4e33", "#8f8a7e", "#a8a49b", "#8c8a84", "#6e6a63", "#5d5953",
  "#e8e2d6", "#c8402e", "#3f6f9a", "#2b3f5c", "#e8b83a", "#e07a2e", "#4f7a5a", "#3f8f8a",
  "#2f3436", "#8a9399", "#8a4a2e", "#c9b27a", "#5c6b5a", "#ffe39a", "#9fb3bf", "#e3e0d4",
  "#3f7f9a", "#4a6b3a", "#d8c79a", "#1d1f21", "#9a3b2e", "#4a5560", "#f2f2ee", "#9aa1a6",
]

const towerNight = (c: string): string => {
  const ch = (s: string, i: number): number => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16)
  const out = [0, 1, 2].map((i) => {
    const v = ch(c, i) * TOWER_LOOK.moon[i] * (1 - TOWER_LOOK.blend) + ch(TOWER_LOOK.night, i) * TOWER_LOOK.blend
    return Math.round(Math.min(255, v)).toString(16).padStart(2, "0")
  })
  return `#${out.join("")}`
}

/** Рама и стекло фонарной комнаты (`world.ts`) видны, только когда камера ближе — уже внутри башни. */
const LANTERN_WITHIN = 3

/** Подложка воды: сетка волны (`weather.ts`) — трапеция под план ночи (z < −2), а пролёт смотрит и
 *  вбок, и за маяк. Плоская, чуть ниже зыби. Ночной цвет — под глубокую синь шейдера воды (`water.mat`):
 *  матовая, без лунного блика — гладкий `lit` серел на стыке с сеткой волны. */
const SEA = { at: [0, -0.15, -100] as V3, size: 1800, night: "#22345c" }

/** Даль подложки (#139): к краю вода светлеет до дымки цвета горизонта (`ATMOS[].horizon`) — горизонт не
 *  режет небо жёсткой тёмной прямой; по дальней воде — блики луны (светлые чёрточки на гребнях). Текстура
 *  `tex`² на всю подложку, по расстоянию от её центра (симметрично — не зависит от направления UV на
 *  хосте): дымка от `from` до `to` м долей `haze`; блики — в кольце `glints` м, доля пикселей `density`,
 *  ярче к горизонту; на рассвете (`day`) реже и тусклее. Вода — unlit: цвет ровно такой, как в текстуре. */
const FAR = { tex: 256, from: 200, to: 840, haze: 1, glints: [160, 880], density: 0.06, glint: [214, 226, 255] as V3, dayGlint: 0.35 }

/** Остров маяка — чтобы за башней была земля, а не пустота; на рассвете он крупно в кадре финала.
 *  Объёмный, low-poly как пак: травяной верх с пологими буграми, склон, каменный обрыв к воде и глыбы
 *  `rock_cluster` по урезу. Центр и полуоси по X/Z, м; высота плато, бровки и уреза (воды — y = 0). */
const HEADLAND = {
  at: [0, 0, 10] as V3,
  radius: [26, 22] as [number, number],
  plateau: 4.6,
  brow: 2.2,
  foot: -2,
  /** Ночной цвет (травы; камень — темнее), рассветный камень — из палитры пака. */
  color: "#2c3550",
  rockNight: "#232a40",
  rockDay: "#6e6a63",
  /** Сетка: колец и лучей. */
  rings: 7,
  rays: 28,
  /** Глыбы у воды: сколько, масштаб (от и до), на какой доле радиуса. */
  rocks: 9,
  rockScale: [2.2, 4.2] as [number, number],
  rockAt: 0.97,
}

/** Зелень на плато острова (`flora.ts`): кандидаты по кольцу `ring` (доля радиуса), не ближе `keep` м
 *  к башне и не на тропе (полоса |x| < `path` в сторону залива); доля деревьев, размеры, м. Цвет —
 *  цвет травы острова × палитра-множитель (растения темнее и зеленее травы — ночью и на рассвете). */
const GREEN = {
  tries: 160,
  max: 46,
  ring: [0.2, 0.62] as [number, number],
  keep: 6.5,
  path: 3,
  trees: 0.3,
  h: [4.5, 7.5] as [number, number],
  bush: [0.8, 1.5] as [number, number],
  cells: [[128, 170, 150], [112, 156, 138], [140, 182, 160], [96, 130, 120], [200, 150, 140], [150, 196, 150], [134, 182, 138]],
}
const GREEN_CELLS: FloraCells = { needle: [0, 1, 2, 3], trunk: 4, leaf: [5, 6, 6], bush: [5, 6] }

/** Детерминированный шум 0…1 (форма острова одна на все ночи). */
const hash = (i: number, j: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + 19.3) * 43758.5453
  return v - Math.floor(v)
}

const rgb = (c: string): V3 => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]

/** Пиксели подложки: `near` у берега → дымка `horizon` к краю, блики луны по дальней воде. */
const seaPixels = (near: string, horizon: readonly number[], day: boolean, px: Uint8Array): Uint8Array => {
  const N = FAR.tex
  const a = rgb(near)
  const glint = day ? FAR.dayGlint : 1
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N - 0.5) * SEA.size
      const z = ((j + 0.5) / N - 0.5) * SEA.size
      const d = Math.hypot(x, z)
      const t = Math.max(0, Math.min(1, (d - FAR.from) / (FAR.to - FAR.from)))
      const k = t * t * (3 - 2 * t) * FAR.haze
      // блик — короткая чёрточка поперёк взгляда: пиксель и сосед по кругу, ярче к горизонту
      const g = d > FAR.glints[0] && d < FAR.glints[1] && hash(Math.floor(i / 2), j) < FAR.density * (0.4 + t) ? (0.35 + 0.5 * hash(j, i)) * glint : 0
      const o = (j * N + i) * 4
      for (let c = 0; c < 3; c++) {
        const base = a[c] + (horizon[c] - a[c]) * k
        px[o + c] = Math.round(base + (FAR.glint[c] - base) * g)
      }
      px[o + 3] = 255
    }
  return px
}

/** Радиус луча острова — с бухточками; высота кольца — плато → бровка → урез; бугры на плато и неровная
 *  бровка — по шуму, у края шум сильнее. */
const islandEdge = (ray: number): number => 1 + 0.16 * (hash(ray, 1) - 0.5) + 0.08 * Math.sin(ray * 0.9)
const PROFILE = [
  HEADLAND.plateau + 0.8, HEADLAND.plateau, HEADLAND.plateau - 0.3, HEADLAND.plateau - 0.6,
  HEADLAND.brow + 0.6, HEADLAND.brow, -0.2, HEADLAND.foot,
]
const islandY = (ring: number, ray: number): number =>
  PROFILE[ring] + (ring === 0 ? 0 : (hash(ray % HEADLAND.rays, ring) - 0.5) * (ring < 4 ? 1.4 : 0.8))

/** Высота травы острова в (x, z) — билинейно по узлам сетки (грани плоские — расхождение ≲ 0,3 м);
 *  за краем — подошва. Для домиков хутора (`village.ts`). */
export const headlandY = (x: number, z: number): number => {
  const H = HEADLAND
  const dx = (x - H.at[0]) / H.radius[0], dz = (z - H.at[2]) / H.radius[1]
  let a = Math.atan2(dx, dz)
  if (a < 0) a += Math.PI * 2
  const rf = (a / (Math.PI * 2)) * H.rays
  const r0 = Math.floor(rf) % H.rays, r1 = (r0 + 1) % H.rays, fr = rf - Math.floor(rf)
  const e = islandEdge(r0) + (islandEdge(r1) - islandEdge(r0)) * fr
  const gf = (Math.hypot(dx, dz) / e) * H.rings
  if (gf >= H.rings) return H.foot
  const g0 = Math.floor(gf), g1 = g0 + 1, fg = gf - g0
  const y0 = islandY(g0, r0) + (islandY(g0, r1) - islandY(g0, r0)) * fr
  const y1 = islandY(g1, r0) + (islandY(g1, r1) - islandY(g1, r0)) * fr
  return y0 + (y1 - y0) * fg
}

/** Остров: две сетки с плоскими гранями — трава (верх) и камень (обрыв). */
const islandGeometry = (): { grass: Geometry; rock: Geometry } => {
  const H = HEADLAND
  const pt = (ring: number, ray: number): V3 => {
    const a = ((ray % H.rays) / H.rays) * Math.PI * 2
    const r = (ring / H.rings) * islandEdge(ray % H.rays)
    return [H.at[0] + Math.sin(a) * r * H.radius[0], islandY(ring, ray), H.at[2] + Math.cos(a) * r * H.radius[1]]
  }
  const parts = { grass: { pos: [] as number[], nrm: [] as number[] }, rock: { pos: [] as number[], nrm: [] as number[] } }
  const tri = (a: V3, b: V3, c: V3, ring: number): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    if (ny < 0) {
      ;[b, c] = [c, b]
      nx = -nx, ny = -ny, nz = -nz
    }
    const m = Math.hypot(nx, ny, nz) || 1
    // трава — пологие грани выше бровки; круче или ниже — камень
    const to = ring < 5 && ny / m > 0.55 ? parts.grass : parts.rock
    for (const p of [a, b, c]) {
      to.pos.push(p[0], p[1], p[2])
      to.nrm.push(nx / m, ny / m, nz / m)
    }
  }
  for (let ring = 0; ring < H.rings; ring++)
    for (let ray = 0; ray < H.rays; ray++) {
      const a = pt(ring, ray), b = pt(ring, ray + 1), c = pt(ring + 1, ray), d = pt(ring + 1, ray + 1)
      if (ring > 0) tri(a, b, d, ring)
      tri(a, d, c, ring)
    }
  const geo = (p: { pos: number[]; nrm: number[] }): Geometry => {
    const n = p.pos.length / 3
    const idx = new Uint16Array(n)
    for (let i = 0; i < n; i++) idx[i] = i
    return new Geometry(new Float32Array(p.pos), new Float32Array(p.nrm), idx, new Float32Array(n * 2))
  }
  return { grass: geo(parts.grass), rock: geo(parts.rock) }
}

/** Зелень на плато: высота плато по доле радиуса (без бугров) — растения утоплены на `sink`. */
const greenGeometry = (): Geometry => {
  const H = HEADLAND
  const G = GREEN
  const f = new Facets(G.cells.length)
  const plateau = [H.plateau + 0.8, H.plateau, H.plateau - 0.3, H.plateau - 0.6, H.brow + 0.6]
  let placed = 0
  for (let k = 0; k < G.tries && placed < G.max; k++) {
    const a = hash2(k, 1, 41) * Math.PI * 2
    const t = G.ring[0] + (G.ring[1] - G.ring[0]) * hash2(k, 2, 41)
    const x = H.at[0] + Math.sin(a) * t * H.radius[0]
    const z = H.at[2] + Math.cos(a) * t * H.radius[1]
    if (Math.hypot(x - LAMP.x, z - LAMP.z) < G.keep) continue
    if (Math.abs(x - LAMP.x) < G.path && z < LAMP.z) continue
    if (HAMLET.at.some((h) => Math.hypot(x - h.x, z - h.z) < HAMLET.keep)) continue
    const s = t * H.rings
    const i = Math.min(plateau.length - 2, Math.floor(s))
    const y = plateau[i] + (plateau[i + 1] - plateau[i]) * (s - i) - 0.5
    const seed = 7000 + k
    if (hash2(k, 3, 41) < G.trees) {
      const h = G.h[0] + (G.h[1] - G.h[0]) * hash2(k, 4, 41)
      if (hash2(k, 5, 41) < 0.5) spruce(f, x, y, z, h, GREEN_CELLS, seed)
      else broadleaf(f, x, y, z, h * 0.9, GREEN_CELLS, seed)
    } else bush(f, x, y + 0.3, z, G.bush[0] + (G.bush[1] - G.bush[0]) * hash2(k, 6, 41), GREEN_CELLS, seed)
    placed++
  }
  return f.geometry()
}

export type Shore = {
  /** Показать / спрятать берег (башню, мыс, подложку воды). */
  show(v: boolean): void
  /** Камера пролёта в `at`: башня скрыта изнутри, рама фонарной комнаты — только внутри. `inside` —
   *  решить «внутри» самому (вступление меняет башню на раму разом, под вспышкой), иначе — по расстоянию. */
  follow(at: V3, inside?: boolean): void
  /** Цвета берега (мыс, подложка воды) — ночь синяя, рассвет тёплый; `day` — башня в своих цветах. */
  paint(headland: string, sea: string, day?: boolean): void
  /** Только ролик (`VIDEO.outside`, зовёт `intro.ts` каждый кадр после пролога): камера ролика снаружи —
   *  берег, остров и башня видны, рама фонарной комнаты скрыта (на её месте фонарь башни); `false` —
   *  как велели `show` / `follow`. Без перемены — ничего не делает. */
  outside(v: boolean): void
  /** Модели берега (башня, глыбы) загружены и стоят в сцене; ошибка загрузки — тоже «готово». */
  ready: Promise<void>
}

let one: Shore | null = null

/** Берег сцены — один на всех (модель башни грузится раз). Создаётся скрытым. */
export const shore = (scene: Scene): Shore => {
  if (one) return one
  const island = islandGeometry()
  const headland = Mesh.from(island.grass, {
    name: "shore-headland",
    material: Material.lit({ color: HEADLAND.color, roughness: 1 }),
    castShadows: false,
  })
  const cliff = Mesh.from(island.rock, {
    name: "shore-cliff",
    material: Material.lit({ color: HEADLAND.rockNight, roughness: 1 }),
    castShadows: false,
  })
  const green = Mesh.from(greenGeometry(), {
    name: "shore-green",
    material: Material.lit({
      color: HEADLAND.color,
      map: Texture.fromPixels(GREEN.cells.length * 4, 4, palettePixels(GREEN.cells)),
      roughness: 1,
    }),
    castShadows: true, // деревья кладут тени на рассвете (`finale.ts`); ночью теней нет
  })
  // глыбы по урезу — копии `rock_cluster` из пака (их цвета — палитра пака)
  const rocks: Model[] = []
  const rocksLoaded = Model.load(asset("../../assets/models/rock_cluster.glb")).then((m) => {
    const H = HEADLAND
    for (let i = 0; i < H.rocks; i++) {
      const r = i === 0 ? m : m.clone()
      const a = ((i + 0.3 * hash(i, 5)) / H.rocks) * Math.PI * 2
      const s = H.rockScale[0] + (H.rockScale[1] - H.rockScale[0]) * hash(i, 9)
      r.name = "shore-rock"
      r.position = [H.at[0] + Math.sin(a) * H.radius[0] * H.rockAt, -0.6, H.at[2] + Math.cos(a) * H.radius[1] * H.rockAt]
      r.eulerAngles = [0, hash(i, 3) * 360, 0]
      r.scale = [s, s * (0.8 + 0.6 * hash(i, 4)), s]
      scene.add(r)
      rocks.push(r)
    }
    apply()
  })
  const seaPx = new Uint8Array(FAR.tex * FAR.tex * 4)
  const seaTex = Texture.fromPixels(FAR.tex, FAR.tex, seaPixels(SEA.night, ATMOS.calm.horizon, false, seaPx))
  const sea = Mesh.plane({
    name: "shore-sea",
    normal: [0, 1, 0],
    position: SEA.at,
    scale: [SEA.size, 1, SEA.size],
    material: Material.unlit({ map: seaTex }),
    castShadows: false,
    receiveShadows: false,
  })
  scene.add(sea, headland, cliff, green)
  let on = false
  let towerOn = false
  // ролик снаружи (`outside`) и рама фонарной комнаты, как её оставили `show` / `follow`
  let video = false
  let lanternIn = true
  const lantern = (v: boolean): void => {
    lanternIn = v
    showLantern(v && !video)
  }
  // две башни: ночная — копия модели в палитре, сдвинутой в лунную синь, дневная — в родных цветах GLB
  let tower: Model | null = null
  let nightTower: Model | null = null
  let day = false
  const apply = (): void => {
    const o = on || video
    const t = (on && towerOn) || video
    headland.visible = o
    cliff.visible = o
    green.visible = o
    for (const r of rocks) r.visible = o
    sea.visible = o
    if (tower) tower.visible = t && day
    if (nightTower) nightTower.visible = t && !day
  }
  const towerLoaded = Model.load(asset("../../assets/models/lighthouse.glb")).then((m) => {
    const place = (t: Model, name: string): Model => {
      t.name = name
      t.position = [LAMP.x, TOWER.y, LAMP.z]
      t.scale = [TOWER.scale, TOWER.scale, TOWER.scale]
      scene.add(t)
      return t
    }
    nightTower = place(m.clone(), "shore-tower-night")
    const mat = Material.lit({
      map: paletteTexture(PACK_PALETTE.map(towerNight)),
      roughness: TOWER_LOOK.roughness,
      doubleSided: true,
    })
    nightTower.traverse((n) => {
      if (n !== nightTower) n.setMaterial(mat)
    })
    tower = place(m, "shore-tower")
    apply()
  })
  apply()
  const ready = Promise.allSettled([rocksLoaded, towerLoaded]).then(() => undefined)
  one = {
    ready,
    show(v) {
      on = v
      apply()
      if (!v) lantern(true)
    },
    follow(at, inside) {
      const d = Math.hypot(at[0] - LAMP.x, at[2] - LAMP.z)
      towerOn = inside === undefined ? d > TOWER.hideWithin : !inside
      apply()
      lantern(inside === undefined ? d < LANTERN_WITHIN : inside)
    },
    outside(v) {
      if (v === video) return
      video = v
      apply()
      lantern(lanternIn)
    },
    paint(h, s, d = false) {
      headland.material.color = h
      green.material.color = h
      cliff.material.color = d ? HEADLAND.rockDay : HEADLAND.rockNight
      seaTex.update(0, 0, FAR.tex, FAR.tex, seaPixels(s, d ? ATMOS.dawn.horizon : ATMOS.calm.horizon, d, seaPx))
      day = d
      apply()
    },
  }
  return one
}

/** Catmull-Rom по четырём точкам, t ∈ 0…1 между p1 и p2. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
  const t2 = t * t
  const t3 = t2 * t
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
}

/** Точка сплайна по ключам `pick(i)` при k ∈ 0…1 (концы — без перелёта). */
export const along =(pick: (i: number) => V3, n: number, k: number): V3 => {
  const s = Math.max(0, Math.min(1, k)) * (n - 1)
  const i = Math.min(n - 2, Math.floor(s))
  const t = s - i
  const p = (j: number): V3 => pick(Math.max(0, Math.min(n - 1, j)))
  const a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2)
  return [cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), cr(a[2], b[2], c[2], d[2], t)]
}

/** Ставит камеру на пролёт `path` при k ∈ 0…1 (сплайн по ключам, fov — линейно между ключами).
 *  Возвращает, где камера. */
export const fly = (cam: Camera, path: readonly Key[], k: number): V3 => {
  const at = along((i) => path[i].at, path.length, k)
  cam.position = at
  cam.lookAt(along((i) => path[i].look, path.length, k))
  const s = Math.max(0, Math.min(1, k)) * (path.length - 1)
  const i = Math.min(path.length - 2, Math.floor(s))
  setFov(cam, path[i].fov + (path[i + 1].fov - path[i].fov) * (s - i))
  return at
}
