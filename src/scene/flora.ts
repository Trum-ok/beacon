// Растительность и камни биома: меш одного экземпляра + правила, где он растёт.
// Меши пока собраны из примитивов SDK (low-poly, части по цветам палитры). Когда придёт пак
// моделей (Kenney Nature Kit), подменяется только `mesh` у вида: части из `lecodes assets geometry`
// (по части на цвет, перекраска под палитру) — расстановка в `chunk.ts` не меняется.
import type { Biome } from "./biome"
import { MeshBuilder, type Part } from "./geo"
import { noise2 } from "./noise"

export type FloraKind = {
  name: string
  /** Меш одного экземпляра по частям-цветам, основание в y = 0, вверх по +Y. */
  mesh: (b: Biome) => Part[]
  /** Кандидатов на кусок (часть отсеивает `fits`); это же — ёмкость InstancedMesh куска. */
  perChunk: number
  /** Диапазон смещения поперёк тропы, м (u < 0 — к морю). */
  u: [number, number]
  /** Можно ли стоять здесь: смещение и высота земли. */
  fits: (u: number, h: number) => boolean
  /** Случайный масштаб экземпляра. */
  scale: [number, number]
  /** Насколько утопить в землю, м — чтобы не висел на склоне. */
  sink: number
  castShadows: boolean
}

/** Примитив с основанием в y = 0 и высотой 1 (как бы ни был построен в SDK). */
const unitY = (g: Geometry): Geometry => {
  let lo = Infinity, hi = -Infinity
  for (let i = 1; i < g.vertices.length; i += 3) { lo = Math.min(lo, g.vertices[i]); hi = Math.max(hi, g.vertices[i]) }
  return g.translate(0, -lo, 0).scale(1, 1 / (hi - lo || 1), 1)
}

/** Сдвинуть вершины примитива «по-каменному»: одинаковые точки — одинаковый сдвиг, без щелей. */
const lumpy = (g: Geometry, amount: number, s: number): Geometry => {
  const v = g.vertices
  for (let i = 0; i < v.length; i += 3) {
    const k = 1 + amount * noise2(v[i] * 3.1 + v[i + 2] * 1.7, v[i + 1] * 2.9 + 11, s)
    v[i] *= k; v[i + 1] *= k; v[i + 2] *= k
  }
  return g
}

/** Чередовать два цвета по граням — «гранёный» вид. */
const facets = (a: string, b: string) => (t: number): string => ((t * 7919) % 5 < 2 ? b : a)

const palm = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const N = 6
  const segH = 0.72
  const lean = (i: number) => 0.045 * i * i
  for (let i = 0; i < N; i++) {
    const r0 = 0.2 - i * 0.014
    const r1 = 0.2 - (i + 1) * 0.014
    const tilt = Math.atan2(lean(i + 1) - lean(i), segH) * (180 / Math.PI)
    const seg = unitY(Geometry.cylinder({ radiusBottom: r0 * 1.15, radiusTop: r1, edges: 6 }))
    mb.add(seg, [{ s: [1, segH * 1.06, 1], r: [0, 30 * i, -tilt], t: [lean(i), i * segH, 0] }], i % 2 ? f.trunk : f.trunkRing)
  }
  const top: [number, number, number] = [lean(N), N * segH, 0]
  const leaves = 7
  for (let j = 0; j < leaves; j++) {
    const yaw = (j * 360) / leaves + (j % 2) * 14
    const up = 18 + (j % 3) * 8
    const l1 = 1.25
    const l2 = 1.15 + (j % 2) * 0.2
    const c = j % 2 ? f.leaf : f.leafLight
    const box = Geometry.box()
    mb.add(box, [{ s: [l1, 0.06, 0.46], t: [l1 / 2, 0, 0] }, { r: [0, 0, up] }, { r: [0, yaw, 0], t: top }], c)
    const ex = l1 * Math.cos((up * Math.PI) / 180)
    const ey = l1 * Math.sin((up * Math.PI) / 180)
    mb.add(Geometry.box(), [
      { s: [l2, 0.05, 0.36], t: [l2 / 2, 0, 0] }, { r: [0, 0, -38], t: [ex - 0.05, ey, 0] }, { r: [0, yaw, 0], t: top },
    ], c)
  }
  for (let k = 0; k < 3; k++) {
    const a = (k * 2 * Math.PI) / 3 + 0.4
    mb.add(Geometry.sphere({ radius: 0.13, widthSegments: 6, heightSegments: 4 }),
      { t: [top[0] + 0.17 * Math.cos(a), top[1] - 0.12, 0.17 * Math.sin(a)] }, f.coconut)
  }
  return mb.build()
}

const bush = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const blobs: Array<[number, number, number, number]> = [
    [0, 0.42, 0, 0.55], [0.48, 0.3, 0.14, 0.4], [-0.42, 0.3, -0.1, 0.42], [0.05, 0.32, -0.46, 0.38], [-0.1, 0.28, 0.45, 0.36],
  ]
  blobs.forEach(([x, y, z, r], i) =>
    mb.add(Geometry.sphere({ radius: r, widthSegments: 7, heightSegments: 5 }), { r: [0, i * 40, 0], t: [x, y, z] },
      facets(f.bush, f.bushLight)))
  const flowers: Array<[number, number, number]> = [[0.3, 0.75, 0.25], [-0.35, 0.62, 0.3], [0.1, 0.9, -0.2]]
  for (const p of flowers) mb.add(Geometry.sphere({ radius: 0.09, widthSegments: 5, heightSegments: 3 }), { t: p }, f.flower)
  return mb.build()
}

const rock = (b: Biome): Part[] => {
  const f = b.flora
  const g = lumpy(Geometry.sphere({ radius: 0.5, widthSegments: 7, heightSegments: 5 }), 0.22, 31)
  return new MeshBuilder().add(g, { s: [1.2, 0.7, 0.95], t: [0, 0.22, 0] }, facets(f.rock, f.rockDark)).build()
}

const tuft = (b: Biome): Part[] => {
  const mb = new MeshBuilder()
  const blades = 7
  for (let i = 0; i < blades; i++) {
    const a = (i * 360) / blades + i * 17
    const h = 0.45 + ((i * 37) % 10) * 0.035
    const blade = unitY(Geometry.cylinder({ radiusBottom: 0.045, radiusTop: 0, edges: 3 }))
    const off = 0.08 + (i % 3) * 0.05
    mb.add(blade, [{ s: [1, h, 1], r: [0, 0, 18 + (i % 3) * 8], t: [off, 0, 0] }, { r: [0, a, 0] }], b.flora.blade)
  }
  return mb.build()
}

/** Виды растительности пляжа. Порядок важен: номер вида — часть потока случайности куска. */
export const BEACH_FLORA: FloraKind[] = [
  {
    name: "palm", mesh: palm, perChunk: 7, u: [-14, 46], scale: [0.85, 1.35], sink: 0.15, castShadows: true,
    fits: (u, h) => (u < -4 || u > 5) && h > 0.45,
  },
  {
    name: "bush", mesh: bush, perChunk: 12, u: [-6, 60], scale: [0.6, 1.4], sink: 0.12, castShadows: true,
    fits: (u, h) => Math.abs(u) > 2.2 && h > 0.5,
  },
  {
    name: "rock", mesh: rock, perChunk: 8, u: [-26, 60], scale: [0.6, 2.4], sink: 0.15, castShadows: true,
    fits: (u, h) => Math.abs(u) > 2 && h > -1.2,
  },
  {
    name: "tuft", mesh: tuft, perChunk: 40, u: [1.4, 50], scale: [0.7, 1.4], sink: 0.02, castShadows: false,
    fits: (_u, h) => h > 0.6,
  },
]

const cache = new Map<string, Part[]>()

/** Меш вида для биома — строится раз и переиспользуется всеми кусками. */
export const floraMesh = (kind: FloraKind, b: Biome): Part[] => {
  const key = b.name + "/" + kind.name
  let g = cache.get(key)
  if (!g) { g = kind.mesh(b); cache.set(key, g) }
  return g
}
