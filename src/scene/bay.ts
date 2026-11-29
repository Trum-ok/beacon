// Залив по сиду: скалы (видны только в луче или при молнии, вокруг пена; вне луча — в тумане) и
// гавань — вход между молами (`HARBOR`) с огнями на молах и причале. Корабли спрашивают у залива, где
// скалы и ворота (`scene/ships.ts` → `rocks`, `GATE`, `inGate`). Модели — из одного пака
// (`assets/models/`, ASSETS.md): скалы, деревянные молы на сваях, каменный причал, фонари, кнехты, буи.
import { BAY, HARBOR, ROCKS, beamRadius } from "../core/controls"
import { bus, evt } from "../core/events"
import { daylight, flash, glass, lamp, nightTime, seed, spot, weather } from "../core/state"
import { waveAt, type WavePoint } from "../core/wave"
import { VIDEO } from "../core/video"
import { beamOverride } from "./beam"
import { shoreZ } from "./nearshore"
import { type Crest, SURF, type Surf, crestHit, crestState, surfGap, surfOf } from "./surf"
import { waveTime } from "./weather"

/** Волна под пеной скалы — один объект на все кадры (`waveAt` пишет в него). */
const foamWave: WavePoint = { y: 0, pitch: 0, roll: 0 }

/** Детерминированный ГПСЧ (mulberry32): тот же сид → те же числа. Берут скалы и корабли. */
export const rng = (s: number): (() => number) => {
  let a = s >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Скала ночи: центр на воде, радиус (м) и имя — для записок капитанов (`nearMiss`). */
export type Rock = { name: string; x: number; z: number; r: number }

/** Скалы текущей ночи (пересобираются на событие `night`). Читает `scene/ships.ts`. */
export const rocks: Rock[] = []

/** с — сколько ещё скала i показана без луча (о неё разбился корабль; ставит `ships.ts` через `revealRock`). */
const revealLeft: number[] = []

/** Показать скалу `i` на `sec` с без луча — корабль разбился о неё, должно быть видно обо что. */
export const revealRock = (i: number, sec: number): void => {
  revealLeft[i] = Math.max(revealLeft[i] ?? 0, sec)
}

/** Модель пака: грузится один раз, дальше `clone()`. `use(cb)` — копия сразу, если загружена, иначе по
 *  загрузке (узел к тому времени мог уйти — проверять в `cb`). Берут `bay.ts` и `ships.ts`. */
export type Kit = { use: (cb: (m: Model) => void) => void }
export const kit = (load: Promise<Model>): Kit => {
  let tpl: Model | null = null
  const wait: ((m: Model) => void)[] = []
  void load.then(
    (m) => {
      tpl = m
      for (const cb of wait.splice(0)) cb(m.clone())
    },
    (e) => console.warn("[bay] model load failed", String(e)),
  )
  return { use: (cb) => (tpl ? cb(tpl.clone()) : void wait.push(cb)) }
}

/** Все узлы-меши модели (кроме корня) — им `setMaterial`. */
export const modelParts = (m: Model): Node[] => {
  const out: Node[] = []
  m.traverse((n) => {
    if (n !== m) out.push(n)
  })
  return out
}

/** Ворота гавани — середина входа между молами. */
export const GATE = { x: HARBOR.x, z: HARBOR.z }

/** м — корабль ближе этого к воротам прошёл в гавань. */
export const GATE_RADIUS = HARBOR.width * 0.6

/** Прошёл ли корабль ворота гавани. */
export const inGate = (x: number, z: number): boolean => Math.hypot(x - GATE.x, z - GATE.z) < GATE_RADIUS

const ROCK_NAMES = [
  "Чёрный Зуб", "Три Сестры", "Старый Кит", "Вдовий Камень", "Ворчун", "Лысая Луда", "Бараний Лоб",
  "Совиный Камень", "Кривой Палец", "Серая Шапка", "Медвежья Спина", "Сонный Тюлень",
]

/** Ролик с мостика (#103, `VIDEO.bridge`): скала в тени — тёмный силуэт в дымке (`bridge.ts`, `MIST`), а не
 *  синий горб в тон воды, как в игре. */
const BRIDGE_SHADE = { color: [22, 30, 46], emissive: "#050a16" }

/** Цвета: скала в тени (почти как вода — тонет в тумане) → в луче; пена; молы и огни гавани. */
const LOOK = {
  rockDark: [52, 86, 134],
  rockLit: [196, 202, 214],
  /** Свечение скалы в тени: поднимает тёмный камень до тона ночной воды — вне луча она стоит на месте,
   *  но не читается тёмным горбом (#107), прячут её темнота и туман. */
  rockShade: "#1c3a66",
  /** Собственное свечение проявленной скалы — чтобы читалась и при слабом лунном свете. */
  rockGlow: "#4c5468",
  foam: [235, 244, 255],
  lampWarm: "#ffd27a",
  lampGreen: "#7dffb0",
  lampRed: "#ff9c8a",
  /** Свечение на воде у входа — тёплое с оттенком огня. */
  waterRed: "#ffb080",
  waterGreen: "#b8ffa0",
  bronze: "#d7a84a",
  bronzeGlow: "#3a2a10",
  wood: "#8a5a36",
  /** Песчаник причала: камни в два тона и шов кладки (клетки палитры пака — `quayTexture`). */
  quayStone: "#c09e80",
  quayStone2: "#a6856a",
  quaySeam: "#7d6350",
  quayGlow: "#1e140c",
  barrel: "#9c6a3e",
}

/** Молы — деревянные мостки на сваях (`dock_straight` 1,6 × 1,2 × 2 м, настил на +0,9; у ворот —
 *  `dock_end`), причал — каменные блоки `quay_wall_straight` (2,04 × 1,2 × 2,44 м). */
export const MOLE = {
  /** Пролётов мостков на мол (по 2 м). */
  blocks: 4,
  /** м — ширина мола; низ каменного блока причала (верх над водой — `y + 1,2`). */
  width: 1.6,
  y: -0.1,
  /** м — опора мостков: настил на `y + 0,9` вровень с причалом. */
  deckY: 0.2,
  /** Сколько пролётов от берега — каменный корень (`quay_wall_straight`, песчаник причала), м — его ширина. */
  stoneRoot: 2,
  rootWidth: 2,
  /** Фонарь входа на конце мола: масштаб столба (`lamp_post` 2,16 м), м от конца мола. */
  post: 1.25,
  postIn: 0.45,
  /** м — ось мола дальше края ворот `HARBOR.width / 2`. Причал поперёк гавани: шире ворот на `quayWide` м,
   *  глубина `quayDepth` м, центр — `quayAt` м от берегового конца молов. Луч упирается в них (`beam-block.ts`). */
  out: 0.8,
  quayWide: 8,
  quayDepth: 2.5,
  quayAt: 1,
}

/** Огни гавани: шар огня, ореол вокруг, свечение на воде (м — радиус ореола, сторона пятна). */
const HARBOR_LIGHT = {
  ball: 0.36,
  halo: 0.6,
  water: 6.5,
  /** Пятно на воде под фонарями причала. */
  quayWater: 3.6,
}

/** Колокол гавани у ворот на левом молу: рама из двух свай и перекладины, бронзовый колокол качается
 *  на `docked` (затухает за `fade` с). */
const BELL = {
  /** м от конца мола (ворот) по молу. */
  at: 2.4,
  amp: 26,
  hz: 1.3,
  fade: 3.2,
}

/** Бочки и ящики на причале — одна `InstancedMesh` (простые формы в палитре пака). */
const BARRELS: [number, number, number][] = [
  // x от середины гавани, z от лица причала, поворот
  [-5.65, 0.5, 0], [-5.3, 1.45, 20], [-5.95, 1.6, 40], [5.65, 0.55, 10], [5.35, 1.5, 30],
]

/** Мягкое пятно света (на воде): яркий центр, к краю тает в ноль. */
const glowTexture = (): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2.2))
    }
  return Texture.fromPixels(N, N, px)
}

/** Палитра пака (`CBP_Palette`, клетки 8 × 4) с перекраской: `quay_wall_straight` красит блоки клетками
 *  ряда 0 — 4 (шов, редко), 5 и 6 (камни в два тона). Один цвет на всю модель стирал кладку в «голую»
 *  плиту (#169); здесь кладка остаётся, только в тёплом песчанике. Ряды отражены, как в `ships.ts`. */
const quayTexture = (): Texture => {
  const cells: Record<number, string> = { 4: LOOK.quaySeam, 5: LOOK.quayStone, 6: LOOK.quayStone2 }
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const band = Math.floor(y / 8)
      const row = band < 4 ? band : 7 - band
      const c = (row === 0 && cells[Math.floor(x / 8)]) || LOOK.quayStone
      const k = (y * N + x) * 4
      px[k] = parseInt(c.slice(1, 3), 16)
      px[k + 1] = parseInt(c.slice(3, 5), 16)
      px[k + 2] = parseInt(c.slice(5, 7), 16)
      px[k + 3] = 255
    }
  return Texture.fromPixels(N, N, px)
}

/** Мостовая поверх причала и каменных корней молов (#169): у блока пака верх — одна клетка палитры, сверху
 *  (а камера смотрит сверху) он читался голой плитой. Плиты рядами вразбежку, каждая своего тона
 *  песчаника, тёмный шов, светлая кромка по верхнему краю плиты — мягко, без шума. `w × d` м,
 *  `PAVE.px` пикселей на метр; ряды идут вдоль `w`. Без ГПСЧ: тон — хеш номера плиты. */
const PAVE = { px: 32, row: 0.62, stone: [0.9, 1.5] as [number, number], seam: 2, lift: 0.012 }
const pavingTexture = (w: number, d: number, salt: number): Texture => {
  const W = Math.max(8, Math.round(w * PAVE.px)), H = Math.max(8, Math.round(d * PAVE.px))
  const px = new Uint8Array(W * H * 4)
  const hex = (c: string): number[] => [1, 3, 5].map((o) => parseInt(c.slice(o, o + 2), 16))
  const tones = [hex(LOOK.quayStone), hex(LOOK.quayStone2), hex("#b5937a"), hex("#c8a98c")]
  const seam = hex(LOOK.quaySeam)
  const h = (a: number, b: number): number => {
    const s = Math.sin(a * 127.1 + b * 311.7 + salt * 74.7) * 43758.5453
    return s - Math.floor(s)
  }
  const rowPx = PAVE.row * PAVE.px
  for (let j = 0; j < H; j++) {
    const r = Math.floor(j / rowPx)
    const jr = j - r * rowPx
    // плиты ряда: длины по хешу ряда, начало сдвинуто — швы вразбежку
    let x0 = -Math.round(h(r, 0.5) * PAVE.stone[1] * PAVE.px)
    let n = 0
    const edges: number[] = []
    while (x0 < W) {
      edges.push(x0)
      x0 += Math.round((PAVE.stone[0] + (PAVE.stone[1] - PAVE.stone[0]) * h(r, n + 1)) * PAVE.px)
      n++
    }
    edges.push(x0)
    let s = 0
    for (let i = 0; i < W; i++) {
      while (i >= edges[s + 1]) s++
      const ir = i - edges[s]
      const k = (j * W + i) * 4
      let c: number[]
      if (jr < PAVE.seam || ir < PAVE.seam) c = seam
      else {
        const t = tones[Math.floor(h(r, s + 0.25) * tones.length)]
        const f = (jr < PAVE.seam + 2 ? 1.1 : 1) * (0.96 + 0.08 * h(r, s + 0.75))
        c = t.map((v) => Math.min(255, Math.round(v * f)))
      }
      px[k] = c[0]
      px[k + 1] = c[1]
      px[k + 2] = c[2]
      px[k + 3] = 255
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Плоскость мостовой x0…x1 × z0…z1 на высоте `y`, UV — от углов (u вдоль x, v вдоль z). */
const pavingMesh = (name: string, x0: number, x1: number, z0: number, z1: number, y: number, salt: number): Mesh => {
  const pos = new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1])
  const nrm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1])
  const geo = new Geometry(pos, nrm, new Uint16Array([0, 2, 1, 0, 3, 2]), uv)
  const map = pavingTexture(x1 - x0, z1 - z0, salt)
  return Mesh.from(geo, { name, material: Material.lit({ map, roughness: 0.95, emissive: LOOK.quayGlow, doubleSided: true }), castShadows: false, receiveShadows: false })
}

/** Бочка: клёпки (вертикальные доски в два тона с тёмной щелью) и два тёмных обруча — симметрично по
 *  высоте, верно при любом направлении v. Вместо одного цвета на гладком цилиндре. */
const barrelTexture = (): Texture => {
  const W = 64, H = 32
  const px = new Uint8Array(W * H * 4)
  const wood = [parseInt(LOOK.barrel.slice(1, 3), 16), parseInt(LOOK.barrel.slice(3, 5), 16), parseInt(LOOK.barrel.slice(5, 7), 16)]
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const v = (j + 0.5) / H
      const stave = Math.floor(i / 8)
      const gap = i % 8 === 0
      const hoop = Math.abs(v - 0.22) < 0.06 || Math.abs(v - 0.78) < 0.06
      const f = hoop ? 0.42 : gap ? 0.62 : stave % 2 ? 0.9 : 1.04
      const k = (j * W + i) * 4
      for (let c = 0; c < 3; c++) px[k + c] = Math.min(255, Math.round(wood[c] * f))
      px[k + 3] = 255
    }
  return Texture.fromPixels(W, H, px)
}

/** Скала — `rock_cluster` (2,8 × 1,1 × 2,3 м) и рядом камень поменьше; масштаб — от радиуса скалы. */
const STONE = {
  /** Ширина модели на метр радиуса. */
  wide: 0.85,
  /** Высота: `r × (tall + tallJitter × случайное)`. */
  tall: 1.1,
  tallJitter: 0.7,
  /** Пена контуром дышит: доля размера и скорость, рад/с. */
  foamBreath: 0.06,
  foamRate: 1.7,
  /** Удар гребня (`surf.ts`): пена и рябь скалы вздрагивают на долю `foamKick` и успокаиваются за `kickFade` с. */
  foamKick: 0.16,
  kickFade: 0.9,
}

/** Рябь над скалой (#183): вода обтекает камень у поверхности — `rings` тонких колец по очереди расходятся
 *  от скалы наружу и тают. Вне луча это подсказка тихого вечера «здесь камень» (пик альфы `hint`, 0…255, в
 *  тумане гаснет), в луче — ярче (`lit` × проявленность). Размер плоскости — × радиус скалы, от `from` до
 *  `to`; одно кольцо живёт `period` с; фаза — от времени сцены и номера скалы. */
const ROCK_RIPPLE = {
  rings: 3,
  from: 2.6,
  to: 6.8,
  period: 3.4,
  hint: 64,
  lit: 150,
  /** Ширина кромки в текстуре (доля радиуса) — тонкая рябь, а не «бублик». */
  width: 0.07,
  /** м над волной под скалой (как пена контуром: пятно луча её не закрывает). */
  lift: 0.22,
}

/** Прибой о скалу и гавань (`surf.ts`), сила `p` — ветер 0…1: тихо — облизывает, шторм — высокий всплеск. */
const BREAK = {
  /** Скала: капель `drops + dropsStorm × p`, м/с вверх `up + upStorm × p`, наружу `out + outStorm × p`. */
  drops: 3,
  dropsStorm: 15,
  up: 1.6,
  upStorm: 5.8,
  out: 0.8,
  outStorm: 1.9,
  /** Вне луча скала не видна — прибой о неё бледный и вдвое реже по каплям; в тумане (`fog` ≥ `hideFog`) его нет. */
  hideFog: 0.42,
  hiddenWind: 0.3,
  /** Мол и буи: брызги о мол — только с ветра `moleSpray` (о бока — с `sideSpray`, через раз). */
  moleSpray: 0.3,
  sideSpray: 0.45,
}

/** Точка гавани, о которую бьётся волна: конец мола у ворот, бок мола со стороны моря, берег. */
type Breaker = { x: number; z: number; r: number; kind: "head" | "side" | "shore"; out: number; crest: Crest; n: number }

/** Прибой о ближний берег (#132): точки по урезу (x; причал x ≈ −1,5…13,5 пропущен — там его лицо за
 *  молами), м мористее уреза; брызги о берег — с ветра `spray`, через раз. Пена-кромка — `nearshore.ts`. */
const SHORE_SURF = { at: [-26, -19.5, -13, -6.5, 17.5, 24, 30.5], off: 0.7, spray: 0.5 }

/** 1/с — как быстро свет ложится на скалу в луче и сходит вне его; в тумане сходит медленнее (×(1 − `REVEAL_FOG_SLOW`)). */
const REVEAL_RATE = 8
const REVEAL_FOG_SLOW = 0.7

/** Кольцо пены: прозрачный центр, яркое кольцо шириной `width` (доля радиуса), мягкий край — пена
 *  контуром. Берёт и `ships.ts` (крушение, след за кораблём в луче). */
export const foamTexture = (width = 0.3): Texture => {
  const N = 64
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2
      const ring = Math.max(0, 1 - Math.abs(r - 0.62) / width)
      const k = (j * N + i) * 4
      px[k] = 255
      px[k + 1] = 255
      px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(ring, 1.4))
    }
  return Texture.fromPixels(N, N, px)
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")
const mix = (a: number[], b: number[], k: number): string =>
  "#" + hex2(a[0] + (b[0] - a[0]) * k) + hex2(a[1] + (b[1] - a[1]) * k) + hex2(a[2] + (b[2] - a[2]) * k)

/** Скалы по сиду: внутри `BAY`, не ближе `ROCKS.clearance` к краю и к воротам, не друг на друге. */
const placeRocks = (s: number): Rock[] => {
  const r = rng(s * 7919 + 13)
  const names = [...ROCK_NAMES]
  const out: Rock[] = []
  const c = ROCKS.clearance
  for (let tries = 0; out.length < ROCKS.count && tries < 400; tries++) {
    const x = BAY.left + c + r() * (BAY.right - BAY.left - 2 * c)
    const z = ROCKS.far + r() * (ROCKS.near - ROCKS.far)
    const rad = 1.2 + r() * 1.1
    if (Math.hypot(x - GATE.x, z - GATE.z) < c + 10) continue
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + rad + 7)) continue
    const name = names.splice(Math.floor(r() * names.length), 1)[0] ?? "Камень " + (out.length + 1)
    out.push({ name, x, z, r: rad })
  }
  return out
}

/** Скала на сцене: две копии `rock_cluster` (их меши — `stones`), кольцо пены, сколько она сейчас
 *  «проступила» (0…1), каким материалом сейчас покрашена (`lit`). */
type RockView = {
  rock: Rock
  node: Node
  stones: Node[]
  mat: Material
  lit: boolean
  foam: Mesh
  foamR: number
  /** Кольца ряби (`ROCK_RIPPLE`) и их последняя квантованная альфа; `rippleA` — пик альфы сейчас. */
  ripples: Mesh[]
  rippleSeen: number[]
  rippleA: number
  shown: number
  key: number
  crest: Crest
  kick: number
}

/** Расставляет скалы по `seed` на событие `night`, проявляет их в луче и при молнии, держит гавань.
 *  Только читает `spot`, `lamp`, `flash`, `seed`. Подключает `src/boot.ts`. */
export class Bay extends System<"bay"> {
  private views: RockView[] = []
  /** Материалы и пена скал по номеру — переживают ночь: новая ночь их не плодит, а перекрашивает. */
  private rockMats: Material[] = []
  private rockFoams: Mesh[] = []
  private rockRipples: Mesh[][] = []
  private foamTex!: Texture
  private rippleTex!: Texture
  private darkRock!: Material
  private quayLamps: Mesh[] = []
  private quayGlow = 0
  private quayKey = -1
  /** Огни входа (шар и ореол) — утром гаснут вместе с пятном на воде и фонарями причала. */
  private gateLights: Mesh[] = []
  private dayKey = -1
  /** Свечение огней на воде — держится над гребнем волны. */
  private waterGlows: Mesh[] = []
  /** Колокол: узел-подвес и сколько ещё качается (1 → 0). */
  private bell: Node | null = null
  private bellSwing = 0
  private rockKit!: Kit
  private t = 0
  /** Прибой: брызги и кольца (общий пул сцены — `surf.ts`), точки гавани, о которые бьётся волна. */
  private surf!: Surf
  private breakers: Breaker[] = []

  protected onAttach(): void {
    this.surf = surfOf(this.scene)
    this.foamTex = foamTexture(0.18)
    this.rippleTex = foamTexture(ROCK_RIPPLE.width)
    this.darkRock = VIDEO.bridge
      ? Material.lit({ color: mix(BRIDGE_SHADE.color, BRIDGE_SHADE.color, 0), roughness: 0.95, emissive: BRIDGE_SHADE.emissive })
      : Material.lit({ color: mix(LOOK.rockDark, LOOK.rockLit, 0), roughness: 0.95, emissive: LOOK.rockShade })
    this.rockKit = kit(Model.load(asset("../../assets/models/rock_cluster.glb")))
    this.buildHarbor()
    this.build(seed.value)
    bus.on("night", (s) => this.build(s))
    bus.on("ship", (_id, state) => {
      if (state === "docked") this.quayGlow = this.bellSwing = 1
    })
  }

  /** Молы — деревянные мостки на сваях, на концах у ворот фонари входа (красный слева, зелёный справа)
   *  с ореолом и пятном света на воде, буи; на левом молу колокол; каменный причал с фонарями, кнехтами
   *  и бочками — у ворот `HARBOR`, ближе к берегу. Всё статичное, кроме колокола; ~30 копий моделей. */
  private buildHarbor(): void {
    const scene = this.scene
    const half = HARBOR.width / 2 + MOLE.out
    const len = HARBOR.moleLen
    const wall = kit(Model.load(asset("../../assets/models/quay_wall_straight.glb")))
    const deck = kit(Model.load(asset("../../assets/models/dock_straight.glb")))
    const deckEnd = kit(Model.load(asset("../../assets/models/dock_end.glb")))
    const piling = kit(Model.load(asset("../../assets/models/dock_piling.glb")))
    const post = kit(Model.load(asset("../../assets/models/lamp_post.glb")))
    const bollard = kit(Model.load(asset("../../assets/models/bollard.glb")))
    const glowTex = glowTexture()
    const put = (k: Kit, name: string, at: [number, number, number], scale: [number, number, number], yaw = 0, mat?: Material): void =>
      k.use((m) => {
        m.name = name
        m.position = at
        m.scale = scale
        m.eulerAngles = [0, yaw, 0]
        // тени — только у солнца рассвета (`finale.ts`); ночью прохода теней нет, кастер ничего не стоит
        m.castShadows = true
        if (mat) for (const part of modelParts(m)) part.setMaterial(mat)
        scene.add(m)
      })
    // камень причала — тёплый песчаник вместо серого бетона пака: в тон дереву мостков и огням; кладка пака
    // (камни в два тона, швы) сохранена — палитра перекрашена, а не заменена одним цветом
    const quayStone = Material.lit({ map: quayTexture(), roughness: 0.95, emissive: LOOK.quayGlow, doubleSided: true })
    const top = MOLE.y + 1.2
    // молы: от берега — каменные корни (блоки причала вдоль мола), ближе к воротам — деревянные мостки на
    // сваях по 2 м, у ворот — конец мостков; настил вровень с причалом
    const n = MOLE.blocks
    this.breakers = []
    for (const side of [-1, 1]) {
      const x = HARBOR.x + side * half
      for (let i = 0; i < n; i++) {
        const z = HARBOR.z + ((i + 0.5) * len) / n
        if (i >= n - MOLE.stoneRoot) put(wall, "harbor-mole-root", [x, MOLE.y, z], [len / n / 2.04, 1, MOLE.rootWidth / 2.44], 90, quayStone)
        else put(i === 0 ? deckEnd : deck, "harbor-mole", [x, MOLE.deckY, z], [MOLE.width / 1.6, 1, len / n / 2], i === 0 ? 180 : 0)
      }
      // фонарь входа на самом конце мола: огонь, ореол и пятно на воде — ворота видно издалека
      // прибой: конец мола со стороны моря, сваи по наружному боку
      this.breakers.push({ x, z: HARBOR.z - 0.3, r: 0.8, kind: "head", out: 0, crest: crestState(), n: 0 })
      for (let i = 0; i < n; i++)
        this.breakers.push({ x: x + side * ((i >= n - MOLE.stoneRoot ? MOLE.rootWidth : MOLE.width) / 2 + 0.15), z: HARBOR.z + ((i + 0.5) * len) / n, r: 0.45, kind: "side", out: side, crest: crestState(), n: 0 })
      const pz = HARBOR.z + MOLE.postIn
      put(post, "harbor-gate-post", [x, top, pz], [MOLE.post, MOLE.post, MOLE.post])
      const color = side < 0 ? LOOK.lampRed : LOOK.lampGreen
      const y = top + 2.16 * MOLE.post + 0.1
      const water = Mesh.plane({
        name: "harbor-light-water",
        normal: [0, 1, 0],
        position: [x, 0.3, HARBOR.z - 1.2],
        scale: HARBOR_LIGHT.water,
        material: Material.unlit({ color: (side < 0 ? LOOK.waterRed : LOOK.waterGreen) + "ff", map: glowTex, transparent: true }),
        castShadows: false,
      })
      this.waterGlows.push(water)
      const ball = Mesh.sphere({ name: "harbor-light", radius: HARBOR_LIGHT.ball, position: [x, y, pz], material: Material.unlit({ color }), castShadows: false })
      const halo = Mesh.sphere({
        name: "harbor-light-glow",
        radius: HARBOR_LIGHT.halo,
        position: [x, y, pz],
        material: Material.unlit({ color: color + "2a", transparent: true }),
        castShadows: false,
      })
      this.gateLights.push(ball, halo)
      scene.add(ball, halo, water)
    }
    // колокол у ворот на левом молу: две сваи, перекладина, колокол на подвесе
    {
      const bx = HARBOR.x - half
      const bz = HARBOR.z + BELL.at
      for (const dx of [-0.55, 0.55]) put(piling, "harbor-bell-post", [bx + dx, top + 0.3 * 1.3, bz], [1.3, 1.3, 1.3])
      const beamY = top + 1.6 * 1.3
      const wood = Material.lit({ color: LOOK.wood, roughness: 0.9 })
      const bronze = Material.lit({ color: LOOK.bronze, roughness: 0.4, metallic: 0.3, emissive: LOOK.bronzeGlow })
      scene.add(Mesh.box({ name: "harbor-bell-beam", position: [bx, beamY, bz], scale: [1.5, 0.16, 0.2], material: wood, castShadows: false }))
      const bell = new Node()
      bell.name = "harbor-bell"
      bell.position = [bx, beamY - 0.08, bz]
      bell.add(
        Mesh.cylinder({ name: "harbor-bell-body", radiusTop: 0.17, radiusBottom: 0.36, edges: 12, position: [0, -0.34, 0], scale: [1, 0.56, 1], material: bronze, castShadows: false }),
        Mesh.sphere({ name: "harbor-bell-crown", radius: 0.17, position: [0, -0.07, 0], material: bronze, castShadows: false }),
        Mesh.sphere({ name: "harbor-bell-tongue", radius: 0.08, position: [0, -0.62, 0], material: wood, castShadows: false }),
      )
      scene.add(bell)
      this.bell = bell
    }
    // причал поперёк гавани — каменные блоки; на нём фонари, кнехты и бочки
    const qw = HARBOR.width + MOLE.quayWide
    const qn = Math.ceil(qw / 2.04)
    for (let i = 0; i < qn; i++)
      put(wall, "harbor-quay", [HARBOR.x - qw / 2 + ((i + 0.5) * qw) / qn, MOLE.y, HARBOR.z + len + MOLE.quayAt], [qw / qn / 2.04, 1, MOLE.quayDepth / 2.44], 0, quayStone)
    // мостовая поверх: причал и каменные корни молов (корень кончается там, где начинается причал, —
    // плоскости не перекрываются)
    const pave = top + PAVE.lift
    const qz = HARBOR.z + len + MOLE.quayAt
    const qh = MOLE.quayDepth / 2
    scene.add(pavingMesh("harbor-quay-paving", HARBOR.x - qw / 2, HARBOR.x + qw / 2, qz - qh, qz + qh, pave, 0))
    for (const side of [-1, 1]) {
      const x = HARBOR.x + side * half
      const z0 = HARBOR.z + (len * (n - MOLE.stoneRoot)) / n
      scene.add(pavingMesh("harbor-mole-paving", x - MOLE.rootWidth / 2, x + MOLE.rootWidth / 2, z0, qz - qh, pave, side))
    }
    // прибой о ближний берег (`nearshore.ts`) — по урезу в кадре, мимо причала; и о лицо причала за молами
    for (const bx of SHORE_SURF.at) this.breakers.push({ x: bx, z: shoreZ(bx) - SHORE_SURF.off, r: 0.9, kind: "shore", out: 0, crest: crestState(), n: 0 })
    for (const bx of [HARBOR.x - qw / 2 + 0.9, HARBOR.x + qw / 2 - 0.9])
      this.breakers.push({ x: bx, z: HARBOR.z + len - 0.6, r: 0.7, kind: "shore", out: 0, crest: crestState(), n: 0 })
    const face = HARBOR.z + len - 0.25
    const barrels = new InstancedMesh(Geometry.cylinder({ radius: 0.3, edges: 10 }), BARRELS.length, {
      name: "harbor-barrels",
      material: Material.lit({ map: barrelTexture(), roughness: 0.85 }),
      castShadows: true,
    })
    BARRELS.forEach(([bx, bz, yaw], i) => barrels.setAt(i, { position: [HARBOR.x + bx, top + 0.4, face + bz], rotation: Quat.fromEuler(0, yaw, 0), scale: [1, 0.8, 1] }))
    scene.add(barrels.commit())
    // кнехты — между местами лодок у причала (места — `ships.ts`, через 2,3 м от середины), фонари — на
    // концах причала за молами: камера смотрит сверху, фонарь над водой гавани лёг бы на лодки
    for (const dx of [-1.15, 1.15]) put(bollard, "harbor-bollard", [HARBOR.x + dx, top, HARBOR.z + len], [1.8, 1.8, 1.8])
    for (const dx of [-(HARBOR.width / 2 + 2.6), HARBOR.width / 2 + 2.6]) {
      put(post, "harbor-quay-post", [HARBOR.x + dx, top, HARBOR.z + len + 0.9], [1.2, 1.2, 1.2])
      const m = Mesh.sphere({
        name: "harbor-quay-lamp",
        radius: 0.32,
        position: [HARBOR.x + dx, top + 2.16 * 1.2 - 0.15, HARBOR.z + len + 0.9],
        material: Material.unlit({ color: LOOK.lampWarm + "90", transparent: true }),
        castShadows: false,
      })
      this.quayLamps.push(m)
      scene.add(m)
    }
  }

  /** Скалы ночи по сиду: старые убрать, новые поставить (`rocks` — для кораблей). */
  private build(s: number): void {
    for (const v of this.views) {
      this.scene.remove(v.node)
      v.node.destroy()
      v.foam.visible = false
      for (const m of v.ripples) m.visible = false
    }
    this.views = []
    rocks.length = 0
    revealLeft.length = 0
    this.surf.clear()
    rocks.push(...placeRocks(s))
    const r = rng(s * 31 + 5)
    rocks.forEach((rock, i) => {
      // в тени — общий тёмный материал; проявляясь — свой, со свечением и цветом от «проявленности»
      const mat = (this.rockMats[i] ??= Material.lit({ color: mix(LOOK.rockDark, LOOK.rockLit, 0), roughness: 0.95, emissive: LOOK.rockGlow }))
      mat.color = mix(LOOK.rockDark, LOOK.rockLit, 0)
      const node = new Node()
      node.name = "rock"
      node.position = [rock.x, 0, rock.z]
      node.eulerAngles = [0, r() * 360, 0]
      const h = STONE.tall + r() * STONE.tallJitter
      const w = rock.r * STONE.wide
      const side = r() * 360
      let foam = this.rockFoams[i]
      if (!foam) {
        foam = this.rockFoams[i] = Mesh.plane({
          name: "rock-foam",
          normal: [0, 1, 0],
          material: Material.unlit({ color: "#ffffff00", map: this.foamTex, transparent: true }),
          castShadows: false,
        })
        this.scene.add(foam)
      }
      foam.position = [rock.x, 0.07, rock.z]
      foam.scale = rock.r * 3.4
      foam.material.color = "#ffffff00"
      foam.visible = false
      // кольца ряби — по `ROCK_RIPPLE.rings` на номер скалы, создаются один раз и переживают ночь
      let ripples = this.rockRipples[i]
      if (!ripples) {
        ripples = this.rockRipples[i] = []
        for (let k = 0; k < ROCK_RIPPLE.rings; k++) {
          const m = Mesh.plane({
            name: "rock-ripple",
            normal: [0, 1, 0],
            material: Material.unlit({ color: "#ffffff00", map: this.rippleTex, transparent: true, depthWrite: false }),
            castShadows: false,
          })
          m.visible = false
          ripples.push(m)
          this.scene.add(m)
        }
      }
      for (const m of ripples) m.visible = false
      this.scene.add(node)
      const view: RockView = {
        rock,
        node,
        stones: [],
        mat,
        lit: false,
        foam,
        foamR: rock.r * 3.4,
        ripples,
        rippleSeen: ripples.map(() => -1),
        rippleA: 0,
        shown: 0,
        key: -1,
        crest: crestState(),
        kick: 0,
      }
      this.views.push(view)
      // большая глыба и камень поменьше сбоку — силуэт не повторяется от скалы к скале
      const parts: [number, number, number, number, number][] = [
        [0, 0, w, rock.r * h, 0],
        [rock.r * 0.75, rock.r * 0.35, w * 0.5, rock.r * h * 0.55, side],
      ]
      for (const [px, pz, sw, sh, yaw] of parts)
        this.rockKit.use((m) => {
          if (!this.views.includes(view)) return m.destroy()
          m.name = "rock-stone"
          m.position = [px, 0, pz]
          m.scale = [sw, sh, sw]
          m.eulerAngles = [0, yaw, 0]
          m.castShadows = false
          for (const part of modelParts(m)) part.setMaterial(view.lit ? mat : this.darkRock)
          view.stones.push(...modelParts(m))
          node.add(m)
        })
      evt("rock", i, "x=" + rock.x.toFixed(1), "z=" + rock.z.toFixed(1), "r=" + rock.r.toFixed(1))
    })
  }

  /** Рябь скалы `i` (`ROCK_RIPPLE`): кольцо `k` проходит путь от камня наружу за `period` с, со сдвигом
   *  `k / rings` — пока одно тает у края, следующее уже отходит от камня. Появляется плавно, тает к краю;
   *  удар гребня толкает все кольца чуть шире. Цвет меняется, только когда квантованная альфа сменилась. */
  private ripple(v: RockView, i: number, wy: number): void {
    const R = ROCK_RIPPLE
    const n = v.ripples.length
    const ph = i * 0.37
    const push = 1 + STONE.foamKick * v.kick * v.kick
    for (let k = 0; k < n; k++) {
      const m = v.ripples[k]
      const u = (this.t / R.period + ph + k / n) % 1
      const a = Math.round((v.rippleA * Math.min(1, u / 0.18) * (1 - u) * (1 - u)) / 4) * 4
      if (a <= 0) {
        if (m.visible) m.visible = false
        continue
      }
      if (!m.visible) m.visible = true
      m.scale = v.rock.r * (R.from + (R.to - R.from) * u * (1.4 - 0.4 * u)) * push
      m.position = [v.rock.x, wy + R.lift, v.rock.z]
      if (a !== v.rippleSeen[k]) {
        v.rippleSeen[k] = a
        m.material.color = "#ffffff" + hex2(a)
      }
    }
  }

  update(dt: number): void {
    const s = spot.value
    const R = beamRadius(lamp.value, glass.value)
    const fl = flash.value
    // туман: вне луча скала тонет медленнее (силуэт уходит в дымку), пена-подсказка тихого вечера гаснет
    const fogK = Math.max(0, Math.min(1, (weather.value.fog - ROCKS.fogFrom) / (ROCKS.fogHidden - ROCKS.fogFrom)))
    const fogQ = Math.round(fogK * 8)
    const kUp = 1 - Math.exp(-REVEAL_RATE * Math.min(dt, 0.1))
    const kDown = 1 - Math.exp(-REVEAL_RATE * (1 - REVEAL_FOG_SLOW * fogK) * Math.min(dt, 0.1))
    this.t += Math.min(dt, 0.1)
    const wind = weather.value.wind
    const tw = waveTime()
    const gap = surfGap(wind)
    const surf = this.surf
    // вне луча прибой о скалу бледный; в тумане его нет (скалы там прячутся целиком), на молнии — есть
    const hiddenSurf = weather.value.fog < BREAK.hideFog || fl > 0.15
    this.views.forEach((v, i) => {
      const wy = waveAt(v.rock.x, v.rock.z, nightTime.value, wind, foamWave).y
      // гребень подошёл к скале — всплеск вверх и кольцо пены; в шторм выше и чаще, тихо — облизывает
      v.kick = Math.max(0, v.kick - Math.min(dt, 0.1) / STONE.kickFade)
      const hit = crestHit(v.crest, wy, nightTime.value, gap)
      if (hit >= 0) {
        v.kick = 1
        const seen = v.shown > 0.5
        const p = wind * (0.65 + 0.35 * hit)
        // в луче — всплеск и кольцо; вне луча (не в тумане) — только бледные брызги с ветра, кольцо там —
        // подсказка тихого вечера `rock-foam`, оно и вздрагивает
        if (seen || (hiddenSurf && wind > BREAK.hiddenWind)) {
          const n = Math.round((BREAK.drops + BREAK.dropsStorm * p) * (seen ? 1 : 0.5))
          surf.burst(v.rock.x, wy, v.rock.z, v.rock.r * 0.8, n, BREAK.up + BREAK.upStorm * p, BREAK.out + BREAK.outStorm * p, SURF.drop * (0.8 + 0.8 * p), seen)
        }
        if (seen) surf.ring(v.rock.x, v.rock.z, v.rock.r * 0.9, v.rock.r * (1.7 + 1.1 * p), true)
      }
      // пена контуром дышит у проявленной скалы и вздрагивает на ударе гребня
      if (v.foam.visible) {
        v.foam.scale = v.foamR * (1 + STONE.foamBreath * Math.sin(this.t * STONE.foamRate + i * 1.3) + STONE.foamKick * v.kick * v.kick)
        // над пятном луча и гребнем волны — иначе пятно её закрывает
        v.foam.position = [v.rock.x, wy + 0.25, v.rock.z]
      }
      this.ripple(v, i, wy)
      if (revealLeft[i] > 0) revealLeft[i] -= Math.min(dt, 0.1)
      // в прологе у него своя скала: пятно игрока скалы залива не высвечивает (#166)
      const inBeam = !beamOverride.on && Math.hypot(v.rock.x - s.x, v.rock.z - s.z) < R + v.rock.r
      // утром скалы видны и без луча
      const want = inBeam || revealLeft[i] > 0 || daylight.value ? 1 : 0
      v.shown += (want - v.shown) * (want > v.shown ? kUp : kDown)
      // в луче скала светлеет; во вспышке молнии встаёт из воды тёмным силуэтом на блике (контровой свет,
      // `weather.ts`) — видна целиком, но не раскрашена
      const bk = Math.round(v.shown * 32)
      const vk = Math.max(bk, Math.round(Math.min(1, fl * 1.6) * 32))
      const key = vk + 33 * (fogQ + 9 * bk)
      if (key === v.key) return
      v.key = key
      const q = vk / 32
      // скала всегда на месте: вне луча её прячут темнота (камень почти цвета ночной воды) и туман сцены,
      // в луче на неё ложится свет — из воды она не всплывает
      v.mat.color = mix(LOOK.rockDark, LOOK.rockLit, bk / 32)
      const lit = bk >= 4
      if (lit !== v.lit) {
        v.lit = lit
        for (const m of v.stones) m.setMaterial(lit ? v.mat : this.darkRock)
      }
      // пена контуром — только у проявленной скалы; подсказка тихого вечера над скрытой — рябь (`ripple`),
      // в тумане её нет
      const fa = 220 * q
      v.foam.visible = fa >= 1
      v.foam.material.color = "#ffffff" + hex2(fa)
      v.rippleA = Math.max(ROCK_RIPPLE.lit * q, ROCK_RIPPLE.hint * (1 - fogQ / 8))
    })
    // гавань: волна бьётся о концы молов и сваи наружных боков — пена у основания, о мол — брызги
    for (const b of this.breakers) {
      const wy = waveAt(b.x, b.z, tw, wind, foamWave).y
      const hit = crestHit(b.crest, wy, tw, gap)
      if (hit < 0) continue
      const lit = Math.hypot(b.x - s.x, b.z - s.z) < R + b.r + 1
      const p = wind * (0.65 + 0.35 * hit)
      b.n++
      if (b.kind === "shore") {
        // накат на берег: пена расползается по урезу, в ветер — брызги вверх-к морю
        surf.ring(b.x, b.z, 0.8, 2 + 1.6 * p, lit)
        if (wind > SHORE_SURF.spray && b.n % 2 === 0) surf.burst(b.x, wy, b.z + 0.4, 0.6, Math.round(2 + 6 * p), 1.4 + 3 * p, 0.6 + 1 * p, SURF.drop * (0.6 + 0.5 * p), lit, 0, -1, 0.5)
      } else if (b.kind === "head") {
        surf.ring(b.x, b.z, 0.6, 1.3 + 1 * p, lit)
        // в лоб мола — со стороны моря (−z), веером
        if (wind > BREAK.moleSpray) surf.burst(b.x, wy, b.z - 0.4, 0.5, Math.round(3 + 8 * p), 2 + 4.5 * p, 1 + 1.4 * p, SURF.drop * (0.7 + 0.6 * p), lit, 0, -1, 0.45)
      } else {
        surf.ring(b.x, b.z, 0.25, 0.75 + 0.6 * p, lit)
        if (wind > BREAK.sideSpray && b.n % 2 === 0) surf.burst(b.x, wy, b.z, 0.2, Math.round(2 + 5 * p), 1.6 + 3.5 * p, 0.8 + 1.1 * p, SURF.drop * (0.6 + 0.5 * p), lit, b.out, 0, 0.4)
      }
    }
    surf.step(dt, tw, wind)
    // утром фонари не горят: огни входа, их пятна на воде и фонари причала гаснут
    const day = daylight.value ? 1 : 0
    if (day !== this.dayKey) {
      this.dayKey = day
      for (const m of [...this.gateLights, ...this.waterGlows, ...this.quayLamps]) m.visible = !day
    }
    // огни причала: вспыхивают, когда корабль вошёл в гавань, и мягко гаснут до дежурных
    if (this.quayGlow > 0) this.quayGlow = Math.max(0, this.quayGlow - Math.min(dt, 0.1) / 4)
    const qk = Math.round(this.quayGlow * 16)
    if (qk !== this.quayKey) {
      this.quayKey = qk
      const g = qk / 16
      for (const m of this.quayLamps) {
        // вспышка — ярче и чуть крупнее; не кремовым диском поверх молов и лодок (#145)
        m.material.color = LOOK.lampWarm + hex2(140 + 90 * g)
        m.scale = 1 + g * 0.45
      }
    }
    // свет входа на воде — над гребнем волны (в шторм волна иначе его закрывает)
    for (const w of this.waterGlows) {
      // скаляры узла, без Vec3 из геттера `position`
      const px = w.x
      const pz = w.z
      w.position = [px, waveAt(px, pz, nightTime.value, weather.value.wind, foamWave).y + 0.2, pz]
    }
    // колокол: качнулся на приход корабля и затихает
    if (this.bell && this.bellSwing > 0) {
      this.bellSwing = Math.max(0, this.bellSwing - Math.min(dt, 0.1) / BELL.fade)
      const a = BELL.amp * this.bellSwing * this.bellSwing * Math.sin((1 - this.bellSwing) * BELL.fade * BELL.hz * Math.PI * 2)
      this.bell.eulerAngles = [0, 0, a]
    }
  }
}
