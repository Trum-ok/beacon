// Кусок мира: полоса земли поперёк тропы на CHUNK метров продвижения + растительность на ней.
// Земля — сетка в координатах (s, u): ряд вершин — отрезок при постоянном z, поэтому соседние
// куски делят крайний ряд точно и швов нет. Строится по номеру куска и сиду — порядок не важен.
import { biomeAt, type Biome } from "./biome"
import { BEACH_FLORA, floraMesh } from "./flora"
import { MeshBuilder, type Part } from "./geo"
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
  const u = new Set<number>([0, half, -half, half + 0.35, -half - 0.35])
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
}

type Path = ReturnType<typeof pathFor>

/** Цвет грани земли по зоне: тропа, мокрый песок, дно, сухой песок с пятнами травы. x, z — истинные. */
const groundColor = (b: Biome, S: number, x: number, z: number, u: number, h: number): string => {
  const g = b.ground
  const au = Math.abs(u)
  if (au < TRAIL_WIDTH / 2) return g.trail
  if (h < -0.5) return g.seabed
  if (h < 0.28) return g.wet
  if (u > 2.5) {
    // трава — пятнами, чаще вглубь суши
    const n = 0.5 + 0.5 * noise2(x / 9, z / 9, S + 5) + smooth(10, 45, u) * 0.35
    if (n > 1.0) return g.grass
    if (n > 0.86) return g.grassDry
  }
  return noise2(x / 9, z / 9, S + 9) > 0.4 ? g.sandLight : g.sand
}

/** Земля куска: вершины — от якоря (ax, s0), цвета — по истинным координатам. */
const buildGround = (path: Path, index: number, b: Biome, ax: number): Part[] => {
  const S = path.seed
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
  const v = (r: number, c: number): number[] => { const o = (r * cols + c) * 3; return [P[o], P[o + 1], P[o + 2]] }
  const mb = new MeshBuilder()
  const face = (p: number[], q: number[], w: number[], u: number) => {
    const x = ax + (p[0] + q[0] + w[0]) / 3
    const z = -s0 + (p[2] + q[2] + w[2]) / 3
    mb.tri(p, q, w, groundColor(b, S, x, z, u, (p[1] + q[1] + w[1]) / 3))
  }
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const a = v(r, c), bb = v(r, c + 1), cc = v(r + 1, c), d = v(r + 1, c + 1)
      const uMid = (COLUMNS[c] + COLUMNS[c + 1]) / 2
      // диагональ чередуется — меньше «ёлочки» на склонах
      if ((r + c) % 2 === 0) { face(a, bb, cc, uMid); face(bb, d, cc, uMid) }
      else { face(a, d, cc, uMid); face(a, bb, d, uMid) }
    }
  }
  return mb.build()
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

/** Где стоят экземпляры вида на куске: детерминированно от сида, свой поток случайности.
 *  `u` — смещение поперёк тропы, `x`, `s`, `h` — истинные координаты и высота земли. */
export const scatter = (path: Path, index: number, kindIndex: number) => {
  const kind = BEACH_FLORA[kindIndex]
  const s0 = index * CHUNK
  const r = rng(path.seed, index * 16 + kindIndex)
  const out: Array<{ s: number; u: number; x: number; h: number; sc: number; q: Quat }> = []
  for (let k = 0; k < kind.perChunk; k++) {
    // все случайные числа берутся всегда — отбраковка не сдвигает поток
    const s = s0 + r() * CHUNK
    const u = lerp(kind.u[0], kind.u[1], r())
    const t = r()
    const sc = lerp(kind.scale[0], kind.scale[1], r())
    const tilt = (r() - 0.5) * 10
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
  const kind = BEACH_FLORA[kindIndex]
  const s0 = index * CHUNK
  const spots = scatter(path, index, kindIndex)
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
  const s0 = index * CHUNK
  const ax = Math.round(path.centerX(s0))
  const b = biomeAt(s0)
  const node = new Node()
  node.name = `chunk${index}`
  for (const part of buildGround(path, index, b, ax)) {
    node.add(Mesh.from(part.geometry, { name: "ground", material: litColor(part.color), receiveShadows: true }))
  }
  const blockers: Blockers[] = []
  for (let k = 0; k < BEACH_FLORA.length; k++) {
    const { parts, blockers: bl } = plant(path, index, b, k, ax)
    if (parts.length) node.add(...parts)
    if (bl) blockers.push(bl)
  }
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
  return { index, node, place, clearView, destroy: () => node.destroy() }
}
