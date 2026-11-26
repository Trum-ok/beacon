// Сборка low-poly мешей: плоское затенение (нормаль на грань), грани раскладываются по цветам.
// Цвет вершин встроенные материалы не читают, а свой `.mat` не собирается под desktop-хост
// (Metal: «not built for desktop» → падение), поэтому каждый цвет — своя часть со своим `Material.lit`.
// Где нужен плавный переход цвета (земля) — `flatGeometry` с UV и текстура `Texture.fromPixels`.

/** Трансформ примитива: масштаб → поворот (градусы, порядок Z, X, Y) → сдвиг. */
export type Xf = { s?: number | [number, number, number]; r?: [number, number, number]; t?: [number, number, number] }

/** Часть меша одного цвета. */
export type Part = { color: string; geometry: Geometry }

type V3 = readonly number[]

const DEG = Math.PI / 180

const apply = (xfs: Xf[], x: number, y: number, z: number): [number, number, number] => {
  for (const f of xfs) {
    if (f.s !== undefined) {
      const s = typeof f.s === "number" ? [f.s, f.s, f.s] : f.s
      x *= s[0]; y *= s[1]; z *= s[2]
    }
    if (f.r) {
      const [rx, ry, rz] = f.r
      if (rz) { const c = Math.cos(rz * DEG), n = Math.sin(rz * DEG); [x, y] = [x * c - y * n, x * n + y * c] }
      if (rx) { const c = Math.cos(rx * DEG), n = Math.sin(rx * DEG); [y, z] = [y * c - z * n, y * n + z * c] }
      if (ry) { const c = Math.cos(ry * DEG), n = Math.sin(ry * DEG); [x, z] = [x * c + z * n, -x * n + z * c] }
    }
    if (f.t) { x += f.t[0]; y += f.t[1]; z += f.t[2] }
  }
  return [x, y, z]
}

/** Треугольники одного цвета → Geometry с плоскими нормалями. */
class FlatBuilder {
  readonly pos: number[] = []

  tri(a: V3, b: V3, c: V3): void {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
  }

  build(): Geometry {
    return flatGeometry(this.pos)
  }
}

/** Треугольники подряд (по 9 чисел) → Geometry с плоскими нормалями; `uv` — по 2 числа на вершину. */
export const flatGeometry = (pos: ArrayLike<number>, uv?: ArrayLike<number>): Geometry => {
  const n = pos.length / 3
  if (n > 65535) throw new Error(`flatGeometry: ${n} вершин > 65535`)
  const v = new Float32Array(pos)
  const normals = new Float32Array(n * 3)
  for (let i = 0; i < n; i += 3) {
    const o = i * 3
    const ux = v[o + 3] - v[o], uy = v[o + 4] - v[o + 1], uz = v[o + 5] - v[o + 2]
    const wx = v[o + 6] - v[o], wy = v[o + 7] - v[o + 1], wz = v[o + 8] - v[o + 2]
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len
    for (let k = 0; k < 3; k++) { normals[o + k * 3] = nx; normals[o + k * 3 + 1] = ny; normals[o + k * 3 + 2] = nz }
  }
  const indices = new Uint16Array(n)
  for (let i = 0; i < n; i++) indices[i] = i
  return new Geometry(v, normals, indices, uv ? new Float32Array(uv) : new Float32Array(n * 2))
}

/** Набор треугольников, разложенных по цветам. */
export class MeshBuilder {
  private parts = new Map<string, FlatBuilder>()

  /** Треугольник цвета `color`, вершины против часовой стрелки со стороны лицевой грани. */
  tri(a: V3, b: V3, c: V3, color: string): this {
    let p = this.parts.get(color)
    if (!p) { p = new FlatBuilder(); this.parts.set(color, p) }
    p.tri(a, b, c)
    return this
  }

  /** Примитив SDK (`Geometry.cylinder/sphere/box`) с трансформом; цвет — один или по номеру грани. */
  add(g: Geometry, xf: Xf | Xf[], color: string | ((tri: number) => string)): this {
    const xfs = Array.isArray(xf) ? xf : [xf]
    const v = g.vertices
    const idx = g.indices
    const p = (i: number) => apply(xfs, v[i * 3], v[i * 3 + 1], v[i * 3 + 2])
    for (let k = 0; k + 2 < idx.length; k += 3) {
      this.tri(p(idx[k]), p(idx[k + 1]), p(idx[k + 2]), typeof color === "function" ? color(k / 3) : color)
    }
    return this
  }

  build(): Part[] {
    return [...this.parts].map(([color, fb]) => ({ color, geometry: fb.build() }))
  }
}
