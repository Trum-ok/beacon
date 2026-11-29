// Берега залива — декорация за игровой зоной: тёмные мысы по левому и правому краю кадра уходят к
// горизонту, на дальнем мысу — тёплые огоньки деревни. Без них ночной кадр читался как открытое море.
// Это не скалы-препятствия (`bay.ts`): те видны только в луче и стоят внутри `BAY`, берега — далеко
// за ним, по краям кадра. В тумане тонут (туман сцены по высоте + огни гаснут сами), вспышка молнии
// прореживает туман и высвечивает их силуэтом на белёсом небе, на рассвете — тёплые в дымке.
// Земля — пятнами: несколько оттенков травы, светлый камень на обрывах (палитра-текстура, `flora.ts`);
// по гребням — ельник с редкими лиственными деревьями: силуэт мыса на небе — зубчатый лес, не гладкий холм.
// Дёшево для телефона: мыс с лесом — одна сетка (плоские грани, без теней, цвет — клетка палитры по UV,
// весь вид — один `color` материала поверх неё), огни — одна `InstancedMesh`.
// Форма — по фиксированной хеш-функции, без `Math.random`: кадр тот же на любом сиде.
import { flash, nightTime, phase, stage, weather } from "../core/state"
import { bush, broadleaf, Facets, type FloraCells, hash2, noise2, palettePixels, spruce } from "./flora"
import { nearShore } from "./nearshore"
import { ATMOS } from "./world"

type V3 = [number, number, number]
type Rgb = [number, number, number]

/** Мыс одной стороны (`side`: −1 слева, +1 справа). Береговая линия идёт от `zNear` (за камерой)
 *  к мысу на `zTip`, от воды `xNear` → `xTip` (по модулю); суша тянется наружу на `depth` м. Ближний
 *  конец — у края акватории (`BAY` ±34): ближний берег (`nearshore.ts`) загибается к нему по низу кадра,
 *  и залив читается бухтой (#132). Кончики (`zTip`, `xTip`) не двигать — на дальнем мысу маяк.
 *  Высота гребня — `hNear` у ближнего конца, `hTip` у мыса (камера на 15,5 м: выше — над горизонтом). */
const CAPES = [
  { side: -1, zNear: 30, zTip: -380, xNear: 40, xTip: 74, depth: 260, hNear: 25, hTip: 7, seed: 3 },
  { side: 1, zNear: 30, zTip: -310, xNear: 41, xTip: 84, depth: 260, hNear: 22, hTip: 6, seed: 11 },
]

/** Бухточки по шуму (±м) — у ближнего конца мыса тише (`calm` доля до `u` = `from`…`to`): там его урез
 *  стыкуется с ближним берегом (`nearshore.ts`, изгиб `BEND`) и не должен выйти в акваторию `BAY`. */
const COVES = { amp: 14, calm: 0.25, from: 0.08, to: 0.28 }

/** Сетка мыса: шагов вдоль берега и поперёк (от воды вглубь). Поперёк ряды гуще у воды (доля вглубь =
 *  (j / across)^`crowd`): склон к заливу виден с пролётов крупно — шаг ~22 м давал на нём огромные плоские
 *  грани; вглубь, за гребнем, грани крупнее — их не видно. */
const GRID = { along: 64, across: 16, crowd: 1.6 }

/** Мелкий рельеф (м) — бугры и уступы поверх гребня: больше граней, склон читается фактурой. */
const BUMPS = { amp: 3.2, along: 55, across: 22 }

/** Палитра-множитель поверх цвета мыса (0…255; цвет материала = цвет этапа × `bright`): трава пятнами
 *  (3 оттенка), камень обрывов светлее, хвоя и листва темнее и зеленее, ствол. Крутые грани (нормаль
 *  `ny` < `steep`) — камень; пятна травы — шум с размером `patch` м. */
const PAINT = {
  bright: 1.35,
  cells: [
    [176, 194, 184], [190, 206, 196], [158, 176, 170], // трава
    [232, 228, 240], [208, 206, 222], // камень
    [104, 146, 136], [92, 132, 124], [118, 158, 146], [80, 112, 108], // хвоя (последний — донышко)
    [152, 116, 124], // ствол
    [126, 164, 132], [110, 148, 120], // листва
  ] as Rgb[],
  grass: [0, 1, 2],
  rock: [3, 4],
  steep: 0.72,
  patch: 34,
}
const TREE_CELLS: FloraCells = { needle: [5, 6, 7, 8], trunk: 9, leaf: [10, 11, 11], bush: [10, 11] }

/** Лес на мысах: сколько деревьев на мыс (кандидатов — `tries`), где (доля пути `u`, доля вглубь `v`),
 *  рощами по шуму (`clump` — порог), высота, м; доля лиственных и кустов; у деревни (`village`: дальше
 *  `u`, ближе `v`) — без леса, там огни. */
const FOREST = {
  perCape: 230,
  tries: 1400,
  u: [0.02, 0.87] as [number, number],
  v: [0.15, 0.6] as [number, number],
  clump: 0.4,
  h: [6.5, 12] as [number, number],
  leafy: 0.18,
  bushes: 0.15,
  village: { u: 0.77, v: 0.24 },
  sink: 0.8,
}

/** Цвет силуэта: ночь — тёмно-синий (темнее тумана и неба), рассвет — тёплый сиреневый в дымке. */
const LOOK = {
  night: [24, 32, 60] as Rgb,
  dawn: [112, 92, 108] as Rgb,
  roughness: 1,
  /** На пике вспышки цвет × (1 − это). */
  flashDark: 0.85,
  /** В густом тумане цвет на столько уходит к оттенку тумана (0…1). */
  fogSink: 0.7,
}

/** Огни деревни: где (мыс, доля пути к мысу 0…1, доля вглубь 0…1, над склоном, м), размер и свет.
 *  `glow` — HDR (линейный) тёплый, под bloom; `fog*` — с какой плотности тумана гаснут и насколько;
 *  `dawn` — на рассвете яркость × это (ещё горят в дымке). */
const LIGHTS = {
  at: [
    [0, 0.86, 0.05, 1.2], [0, 0.88, 0.1, 2.4], [0, 0.9, 0.04, 0.9], [0, 0.83, 0.13, 3.6],
    [0, 0.92, 0.08, 1.6], [0, 0.8, 0.07, 1.4], [0, 0.85, 0.18, 4.4],
    [1, 0.9, 0.06, 1.2], [1, 0.87, 0.12, 2.2], [1, 0.93, 0.09, 1.0],
  ] as [number, number, number, number][],
  size: 2.8,
  glow: [6, 2.6, 0.7] as Rgb,
  fogFrom: 0.3,
  fogTo: 0.65,
  fogDim: 0.92,
  dawn: 0.45,
  /** Рассвет на ночи — с этой секунды ночи (`dawn` из `core/night.ts` — 160 с) за столько с. */
  dawnFrom: 156,
  dawnTime: 8,
}

/** Детерминированный шум 0…1 по целым координатам. */
const hash = (i: number, j: number, s: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}

/** Гладкий шум по вещественным координатам (билинейно между узлами). */
const noise = (x: number, y: number, s: number): number => {
  const i = Math.floor(x), j = Math.floor(y)
  const fx = x - i, fy = y - j
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}

type Cape = (typeof CAPES)[number]

/** Точка мыса при `u` (0 — ближний конец, 1 — мыс) и `v` (0 — у воды, 1 — вглубь). */
const capePoint = (c: Cape, u: number, v: number): V3 => {
  const z = c.zNear + (c.zTip - c.zNear) * u
  // береговая линия: плавно от xNear к xTip, с бухточками по шуму
  const coves = COVES.calm + (1 - COVES.calm) * smooth((u - COVES.from) / (COVES.to - COVES.from))
  const shore = c.xNear + (c.xTip - c.xNear) * u + (noise(u * 7, 0.5, c.seed) - 0.5) * COVES.amp * coves
  // мыс скругляется: у самого конца вода подходит ближе к гребню
  const x = c.side * (shore + v * v * c.depth)
  const ridge = c.hNear + (c.hTip - c.hNear) * Math.pow(u, 0.8)
  // профиль поперёк: обрыв у воды, гребень на ~0,3, дальше пологие холмы
  const rise = smooth(v / 0.3)
  const hills = 0.75 + 0.5 * noise(u * 9, v * 4, c.seed + 1)
  const tipFade = 1 - smooth((u - 0.9) / 0.1)
  const bumps = (noise(u * BUMPS.along, v * BUMPS.across, c.seed + 5) - 0.5) * BUMPS.amp * rise
  const y = -2 + (ridge * hills + 2) * rise * tipFade + bumps * tipFade
  return [x, v === 0 ? -2 : y, z]
}

/** Урез мыса `i` (0 — левый, 1 — правый) при `u` (0 — ближний конец, 1 — мыс): где склон выходит из
 *  воды (y = 0), [x, z] — по той же форме, что сетка. Для прибоя (`breakers.ts`). */
export const capeWater = (i: number, u: number): [number, number] => {
  const c = CAPES[i]
  let lo = 0
  let hi = 0.3
  for (let k = 0; k < 14; k++) {
    const m = (lo + hi) / 2
    if (capePoint(c, u, m)[1] < 0) lo = m
    else hi = m
  }
  const p = capePoint(c, u, (lo + hi) / 2)
  return [p[0], p[2]]
}

/** z ближнего конца и мыса для `u` = 0 и 1: `u` = (zNear − z) / (zNear − zTip). */
export const capeSpan = (i: number): [number, number] => [CAPES[i].zNear, CAPES[i].zTip]

/** Сетка мыса `c` с лесом: плоские грани (вершины на грань: low-poly, как пак), цвет — клетка палитры. */
const capeGeometry = (c: Cape): Geometry => {
  const f = new Facets(PAINT.cells.length)
  const paint = (a: V3, b: V3, d: V3): number => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1)
    const cx = (a[0] + b[0] + d[0]) / 3, cz = (a[2] + b[2] + d[2]) / 3
    if (up < PAINT.steep) return PAINT.rock[hash2(Math.round(cx), Math.round(cz), 2) < 0.5 ? 0 : 1]
    // пятна: крупный шум + немного разброса по граням
    const n = noise2(cx / PAINT.patch, cz / PAINT.patch, c.seed + 9) + (hash2(Math.round(cx * 3), Math.round(cz * 3), 4) - 0.5) * 0.35
    return PAINT.grass[n < 0.4 ? 2 : n < 0.62 ? 0 : 1]
  }
  const P: V3[][] = []
  for (let i = 0; i <= GRID.along; i++) {
    const row: V3[] = []
    for (let j = 0; j <= GRID.across; j++) row.push(capePoint(c, i / GRID.along, Math.pow(j / GRID.across, GRID.crowd)))
    P.push(row)
  }
  for (let i = 0; i < GRID.along; i++)
    for (let j = 0; j < GRID.across; j++) {
      const a = P[i][j], b = P[i + 1][j], d = P[i][j + 1], e = P[i + 1][j + 1]
      if ((i + j) % 2) (f.tri(a, b, e, paint(a, b, e)), f.tri(a, e, d, paint(a, e, d)))
      else (f.tri(a, b, d, paint(a, b, d)), f.tri(b, e, d, paint(b, e, d)))
    }
  // лес: кандидаты по хешу, принимаются в рощах (шум выше порога), у деревни — пусто
  const F = FOREST
  let placed = 0
  for (let k = 0; k < F.tries && placed < F.perCape; k++) {
    const u = F.u[0] + (F.u[1] - F.u[0]) * hash2(k, c.seed, 21)
    const v = F.v[0] + (F.v[1] - F.v[0]) * hash2(k, c.seed, 22)
    if (u > F.village.u && v < F.village.v) continue
    // гуще у гребня (v ≈ 0,3), реже вглубь
    const edge = 1 - Math.abs(v - 0.3) * 1.2
    if (noise2(u * 26, v * 9, c.seed + 13) * edge < F.clump * 0.75) continue
    const p = capePoint(c, u, v)
    const r = hash2(k, c.seed, 23)
    const h = F.h[0] + (F.h[1] - F.h[0]) * hash2(k, c.seed, 24)
    const s = c.seed * 1000 + k
    if (r < F.bushes) bush(f, p[0], p[1], p[2], h * 0.28, TREE_CELLS, s)
    else if (r < F.bushes + F.leafy) broadleaf(f, p[0], p[1] - F.sink, p[2], h * 0.85, TREE_CELLS, s)
    else spruce(f, p[0], p[1] - F.sink, p[2], h, TREE_CELLS, s)
    placed++
  }
  return f.geometry()
}

const hex = (c: readonly number[]): string =>
  "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")

let made = false

/** Берега залива и огни деревни: добавляет в сцену и сам ведёт их вид по погоде, вспышке и рассвету
 *  (`effect` на signal'ах ядра — только читает). Зовёт `createWorld()` (`world.ts`) один раз. */
export const coast = (scene: Scene): void => {
  if (made) return
  made = true
  nearShore(scene)
  const palette = Texture.fromPixels(PAINT.cells.length * 4, 4, palettePixels(PAINT.cells))
  const land = Material.lit({ color: hex(LOOK.night.map((v) => v * PAINT.bright)), map: palette, roughness: LOOK.roughness })
  // по сетке на мыс: каждая со своим лесом укладывается в Uint16-индексы
  const capes = CAPES.map((c, i) => Mesh.from(capeGeometry(c), { name: i ? "coast-right" : "coast-left", material: land, castShadows: false }))

  const glow = Material.lit({ color: "#000000", emissive: LIGHTS.glow })
  const lights = new InstancedMesh(Geometry.sphere({ radius: 0.5, widthSegments: 6, heightSegments: 4 }), LIGHTS.at.length, {
    name: "coast-lights",
    castShadows: false,
  })
  lights.material = glow
  LIGHTS.at.forEach(([ci, u, v, up], i) => {
    const p = capePoint(CAPES[ci], u, v)
    lights.setAt(i, { position: [p[0], p[1] + up, p[2]], scale: LIGHTS.size * (0.8 + 0.4 * hash(i, 7, 1)) })
  })
  lights.commit()
  scene.add(...capes, lights)

  // `set('emissive', [..])` берёт ЛИНЕЙНЫЙ цвет, а опция — оттенок в sRGB × множитель: перевести раз
  const peak = Math.max(...LIGHTS.glow)
  const linear = LIGHTS.glow.map((c) => peak * Math.pow(c / peak, 2.2))
  let landKey = ""
  let glowKey = -1
  effect(() => {
    const fog = weather.value.fog
    const t = nightTime.value
    const ph = phase.value
    const fl = Math.round(clamp01(flash.value) * 10) / 10
    const dawn = ph === "dawn" ? 1 : smooth((t - LIGHTS.dawnFrom) / LIGHTS.dawnTime)
    // вспышка заливает небо и туман белым, а свет молнии высветлил бы и берег — темним его, чтобы мысы
    // проступили чёрным силуэтом
    // в тумане мыс тонет: цвет уходит к оттенку тумана этапа (туман сцены по высоте один не справляется —
    // гребни выше его плотного слоя)
    const sink = LOOK.fogSink * smooth((fog - LIGHTS.fogFrom) / (LIGHTS.fogTo - LIGHTS.fogFrom))
    const tint = ATMOS[stage.value].fog
    const col = LOOK.night.map((c, i) => {
      const base = c + (LOOK.dawn[i] - c) * dawn
      return (base + (tint[i] - base) * sink) * (1 - LOOK.flashDark * fl) * PAINT.bright
    })
    const key = hex(col)
    if (key !== landKey) {
      landKey = key
      land.color = key
    }
    const dim = 1 - LIGHTS.fogDim * smooth((fog - LIGHTS.fogFrom) / (LIGHTS.fogTo - LIGHTS.fogFrom))
    // на вспышке огни деревни тонут в её свете
    const k = Math.round(dim * (1 - (1 - LIGHTS.dawn) * dawn) * (1 - fl) * 50) / 50
    if (k !== glowKey) {
      glowKey = k
      glow.set("emissive", linear.map((c) => c * k))
    }
  })
}
