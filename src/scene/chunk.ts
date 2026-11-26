// Кусок мира: полоса земли поперёк тропы на CHUNK метров продвижения + растительность на ней.
// Земля — сетка в координатах (s, u): ряд вершин — отрезок при постоянном z, поэтому соседние
// куски делят крайний ряд точно и швов нет. Грани плоские (low-poly), а цвет — из текстуры куска:
// зоны (тропа, мокрый песок, трава) переходят плавно, без ступенек по треугольникам.
// Строится по номеру куска и сиду — порядок не важен.
import { type Biome, type BiomeId, blendAt, weightOf } from "./biome"
import { FLORA, floraMesh } from "./flora"
import { flatGeometry } from "./geo"
import { litColor } from "./materials"
import { lerp, noise2, rng, smooth } from "./noise"
import { type pathFor, toScene, TRAIL_WIDTH } from "./path"

/** Длина куска по продвижению, м. */
export const CHUNK = 32
/** Шаг рядов сетки вдоль тропы, м. */
const ROW = 2

/** Смещения столбцов сетки поперёк тропы, м: мельче у тропы, крупнее к краям (море — далеко). */
const COLUMNS: number[] = (() => {
  const half = TRAIL_WIDTH / 2
  const u = new Set<number>([0, half, -half, half - 0.3, 0.3 - half, half + 0.35, -half - 0.35])
  const run = (from: number, to: number, step: number) => { for (let x = from; x <= to + 1e-6; x += step) u.add(Math.round(x * 100) / 100) }
  run(-110, -30, 8)
  run(-30, -2, 1.5)
  run(2, 8, 1.5)
  run(8, 40, 3.2)
  run(40, 76, 6)
  return [...u].sort((a, b) => a - b)
})()

export type Chunk = {
  index: number
  /** Убрать из кадра то, что у самой камеры или между камерой и героем (координаты сцены).
   *  Плавно: экземпляр сжимается за FADE с и прячется; ушла камера — вырастает обратно.
   *  Возвращает, сколько экземпляров сейчас убрано. */
  clearView(eye: Vec3, look: Vec3, dt: number): number
  /** Корень куска: земля и растительность — его дети (координаты от якоря куска), уничтожаются вместе. */
  node: Node
  /** Поставить кусок на место в сцене (после постройки и после переноса центра мира). */
  place(): void
  destroy(): void
  /** Сколько стоила постройка (замер #45; пишет в лог `Trail`, если замер включён). */
  stats: BuildStats
}

/** Время этапов `buildChunk`, мс, и что в куске. */
export type BuildStats = {
  /** Всё `buildChunk` целиком. */
  ms: number
  /** Вершины сетки земли + `flatGeometry`. */
  ground: number
  /** Пиксели текстуры земли (цвета по рельефу и биомам). */
  tex: number
  /** `groundSkin`: `tex.update` из пула или новые `Texture.fromPixels` + `Material.lit`. */
  skin: number
  /** `Mesh.from` земли. */
  mesh: number
  /** `plant` по всем видам: расстановка, InstancedMesh, заслонки. */
  flora: number
  /** Сколько InstancedMesh и экземпляров в них всего. */
  meshes: number
  inst: number
  /** Кусок на стыке биомов (в нём два биома). */
  blend: boolean
  /** Биомы, у которых в этом куске впервые за запуск сажается хоть один вид флоры (его меш строится
   *  и уходит в кэш `floraMesh`, его InstancedMesh — первые в кадре). */
  first: BiomeId[]
}

/** Часы замера, мс. `performance.now` (доли мс) есть только в headless; на desktop и телефоне его
 *  нет (проверено, desktop 2.2.8) — там `Date.now`, шаг 1 мс. */
export const clockMs: () => number = (() => {
  const p = (globalThis as { performance?: { now?: () => number } }).performance
  return p && typeof p.now === "function" ? () => p.now!() : () => Date.now()
})()

/** Виды «биом/номер вида», которые уже сажались в этом запуске (для `BuildStats.first`). */
const planted = new Set<string>()

type Path = ReturnType<typeof pathFor>

/** Текселей текстуры земли на ячейку сетки (по каждой оси): переход цвета мягкий и внутри ячейки. */
const TEX_K = 3
/** Размер текстуры земли куска: тексель — точка сетки (s, u), вершина сетки — центр своего текселя. */
const TEX_W = (COLUMNS.length - 1) * TEX_K + 1
const TEX_H = (CHUNK / ROW) * TEX_K + 1

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1, 7), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
type Palette = Record<Exclude<keyof Biome["ground"], "shade">, Rgb> & { shade?: Rgb }
const palettes = new Map<string, Palette>()
const palette = (b: Biome): Palette => {
  let p = palettes.get(b.name)
  if (!p) {
    p = Object.fromEntries(Object.entries(b.ground).map(([k, v]) => [k, rgb(v)])) as Palette
    palettes.set(b.name, p)
  }
  return p
}

/** Цвет земли биома `b` в истинной точке: зоны (тропа, дно, мокрый песок, трава, основа) смешиваются
 *  плавно. Пишет в `c`. */
const groundColor = (b: Biome, S: number, x: number, z: number, u: number, h: number, c: Rgb): void => {
  const p = palette(b)
  c[0] = p.sand[0]; c[1] = p.sand[1]; c[2] = p.sand[2]
  const mix = (to: Rgb, w: number) => {
    if (w <= 0) return
    for (let k = 0; k < 3; k++) c[k] += (to[k] - c[k]) * w
  }
  mix(p.sandLight, smooth(0.3, 0.55, noise2(x / 9, z / 9, S + 9)))
  // крупные мягкие пятна тени/влаги (джунгли, луга) — земля не сплошная заливка
  if (p.shade) mix(p.shade, 0.75 * smooth(0.35, 0.7, noise2(x / 17, z / 17, S + 13)))
  // трава — пятнами, чаще от тропы вглубь; у самой тропы не растёт. На пляже — только на дюнах
  const a = b.patches.sides === 1 ? u : Math.abs(u)
  const dune = b.patches.sides === 1 ? smooth(2.5, 5, u) : smooth(1.4, 3.4, a)
  if (dune > 0) {
    const n = 0.5 + 0.5 * noise2(x / 9, z / 9, S + 5) + smooth(10, 45, a) * 0.35 + b.patches.more
    mix(p.grassDry, smooth(0.8, 0.92, n) * dune)
    mix(p.grass, smooth(0.94, 1.06, n) * dune)
  }
  mix(p.wet, 1 - smooth(0.1, 0.4, h))
  mix(p.seabed, 1 - smooth(-0.8, -0.3, h))
  const half = TRAIL_WIDTH / 2
  mix(p.trail, 1 - smooth(half - 0.15, half + 0.15, Math.abs(u)))
}

/** Земля куска: одна сетка с плоскими гранями (вершины от якоря ax, s0); цвета — `groundPixels`.
 *  Крайние ряды соседних кусков совпадают — и вершины, и тексели. */
const groundGeometry = (path: Path, index: number, ax: number): Geometry => {
  const s0 = index * CHUNK
  const rows = CHUNK / ROW + 1
  const cols = COLUMNS.length
  // вершины сетки от якоря: x, y, z на ряд × столбец
  const P = new Float64Array(rows * cols * 3)
  for (let r = 0; r < rows; r++) {
    const s = s0 + r * ROW
    const cx = path.centerX(s)
    for (let c = 0; c < cols; c++) {
      const x = cx + COLUMNS[c]
      const o = (r * cols + c) * 3
      P[o] = x - ax; P[o + 1] = path.height(x, s); P[o + 2] = -(s - s0)
    }
  }
  const pos: number[] = []
  const uv: number[] = []
  const vert = (r: number, c: number) => {
    const o = (r * cols + c) * 3
    pos.push(P[o], P[o + 1], P[o + 2])
    // v = 0 — ПОСЛЕДНИЙ ряд данных `fromPixels` (проверено на desktop): ряд сетки r ↔ ряд текстуры r·K
    uv.push((c * TEX_K + 0.5) / TEX_W, 1 - (r * TEX_K + 0.5) / TEX_H)
  }
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      // диагональ чередуется — меньше «ёлочки» на склонах
      if ((r + c) % 2 === 0) { vert(r, c); vert(r, c + 1); vert(r + 1, c); vert(r, c + 1); vert(r + 1, c + 1); vert(r + 1, c) }
      else { vert(r, c); vert(r + 1, c + 1); vert(r + 1, c); vert(r, c); vert(r, c + 1); vert(r + 1, c + 1) }
    }
  }
  return flatGeometry(pos, uv)
}

/** Текстура цветов земли куска (по истинным координатам). */
const groundPixels = (path: Path, index: number): Uint8Array => {
  const S = path.seed
  const s0 = index * CHUNK
  const cols = COLUMNS.length
  // текстура: тексель (i, j) — точка между вершинами сетки, цвет — по истинной высоте рельефа
  // на стыке биомов ряд смешивает цвета обоих по весу (вес — по продвижению ряда)
  const pixels = new Uint8Array(TEX_W * TEX_H * 4)
  const ca: Rgb = [0, 0, 0]
  const cb: Rgb = [0, 0, 0]
  for (let j = 0; j < TEX_H; j++) {
    const s = s0 + (j * ROW) / TEX_K
    const cx = path.centerX(s)
    const bl = blendAt(S, s)
    for (let i = 0; i < TEX_W; i++) {
      const c = Math.min(Math.floor(i / TEX_K), cols - 2)
      const u = lerp(COLUMNS[c], COLUMNS[c + 1], (i - c * TEX_K) / TEX_K)
      const x = cx + u
      const h = path.height(x, s)
      groundColor(bl.a, S, x, -s, u, h, ca)
      if (bl.t > 0) {
        groundColor(bl.b, S, x, -s, u, h, cb)
        for (let k = 0; k < 3; k++) ca[k] += (cb[k] - ca[k]) * bl.t
      }
      const o = (j * TEX_W + i) * 4
      pixels[o] = ca[0]; pixels[o + 1] = ca[1]; pixels[o + 2] = ca[2]; pixels[o + 3] = 255
    }
  }
  return pixels
}

/** Материалы земли кусков: свой на кусок (своя текстура), уходят в пул и переиспользуются —
 *  сколько кусков живо одновременно, столько текстур и бывает. */
type GroundSkin = { tex: Texture; mat: Material }
const skins: GroundSkin[] = []
/** Хост без `Texture.fromPixels` (headless): земля одним цветом песка. */
let noPixels = false

const groundSkin = (pixels: Uint8Array, b: Biome): { mat: Material; skin: GroundSkin | null } => {
  const skin = skins.pop()
  if (skin) {
    skin.tex.update(0, 0, TEX_W, TEX_H, pixels)
    return { mat: skin.mat, skin }
  }
  if (!noPixels) {
    try {
      const tex = Texture.fromPixels(TEX_W, TEX_H, pixels)
      const s: GroundSkin = { tex, mat: Material.lit({ map: tex, roughness: 0.95 }) }
      return { mat: s.mat, skin: s }
    } catch {
      noPixels = true
    }
  }
  return { mat: litColor(b.ground.sand), skin: null }
}

/** Ближе стольких метров к камере крупное не остаётся (до поверхности сферы-заслонки). */
const NEAR = 2
/** Запас, чтобы на границе не мигало: вернуть, когда отошло дальше на столько. */
const HYST = 0.6
/** За сколько секунд (реальных) экземпляр уходит и возвращается. */
const FADE = 0.35

/** Экземпляры вида на куске, которые могут заслонить кадр, и их состояние. */
type Blockers = {
  parts: InstancedMesh[]
  places: InstanceTransform[]
  scales: number[]
  /** Сферы-заслонки всех экземпляров подряд: x, y, z, r (от якоря куска). */
  spheres: Float32Array
  per: number
  /** Основание экземпляра и радиус, дальше которого от него заслонок нет — быстрый отсев. */
  reach: Float32Array
  /** 1 — на месте, 0 — убран; и куда идёт. */
  fade: Float32Array
  away: Uint8Array
}

type Planted = { parts: InstancedMesh[]; blockers: Blockers | null }

/** Где стоят экземпляры вида `kindIndex` биома `id` на куске: детерминированно от сида, свой поток
 *  случайности. На стыке биомов кандидат остаётся с вероятностью веса биома в своей точке — один
 *  набор редеет, другой густеет (`weighted = false` — как будто биом везде, для проверок).
 *  `u` — смещение поперёк тропы, `x`, `s`, `h` — истинные координаты и высота земли. */
export const scatter = (path: Path, index: number, id: BiomeId, kindIndex: number, weighted = true) => {
  const { kinds, slot } = FLORA[id]
  const kind = kinds[kindIndex]
  const s0 = index * CHUNK
  const r = rng(path.seed, index * 16 + slot + kindIndex)
  // вес — отдельным потоком: у чистого биома (вес 1) расстановка та же, что и без стыков
  const roll = rng(path.seed + 1, index * 16 + slot + kindIndex)
  const out: Array<{ s: number; u: number; x: number; h: number; sc: number; q: Quat }> = []
  for (let k = 0; k < kind.perChunk; k++) {
    // все случайные числа берутся всегда — отбраковка не сдвигает поток
    const s = s0 + r() * CHUNK
    const v = lerp(kind.u[0], kind.u[1], r())
    const u = kind.gap ? v + (v < 0 ? kind.gap[0] : kind.gap[1]) : v
    const t = r()
    const sc = lerp(kind.scale[0], kind.scale[1], r())
    const tilt = (r() - 0.5) * 10
    const keep = roll()
    if (weighted && keep >= weightOf(blendAt(path.seed, s), id)) continue
    const x = path.centerX(s) + u
    const h = path.height(x, s)
    if (!kind.fits(u, h, sc)) continue
    out.push({ s, u, x, h, sc, q: Quat.fromEuler(tilt, kind.yaw ? kind.yaw(u, t) : t * 360, 0) })
  }
  return out
}

/** Расставить вид растительности на куске: по InstancedMesh на часть-цвет меша, у всех частей
 *  одни и те же места (от якоря куска); плюс заслонки для `clearView`. */
const plant = (path: Path, index: number, b: Biome, kindIndex: number, ax: number): Planted => {
  const kind = FLORA[b.name].kinds[kindIndex]
  const s0 = index * CHUNK
  const spots = scatter(path, index, b.name, kindIndex)
  const places: InstanceTransform[] = spots.map((p) => ({
    position: [p.x - ax, p.h - kind.sink * p.sc, -(p.s - s0)], rotation: p.q, scale: p.sc,
  }))
  const scales = spots.map((p) => p.sc)
  const quats = spots.map((p) => p.q)
  if (places.length === 0) return { parts: [], blockers: null }
  const parts = floraMesh(kind, b).map((part) => {
    const inst = new InstancedMesh(part.geometry, places.length, { name: kind.name, material: litColor(part.color) })
    inst.setShadows(kind.castShadows, true)
    places.forEach((p, i) => inst.setAt(i, p))
    inst.commit()
    return inst
  })
  const bl = kind.blockers
  if (!bl) return { parts, blockers: null }
  const n = places.length
  const spheres = new Float32Array(n * bl.length * 4)
  const reach = new Float32Array(n)
  places.forEach((p, i) => {
    const [px, py, pz] = p.position as number[]
    const sc = scales[i]
    bl.forEach(([bx, by, bz, br], j) => {
      const v = quats[i].rotateVec3([bx * sc, by * sc, bz * sc])
      const o = (i * bl.length + j) * 4
      spheres[o] = px + v.x; spheres[o + 1] = py + v.y; spheres[o + 2] = pz + v.z; spheres[o + 3] = br * sc
      reach[i] = Math.max(reach[i], Math.hypot(v.x, v.y, v.z) + br * sc)
    })
  })
  return {
    parts,
    blockers: {
      parts, places, scales, spheres, per: bl.length, reach,
      fade: new Float32Array(n).fill(1), away: new Uint8Array(n),
    },
  }
}

/** Расстояние от точки p до отрезка a→b (всё — тройками чисел). */
const segDist = (
  px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number,
): number => {
  const dx = bx - ax, dy = by - ay, dz = bz - az
  const L = dx * dx + dy * dy + dz * dz
  let t = L > 1e-6 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / L : 0
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(px - ax - dx * t, py - ay - dy * t, pz - az - dz * t)
}

/** Обновить, что из вида убрано. e, l — камера и герой от якоря куска. Возвращает число убранных. */
const clearKind = (k: Blockers, e: Vec3, l: Vec3, dt: number): number => {
  // луч камеры — до героя, не насквозь: то, что за героем, его не заслоняет
  const lx = e.x + (l.x - e.x) * 0.92, ly = e.y + (l.y - e.y) * 0.92, lz = e.z + (l.z - e.z) * 0.92
  let away = 0
  let changed = false
  for (let i = 0; i < k.places.length; i++) {
    const [px, py, pz] = k.places[i].position as number[]
    const margin = k.away[i] ? HYST : 0
    let block = false
    if (segDist(px, py, pz, e.x, e.y, e.z, lx, ly, lz) < k.reach[i] + NEAR + margin) {
      for (let j = 0; j < k.per && !block; j++) {
        const o = (i * k.per + j) * 4
        const cx = k.spheres[o], cy = k.spheres[o + 1], cz = k.spheres[o + 2], r = k.spheres[o + 3]
        block = Math.hypot(cx - e.x, cy - e.y, cz - e.z) < r + NEAR + margin
          || segDist(cx, cy, cz, e.x, e.y, e.z, lx, ly, lz) < r + margin
      }
    }
    k.away[i] = block ? 1 : 0
    const f0 = k.fade[i]
    const f = Math.max(0, Math.min(1, f0 + (block ? -dt : dt) / FADE))
    if (f !== f0) {
      k.fade[i] = f
      changed = true
      for (const part of k.parts) {
        if (f <= 0) part.hideAt(i)
        else part.setAt(i, { ...k.places[i], scale: k.scales[i] * f * f * (3 - 2 * f) })
      }
    }
    if (f < 1) away++
  }
  if (changed) for (const part of k.parts) part.commit()
  return away
}

/** Построить кусок `index` (продвижение [index·CHUNK, (index+1)·CHUNK]) для тропы `path`.
 *  Числа внутри куска маленькие (от якоря) — точность float32 не зависит от километража. */
export const buildChunk = (path: Path, index: number): Chunk => {
  const t0 = clockMs()
  let t = t0
  /** Сколько мс прошло с прошлой отметки (замер этапов). */
  const lap = (): number => { const n = clockMs(); const d = n - t; t = n; return d }
  const s0 = index * CHUNK
  const ax = Math.round(path.centerX(s0))
  // биомы куска: на стыке их два (вес у каждого — свой в каждой точке), иначе один
  const head = blendAt(path.seed, s0)
  const tail = blendAt(path.seed, s0 + CHUNK)
  const biomes = new Map<BiomeId, Biome>()
  for (const bl of [head, tail]) {
    if (bl.t < 1) biomes.set(bl.a.name, bl.a)
    if (bl.t > 0) biomes.set(bl.b.name, bl.b)
  }
  const node = new Node()
  node.name = `chunk${index}`
  const first: BiomeId[] = []
  lap()
  const geometry = groundGeometry(path, index, ax)
  const ground = lap()
  const pixels = groundPixels(path, index)
  const tex = lap()
  const { mat, skin } = groundSkin(pixels, head.t < 0.5 ? head.a : head.b)
  const skinMs = lap()
  node.add(Mesh.from(geometry, { name: "ground", material: mat, receiveShadows: true }))
  const mesh = lap()
  const blockers: Blockers[] = []
  let meshes = 0
  let inst = 0
  for (const b of biomes.values()) {
    for (let k = 0; k < FLORA[b.name].kinds.length; k++) {
      const { parts, blockers: bl } = plant(path, index, b, k, ax)
      if (parts.length) node.add(...parts)
      const key = `${b.name}/${k}`
      if (parts.length && !planted.has(key)) {
        planted.add(key)
        if (!first.includes(b.name)) first.push(b.name)
      }
      for (const p of parts) inst += p.count || 0
      meshes += parts.length
      if (bl) blockers.push(bl)
    }
  }
  const flora = lap()
  const place = (): void => {
    const [x, z] = toScene(ax, s0)
    node.position = [x, 0, z]
  }
  place()
  const clearView = (eye: Vec3, look: Vec3, dt: number): number => {
    const o = node.position
    const e = new Vec3(eye.x - o.x, eye.y - o.y, eye.z - o.z)
    const l = new Vec3(look.x - o.x, look.y - o.y, look.z - o.z)
    let away = 0
    for (const k of blockers) away += clearKind(k, e, l, dt)
    return away
  }
  const destroy = (): void => {
    node.destroy()
    if (skin) skins.push(skin)
  }
  const stats: BuildStats = {
    ms: clockMs() - t0, ground, tex, skin: skinMs, mesh, flora, meshes, inst, blend: biomes.size > 1, first,
  }
  return { index, node, place, clearView, destroy, stats }
}
