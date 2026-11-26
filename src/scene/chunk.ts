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

/** Расставить вид растительности на куске: детерминированно, свой поток случайности.
 *  По InstancedMesh на часть-цвет меша, у всех частей одни и те же места (от якоря куска). */
const plant = (path: Path, index: number, b: Biome, kindIndex: number, ax: number): InstancedMesh[] => {
  const kind = BEACH_FLORA[kindIndex]
  const s0 = index * CHUNK
  const r = rng(path.seed, index * 16 + kindIndex)
  const places: InstanceTransform[] = []
  for (let k = 0; k < kind.perChunk; k++) {
    // все случайные числа берутся всегда — отбраковка не сдвигает поток
    const s = s0 + r() * CHUNK
    const u = lerp(kind.u[0], kind.u[1], r())
    const yaw = r() * 360
    const sc = lerp(kind.scale[0], kind.scale[1], r())
    const tilt = (r() - 0.5) * 10
    const x = path.centerX(s) + u
    const h = path.height(x, s)
    if (!kind.fits(u, h)) continue
    places.push({ position: [x - ax, h - kind.sink * sc, -(s - s0)], rotation: Quat.fromEuler(tilt, yaw, 0), scale: sc })
  }
  if (places.length === 0) return []
  return floraMesh(kind, b).map((part) => {
    const inst = new InstancedMesh(part.geometry, places.length, { name: kind.name, material: litColor(part.color) })
    inst.setShadows(kind.castShadows, true)
    places.forEach((t, i) => inst.setAt(i, t))
    inst.commit()
    return inst
  })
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
  for (let k = 0; k < BEACH_FLORA.length; k++) {
    const parts = plant(path, index, b, k, ax)
    if (parts.length) node.add(...parts)
  }
  const place = (): void => {
    const [x, z] = toScene(ax, s0)
    node.position = [x, 0, z]
  }
  place()
  return { index, node, place, destroy: () => node.destroy() }
}
