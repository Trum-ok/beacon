// Растительность и «текстура» граней: low-poly ели, лиственные деревья и кусты из простых граней (как
// пак — code-built props, плоские грани) и палитра оттенков, которой красят грани земли. Владелец сетки
// (`coast.ts`, `nearshore.ts`, `shore.ts`) собирает в один `Facets` и землю, и растения — одна сетка,
// одна отрисовка, без теней; цвет грани — клетка палитры по UV. Палитру и её смену (ночь → рассвет,
// туман, вспышка) ведёт владелец. Форма — по хешу от координат, без `Math.random`: кадр тот же на любом сиде.

export type V3 = [number, number, number]
export type Rgb = [number, number, number]

/** Детерминированный шум 0…1 по целым координатам. */
export const hash2 = (i: number, j: number, s: number): number => {
  const v = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453
  return v - Math.floor(v)
}

/** Гладкий шум 0…1 по вещественным координатам. */
export const noise2 = (x: number, y: number, s: number): number => {
  const i = Math.floor(x), j = Math.floor(y)
  const fx = x - i, fy = y - j
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

/** Палитра: клетка 4×4 px на цвет, в ряд. `v` грани — середина ряда. */
export const palettePixels = (colors: readonly (readonly number[])[]): Uint8Array => {
  const W = colors.length * 4
  const px = new Uint8Array(W * 4 * 4)
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < W; x++) {
      const c = colors[x >> 2]
      const k = (y * W + x) * 4
      for (let i = 0; i < 3; i++) px[k + i] = Math.max(0, Math.min(255, Math.round(c[i])))
      px[k + 3] = 255
    }
  return px
}

/** Набор плоских граней с цветом-клеткой палитры. Uint16-индексы: не больше 65 535 вершин на сетку. */
export class Facets {
  pos: number[] = []
  nrm: number[] = []
  uv: number[] = []
  constructor(readonly cells: number) {}

  /** Грань: лицом от точки `from` (растения — наружу от оси), без неё — вверх (земля). */
  tri(a: V3, b: V3, c: V3, cell: number, from?: V3): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const flip = from
      ? nx * ((a[0] + b[0] + c[0]) / 3 - from[0]) + ny * ((a[1] + b[1] + c[1]) / 3 - from[1]) + nz * ((a[2] + b[2] + c[2]) / 3 - from[2]) < 0
      : ny < 0
    if (flip) {
      ;[b, c] = [c, b]
      nx = -nx, ny = -ny, nz = -nz
    }
    const m = Math.hypot(nx, ny, nz)
    if (m < 1e-6) return
    const u = (cell + 0.5) / this.cells
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2])
      this.nrm.push(nx / m, ny / m, nz / m)
      this.uv.push(u, 0.5)
    }
  }

  get vertices(): number {
    return this.pos.length / 3
  }

  geometry(): Geometry {
    const n = this.vertices
    const idx = new Uint16Array(n)
    for (let i = 0; i < n; i++) idx[i] = i
    return new Geometry(new Float32Array(this.pos), new Float32Array(this.nrm), idx, new Float32Array(this.uv))
  }
}

/** Клетки палитры для растений: хвоя (2–3 оттенка), ствол, листва, куст. */
export type FloraCells = { needle: readonly number[]; trunk: number; leaf: readonly number[]; bush: readonly number[] }

/** Кольцо из `n` точек радиуса `r` на высоте `y` вокруг (x, z), повёрнутое на `rot`, с разбросом радиуса. */
const ring = (x: number, y: number, z: number, r: number, n: number, rot: number, jit: number, s: number): V3[] => {
  const out: V3[] = []
  for (let k = 0; k < n; k++) {
    const a = rot + (k / n) * Math.PI * 2
    const rr = r * (1 + (hash2(k, s, 3) - 0.5) * 2 * jit)
    out.push([x + Math.cos(a) * rr, y, z + Math.sin(a) * rr])
  }
  return out
}

/** Ствол — шестигранная призма от `y0` до `y1`. */
const trunk = (f: Facets, x: number, y0: number, y1: number, z: number, r: number, cell: number): void => {
  const lo = ring(x, y0, z, r, 5, 0, 0, 0)
  const hi = ring(x, y1, z, r * 0.8, 5, 0, 0, 0)
  const mid: V3 = [x, (y0 + y1) / 2, z]
  for (let k = 0; k < 5; k++) {
    const n = (k + 1) % 5
    f.tri(lo[k], lo[n], hi[n], cell, mid)
    f.tri(lo[k], hi[n], hi[k], cell, mid)
  }
}

/** Конус-ярус: кольцо → вершина, снизу закрыт (видно с лодки во вступлении). */
const cone = (f: Facets, base: V3[], apex: V3, cells: readonly number[], s: number): void => {
  const n = base.length
  const c: V3 = [apex[0], base[0][1], apex[2]]
  const above: V3 = [c[0], c[1] + 1, c[2]]
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n
    f.tri(base[k], base[m], apex, cells[Math.floor(hash2(k, s, 5) * cells.length)], c)
    // донышко — лицом вниз (от точки над ним), самым тёмным оттенком
    f.tri(base[k], base[m], c, cells[cells.length - 1], above)
  }
}

/** Ель высотой `h`: ствол и три яруса хвои. ~48 граней. */
export const spruce = (f: Facets, x: number, y: number, z: number, h: number, cells: FloraCells, s: number): void => {
  const r = h * (0.27 + 0.08 * hash2(s, 1, 9))
  trunk(f, x, y - 0.6, y + h * 0.22, z, h * 0.045, cells.trunk)
  const tiers = [
    [0.14, 0.6, 1],
    [0.38, 0.82, 0.74],
    [0.6, 1, 0.48],
  ]
  tiers.forEach(([b, t, k], i) => {
    const rot = hash2(s, i, 11) * Math.PI
    const base = ring(x, y + h * b, z, r * k, 6, rot, 0.14, s * 7 + i)
    const apex: V3 = [x + (hash2(s, i, 2) - 0.5) * r * 0.12, y + h * t, z + (hash2(s, i, 4) - 0.5) * r * 0.12]
    cone(f, base, apex, cells.needle, s * 13 + i)
  })
}

/** Лиственное дерево высотой `h`: ствол и крона-«кристалл» (кольцо, верхнее кольцо, макушка, низ). */
export const broadleaf = (f: Facets, x: number, y: number, z: number, h: number, cells: FloraCells, s: number): void => {
  const r = h * (0.3 + 0.1 * hash2(s, 2, 9))
  trunk(f, x, y - 0.6, y + h * 0.5, z, h * 0.05, cells.trunk)
  const c: V3 = [x, y + h * 0.66, z]
  const rot = hash2(s, 3, 1) * Math.PI
  const mid = ring(x, y + h * 0.6, z, r, 7, rot, 0.18, s * 3)
  const top = ring(x, y + h * 0.84, z, r * 0.62, 7, rot + 0.45, 0.15, s * 3 + 1)
  const peak: V3 = [x, y + h, z]
  const low: V3 = [x, y + h * 0.4, z]
  const pick = (k: number, j: number): number => cells.leaf[Math.floor(hash2(k, s + j, 6) * cells.leaf.length)]
  for (let k = 0; k < 7; k++) {
    const m = (k + 1) % 7
    f.tri(mid[k], mid[m], top[m], pick(k, 0), c)
    f.tri(mid[k], top[m], top[k], pick(k, 1), c)
    f.tri(top[k], top[m], peak, pick(k, 2), c)
    f.tri(mid[k], mid[m], low, cells.leaf[cells.leaf.length - 1], c)
  }
}

/** Куст размером `size`: приплюснутый многогранник, нижнее кольцо утоплено в землю. ~18 граней. */
export const bush = (f: Facets, x: number, y: number, z: number, size: number, cells: FloraCells, s: number): void => {
  const rot = hash2(s, 4, 2) * Math.PI
  const w = 1 + 0.4 * hash2(s, 5, 2)
  const lo = ring(x, y - 0.15, z, size * 0.75 * w, 6, rot, 0.15, s * 5)
  const mid = ring(x, y + size * 0.4, z, size * w, 6, rot + 0.5, 0.2, s * 5 + 1)
  const peak: V3 = [x + (hash2(s, 6, 1) - 0.5) * size * 0.3, y + size * (0.85 + 0.25 * hash2(s, 7, 1)), z]
  const c: V3 = [x, y + size * 0.35, z]
  const pick = (k: number, j: number): number => cells.bush[Math.floor(hash2(k, s + j, 8) * cells.bush.length)]
  for (let k = 0; k < 6; k++) {
    const m = (k + 1) % 6
    f.tri(lo[k], lo[m], mid[m], pick(k, 0), c)
    f.tri(lo[k], mid[m], mid[k], pick(k, 1), c)
    f.tri(mid[k], mid[m], peak, pick(k, 2), c)
  }
}
