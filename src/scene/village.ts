// Рыбацкая деревня у гавани (#133): домики на ближнем берегу (`VILLAGE`, `SHORE` в `core/controls.ts`)
// по обе стороны от тропы к причалу. Каждый корабль в гавани зажигает в деревне ещё одно тёплое окно
// (событие `ship … docked`), в начале ночи горят только дежурные. Пятно луча у дома — в окне вспыхивает
// свет и мелькает силуэт (машут смотрителю). Из труб тянется дым по ветру: в тумане гуще и тонет в
// дымке, в дождь и шторм рвётся, на рассвете тонкий утренний; окна гаснут, дома теплеют.
// Дёшево для телефона: стены, крыши, трубы, тёмные окна и дым — по одной `InstancedMesh` на материал,
// тень отбрасывают только стены и крыши — от прожектора луча (#174: за домом темно; солнце луны без теней);
// свои материалы — только у горящих окон (скрытое окно не рисуется). Раскладка фиксирована,
// порядок окон — по сиду: тот же сид → тот же кадр.
import { clock } from "../core/clock"
import { beamRadius, HAMLET, SHORE } from "../core/controls"
import { bus, evt } from "../core/events"
import { daylight, flash, glass, lamp, nightTime, phase, seed, spot, stage, weather } from "../core/state"
import { rng } from "./bay"
import { brickTexture, plasterTexture, stoneTexture } from "./masonry"
import { headlandY } from "./shore"
import { ATMOS } from "./world"

type Rgb = [number, number, number]

/** Дом: центр `x`, `z`; ширина `w` и глубина `d` (до поворота — по x и z), высота стен `wall` и крыши
 *  `roof`, м; конёк вдоль `z` (фронтон — к фасаду) или `x` (скат к фасаду); материалы стен / крыши;
 *  поворот `yaw`, ° (0 — фасад к маяку, +z); земля `y` (по умолчанию — `SHORE.height`). */
export type House = { x: number; z: number; w: number; d: number; wall: number; roof: number; ridge: "x" | "z"; walls: number; tiles: number; yaw: number; y?: number }

/** Раскладка: слева от тропы пять домов, справа четыре. На плане ночи в кадре — ближние к тропе
 *  (|x| ≲ 19), дальние видны с пролётов вступления и рассвета. Дома в кадре ночи ниже (с крышей
 *  3,8…4,5 м) и дальше от тропы — не перетягивают взгляд с залива (#140); дальние — 4,7…6 м. Каждый
 *  чуть повёрнут (`yaw` в пределах ±7°) — ряд не стоит по линейке. */
const SHORE_HOUSES: House[] = [
  { x: -8.3, z: -18.7, w: 4.0, d: 3.6, wall: 2.5, roof: 1.4, ridge: "z", walls: 0, tiles: 0, yaw: -4 },
  { x: -13.3, z: -17.8, w: 4.2, d: 4.0, wall: 2.7, roof: 1.6, ridge: "z", walls: 1, tiles: 1, yaw: 5 },
  { x: -18.2, z: -18.8, w: 3.8, d: 3.4, wall: 2.4, roof: 1.4, ridge: "z", walls: 2, tiles: 0, yaw: -7 },
  { x: -21.9, z: -16.2, w: 4.4, d: 4.0, wall: 3.6, roof: 2.4, ridge: "x", walls: 0, tiles: 1, yaw: 6 },
  { x: -26.0, z: -18.9, w: 3.6, d: 3.2, wall: 2.9, roof: 1.8, ridge: "z", walls: 1, tiles: 0, yaw: -3 },
  { x: 18.4, z: -18.7, w: 4.0, d: 3.6, wall: 2.6, roof: 1.5, ridge: "z", walls: 1, tiles: 1, yaw: 4 },
  { x: 22.6, z: -17.2, w: 4.6, d: 4.0, wall: 3.5, roof: 2.3, ridge: "x", walls: 0, tiles: 0, yaw: -6 },
  { x: 26.9, z: -18.9, w: 3.6, d: 3.2, wall: 2.7, roof: 1.8, ridge: "z", walls: 2, tiles: 1, yaw: 7 },
  { x: 30.2, z: -15.8, w: 3.4, d: 3.6, wall: 3.2, roof: 2.0, ridge: "x", walls: 0, tiles: 0, yaw: -3 },
]

/** Хутор на плато острова маяка (`HAMLET`): размеры и материалы по порядку мест; земля — самая высокая
 *  точка травы под домом (`headlandY`), низ стен уходит в бугры. */
const HAMLET_LOOK: Omit<House, "x" | "z" | "yaw" | "y">[] = [
  { w: 3.8, d: 3.4, wall: 2.5, roof: 1.6, ridge: "z", walls: 2, tiles: 0 },
  { w: 4.2, d: 3.6, wall: 2.6, roof: 1.7, ridge: "x", walls: 1, tiles: 1 },
  { w: 3.6, d: 3.2, wall: 2.4, roof: 1.5, ridge: "z", walls: 0, tiles: 1 },
  { w: 4.0, d: 3.4, wall: 2.8, roof: 1.8, ridge: "x", walls: 2, tiles: 0 },
  { w: 3.4, d: 3.0, wall: 2.3, roof: 1.5, ridge: "z", walls: 1, tiles: 0 },
  { w: 3.8, d: 3.6, wall: 2.6, roof: 1.7, ridge: "z", walls: 0, tiles: 1 },
]
const HAMLET_HOUSES: House[] = HAMLET.at.map((p, i) => {
  const L = HAMLET_LOOK[i % HAMLET_LOOK.length]
  const r = (p.yaw * Math.PI) / 180
  let y = headlandY(p.x, p.z)
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lx = (u * L.w) / 2, lz = (v * L.d) / 2
    y = Math.max(y, headlandY(p.x + lx * Math.cos(r) + lz * Math.sin(r), p.z - lx * Math.sin(r) + lz * Math.cos(r)))
  }
  return { ...L, x: p.x, z: p.z, yaw: p.yaw, y }
})

/** Все дома (берег, потом хутор) — для раскладки и для луча, который упирается в крыши (`beam-block.ts`). */
export const HOUSES: House[] = [...SHORE_HOUSES, ...HAMLET_HOUSES]

/** Свес крыши за стены, м: по ширине `w` и глубине `d` дома. */
export const EAVES = { w: 0.5, d: 0.45 }

/** Точка в системе дома (`lx` вдоль ширины, `lz` к фасаду) → мир; `ly` — как есть. */
const at = (h: House, lx: number, ly: number, lz: number): [number, number, number] => {
  const r = (h.yaw * Math.PI) / 180
  const c = Math.cos(r), s = Math.sin(r)
  return [h.x + lx * c + lz * s, ly, h.z - lx * s + lz * c]
}

/** Цоколь: каменный пояс по низу стен, шире стены на `out` м, высотой `h` м над землёй; низ стен и
 *  цоколя уходит под землю на `sink` м (бугры острова, кромка берега — дом не висит). */
const PLINTH = { out: 0.12, h: 0.42, sink: 0.7, color: [104, 100, 106] as Rgb }

/** Вид: палитра пака гавани (тёплое дерево, песчаник, побелка; черепица приглушённая), ночью — уходит к
 *  сказочно-синему `nightBlue` на `nightMix` и чуть светится `nightGlow` (силуэт, не чёрный). */
const LOOK = {
  /** Стены: кирпич (`masonry.ts`) и две побелки с трещинами и отбитыми кусками. */
  walls: [[156, 92, 66], [184, 151, 122], [200, 184, 160]] as Rgb[],
  tiles: [[142, 82, 64], [112, 96, 104]] as Rgb[],
  chimney: [118, 78, 64] as Rgb,
  pane: [34, 40, 66] as Rgb,
  plinth: PLINTH.color,
  /** Дверь в фасаде к маяку — тёмное дерево. */
  door: [40, 30, 38] as Rgb,
  /** Рамы, переплёт и подоконники окон — светлое крашеное дерево. */
  trim: [222, 214, 196] as Rgb,
  /** Ящики с цветами под окнами и цветы в них. */
  planter: [96, 62, 44] as Rgb,
  bloom: [214, 92, 112] as Rgb,
  nightBlue: [54, 74, 128] as Rgb,
  nightMix: 0.62,
  /** Свечение силуэта ночью (sRGB) — гаснет к рассвету. */
  nightGlow: [14, 20, 40] as Rgb,
  /** Рассвет: палитра × тёплый оттенок. */
  dawnTint: [1.06, 0.94, 0.9] as Rgb,
  roughness: 0.95,
  /** На пике вспышки цвет × (1 − это): силуэт на белёсом небе. */
  flashDark: 0.75,
  /** В густом тумане цвет на столько уходит к оттенку тумана × `fogShade`: туман сцены и пелены сами
   *  высветляют дома — уводить к светлому оттенку тумана значило бы белые крыши (#140). Берег — передний
   *  план, туман начинается за гаванью (#156): дома почти держат свой цвет. */
  fogSink: 0.15,
  fogShade: 0.45,
  fogFrom: 0.3,
  fogTo: 0.7,
  /** Мокрые под дождём (`weather.rain`): крыши темнеют на `wetRoof`, стены и трубы — на `wetWall`,
   *  свечение силуэта — на `wetGlow`. Иначе в дождь верхние грани светлели и читались как снег. */
  wetRoof: 0.5,
  wetWall: 0.3,
  wetGlow: 0.6,
  /** Рассвет на ночи — с этой секунды за столько с (как `coast.ts`). */
  dawnFrom: 156,
  dawnTime: 8,
}

/** Окна: тёплое HDR-свечение под bloom; `rise` — с — нарастание при зажигании, `fall` — угасание;
 *  `duty` — сколько дежурных горит в начале ночи; в тумане тускнеют на `fogDim`, на рассвете — на `dawnDim`. */
const WINDOW = {
  glow: [12, 5.3, 1.5] as Rgb,
  rise: 1.0,
  fall: 2.5,
  duty: 2,
  /** |x| окна меньше этого — в кадре плана ночи (у тропы; дальше — за краем окна фонарной). */
  seenX: 15,
  fogDim: 0.45,
  dawnDim: 1,
  /** Размер окна стены и чердачного, м. */
  size: [0.9, 1.0] as [number, number],
  attic: [0.6, 0.6] as [number, number],
}

/** Рама окна: светлая коробка шире стекла на `frame` м с каждой стороны, переплёт — крест из
 *  брусков `bar` м (горизонталь выше середины на `barUp` доли высоты), подоконник — `sill` (вынос,
 *  толщина, м). Под окном стены у части домов — ящик с цветами (`planter`: доля окон; `blooms` цветков). */
const FRAME = { frame: 0.08, bar: 0.07, barUp: 0.12, sill: [0.14, 0.08] as [number, number], planter: 0.45, blooms: 3 }

/** Силуэты в окнах фасада — тёмные плоские фигуры на стекле: на горящем окне читаются силуэтом, на
 *  тёмном почти не видны. Вид — по хешу окна: занавески, горшок с цветком, кот, пусто (только переплёт). */
const SIL = { color: "#1a1626", depth: 0.015 }

/** Дверь и фонарь у двери на фасаде к маяку (#140): горят всю ночь у каждого дома — фасады читаются
 *  домами, а не плоской массой. `glow` — HDR под bloom, тусклее окна; в тумане и на рассвете гаснет
 *  как окна, во вспышку — тоже. Размеры, м: дверь `door` (ширина, высота), фонарь — куб `size`. */
const LANTERN = { glow: [10, 4.8, 1.4] as Rgb, size: 0.24, door: [0.8, 1.6] as [number, number] }

/** Отклик на луч: пятно ближе `beamRadius + полуразмер дома + reach` — в окне вспышка и силуэт на
 *  `time` с, не чаще раза в `gap` с на дом; `boost` — на сколько ярче окна на пике. */
const WAVE = { reach: 1.5, gap: 6, time: 2.6, boost: 1.4 }

/** Дым: клубов на трубу, время жизни (с), подъём (м/с), снос ветром (м/с при wind 0 / 1), размер клуба
 *  (м: при рождении / прирост за жизнь); туман — × `fogSize`, × `fogLife`; дождь и шторм — жизнь короче
 *  на `tearLife`, клубы рваные. Рассвет — тоньше на `dawnThin`. */
const SMOKE = {
  puffs: 6,
  life: 5,
  rise: 0.75,
  drift: [0.25, 2.4] as [number, number],
  size: [0.22, 0.75] as [number, number],
  fogSize: 1.55,
  fogLife: 1.35,
  tearLife: 0.5,
  dawnThin: 0.45,
  night: [104, 120, 168] as Rgb,
  dawn: [226, 206, 198] as Rgb,
  alpha: 0x48,
  alphaFog: 0x70,
  alphaDawn: 0x34,
}

/** Шаг обновления, игровые с (как вода и чайки — 30 Гц). Большой кадр ускоренной ночи режется до `MAX_DT`. */
const STEP = 1 / 30
const MAX_DT = 0.1

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}
const hash = (i: number, j: number, s: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}
const hex = (c: readonly number[]): string =>
  "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")
const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t)

/** Черепица — стилизованная, процедурная (без файлов): `cols` × `rows` плиток на скат, `px` — пикселей
 *  на плитку. Ряд: у нижней кромки светлее (`lip`), к верху — в тени кромки ряда выше (`shade`); стык
 *  плиток — мягкая тёмная полоса (`joint`), ряды вразбежку; плитки чуть разной яркости (`jitter`). Всё —
 *  множитель цвета материала (≤ 1): палитра и перекраска по этапу (`draw`) остаются как были.
 *  Скат в кадре ~60–100 px: плитки крупные, без тонких линий — без мипов они бы рябили. */
const TILE = { cols: 6, rows: 5, px: 8, lip: 1, shade: 0.66, joint: 0.8, jitter: 0.07 }
/** UV фронтонов — середина плитки нижнего ряда: ровный цвет крыши без узора. */
const GABLE_UV = [0.5 / TILE.cols, 0.5 / TILE.rows]

const roofTexture = (): Texture => {
  const W = TILE.cols * TILE.px, H = TILE.rows * TILE.px
  const px = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    // v = 0 (карниз) — последний ряд данных
    const v = 1 - (y + 0.5) / H
    const row = Math.floor(v * TILE.rows)
    const t = v * TILE.rows - row // 0 у нижней кромки ряда, 1 — под кромкой ряда выше
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W
      const s = u * TILE.cols + (row % 2) * 0.5
      const col = Math.floor(s)
      const f = s - col
      const edge = Math.min(f, 1 - f) * TILE.px // пикселей до стыка
      let k = TILE.lip + (TILE.shade - TILE.lip) * t * t
      if (edge < 1) k *= TILE.joint + (1 - TILE.joint) * edge
      k *= 1 - TILE.jitter * hash(col, row, 3)
      const i = (y * W + x) * 4
      px[i] = px[i + 1] = px[i + 2] = Math.round(255 * k)
      px[i + 3] = 255
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Двускатная крыша: призма x ∈ ±0,5, z ∈ ±0,5, y 0…1, конёк вдоль z; плоские грани, без дна.
 *  UV скатов: u — вдоль конька, v — от карниза (0) к коньку (1) — под `roofTexture`. */
const roofGeometry = (): Geometry => {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const face = (pts: number[][], n: number[], slope: boolean): void => {
    const m = Math.hypot(n[0], n[1], n[2]) || 1
    for (const p of pts) {
      pos.push(p[0], p[1], p[2])
      nrm.push(n[0] / m, n[1] / m, n[2] / m)
      if (slope) uv.push(p[2] + 0.5, p[1])
      else uv.push(GABLE_UV[0], GABLE_UV[1])
    }
  }
  const L = [-0.5, 0, -0.5], Lf = [-0.5, 0, 0.5], T = [0, 1, -0.5], Tf = [0, 1, 0.5], R = [0.5, 0, -0.5], Rf = [0.5, 0, 0.5]
  // скаты (по два треугольника), фронтоны
  face([L, Lf, Tf, L, Tf, T], [-1, 0.5, 0], true)
  face([R, T, Tf, R, Tf, Rf], [1, 0.5, 0], true)
  face([Lf, Rf, Tf], [0, 0, 1], false)
  face([R, L, T], [0, 0, -1], false)
  const n = pos.length / 3
  const idx = new Uint16Array(n)
  for (let i = 0; i < n; i++) idx[i] = i
  return new Geometry(new Float32Array(pos), new Float32Array(nrm), idx, new Float32Array(uv))
}

/** Место окна: `mid` — середина бруска сквозь дом, `span` — его глубина; `lx`, `face` — в системе дома
 *  (для рамы, силуэтов, подоконника); `attic` — чердачное. */
type Slot = { house: number; x: number; y: number; z: number; mid: [number, number, number]; span: number; yaw: number; w: number; h: number; lx: number; face: number; attic: boolean }
type Win = { house: number; x: number; y: number; z: number; w: number; h: number; seen: boolean; mesh: Mesh; mat: Material; lvl: number; target: number; key: number }
type Home = { h: House; win: number; fig: Mesh; pulse: number; waveAt: number; figX: number; figY: number; figZ: number; chimney: [number, number, number] }

/** Деревня. Читает `spot`, `lamp`, `glass`, `weather`, `stage`, `phase`, `nightTime`, `flash`, `seed`;
 *  ловит `night` (сброс, дежурные окна) и `ship … docked` (новое окно). Лог `[evt] village duty|window|wave`. */
export class Village extends System<"village"> {
  private wins: Win[] = []
  private homes: Home[] = []
  private order: number[] = []
  private next = 0
  private lit = 0
  private t = 0
  private acc = 0
  private walls: Material[] = []
  private tiles: Material[] = []
  private chimney!: Material
  private plinth!: Material
  private pane!: Material
  private door!: Material
  private trim!: Material
  private planter!: Material
  private bloom!: Material
  private lantern!: Material
  private lanternKey = -1
  private smoke!: InstancedMesh
  private smokeMat!: Material
  private linear: number[] = []
  private colorKey = ""
  private smokeKey = ""

  protected onAttach(): void {
    const lit = (c: readonly number[], map?: Texture): Material =>
      Material.lit({ color: hex(c), roughness: LOOK.roughness, emissive: hex(LOOK.nightGlow), map })
    const plaster = plasterTexture()
    this.walls = LOOK.walls.map((c, i) => lit(c, i === 0 ? brickTexture() : plaster))
    const tileMap = roofTexture()
    this.tiles = LOOK.tiles.map((c) => lit(c, tileMap))
    this.chimney = lit(LOOK.chimney)
    this.plinth = lit(LOOK.plinth, stoneTexture())
    this.trim = lit(LOOK.trim)
    this.planter = lit(LOOK.planter)
    this.bloom = lit(LOOK.bloom)
    this.pane = Material.lit({ color: hex(LOOK.pane), roughness: 0.4 })
    this.door = Material.lit({ color: hex(LOOK.door), roughness: LOOK.roughness })
    const peak = Math.max(...WINDOW.glow)
    this.linear = WINDOW.glow.map((c) => peak * Math.pow(c / peak, 2.2))
    this.lantern = Material.lit({ color: "#000000", emissive: hex(LANTERN.glow.map((c) => (c / peak) * 255)) })
    const doors = new InstancedMesh(Geometry.box(1), HOUSES.length, { name: "village-door", material: this.door, castShadows: false })
    const lanterns = new InstancedMesh(Geometry.box(1), HOUSES.length, { name: "village-lantern", material: this.lantern, castShadows: false })

    const box = Geometry.box(1)
    const wallSets = this.walls.map((m, i) => {
      const n = HOUSES.filter((h) => h.walls === i).length
      return new InstancedMesh(box, Math.max(1, n), { name: "village-wall", material: m, castShadows: true })
    })
    const roofGeo = roofGeometry()
    const roofSets = this.tiles.map((m, i) => {
      const n = HOUSES.filter((h) => h.tiles === i).length
      return new InstancedMesh(roofGeo, Math.max(1, n), { name: "village-roof", material: m, castShadows: true })
    })
    const chimneys = new InstancedMesh(box, HOUSES.length, { name: "village-chimney", material: this.chimney, castShadows: true })
    const plinths = new InstancedMesh(box, HOUSES.length, { name: "village-plinth", material: this.plinth, castShadows: true })
    const figMat = Material.unlit({ color: "#1a1626" })
    const wallAt = [0, 0, 0]
    const roofAt = [0, 0]

    // окна на фасаде (+z дома, к маяку): у фронтона — два на стене и чердачное, у ската — три на стене
    const slots: Slot[] = []
    HOUSES.forEach((h, i) => {
      const ground = h.y ?? SHORE.height
      const q = Quat.fromEuler(0, h.yaw, 0)
      const P = PLINTH
      wallSets[h.walls].setAt(wallAt[h.walls]++, {
        position: at(h, 0, ground + (h.wall - P.sink) / 2, 0),
        rotation: q,
        scale: [h.w, h.wall + P.sink, h.d],
      })
      plinths.setAt(i, {
        position: at(h, 0, ground + (P.h - P.sink) / 2, 0),
        rotation: q,
        scale: [h.w + 2 * P.out, P.h + P.sink, h.d + 2 * P.out],
      })
      const ow = EAVES.w, od = EAVES.d
      const rot = h.yaw + (h.ridge === "z" ? 0 : 90)
      const sc: [number, number, number] = h.ridge === "z" ? [h.w + ow, h.roof, h.d + od] : [h.d + od, h.roof, h.w + ow]
      roofSets[h.tiles].setAt(roofAt[h.tiles]++, { position: at(h, 0, ground + h.wall, 0), rotation: Quat.fromEuler(0, rot, 0), scale: sc })
      // труба: на скате, ближе к краю; низ уходит в крышу
      const cx = h.ridge === "z" ? h.w * 0.24 * (i % 2 ? -1 : 1) : h.w * 0.28 * (i % 2 ? -1 : 1)
      const cz = h.ridge === "z" ? -h.d * 0.18 : -h.d * 0.16
      const half = h.ridge === "z" ? (h.w + ow) / 2 : (h.d + od) / 2
      const off = h.ridge === "z" ? Math.abs(cx) : Math.abs(cz)
      const surf = h.wall + h.roof * (1 - off / half)
      const top = h.wall + h.roof + 0.55
      const bottom = surf - 0.25
      chimneys.setAt(i, { position: at(h, cx, ground + (top + bottom) / 2, cz), rotation: q, scale: [0.5, top - bottom, 0.5] })
      const face = h.d / 2 + 0.02
      const back = -h.d / 2 - 0.02
      const y = ground + h.wall * 0.66
      // дверь посередине фасада (под средним окном у ската — не выше его низа), фонарь — над дверью
      // между окнами у фронтона, сбоку от двери под окнами у ската
      const doorH = Math.min(LANTERN.door[1], h.wall * 0.66 - WINDOW.size[1] / 2 - 0.12)
      doors.setAt(i, { position: at(h, 0, ground + doorH / 2, face), rotation: q, scale: [LANTERN.door[0], doorH, 0.08] })
      const lx = h.ridge === "z" ? 0 : LANTERN.door[0] / 2 + 0.24
      const ly = h.ridge === "z" ? ground + doorH + 0.26 : ground + doorH - 0.15
      lanterns.setAt(i, { position: at(h, lx, ly, face + 0.12), rotation: q, scale: LANTERN.size })
      const first = slots.length
      const slot = (sx: number, sy: number, f: number, bk: number, w: number, hh: number): void => {
        const p = at(h, sx, sy, f)
        slots.push({ house: i, x: p[0], y: sy, z: p[2], mid: at(h, sx, sy, (f + bk) / 2), span: f - bk, yaw: h.yaw, w, h: hh, lx: sx, face: f, attic: w < WINDOW.size[0] })
      }
      const xs = h.ridge === "z" ? [-0.24, 0.24] : [-0.3, 0, 0.3]
      for (const k of xs) slot(h.w * k, y, face, back, WINDOW.size[0], WINDOW.size[1])
      // чердачное — чуть впереди фронтона с выносом крыши
      if (h.ridge === "z") slot(0, ground + h.wall + h.roof * 0.36, face + 0.23, back - 0.23, WINDOW.attic[0], WINDOW.attic[1])
      const fig = Mesh.capsule({ name: "village-figure", radius: 0.11, length: 0.22, material: figMat, castShadows: false })
      fig.visible = false
      this.scene.add(fig)
      const fp = at(h, h.w * xs[0], y - 0.12, face + 0.03)
      this.homes.push({
        h, win: first, fig, pulse: 0, waveAt: -99,
        figX: fp[0], figY: fp[1], figZ: fp[2],
        chimney: at(h, cx, ground + top, cz),
      })
    })
    for (const s of wallSets) s.commit()
    for (const s of roofSets) s.commit()
    chimneys.commit()
    plinths.commit()
    doors.commit()
    lanterns.commit()

    const panes = new InstancedMesh(Geometry.box(1), slots.length, { name: "village-pane", material: this.pane, castShadows: false })
    slots.forEach((s, i) => {
      // окно — брусок сквозь дом: горит и на фасаде, и на задней стене (пролёты), одним мешем
      const q = Quat.fromEuler(0, s.yaw, 0)
      panes.setAt(i, { position: s.mid, rotation: q, scale: [s.w, s.h, s.span] })
      const mat = Material.lit({ color: "#000000", emissive: hex(WINDOW.glow.map((c) => (c / peak) * 255)) })
      mat.set("emissive", [0, 0, 0])
      const mesh = Mesh.box({ name: "village-window", position: s.mid, scale: [s.w * 0.92, s.h * 0.92, s.span + 0.03], material: mat, castShadows: false })
      mesh.quaternion = q
      mesh.visible = false
      this.scene.add(mesh)
      // в кадре ночи — только окна береговых домов у тропы (хутор на острове — под камерой)
      const seen = s.house < SHORE_HOUSES.length && Math.abs(s.x) < WINDOW.seenX
      this.wins.push({ house: s.house, x: s.x, y: s.y, z: s.z, w: s.w, h: s.h, seen, mesh, mat, lvl: 0, target: 0, key: -1 })
    })
    panes.commit()
    this.scene.add(...this.windowDetails(slots))

    this.smokeMat = Material.unlit({ color: hex(SMOKE.night) + SMOKE.alpha.toString(16), transparent: true })
    this.smoke = new InstancedMesh(Geometry.sphere({ radius: 0.5, widthSegments: 7, heightSegments: 5 }), HOUSES.length * SMOKE.puffs, {
      name: "village-smoke",
      material: this.smokeMat,
      castShadows: false,
    })
    this.scene.add(...wallSets, ...roofSets, chimneys, plinths, panes, doors, lanterns, this.smoke)

    this.reset(seed.value, false)
    bus.on("night", (s) => this.reset(s, true))
    bus.on("ship", (_id, state) => {
      if (state === "docked") this.lightNext()
    })
  }

  /** Рамы, переплёты, подоконники, ящики с цветами и силуэты в окнах — по `InstancedMesh` на материал.
   *  Рама и переплёт — сквозь дом, как стекло (видны и с пролётов); подоконник, ящик и силуэты — на
   *  фасаде. Окно, где машет фигура (первое окно дома), — без силуэта. */
  private windowDetails(slots: Slot[]): InstancedMesh[] {
    type Part = { position: [number, number, number]; rotation: Quat; scale: [number, number, number] }
    const trim: Part[] = [], planter: Part[] = [], bloom: Part[] = [], silBox: Part[] = [], silBall: Part[] = []
    const F = FRAME
    const firsts = new Set(this.homes.map((hm) => hm.win))
    slots.forEach((s, i) => {
      const h = HOUSES[s.house]
      const q = Quat.fromEuler(0, s.yaw, 0)
      const put = (to: Part[], lx: number, y: number, lz: number, scale: [number, number, number]): void => {
        to.push({ position: at(h, lx, y, lz), rotation: q, scale })
      }
      // рама — чуть тоньше стекла (стекло перед ней), переплёт — толще (перед свечением окна)
      trim.push({ position: s.mid, rotation: q, scale: [s.w + 2 * F.frame, s.h + 2 * F.frame, s.span - 0.01] })
      trim.push({ position: s.mid, rotation: q, scale: [F.bar, s.h, s.span + 0.06] })
      const [mx, , mz] = s.mid
      trim.push({ position: [mx, s.y + s.h * F.barUp, mz], rotation: q, scale: [s.w, F.bar, s.span + 0.06] })
      if (s.attic) return
      const sillY = s.y - s.h / 2 - F.frame - F.sill[1] / 2
      put(trim, s.lx, sillY, s.face + F.sill[0] / 2 - 0.02, [s.w + 2 * F.frame + 0.1, F.sill[1], F.sill[0]])
      // ящик с цветами — не над дверью (среднее окно у ската)
      if (Math.abs(s.lx) > 0.01 && hash(i, s.house, 5) < F.planter) {
        const py = sillY - F.sill[1] / 2 - 0.11
        put(planter, s.lx, py, s.face + 0.1, [s.w * 0.85, 0.2, 0.2])
        for (let j = 0; j < F.blooms; j++) {
          const d = 0.15 + 0.06 * hash(i, j, 6)
          put(bloom, s.lx + (j - 1) * s.w * 0.28, py + 0.13, s.face + 0.12, [d, d, d])
        }
      }
      if (firsts.has(i)) return
      // силуэт — между свечением окна и переплётом
      const z = s.face + 0.02
      const ix = s.w * 0.46, yb = s.y - s.h * 0.46
      const D = SIL.depth
      const kind = Math.floor(hash(i, s.house, 7) * 4)
      if (kind === 0) {
        // занавески по краям
        for (const side of [-1, 1]) put(silBox, s.lx + side * (ix - s.w * 0.1), s.y + s.h * 0.02, z, [s.w * 0.2, s.h * 0.9, D])
      } else if (kind === 1) {
        // горшок с цветком на подоконнике
        put(silBox, s.lx - s.w * 0.2, yb + 0.07, z, [0.16, 0.14, D])
        put(silBall, s.lx - s.w * 0.2, yb + 0.24, z, [0.3, 0.26, D])
      } else if (kind === 2) {
        // кот: тело, голова, уши
        const cx = s.lx + s.w * 0.12
        put(silBall, cx, yb + 0.1, z, [0.32, 0.2, D])
        put(silBall, cx + 0.15, yb + 0.22, z, [0.15, 0.14, D])
        for (const e of [-1, 1]) put(silBox, cx + 0.15 + e * 0.045, yb + 0.3, z, [0.04, 0.06, D])
      }
    })
    const box = Geometry.box(1)
    const ball = Geometry.sphere({ radius: 0.5, widthSegments: 10, heightSegments: 6 })
    const dark = Material.unlit({ color: SIL.color })
    const build = (name: string, geo: Geometry, mat: Material, parts: Part[]): InstancedMesh => {
      const m = new InstancedMesh(geo, Math.max(1, parts.length), { name, material: mat, castShadows: false })
      parts.forEach((p, i) => m.setAt(i, p))
      if (!parts.length) m.setAt(0, { position: [0, -50, 0], scale: 0 })
      m.commit()
      return m
    }
    return [
      build("village-frame", box, this.trim, trim),
      build("village-planter", box, this.planter, planter),
      build("village-bloom", ball, this.bloom, bloom),
      build("village-silhouette", box, dark, silBox),
      build("village-silhouette", ball, dark, silBall),
    ]
  }

  /** Новая ночь: окна гаснут, порядок — по сиду (сначала окна домов в кадре ночи), горят дежурные. */
  private reset(s: number, log: boolean): void {
    const r = rng(s * 7919 + 133)
    const shuffled = (ids: number[]): number[] => {
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1)) % (i + 1)
        ;[ids[i], ids[j]] = [ids[j], ids[i]]
      }
      return ids
    }
    const ids = this.wins.map((_, i) => i)
    // дежурные — одно окно в кадре ночи и одно за кадром (видно с пролётов); дальше — сначала окна
    // в кадре: каждый корабль в гавани зажигает окно, которое игрок видит
    const seen = (w: Win): boolean => w.seen
    const a = shuffled(ids.filter((i) => seen(this.wins[i])))
    const b = shuffled(ids.filter((i) => !seen(this.wins[i])))
    this.order = [a[0], b[0], ...a.slice(1), ...b.slice(1)]
    for (const w of this.wins) (w.lvl = 0), (w.target = 0)
    for (const hm of this.homes) (hm.pulse = 0), (hm.waveAt = -99), (hm.fig.visible = false)
    this.next = 0
    this.lit = 0
    this.t = 0
    this.acc = 0
    for (let k = 0; k < WINDOW.duty; k++) {
      const w = this.wins[this.order[this.next++]]
      w.lvl = 1
      w.target = 1
    }
    if (log) evt("village", "duty", WINDOW.duty)
    this.draw(0)
  }

  /** Корабль в гавани — следующее окно по порядку нарастает за `WINDOW.rise`. */
  private lightNext(): void {
    if (this.next >= this.order.length) return
    this.wins[this.order[this.next++]].target = 1
    this.lit++
    evt("village", "window", this.lit)
  }

  update(): void {
    if (phase.value === "paused") return
    this.acc += clock.dt
    if (this.acc < STEP - 1e-6) return
    const dt = Math.min(MAX_DT, this.acc)
    this.acc = 0
    this.t += dt
    this.wave()
    this.draw(dt)
  }

  /** Пятно у дома в ночи — вспышка окна и силуэт (не чаще `WAVE.gap` на дом). */
  private wave(): void {
    if (phase.value !== "night" || daylight.value) return
    const sp = spot.value
    const r = beamRadius(lamp.value, glass.value) + WAVE.reach
    // отзывается ближайший к пятну дом (пятно широкое — иначе вспыхивал бы весь край деревни разом)
    let best = -1
    let bestD = r
    this.homes.forEach((hm, i) => {
      const h = hm.h
      const dx = Math.max(0, Math.abs(sp.x - h.x) - h.w / 2)
      const dz = Math.max(0, Math.abs(sp.z - h.z) - h.d / 2)
      const d = Math.hypot(dx, dz)
      if (d <= bestD) (bestD = d), (best = i)
    })
    if (best < 0) return
    const hm = this.homes[best]
    if (this.t - hm.waveAt < WAVE.gap) return
    hm.waveAt = this.t
    hm.pulse = 1
    evt("village", "wave", best)
  }

  private draw(dt: number): void {
    const ph = phase.value
    const wt = weather.value
    const dawn = ph === "dawn" || stage.value === "dawn" ? 1 : smooth((nightTime.value - LOOK.dawnFrom) / LOOK.dawnTime)
    const fogK = smooth((wt.fog - LOOK.fogFrom) / (LOOK.fogTo - LOOK.fogFrom))
    const fl = Math.round(clamp01(flash.value) * 10) / 10

    // дома: ночь — синие силуэты, рассвет — тёплая палитра; туман и вспышка — как мысы `coast.ts`
    const wet = Math.round(clamp01(wt.rain) * (1 - dawn) * 20) / 20
    const key = Math.round(dawn * 40) + ":" + Math.round(fogK * 20) + ":" + fl + ":" + wet + ":" + stage.value
    if (key !== this.colorKey) {
      this.colorKey = key
      const tint = ATMOS[stage.value].fog.map((v) => v * (LOOK.fogShade + (1 - LOOK.fogShade) * dawn))
      const paint = (m: Material, c: readonly number[], soak: number): void => {
        const night = mix(c, LOOK.nightBlue, LOOK.nightMix)
        const day = c.map((v, i) => v * LOOK.dawnTint[i])
        const base = mix(night, day, dawn)
        const col = mix(base, tint, LOOK.fogSink * fogK).map((v) => v * (1 - LOOK.flashDark * fl) * (1 - soak * wet))
        m.color = hex(col)
        m.set("emissive", LOOK.nightGlow.map((v) => Math.pow(v / 255, 2.2) * (1 - dawn) * (1 - fl) * (1 - LOOK.wetGlow * wet)))
      }
      this.walls.forEach((m, i) => paint(m, LOOK.walls[i], LOOK.wetWall))
      this.tiles.forEach((m, i) => paint(m, LOOK.tiles[i], LOOK.wetRoof))
      paint(this.chimney, LOOK.chimney, LOOK.wetWall)
      paint(this.plinth, LOOK.plinth, LOOK.wetWall)
      paint(this.trim, LOOK.trim, LOOK.wetWall)
      paint(this.planter, LOOK.planter, LOOK.wetWall)
      paint(this.bloom, LOOK.bloom, LOOK.wetWall)
      this.pane.color = hex(mix(mix(LOOK.pane, LOOK.walls[1], dawn * 0.4), tint, LOOK.fogSink * fogK))
      this.door.color = hex(mix(LOOK.door, LOOK.walls[0], dawn * 0.3).map((v) => v * (1 - LOOK.wetWall * wet)))
    }

    // окна: нарастание / угасание, вспышка отклика, рассвет и туман гасят
    for (const hm of this.homes) hm.pulse = Math.max(0, hm.pulse - dt / WAVE.time)
    const dim = (1 - WINDOW.fogDim * fogK) * (1 - WINDOW.dawnDim * dawn) * (1 - fl)
    this.wins.forEach((w, i) => {
      if (w.lvl < w.target) w.lvl = Math.min(w.target, w.lvl + dt / WINDOW.rise)
      else if (w.lvl > w.target) w.lvl = Math.max(w.target, w.lvl - dt / WINDOW.fall)
      const hm = this.homes[w.house]
      const p = hm.win === i ? hm.pulse : 0
      const bump = p > 0 ? Math.sin(Math.PI * Math.min(1, (1 - p) * 1.6)) * (p > 0.05 ? 1 : p / 0.05) : 0
      const k = Math.round((smooth(w.lvl) * dim + WAVE.boost * bump * (1 - fl)) * 50) / 50
      if (k === w.key) return
      w.key = k
      const on = k > 0.01
      if (w.mesh.visible !== on) w.mesh.visible = on
      if (on) w.mat.set("emissive", this.linear.map((c) => c * k))
    })
    // фонари у дверей: всю ночь, гаснут как окна (туман, рассвет — совсем, вспышка)
    const lk = Math.round(dim * 50) / 50
    if (lk !== this.lanternKey) {
      this.lanternKey = lk
      const peak = Math.max(...LANTERN.glow)
      this.lantern.set("emissive", LANTERN.glow.map((c) => peak * Math.pow(c / peak, 2.2) * lk))
    }
    // силуэт в окне: проступает на вспышке, машет из стороны в сторону
    for (const hm of this.homes) {
      const show = hm.pulse > 0.12 && hm.pulse < 0.88
      if (hm.fig.visible !== show) hm.fig.visible = show
      if (show) {
        const r = (hm.h.yaw * Math.PI) / 180
        const k = 0.12 * Math.sin(this.t * 7)
        hm.fig.position = [hm.figX + k * Math.cos(r), hm.figY, hm.figZ - k * Math.sin(r)]
      }
    }

    this.drawSmoke(dawn, fogK, wt.rain, wt.wind, fl)
  }

  /** Дым: клубы по кругу жизни на каждой трубе, снос по ветру; туман — крупнее и дольше, дождь и
   *  шторм — короче и рваные, рассвет — тонкий. */
  private drawSmoke(dawn: number, fogK: number, rain: number, wind: number, fl: number): void {
    const tear = clamp01(Math.max(rain, (wind - 0.4) / 0.5))
    const ak = Math.round(fogK * 10) + ":" + Math.round(dawn * 20) + ":" + fl + ":" + stage.value
    if (ak !== this.smokeKey) {
      this.smokeKey = ak
      const tint = ATMOS[stage.value].fog
      const col = mix(mix(SMOKE.night, tint, 0.55 * fogK), SMOKE.dawn, dawn).map((v) => v * (1 - 0.6 * fl))
      const a = Math.round(SMOKE.alpha + (SMOKE.alphaFog - SMOKE.alpha) * fogK + (SMOKE.alphaDawn - SMOKE.alpha) * dawn)
      this.smokeMat.color = hex(col) + Math.max(0, Math.min(255, a)).toString(16).padStart(2, "0")
    }
    const life = SMOKE.life * (1 + (SMOKE.fogLife - 1) * fogK) * (1 - SMOKE.tearLife * tear)
    const drift = SMOKE.drift[0] + (SMOKE.drift[1] - SMOKE.drift[0]) * wind
    const rise = SMOKE.rise * (1 - 0.45 * wind)
    const grow = (1 + (SMOKE.fogSize - 1) * fogK) * (1 - SMOKE.dawnThin * dawn)
    this.homes.forEach((hm, c) => {
      const [x0, y0, z0] = hm.chimney
      for (let i = 0; i < SMOKE.puffs; i++) {
        const age = this.t + (i * life) / SMOKE.puffs + c * 0.37
        const cycle = Math.floor(age / life)
        const a = age / life - cycle
        const age1 = a * life
        const j = hash(c, i, cycle)
        // рваный: часть клубов меньше и сбивается в сторону порывом
        const torn = tear * (j - 0.5)
        const s = (SMOKE.size[0] + SMOKE.size[1] * a) * grow * (1 - 0.5 * tear * j) * (a > 0.75 ? (1 - a) / 0.25 : 1) * Math.min(1, a / 0.08)
        const sway = Math.sin(age1 * 1.3 + c + i) * 0.15 * (1 + 2 * tear)
        const bend = drift * age1 * (0.35 + 0.65 * a)
        this.smoke.setAt(c * SMOKE.puffs + i, {
          position: [x0 + bend + sway + torn * 1.2, y0 + rise * age1 * (1 - 0.3 * tear) + 0.1, z0 - bend * 0.3 + torn * 0.6],
          scale: Math.max(0, s),
        })
      }
    })
    this.smoke.commit()
  }
}
