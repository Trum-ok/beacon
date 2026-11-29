// Ближний берег (#132): суша по низу кадра — на ней причал гавани (набережная, а не плита в воде),
// деревня (`village.ts`) и тропа от маяка к причалу с тёплыми фонариками. Урез — `SHORE.z` при
// |x| ≤ `SHORE.flatTo`, дальше загибается к морю и уходит под ближние концы мысов (`coast.ts`): кадр —
// замкнутая бухта. Пена по урезу — лента, гуще с ветром (удары волны о берег — `bay.ts`, прибой).
// Видна и ночью (сказочно-синяя), на рассвете — тёплая, как остров маяка (`shore.ts`) в финале.
// Трава — пятнами в три оттенка; за деревней и по краям — рощи елей и лиственных, по берегу кусты
// (`flora.ts`): с лодки вступления и с пролёта рассвета деревня стоит в зелени, а не на голой плите.
// Дёшево для телефона: берег, тропа и растения — одна сетка (цвета — палитра-текстура по UV), фонарики —
// три `InstancedMesh` (столбы, огни, пятна света), пена — одна лента. Без теней.
import { HARBOR, SHORE, VILLAGE } from "../core/controls"
import { nightTime, phase, weather } from "../core/state"
import { bush, broadleaf, Facets, type FloraCells, hash2, noise2, palettePixels as paint, spruce } from "./flora"

type V3 = [number, number, number]

/** Точка тропы при k ∈ 0…1 — Catmull-Rom по ключам (свой: `shore.ts` тянет `world.ts`, а тот зовёт нас
 *  через `coast.ts` — без цикла импортов). */
const along = (pick: (i: number) => V3, n: number, k: number): V3 => {
  const s = Math.max(0, Math.min(1, k)) * (n - 1)
  const i = Math.min(n - 2, Math.floor(s))
  const t = s - i
  const p = (j: number): V3 => pick(Math.max(0, Math.min(n - 1, j)))
  const a = p(i - 1), b = p(i), c = p(i + 1), d = p(i + 2)
  const cr = (p0: number, p1: number, p2: number, p3: number): number =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  return [cr(a[0], b[0], c[0], d[0]), cr(a[1], b[1], c[1], d[1]), cr(a[2], b[2], c[2], d[2])]
}

/** Изгиб уреза за `SHORE.flatTo`: на `d` м дальше по |x| урез уходит к морю на `k1·d + k2·d²` м —
 *  к d ≈ 10 он под ближним концом мыса (`coast.ts`, `CAPES.xNear`). `width` — до какого |x| тянется суша
 *  (дальше — внутри мыса), `back` — до какого z вглубь (под островом маяка). */
export const BEND = { k1: 1.2, k2: 0.1, width: 54, back: 36 }

/** Урез ближнего берега при `x`. */
export const shoreZ = (x: number): number => {
  const d = Math.max(0, Math.abs(x) - SHORE.flatTo)
  return SHORE.z - BEND.k1 * d - BEND.k2 * d * d
}

/** Откос к воде: подошва под водой (м мористее уреза, глубина), бровка (м от уреза на берег). Под
 *  причалом откос уходит под его блоки на `quayIn` м — причал лежит на берегу без щели. `rim` — м
 *  каменной кромки набережной по бровке: камера смотрит с берега, откос к ней спиной — урез читается
 *  светлой кромкой. Кромка рваная: ширина × 1 ± `rimJitter`, бровка оседает до `browSag` м (кроме причала). */
const BANK = { toe: 1.4, toeY: -1.4, brow: 0.7, browJitter: 0.55, quayIn: 1, rim: 0.9, rimJitter: 0.5, browSag: 0.3 }

/** Причал гавани по x (`bay.ts`: ширина `HARBOR.width + 8` от `HARBOR.x`). */
const QUAY = { from: HARBOR.x - (HARBOR.width + 8) / 2, to: HARBOR.x + (HARBOR.width + 8) / 2 }

/** Палитра: трава (3 оттенка пятнами), камень откоса, тропа, хвоя (последний — донышко ярусов), ствол,
 *  листва, куст — ночь сказочно-синяя (откос светлее: урез читается контуром, растения темнее травы),
 *  рассвет — тёплый (трава как у острова маяка в финале). */
const LOOK = {
  night: [
    "#4d5d8a", "#56679a", "#45547c", "#8e93b4", "#a49cae",
    "#2d4262", "#34496a", "#273a56", "#1f2e46", "#3c3242",
    "#3a5878", "#33506e", "#3d5a7c", "#355272",
  ],
  dawn: [
    "#5f7a4a", "#6a8552", "#557044", "#8a8072", "#b39a74",
    "#3f5c3e", "#476644", "#375237", "#2c412c", "#5e4a3c",
    "#5f8048", "#557540", "#577a46", "#4e6c3e",
  ],
  /** Рассвет на ночи — с этой секунды за столько с (как огни на мысах, `coast.ts`). */
  dawnFrom: 156,
  dawnTime: 8,
}

/** Тропа от подножия маяка к причалу (x ≈ `VILLAGE.path` → к x ≈ 3): ключи сплайна, ширина, над землёй. */
/** Клетки палитры `LOOK`: трава, камень, тропа; растения. */
const CELL = { grass: [0, 1, 2], stone: 3, path: 4 }
const FLORA: FloraCells = { needle: [5, 6, 7, 8], trunk: 9, leaf: [10, 11, 11], bush: [12, 13] }

/** Пятна травы — шум с размером `patch` м и разбросом по граням. */
const PATCH = { size: 7, jitter: 0.3 }

/** Растения на берегу: кандидаты по хешу в полосе от уреза (`from` м на берег) до `toZ`, по |x| до
 *  `BEND.width` − `edge`. Не ставим: на дома (`VILLAGE` + `margin`), на тропу (± `path` м), на причал,
 *  под остров маяка (эллипс `island`, там свой берег — `shore.ts`). У воды (до `bankZ` м от уреза) —
 *  только кусты; дальше рощи по шуму (`clump`), высота деревьев, м. Деревья — только дальше `treeX` по |x|:
 *  камера фонарной комнаты смотрит на деревню сверху через эту полосу, ель перед домами закрыла бы их. */
const GROVE = {
  tries: 900,
  max: 150,
  from: 1.6,
  toZ: -3,
  edge: 4,
  margin: 0.8,
  path: 1.9,
  island: { x: 0, z: 10, rx: 27, rz: 23 },
  bankZ: 4.5,
  clump: 0.42,
  treeX: 34,
  h: [4.5, 8.5] as [number, number],
  leafy: 0.4,
  bush: [0.7, 1.4] as [number, number],
}

const PATH = {
  keys: [[0, 0, -6.5], [0, 0, -11], [0.6, 0, -15], [2, 0, -18.6], [3.2, 0, -21.6]] as V3[],
  steps: 16,
  width: 1.5,
  lift: 0.04,
}

/** Фонарики у тропы: доля пути, сторона; столб, огонь, ореол-пятно на земле, м; свет — HDR под bloom. */
const LANTERN = {
  at: [[0.08, 1], [0.38, -1], [0.66, 1], [0.93, -1]] as [number, number][],
  aside: 1.1,
  post: 1.9,
  postR: 0.07,
  ball: 0.2,
  pool: 4.2,
  glow: [6, 2.8, 0.8] as [number, number, number],
  post_color: "#2a2430",
  poolColor: "#ffb46a",
  /** Альфа пятна на земле ночью; на рассвете огонь × `dawn` — утром фонари не горят. */
  poolAlpha: 70,
  dawn: 0,
}

/** Пена по урезу: лента вдоль берега, м мористее уреза и полуширина; над водой — над зыбью
 *  (`lift` + доля высоты волны); альфа 0…255 — тихо и в шторм, дышит с периодом ~`rate`. */
const FOAM = { off: 0.5, half: 1.4, step: 2, lift: 0.22, ampLift: 0.9, calm: 140, storm: 235, breathe: 0.18, rate: 1.3 }

/** Зыбь у берега, м: тихо / шторм (как `WAVE` в `core/controls.ts`). */
const AMP = { calm: 0.08, storm: 0.6 }

const hash = (i: number, s: number): number => {
  const v = Math.sin(i * 127.1 + s * 311.7 + 7.3) * 43758.5453
  return v - Math.floor(v)
}
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const smooth = (t: number): number => {
  const k = clamp01(t)
  return k * k * (3 - 2 * k)
}
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

/** Колонки сетки по x: шаг ~3 м, плюс точные края причала и начала изгиба. */
const columns = (): number[] => {
  const xs = new Set<number>()
  for (let x = -BEND.width; x <= BEND.width + 0.01; x += 3) xs.add(Math.round(x * 100) / 100)
  for (const x of [QUAY.from - 0.15, QUAY.from + 0.1, QUAY.to - 0.1, QUAY.to + 0.15, -SHORE.flatTo, SHORE.flatTo]) xs.add(x)
  return [...xs].sort((a, b) => a - b)
}

/** Сетка берега, тропы и растений: плоские грани, цвет — клетка палитры `LOOK`. */
const landGeometry = (): Geometry => {
  const f = new Facets(LOOK.night.length)
  const tri = (a: V3, b: V3, c: V3, cell?: number | null): void => {
    if (cell == null) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
      const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1)
      const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3
      const n = noise2(cx / PATCH.size, cz / PATCH.size, 17) + (hash2(Math.round(cx), Math.round(cz), 3) - 0.5) * PATCH.jitter
      cell = up > 0.6 ? CELL.grass[n < 0.38 ? 2 : n < 0.64 ? 0 : 1] : CELL.stone
    }
    f.tri(a, b, c, cell)
  }
  const H = SHORE.height
  const xs = columns()
  // ряды поперёк берега: подошва, урез, бровка, дальше плоский верх до `BEND.back`
  const inland = [0.03, 0.09, 0.2, 0.36, 0.58, 1]
  const cols = xs.map((x, ci) => {
    const quay = x > QUAY.from && x < QUAY.to
    const z0 = shoreZ(x) - (quay ? BANK.quayIn : 0)
    const brow = z0 + BANK.brow + (quay ? 0 : (hash(ci, 2) - 0.5) * BANK.browJitter * 2)
    // кромка не по линейке: ширина камня и осадка бровки по колонкам разные (у причала — ровно)
    const rim = quay ? BANK.rim : BANK.rim * (1 - BANK.rimJitter + 2 * BANK.rimJitter * hash(ci, 4))
    const sag = quay ? 0 : BANK.browSag * hash(ci, 6)
    const rows: V3[] = [
      [x, BANK.toeY, z0 - BANK.toe],
      [x, 0, z0],
      [x, H - sag, brow],
    ]
    rows.push([x, H, brow + rim])
    for (const s of inland) rows.push([x, H, brow + rim + (BEND.back - brow - rim) * s])
    return rows
  })
  for (let i = 0; i + 1 < cols.length; i++)
    for (let j = 0; j + 1 < cols[i].length; j++) {
      const a = cols[i][j], b = cols[i + 1][j], c = cols[i][j + 1], d = cols[i + 1][j + 1]
      // ряд 2 → 3 — каменная кромка набережной
      const cell = j === 2 ? CELL.stone : null
      if ((i + j) % 2) (tri(a, b, d, cell), tri(a, d, c, cell))
      else (tri(a, b, c, cell), tri(b, d, c, cell))
    }
  // тропа — лента поверх травы
  const P: V3[] = []
  for (let i = 0; i <= PATH.steps; i++) P.push(along((k) => PATH.keys[k], PATH.keys.length, i / PATH.steps))
  const side = (i: number, s: number): V3 => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[2] - a[2]
    const m = Math.hypot(dx, dz) || 1
    const w = (PATH.width / 2) * (0.85 + 0.3 * hash(i, 5))
    return [P[i][0] - (dz / m) * w * s, H + PATH.lift, P[i][2] + (dx / m) * w * s]
  }
  for (let i = 0; i + 1 < P.length; i++) {
    const a = side(i, -1), b = side(i, 1), c = side(i + 1, -1), d = side(i + 1, 1)
    tri(a, b, d, CELL.path)
    tri(a, d, c, CELL.path)
  }
  grove(f, P)
  return f.geometry()
}

/** Рощи и кусты на берегу (см. `GROVE`); `P` — точки тропы. */
const grove = (f: Facets, P: V3[]): void => {
  const G = GROVE
  const H = SHORE.height
  const inBox = (x: number, z: number, xs: [number, number], zs: [number, number], m: number): boolean =>
    x > xs[0] - m && x < xs[1] + m && z > zs[0] - m && z < zs[1] + m
  const nearPath = (x: number, z: number): boolean => P.some((p) => Math.hypot(p[0] - x, p[2] - z) < G.path)
  let placed = 0
  for (let k = 0; k < G.tries && placed < G.max; k++) {
    const x = (hash2(k, 1, 31) * 2 - 1) * (BEND.width - G.edge)
    const z0 = shoreZ(x) + BANK.brow + G.from
    const z = z0 + (G.toZ - z0) * hash2(k, 2, 31)
    if (z >= G.toZ || z < z0) continue
    const m = G.margin
    if (inBox(x, z, VILLAGE.left, VILLAGE.z, m) || inBox(x, z, VILLAGE.right, VILLAGE.z, m)) continue
    if (x > QUAY.from - 1 && x < QUAY.to + 1 && z < VILLAGE.z[1]) continue
    if (nearPath(x, z)) continue
    const I = G.island
    if (((x - I.x) / I.rx) ** 2 + ((z - I.z) / I.rz) ** 2 < 1) continue
    const r = hash2(k, 3, 31)
    const s = 5000 + k
    // у воды — кусты; глубже — рощи по шуму, между ними редкие кусты
    const bank = z - shoreZ(x) < G.bankZ || Math.abs(x) < G.treeX
    const grove = noise2(x / 9, z / 6, 23) > G.clump
    if (bank || !grove) {
      if (r < 0.55) continue
      bush(f, x, H, z, G.bush[0] + (G.bush[1] - G.bush[0]) * hash2(k, 4, 31), FLORA, s)
    } else {
      const h = G.h[0] + (G.h[1] - G.h[0]) * hash2(k, 5, 31)
      if (r < G.leafy) broadleaf(f, x, H, z, h, FLORA, s)
      else spruce(f, x, H, z, h * 1.1, FLORA, s)
    }
    placed++
  }
}

/** Лента пены вдоль уреза: поперёк — от берега к морю, альфа по `v` симметрична (направление v на хосте не важно). */
const foamGeometry = (): Geometry => {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const W = SHORE.flatTo + 10
  let n = 0
  for (let x = -W; x <= W + 0.01; x += FOAM.step) {
    const dz = (shoreZ(x + 0.5) - shoreZ(x - 0.5))
    const m = Math.hypot(1, dz)
    // нормаль к урезу в сторону моря
    const nx = dz / m, nz = -1 / m
    const cx = x + nx * FOAM.off, cz = shoreZ(x) + nz * FOAM.off
    pos.push(cx - nx * FOAM.half, 0, cz - nz * FOAM.half, cx + nx * FOAM.half, 0, cz + nz * FOAM.half)
    nrm.push(0, 1, 0, 0, 1, 0)
    const u = (x + W) / 8
    uv.push(u, 0, u, 1)
    if (n > 0) {
      const a = (n - 1) * 2
      idx.push(a, a + 1, a + 3, a, a + 3, a + 2)
    }
    n++
  }
  return new Geometry(new Float32Array(pos), new Float32Array(nrm), new Uint16Array(idx), new Float32Array(uv))
}

/** Текстура пены: поперёк ленты — яркая середина, мягкие края; вдоль — рваная (пятна пены). */
const foamTexture = (): Texture => {
  const W = 32, H = 32
  const px = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const t = (j + 0.5) / H
      const across = Math.pow(Math.max(0, 1 - Math.abs(2 * t - 1)), 1.6)
      const along = 0.55 + 0.45 * Math.sin((i / W) * Math.PI * 6 + Math.sin(i * 1.7) * 1.4 + t * 3)
      const k = (j * W + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * across * Math.max(0.25, along))
    }
  return Texture.fromPixels(W, H, px)
}

/** Мягкое пятно света на земле. */
const poolTexture = (): Texture => {
  const N = 32
  const px = new Uint8Array(N * N * 4)
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const r = Math.min(1, Math.hypot((i + 0.5) / N - 0.5, (j + 0.5) / N - 0.5) * 2)
      const k = (j * N + i) * 4
      px[k] = px[k + 1] = px[k + 2] = 255
      px[k + 3] = Math.round(255 * Math.pow(1 - r, 2))
    }
  return Texture.fromPixels(N, N, px)
}

/** Палитра `LOOK` по `t` 0 (ночь) … 1 (рассвет). */
const palettePixels = (t: number): Uint8Array =>
  paint(LOOK.night.map((h, c) => {
    const a = rgb(h), b = rgb(LOOK.dawn[c])
    return a.map((v, i) => v + (b[i] - v) * t)
  }))

let made = false

/** Ближний берег, тропа, фонарики и пена уреза: добавляет в сцену и сам ведёт цвет (ночь → рассвет) и
 *  пену (ветер) — `effect` на signal'ах ядра, только читает. Зовёт `coast()` (`coast.ts`) один раз. */
export const nearShore = (scene: Scene): void => {
  if (made) return
  made = true
  const W = LOOK.night.length * 4
  const palette = Texture.fromPixels(W, 4, palettePixels(0))
  const land = Mesh.from(landGeometry(), {
    name: "near-shore",
    material: Material.lit({ map: palette, roughness: 1 }),
    castShadows: false,
  })

  // фонарики: столбы, огни, пятна света на земле — по одной InstancedMesh
  const L = LANTERN
  const P: V3[] = []
  for (const [k, s] of L.at) {
    const a = along((i) => PATH.keys[i], PATH.keys.length, k)
    const b = along((i) => PATH.keys[i], PATH.keys.length, Math.min(1, k + 0.02))
    const dx = b[0] - a[0], dz = b[2] - a[2]
    const m = Math.hypot(dx, dz) || 1
    P.push([a[0] - (dz / m) * L.aside * s, SHORE.height, a[2] + (dx / m) * L.aside * s])
  }
  const posts = new InstancedMesh(Geometry.cylinder({ radius: L.postR, edges: 6 }), P.length, { name: "near-shore-posts", castShadows: false })
  posts.material = Material.lit({ color: L.post_color, roughness: 0.9 })
  const glow = Material.lit({ color: "#000000", emissive: L.glow })
  const balls = new InstancedMesh(Geometry.sphere({ radius: L.ball, widthSegments: 8, heightSegments: 6 }), P.length, { name: "near-shore-lanterns", castShadows: false })
  balls.material = glow
  const poolMat = Material.unlit({ color: L.poolColor + L.poolAlpha.toString(16).padStart(2, "0"), map: poolTexture(), transparent: true })
  const pools = new InstancedMesh(Geometry.plane({ normal: [0, 1, 0] }), P.length, { name: "near-shore-pools", castShadows: false })
  pools.material = poolMat
  P.forEach((p, i) => {
    posts.setAt(i, { position: [p[0], p[1] + L.post / 2, p[2]], scale: [1, L.post, 1] })
    balls.setAt(i, { position: [p[0], p[1] + L.post + L.ball * 0.6, p[2]] })
    pools.setAt(i, { position: [p[0], p[1] + PATH.lift + 0.02, p[2]], scale: L.pool })
  })
  posts.commit()
  balls.commit()
  pools.commit()

  const foamMat = Material.unlit({ color: "#e8f2ff00", map: foamTexture(), transparent: true })
  const foam = Mesh.from(foamGeometry(), { name: "near-shore-foam", material: foamMat, castShadows: false })
  scene.add(land, posts, balls, pools, foam)

  // `set('emissive', [..])` — линейный цвет, опция — sRGB × множитель: перевести раз
  const peak = Math.max(...L.glow)
  const linear = L.glow.map((c) => peak * Math.pow(c / peak, 2.2))
  let dawnKey = -1
  effect(() => {
    const t = nightTime.value
    const dawn = phase.value === "dawn" ? 1 : smooth((t - LOOK.dawnFrom) / LOOK.dawnTime)
    const k = Math.round(dawn * 24)
    if (k === dawnKey) return
    dawnKey = k
    const d = k / 24
    palette.update(0, 0, W, 4, palettePixels(d))
    const g = 1 - (1 - L.dawn) * d
    glow.set("emissive", linear.map((c) => c * g))
    poolMat.color = L.poolColor + Math.round(L.poolAlpha * g).toString(16).padStart(2, "0")
  })
  // пена: гуще и выше с ветром, дышит; ступеньками — материал не перекрашивается каждый кадр
  let foamKey = -1
  effect(() => {
    const w = clamp01(weather.value.wind)
    const t = nightTime.value
    const a = (FOAM.calm + (FOAM.storm - FOAM.calm) * w) * (1 - FOAM.breathe + FOAM.breathe * Math.sin(t * FOAM.rate))
    const y = FOAM.lift + FOAM.ampLift * (AMP.calm + (AMP.storm - AMP.calm) * w)
    const key = Math.round(a / 6) * 100 + Math.round(y * 20)
    if (key === foamKey) return
    foamKey = key
    foamMat.color = "#e8f2ff" + Math.max(0, Math.min(255, Math.round(a))).toString(16).padStart(2, "0")
    foam.position = [0, y, 0]
  })
}
