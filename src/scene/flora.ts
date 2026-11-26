// Растительность и камни биома: меш одного экземпляра + правила, где он растёт.
// Меши пока собраны из примитивов SDK (low-poly, части по цветам палитры). Когда придёт пак
// моделей (Kenney Nature Kit), подменяется только `mesh` у вида: части из `lecodes assets geometry`
// (по части на цвет, перекраска под палитру) — расстановка в `chunk.ts` не меняется.
import type { Biome, BiomeId } from "./biome"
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
  /** Коридор, где вида не бывает (крупное): смещение из `u` < 0 сдвигается на gap[0], ≥ 0 — на gap[1].
   *  Кандидаты не тратятся на коридор — те же экземпляры, гуще по краям. */
  gap?: [number, number]
  /** Можно ли стоять здесь: смещение, высота земли и масштаб экземпляра (крупное — не в коридоре камеры). */
  fits: (u: number, h: number, scale: number) => boolean
  /** Поворот вокруг вертикали, градусы, от смещения и случайного t ∈ [0, 1). По умолчанию — любой. */
  yaw?: (u: number, t: number) => number
  /** Чем заслоняет кадр: сферы [x, y, z, r] в осях экземпляра (до поворота и масштаба). Камера рядом
   *  или луч «камера → герой» сквозь сферу — экземпляр плавно уходит (`chunk.ts`). Нет — не мешает. */
  blockers?: Array<[number, number, number, number]>
  /** Случайный масштаб экземпляра. */
  scale: [number, number]
  /** Насколько утопить в землю, м — чтобы не висел на склоне. */
  sink: number
  castShadows: boolean
  /** Крупное — не место в коридоре камеры (см. ниже); для проверки `[evt] flora check`. */
  big?: (scale: number) => boolean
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
    mb.add(seg, [{ s: [1, segH * 1.06, 1], r: [0, 0, -tilt], t: [lean(i), i * segH, 0] }], i % 2 ? f.trunk : f.trunkRing)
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

// Коридор камеры (планы — `shots.ts`, привал — `camp.ts`; u — смещение поперёк тропы, м, u < 0 — море):
//  - море: план «сбоку» стоит в u ≈ −9,5, переходы облетают героя по дуге радиусом 8–10 м сзади-слева;
//  - дюны: план «сзади» — u ≈ 0,6…1,8 на высоте 3,6 м; привал (на любом метре) — сиденье u ≈ 0,8,
//    костёр ≈ 1,8, камера за костром в u ≈ 6,5 на высоте ~3,4 м смотрит обратно на героя.
// Крупное (пальмы, кусты, большие камни) туда не ставится; мелочь — где угодно, кроме места костра.
// Что всё же окажется у камеры (повороты тропы, новые планы) — плавно убирает `chunk.ts` по `blockers`.
/** Ближе к тропе со стороны моря крупного нет (план «сбоку» и дуги переходов). */
const SEA_CLEAR = -12
/** Место привала справа от тропы (сиденье, костёр, запас): ни кустов, ни камней, ни травы. */
const FIRE_ZONE: [number, number] = [1.0, 4.4]
const inFire = (u: number): boolean => u > FIRE_ZONE[0] && u < FIRE_ZONE[1]
/** Пальмы справа — дальше камеры привала (её крона не должна висеть у объектива). */
const PALM_DUNE = 10
/** Кусты справа — за местом костра, ниже линии «камера привала → герой». */
const BUSH_DUNE = 5.5
/** Большой камень (масштаб больше) — как куст: только вне коридора. */
const ROCK_BIG = 1.1
/** Деревья джунглей слева — дальше: на планах «сзади»/«сверху» ствол у края кадра режется верхней
 *  кромкой (под плашкой HUD); с 19 м они уже целиком в кадре, лес по-прежнему стеной. */
const JUNGLE_CLEAR = -19
/** Справа — тоже дальше пальм: на плане «спереди» (камера низко, смотрит назад) правый край кадра
 *  — левый, под плашкой HUD. */
const JUNGLE_DUNE = 15
/** Слева у тропы — полоса плана «спереди» (камера в u ≈ −2,6, низко): мелочь только левее. */
const FRONT_LANE = -4.5

/** Ствол пальмы — изгиб `palm()`: x = 0,045·i², i — номер сегмента 0,72 м. */
const palmAt = (y: number): [number, number, number] => [0.045 * (y / 0.72) ** 2, y, 0]

/** Виды растительности пляжа. Порядок важен: номер вида — часть потока случайности куска. */
export const BEACH_FLORA: FloraKind[] = [
  {
    name: "palm", mesh: palm, perChunk: 7, u: [-16, 46], scale: [0.85, 1.35], sink: 0.15, castShadows: true,
    big: () => true,
    fits: (u, h) => (u < SEA_CLEAR ? h > 0.3 : u > PALM_DUNE && h > 0.45),
    // клонятся от тропы (у моря — к воде): крона не нависает над тропой и камерой
    yaw: (u, t) => (u < 0 ? 180 : 0) + (t - 0.5) * 110,
    blockers: [
      [...palmAt(0.9), 0.35], [...palmAt(2.2), 0.35], [...palmAt(3.4), 0.4],
      [...palmAt(4.32), 2.4], // крона: листья ~2,3 м от макушки
    ],
  },
  {
    name: "bush", mesh: bush, perChunk: 12, u: [4, 60], scale: [0.6, 1.4], sink: 0.12, castShadows: true,
    big: () => true,
    fits: (u, h) => u > BUSH_DUNE && h > 0.5,
    blockers: [[0, 0.45, 0, 0.95]],
  },
  {
    name: "rock", mesh: rock, perChunk: 8, u: [-26, 60], scale: [0.6, 2.4], sink: 0.15, castShadows: true,
    big: (sc) => sc > ROCK_BIG,
    fits: (u, h, sc) => Math.abs(u) > 2 && h > -1.2 && !inFire(u)
      && (sc <= ROCK_BIG || u < SEA_CLEAR || u > PALM_DUNE),
    blockers: [[0, 0.25, 0, 0.65]],
  },
  {
    name: "tuft", mesh: tuft, perChunk: 40, u: [1.4, 50], scale: [0.7, 1.4], sink: 0.02, castShadows: false,
    fits: (u, h) => h > 0.6 && !inFire(u),
  },
]

// ── джунгли ─────────────────────────────────────────────────────────────────────────────────────

/** Дерево джунглей: прямой ствол с корнями-досками, плоская ярусная крона, лианы почти до земли. */
const jungleTree = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const H = 5.6 // ниже прежних 7 м: на низких планах крона в кадре, а не голый ствол под верхней кромкой
  const N = 5
  for (let i = 0; i < N; i++) {
    const seg = unitY(Geometry.cylinder({ radiusBottom: 0.34 - i * 0.035, radiusTop: 0.34 - (i + 1) * 0.035, edges: 6 }))
    mb.add(seg, { s: [1, (H / N) * 1.04, 1], t: [0, (i * H) / N, 0] }, i % 2 ? f.trunk : f.trunkRing)
  }
  // корни-доски: ромб, повёрнутый на ребро, — над землёй остаётся треугольный плавник
  for (let k = 0; k < 4; k++) {
    mb.add(Geometry.box(), [{ s: [0.9, 0.9, 0.12], t: [0.45, 0.45, 0] }, { r: [0, 0, -48] }, { r: [0, k * 90 + 20, 0] }], f.trunkRing)
  }
  // крона — три плоских «облака» внахлёст
  const crowns: Array<[number, number, number, number]> = [[0, H + 0.4, 0, 2.3], [1.3, H - 0.2, 0.6, 1.6], [-1.1, H + 0.1, -0.8, 1.7]]
  crowns.forEach(([x, y, z, r], i) => {
    const g = lumpy(Geometry.sphere({ radius: 1, widthSegments: 8, heightSegments: 5 }), 0.18, 40 + i)
    mb.add(g, { s: [r, r * 0.42, r], r: [0, i * 50, 0], t: [x, y, z] }, facets(f.leaf, f.leafLight))
  })
  // лианы: плети от кромки кроны, с листиками
  const vines: Array<[number, number, number]> = [[1.9, 0.4, 3.5], [-1.6, 1.2, 2.8], [0.5, -1.9, 4], [-0.6, -1.4, 2.2]]
  for (const [x, z, len] of vines) {
    const top = H - 0.1
    mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.035, radiusTop: 0.045, edges: 3 })), { s: [1, len, 1], t: [x, top - len, z] }, f.vine)
    for (let j = 1; j < 4; j++) {
      mb.add(Geometry.box(), { s: [0.24, 0.03, 0.14], r: [0, 0, 30], t: [x + 0.08, top - (len * j) / 4, z] }, f.leafLight)
    }
  }
  return mb.build()
}

/** Крупнолистное растение (банан / монстера): веер больших листьев на черешках и цветок-геликония. */
const bigLeaf = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const n = 6
  for (let j = 0; j < n; j++) {
    const yaw = (j * 360) / n + (j % 2) * 22
    const up = 34 + (j % 3) * 12
    const stem = 0.55 + (j % 3) * 0.2
    const ex = stem * Math.cos((up * Math.PI) / 180)
    const ey = 0.2 + stem * Math.sin((up * Math.PI) / 180)
    mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.04, radiusTop: 0.03, edges: 4 })),
      [{ s: [1, stem, 1] }, { r: [0, 0, -(90 - up)], t: [0, 0.2, 0] }, { r: [0, yaw, 0] }], f.vine)
    // лист — сплющенный эллипсоид от конца черешка, кончик чуть вниз
    const L = 1.05 + (j % 2) * 0.25
    mb.add(Geometry.sphere({ radius: 0.5, widthSegments: 8, heightSegments: 3 }),
      [{ s: [L, 0.05, 0.5], t: [L / 2, 0, 0] }, { r: [0, 0, -8 - (j % 2) * 10], t: [ex, ey, 0] }, { r: [0, yaw, 0] }],
      j % 2 ? f.leaf : f.leafLight)
  }
  mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.09, radiusTop: 0.06, edges: 5 })), { s: [1, 0.35, 1] }, f.vine)
  for (let k = 0; k < 3; k++) {
    mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.07, radiusTop: 0, edges: 4 })),
      [{ s: [1, 0.32, 1], r: [0, 0, 62] }, { r: [0, k * 120, 0], t: [0, 1.05 + k * 0.12, 0] }], k % 2 ? f.flowerAlt : f.flower)
  }
  return mb.build()
}

/** Папоротник: низкая розетка вай из двух колен. */
const fern = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const n = 8
  for (let j = 0; j < n; j++) {
    const yaw = (j * 360) / n + (j % 2) * 18
    const up = 38 + (j % 3) * 9
    const l1 = 0.55, l2 = 0.5
    const c = j % 2 ? f.leaf : f.leafLight
    mb.add(Geometry.box(), [{ s: [l1, 0.03, 0.2], t: [l1 / 2, 0, 0] }, { r: [0, 0, up] }, { r: [0, yaw, 0] }], c)
    const ex = l1 * Math.cos((up * Math.PI) / 180)
    const ey = l1 * Math.sin((up * Math.PI) / 180)
    mb.add(Geometry.box(), [{ s: [l2, 0.03, 0.15], t: [l2 / 2, 0, 0] }, { r: [0, 0, -20], t: [ex - 0.03, ey, 0] }, { r: [0, yaw, 0] }], c)
  }
  return mb.build()
}

// ── луга ────────────────────────────────────────────────────────────────────────────────────────

/** Круглое лиственное дерево: невысокий ствол с веткой и пышная крона из шаров. */
const roundTree = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.26, radiusTop: 0.18, edges: 6 })), { s: [1, 2.6, 1] }, f.trunk)
  mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.1, radiusTop: 0.06, edges: 5 })), [{ s: [1, 1.1, 1], r: [0, 0, -40] }, { t: [0, 1.7, 0] }], f.trunk)
  const crowns: Array<[number, number, number, number]> = [[0, 3.4, 0, 1.7], [0.9, 2.9, 0.4, 1.15], [-0.8, 3.0, -0.5, 1.2], [0.1, 4.3, -0.2, 1.05]]
  crowns.forEach(([x, y, z, r], i) => {
    const g = lumpy(Geometry.sphere({ radius: 1, widthSegments: 8, heightSegments: 6 }), 0.14, 60 + i)
    mb.add(g, { s: r, r: [0, i * 70, 0], t: [x, y, z] }, facets(f.leaf, f.leafLight))
  })
  return mb.build()
}

/** Кустик полевых цветов: стебли с головками двух цветов и жёлтой серединкой. */
const flowers = (b: Biome): Part[] => {
  const f = b.flora
  const mb = new MeshBuilder()
  const heads: Array<[number, number, number, number]> = [
    [0, 0, 0.42, 0], [0.16, 0.08, 0.32, 1], [-0.13, 0.12, 0.36, 0], [0.05, -0.16, 0.28, 1], [-0.1, -0.08, 0.22, 0], [0.2, -0.1, 0.4, 0],
  ]
  heads.forEach(([x, z, h, alt], i) => {
    mb.add(unitY(Geometry.cylinder({ radiusBottom: 0.015, radiusTop: 0.012, edges: 3 })), { s: [1, h, 1], t: [x, 0, z] }, f.blade)
    mb.add(Geometry.sphere({ radius: 0.1, widthSegments: 6, heightSegments: 3 }),
      { s: [1, 0.35, 1], r: [0, i * 30, 0], t: [x, h, z] }, alt ? f.flowerAlt : f.flower)
    mb.add(Geometry.sphere({ radius: 0.04, widthSegments: 4, heightSegments: 2 }), { t: [x, h + 0.025, z] }, f.flowerCore)
  })
  for (let k = 0; k < 3; k++) {
    mb.add(Geometry.box(), [{ s: [0.2, 0.02, 0.07], t: [0.1, 0, 0] }, { r: [0, 0, 35] }, { r: [0, k * 120 + 15, 0] }], f.blade)
  }
  return mb.build()
}

/** Джунгли: густо, крупные листья, лианы. Коридор камеры — тот же, что у пляжа (выше). */
export const JUNGLE_FLORA: FloraKind[] = [
  {
    name: "jtree", mesh: jungleTree, perChunk: 12, u: [-30, 34], gap: [JUNGLE_CLEAR, JUNGLE_DUNE], scale: [0.85, 1.25],
    sink: 0.2, castShadows: true, big: () => true,
    fits: (u, h) => (u < JUNGLE_CLEAR || u > JUNGLE_DUNE) && h > 0.3,
    blockers: [[0, 1.2, 0, 0.5], [0, 2.8, 0, 0.45], [0, 4.4, 0, 0.4], [0, 6.0, 0, 2.6]],
  },
  {
    name: "bigleaf", mesh: bigLeaf, perChunk: 14, u: [-16, 24], gap: [-14, 6.5], scale: [1, 1.8], sink: 0.08,
    castShadows: true, big: () => true,
    fits: (u, h) => (u < SEA_CLEAR || u > 6.5) && h > 0.3,
    blockers: [[0, 0.9, 0, 1.9]], // листья расходятся на ~2 м от стебля
  },
  {
    // низкий — у самой тропы, кроме полосы плана «спереди» (u ≈ −2,6); что на луче к герою — уберёт `clearView`
    name: "fern", mesh: fern, perChunk: 20, u: [-13, 15], scale: [0.9, 1.8], sink: 0.04, castShadows: false,
    fits: (u, h) => (u > 2.2 || u < FRONT_LANE) && h > 0.3 && !inFire(u),
    blockers: [[0, 0.35, 0, 1.5]], // шире самих вай: в широком кадре у камеры не торчат
  },
  {
    name: "rock", mesh: rock, perChunk: 5, u: [-26, 50], scale: [0.6, 2.0], sink: 0.15, castShadows: true,
    big: (sc) => sc > ROCK_BIG,
    fits: (u, h, sc) => Math.abs(u) > 2 && h > 0.3 && !inFire(u) && (sc <= ROCK_BIG || u < SEA_CLEAR || u > PALM_DUNE),
    blockers: [[0, 0.25, 0, 0.65]],
  },
  {
    name: "tuft", mesh: tuft, perChunk: 14, u: [-16, 20], scale: [0.9, 1.6], sink: 0.02, castShadows: false,
    fits: (u, h) => (u > 1.3 || u < FRONT_LANE) && h > 0.3 && !inFire(u),
  },
]

/** Луга: трава и цветы повсюду, редкие круглые деревья и кусты. */
export const MEADOW_FLORA: FloraKind[] = [
  {
    name: "oak", mesh: roundTree, perChunk: 3, u: [-30, 34], gap: [SEA_CLEAR - 4, PALM_DUNE + 4], scale: [0.85, 1.3],
    sink: 0.15, castShadows: true, big: () => true,
    fits: (u, h) => (u < SEA_CLEAR - 4 || u > PALM_DUNE + 4) && h > 0.3,
    blockers: [[0, 1.2, 0, 0.4], [0, 3.4, 0, 2.3]],
  },
  {
    name: "flowers", mesh: flowers, perChunk: 24, u: [-15, 18], scale: [1, 1.7], sink: 0.02, castShadows: false,
    fits: (u, h) => (u > 1.4 || u < FRONT_LANE) && h > 0.3 && !inFire(u),
    blockers: [[0, 0.3, 0, 0.45]],
  },
  {
    name: "tuft", mesh: tuft, perChunk: 30, u: [-16, 22], scale: [0.8, 1.6], sink: 0.02, castShadows: false,
    fits: (u, h) => (u > 1.3 || u < FRONT_LANE) && h > 0.3 && !inFire(u),
  },
  {
    name: "bush", mesh: bush, perChunk: 4, u: [-24, 30], gap: [SEA_CLEAR, BUSH_DUNE], scale: [0.6, 1.3], sink: 0.12,
    castShadows: true, big: () => true,
    fits: (u, h) => (u < SEA_CLEAR || u > BUSH_DUNE) && h > 0.3,
    blockers: [[0, 0.45, 0, 0.95]],
  },
  {
    name: "rock", mesh: rock, perChunk: 6, u: [-30, 50], scale: [0.5, 1.8], sink: 0.15, castShadows: true,
    big: (sc) => sc > ROCK_BIG,
    fits: (u, h, sc) => Math.abs(u) > 2 && h > 0.3 && !inFire(u) && (sc <= ROCK_BIG || u < SEA_CLEAR || u > PALM_DUNE),
    blockers: [[0, 0.25, 0, 0.65]],
  },
]

/** Растительность биома и номер первого потока случайности его видов (`chunk.ts`: 16 потоков на
 *  кусок). У пляжа — 0, как и было: его мир не сдвинулся. */
export const FLORA: Record<BiomeId, { kinds: FloraKind[]; slot: number }> = {
  beach: { kinds: BEACH_FLORA, slot: 0 },
  jungle: { kinds: JUNGLE_FLORA, slot: 4 },
  meadow: { kinds: MEADOW_FLORA, slot: 9 },
}

const cache = new Map<string, Part[]>()

/** Меш вида для биома — строится раз и переиспользуется всеми кусками. */
export const floraMesh = (kind: FloraKind, b: Biome): Part[] => {
  const key = b.name + "/" + kind.name
  let g = cache.get(key)
  if (!g) { g = kind.mesh(b); cache.set(key, g) }
  return g
}
