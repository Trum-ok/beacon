// Герои пролога (#125) крупным планом: лодка и чайка детальнее, чем в ночи. В ночи корабли и чайки — мелкие
// фигурки на заливе (модель пака, простой риг `gulls.ts`); в прологе камера в паре метров от них, и
// угловатая модель и «доска» вместо крыла читались грубо. Здесь — свои меши из кода (корпус лофтом по
// шпангоутам, трубы снастей, крыло из трёх суставов с маховыми перьями), в той же палитре и мягком свете,
// что и залив (один стиль в кадре). Берёт `intro.ts`; `gulls.ts` — форму чайки (`GULL_SHAPE`, `loft`, `slab`, `glance`).

type V = [number, number, number]

/** Геометрия из треугольников: `smooth` — нормали усреднены по вершинам, иначе грани плоские (вершины
 *  дублируются). `out` — точка, от которой нормали смотрят наружу (замкнутые тела без порядка обхода). */
const geo = (
  v: number[],
  idx: number[],
  smooth: boolean,
  out?: (x: number, y: number, z: number) => V,
  uvOf?: (x: number, y: number, z: number) => [number, number],
): Geometry => {
  let pos = v
  let ind = idx
  if (!smooth) {
    pos = []
    ind = []
    for (let i = 0; i < idx.length; i++) {
      const k = idx[i] * 3
      pos.push(v[k], v[k + 1], v[k + 2])
      ind.push(i)
    }
  }
  const n = new Float32Array(pos.length)
  for (let i = 0; i < ind.length; i += 3) {
    const a = ind[i] * 3
    const b = ind[i + 1] * 3
    const c = ind[i + 2] * 3
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2]
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
    for (const k of [a, b, c]) {
      n[k] += nx
      n[k + 1] += ny
      n[k + 2] += nz
    }
  }
  for (let k = 0; k < n.length; k += 3) {
    let x = n[k], y = n[k + 1], z = n[k + 2]
    if (out) {
      const o = out(pos[k], pos[k + 1], pos[k + 2])
      if (x * (pos[k] - o[0]) + y * (pos[k + 1] - o[1]) + z * (pos[k + 2] - o[2]) < 0) (x = -x), (y = -y), (z = -z)
    }
    const l = Math.hypot(x, y, z) || 1
    n[k] = x / l
    n[k + 1] = y / l
    n[k + 2] = z / l
  }
  const uv = new Float32Array((pos.length / 3) * 2)
  if (uvOf)
    for (let k = 0; k < pos.length / 3; k++) {
      const [u, w] = uvOf(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2])
      uv[k * 2] = u
      uv[k * 2 + 1] = w
    }
  return new Geometry(new Float32Array(pos), n, new Uint16Array(ind), uv)
}

/** Трубка по ломаной `path` радиусом `r` (`edges` граней): леера, ванты, канаты, привальный брус. */
const tube = (path: V[], r: number, edges = 6): Geometry => {
  const v: number[] = []
  const idx: number[] = []
  const N = path.length
  for (let i = 0; i < N; i++) {
    const a = path[Math.max(0, i - 1)]
    const b = path[Math.min(N - 1, i + 1)]
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]
    const tl = Math.hypot(tx, ty, tz) || 1
    tx /= tl
    ty /= tl
    tz /= tl
    // опорный вектор, не параллельный касательной
    const ux = Math.abs(ty) < 0.9 ? 0 : 1
    const uy = Math.abs(ty) < 0.9 ? 1 : 0
    let px = uy * tz - 0 * ty, py = 0 * tx - ux * tz, pz = ux * ty - uy * tx
    const pl = Math.hypot(px, py, pz) || 1
    px /= pl
    py /= pl
    pz /= pl
    const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px
    for (let e = 0; e < edges; e++) {
      const an = (e / edges) * Math.PI * 2
      const c = Math.cos(an) * r
      const s = Math.sin(an) * r
      v.push(path[i][0] + px * c + qx * s, path[i][1] + py * c + qy * s, path[i][2] + pz * c + qz * s)
    }
  }
  for (let i = 0; i < N - 1; i++)
    for (let e = 0; e < edges; e++) {
      const a = i * edges + e
      const b = i * edges + ((e + 1) % edges)
      idx.push(a, a + edges, b, b, a + edges, b + edges)
    }
  // нормаль — от оси трубки
  const axis = (x: number, y: number, z: number): V => {
    let best = path[0]
    let bd = Infinity
    for (const p of path) {
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2
      if (d < bd) (bd = d), (best = p)
    }
    return best
  }
  return geo(v, idx, true, axis)
}

/** Тор в плоскости xy (ось — z): спасательный круг, бухта каната. */
export const torus = (R: number, r: number, seg = 18, edges = 8): Geometry => {
  const path: V[] = []
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2
    path.push([Math.cos(a) * R, Math.sin(a) * R, 0])
  }
  return tube(path, r, edges)
}

/** Пластина крыла / пера вдоль локального `side`·x длиной `L`: хорда у корня `cr` (центр по z — `zr`), у
 *  конца `ct` (`zt`); передняя кромка толще задней (профиль клином), толщина `th`. Грани плоские. */
export const slab = (side: number, L: number, cr: number, ct: number, zr: number, zt: number, th: number): Geometry => {
  const x = side * L
  const tt = th * 0.6
  // 0–3 верх: корень перед, корень зад, конец зад, конец перед; 4–7 низ — так же
  const v = [
    0, th, zr + cr / 2, 0, th * 0.15, zr - cr / 2, x, tt * 0.15, zt - ct / 2, x, tt, zt + ct / 2,
    0, -th * 0.35, zr + cr / 2, 0, 0, zr - cr / 2, x, 0, zt - ct / 2, x, -tt * 0.35, zt + ct / 2,
  ]
  const q = (a: number, b: number, c: number, d: number): number[] => [a, b, c, a, c, d]
  const idx = [...q(0, 1, 2, 3), ...q(7, 6, 5, 4), ...q(0, 3, 7, 4), ...q(1, 5, 6, 2), ...q(0, 4, 5, 1), ...q(3, 2, 6, 7)]
  const cx = x / 2
  const cz = (zr + zt) / 2
  return geo(v, idx, false, () => [cx, th * 0.3, cz])
}

const mesh = (g: Geometry, material: Material, name: string, position?: V, eulerAngles?: V): Mesh =>
  Mesh.from(g, { name, material, position, eulerAngles, castShadows: false, receiveShadows: false })

/** Кольцо лофта: z, центр по y, полуоси по x и y. */
export type Ring = [number, number, number, number]

/** Гладкое тело лофтом по эллиптическим кольцам (по возрастанию z) с заострёнными концами `back` / `front`
 *  ([z, y]): тело птицы, голова, клюв. `belly` < 1 — низ площе верха. `uv(z, s)` — UV вершины по z и
 *  доле обхода `s` (0 — макушка, 1 — брюхо; симметрично слева и справа, шва нет). */
export const loft = (
  rings: Ring[],
  edges: number,
  ends: { back: [number, number]; front: [number, number]; belly?: number },
  uv?: (z: number, s: number) => [number, number],
): Geometry => {
  const pos: number[] = []
  const ctr: number[] = []
  const tex: number[] = []
  const belly = ends.belly ?? 1
  for (const [z, cy, rx, ry] of rings)
    for (let e = 0; e < edges; e++) {
      const a = Math.PI / 2 + (e / edges) * Math.PI * 2
      const s = Math.sin(a)
      pos.push(rx * Math.cos(a), cy + ry * s * (s < 0 ? belly : 1), z)
      ctr.push(0, cy, z)
      const t = uv ? uv(z, (1 - s) / 2) : [0.5, 0.5]
      tex.push(t[0], t[1])
    }
  const idx: number[] = []
  const N = rings.length
  for (let i = 0; i < N - 1; i++)
    for (let e = 0; e < edges; e++) {
      const a = i * edges + e
      const b = i * edges + ((e + 1) % edges)
      idx.push(a, b, a + edges, b, b + edges, a + edges)
    }
  // концы — веером в точку (нормаль от центра соседнего кольца)
  const cap = (p: [number, number], ring: number, back: boolean): void => {
    const k = pos.length / 3
    const r = rings[ring]
    pos.push(0, p[1], p[0])
    ctr.push(0, r[1], r[0])
    const t = uv ? uv(p[0], 0.5) : [0.5, 0.5]
    tex.push(t[0], t[1])
    for (let e = 0; e < edges; e++) {
      const a = ring * edges + e
      const b = ring * edges + ((e + 1) % edges)
      if (back) idx.push(k, b, a)
      else idx.push(k, a, b)
    }
  }
  cap(ends.back, 0, true)
  cap(ends.front, N - 1, false)
  const n = new Float32Array(pos.length)
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2]
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx
    for (const k of [a, b, c]) (n[k] += nx), (n[k + 1] += ny), (n[k + 2] += nz)
  }
  for (let k = 0; k < n.length; k += 3) {
    let x = n[k], y = n[k + 1], z = n[k + 2]
    if (x * (pos[k] - ctr[k]) + y * (pos[k + 1] - ctr[k + 1]) + z * (pos[k + 2] - ctr[k + 2]) < 0) (x = -x), (y = -y), (z = -z)
    const l = Math.hypot(x, y, z) || 1
    n[k] = x / l
    n[k + 1] = y / l
    n[k + 2] = z / l
  }
  return new Geometry(new Float32Array(pos), n, new Uint16Array(idx), new Float32Array(tex))
}

/** Форма чайки (нос — +z; в масштабе 1 размах 3 м, как у `gullRig`). Тело — обтекаемое, глубже в груди, к
 *  хвосту сужается; голова — отдельный узел на шее (`neck` — шарнир; кольца головы и клюва — от него):
 *  круглый затылок, лоб скатом, клином к клюву. Клюв сжат с боков, с углом подклювья и крючком вниз. */
export const GULL_SHAPE = {
  body: [
    [-0.42, 0.025, 0.055, 0.032],
    [-0.33, 0.015, 0.095, 0.065],
    [-0.2, 0.005, 0.135, 0.1],
    [-0.05, 0, 0.158, 0.13],
    [0.08, 0.005, 0.155, 0.135],
    [0.18, 0.03, 0.128, 0.115],
    [0.26, 0.065, 0.088, 0.088],
  ] as Ring[],
  bodyEnds: { back: [-0.47, 0.03] as [number, number], front: [0.3, 0.075] as [number, number], belly: 0.9 },
  neck: [0, 0.07, 0.25] as V,
  head: [
    [-0.06, -0.012, 0.082, 0.082],
    [0.04, 0.025, 0.07, 0.075],
    [0.1, 0.055, 0.075, 0.08],
    [0.16, 0.07, 0.078, 0.078],
    [0.22, 0.068, 0.062, 0.064],
    [0.27, 0.058, 0.04, 0.042],
    [0.295, 0.052, 0.028, 0.03],
  ] as Ring[],
  headEnds: { back: [-0.1, -0.012] as [number, number], front: [0.305, 0.05] as [number, number] },
  beak: [
    [0.285, 0.05, 0.024, 0.032],
    [0.325, 0.049, 0.019, 0.027],
    [0.36, 0.043, 0.015, 0.027],
    [0.39, 0.04, 0.011, 0.019],
    [0.41, 0.033, 0.007, 0.012],
  ] as Ring[],
  beakEnds: { back: [0.28, 0.05] as [number, number], front: [0.422, 0.023] as [number, number] },
}

/** Маска мантии чайки (серая спина) для `Material.lit({ map })`: 8 × 32, u — от макушки к брюху, v — по z
 *  тела; белое — 255, серое — `k` (множитель цвета белого пера). Одна на всех. */
let mantleTex: Texture | null = null
const MANTLE = { z: [-0.47, 0.3], from: -0.38, to: 0.17, top: 0.3, k: 0.64 }
export const gullMantle = (): Texture => {
  if (mantleTex) return mantleTex
  const W = 8, H = 32
  const px = new Uint8Array(W * H * 4)
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)
  }
  for (let j = 0; j < H; j++) {
    // ряд данных j ↔ v = 1 − (j + 0.5) / H (v = 0 — последний ряд)
    const z = MANTLE.z[0] + (1 - (j + 0.5) / H) * (MANTLE.z[1] - MANTLE.z[0])
    const along = sm(MANTLE.from - 0.05, MANTLE.from + 0.05, z) * (1 - sm(MANTLE.to - 0.06, MANTLE.to + 0.04, z))
    for (let i = 0; i < W; i++) {
      const s = (i + 0.5) / W
      const m = along * (1 - sm(MANTLE.top - 0.08, MANTLE.top + 0.08, s))
      const g = Math.round(255 * (1 - (1 - MANTLE.k) * m))
      const o = (j * W + i) * 4
      px[o] = g
      px[o + 1] = g
      px[o + 2] = g
      px[o + 3] = 255
    }
  }
  mantleTex = Texture.fromPixels(W, H, px)
  return mantleTex
}

/** UV тела под `gullMantle`. */
export const mantleUv = (z: number, s: number): [number, number] => [s, (z - MANTLE.z[0]) / (MANTLE.z[1] - MANTLE.z[0])]

/** Взгляд сидящей птицы в момент `t`, с: держит голову, потом переводит её рывком (как живая, не плавно) —
 *  рыскание до ±`amp`°, тангаж чуть «клюёт». `seed` — своя для каждой птицы. Возвращает [тангаж, рыскание]. */
export const glance = (t: number, seed: number, amp = 50): [number, number] => {
  const hold = 1.3
  const u = t / hold + seed * 3.7
  const k = Math.floor(u)
  const f = u - k
  const at = (n: number): number => hash(n, seed) * 2 - 1
  const turn = Math.min(1, f / 0.12)
  const e = turn * turn * (3 - 2 * turn)
  const yaw = amp * (at(k - 1) + (at(k) - at(k - 1)) * e)
  const pitch = 8 * hash(k, seed + 5) - 3 + 3 * Math.sin(Math.PI * Math.min(1, f / 0.2)) * (hash(k, seed + 9) > 0.6 ? 1 : 0)
  return [pitch, yaw]
}

// ——— фактура обшивки ———

/** Шум для фактуры: хеш клетки и сглаженный value-noise (детерминированный — тот же кадр на каждом запуске). */
const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number, y: number): number => {
  const xi = Math.floor(x), yi = Math.floor(y)
  const fx = x - xi, fy = y - yi
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1)
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
}

/** Множитель фактуры (sRGB-байт множителя цвета материала): `PLANK.base` — среднее, швы темнее, кромка доски
 *  под швом светлее (фаска), потёртости — до 1. Цвет материала делится на `base` (`plankColor`), чтобы
 *  средний тон лодки остался прежним. */
const PLANK = { base: 0.8, seam: 0.45, bevel: 0.9, wear: 1 }

/** Доски обшивки, 256 × 128: `strakes` поясов поперёк v, вдоль u — доски со стыками вразбежку, у
 *  каждой свой тон, волокна, тёмные сучки и светлые потёртости краски (гуще у верхней кромки). `tone` —
 *  ещё тон по высоте (v 0 — низ: у воды темнее, «мокрый»). Без мипов — швы мягкие, чтобы не рябили издали. */
const plankTexture = (strakes: number, tone: boolean): Texture => {
  const W = 256, H = 128
  const px = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H
    const sv = v * strakes
    const s = Math.floor(sv)
    const f = sv - s
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W
      // доски пояса: 3 на длину, стыки сдвинуты от пояса к поясу
      const su = u * 3 + hash(s, 7) * 3
      const seg = Math.floor(su)
      const fu = su - seg
      let k = PLANK.base * (0.9 + 0.14 * hash(s, seg))
      // волокна: тонкие волнистые полосы вдоль доски
      const grain = Math.sin((sv * 9 + noise(u * 14, sv * 2) * 2.2) * Math.PI * 2)
      k *= 0.96 + 0.05 * grain
      // сучки — редкие тёмные пятнышки
      const knot = noise(u * 60, sv * 6)
      if (knot > 0.86) k *= 1 - (knot - 0.86) * 2.2
      // потёртости краски: светлые пятна, гуще к верху пояса и к верху борта
      const wear = noise(u * 22 + 3, sv * 3.1) * 0.7 + noise(u * 70, sv * 9) * 0.3
      const wearAt = 0.66 - (tone ? 0.1 * v : 0) - 0.06 * f
      if (wear > wearAt) k += (Math.min(1, (wear - wearAt) * 7) * (PLANK.wear - k)) * 0.75
      // фаска под швом светлее, сам шов и стык — темнее (мягко, на 2–3 px)
      const fy = f * (H / strakes)
      if (fy < 1.6) k = PLANK.seam + (k - PLANK.seam) * (fy / 1.6) * 0.6
      else if (fy < 3.2) k = Math.max(k, PLANK.bevel * (1 - (fy - 1.6) / 4))
      const ju = Math.min(fu, 1 - fu) * (W / 3)
      if (ju < 1.2) k *= 0.62 + 0.38 * (ju / 1.2)
      // тон по высоте: у воды темнее
      if (tone) k *= 0.78 + 0.26 * Math.min(1, v * 1.4)
      const g = Math.max(0, Math.min(1, k))
      const i = (y * W + x) * 4
      // чуть тёплый тон: под краской дерево
      px[i] = Math.round(g * 255)
      px[i + 1] = Math.round(g * 250)
      px[i + 2] = Math.round(g * 240)
      px[i + 3] = 255
    }
  }
  return Texture.fromPixels(W, H, px)
}

/** Цвет материала под фактурой: делим на средний множитель `PLANK.base` (в sRGB — как и множитель). */
const plankColor = (c: string): string =>
  "#" + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(c.slice(i, i + 2), 16) / PLANK.base)).toString(16).padStart(2, "0")).join("")

// ——— лодка ———

/** Лодка пролога (модель до масштаба `BOAT_LOOK.size`, нос — +z, ватерлиния — y 0): размеры корпуса (как у
 *  модели пака — пролог стыкуется с ночью без скачка), топ мачты (сидит чайка) и фонарь на мачте. */
export const HERO_BOAT = {
  stern: -1.75,
  bow: 1.9,
  beam: 0.84,
  keel: -0.42,
  sheer: 0.6,
  deck: 0.44,
  mastZ: 0.72,
  mastTop: [0, 2.78, 0.72] as V,
  lamp: [0, 2.26, 0.8] as V,
}

/** Цвета лодки: палитра кораблей ночи (`ships.ts` `BOAT_PALETTE`) — тот же пак в кадре. */
const BOAT_COLORS = {
  hull: "#2e4a68",
  bottom: "#9a3b2e",
  stripe: "#e8e2d6",
  deck: "#8a6a48",
  plank: "#5d4632",
  cabin: "#dcd6c8",
  roof: "#a8261a",
  trim: "#2f3436",
  window: "#ffd896",
  windowGlow: "#d08a3a",
  rope: "#c9b27a",
  net: "#4f7a5a",
  orange: "#e07a2e",
  rubber: "#1d1f21",
  metal: "#8a8f96",
  seam: "#223a54",
  brass: "#c9a35a",
}

/** Детальная рыбацкая лодка: корпус лофтом (развал бортов, седловатость, острый форштевень, транец), полоса
 *  у ватерлинии и привальный брус, палуба с досками, рубка с тёплыми окнами, мачта с реей и вантами, леера
 *  на баке, сетевой барабан и ящики на корме, кранцы и спасательный круг; мелочь крупного плана — пояса
 *  обшивки, иллюминаторы, рамы окон, ходовые и топовый огни, вымпел, трап на рубку, табличка на транце, буи с
 *  флажками на корме, якоря у форштевня. Возвращает узел и фонарь мачты. */
export const heroBoat = (): { node: Node; lantern: Mesh } => {
  const B = HERO_BOAT
  const C = BOAT_COLORS
  const lit = (color: string, rough = 0.85, emissive?: string): Material =>
    Material.lit({ color, roughness: rough, doubleSided: true, ...(emissive ? { emissive } : {}) })
  // фактура обшивки, палубы и стенок рубки: камера пролога в паре метров — без неё заливка плоская
  const hullTex = plankTexture(12, true)
  const deckTex = plankTexture(12, false)
  const planked = (color: string, rough: number, map: Texture): Material =>
    Material.lit({ color: plankColor(color), map, roughness: rough, doubleSided: true })
  const m = {
    hull: planked(C.hull, 0.6, hullTex),
    bottom: planked(C.bottom, 0.85, hullTex),
    stripe: lit(C.stripe, 0.7),
    deck: planked(C.deck, 0.85, deckTex),
    plank: lit(C.plank),
    cabin: planked(C.cabin, 0.8, deckTex),
    roof: lit(C.roof, 0.7),
    trim: lit(C.trim, 0.6),
    window: lit(C.window, 0.4, C.windowGlow),
    rope: lit(C.rope, 0.95),
    net: lit(C.net, 0.95),
    orange: lit(C.orange, 0.7),
    rubber: lit(C.rubber, 0.9),
    metal: lit(C.metal, 0.4),
  }
  const node = new Node()
  const add = (...ms: Mesh[]): void => {
    node.add(...ms)
  }

  // корпус: шпангоуты по z, на каждом — полуширина, седловатость и киль
  const K = 22
  const st = (k: number): { z: number; w: number; h: number; d: number } => {
    const u = k / K
    const z = B.stern + (B.bow - B.stern) * u
    const fore = Math.max(0, (u - 0.38) / 0.62)
    const w = B.beam * (1 - Math.pow(fore, 2.1)) * (u < 0.38 ? 0.9 + 0.1 * Math.sin((u / 0.38) * Math.PI * 0.5) : 1)
    const h = B.sheer + 0.36 * Math.pow(u, 3) + 0.04 * Math.pow(1 - u, 3)
    const d = B.keel + 0.3 * Math.pow(u, 4) + 0.1 * Math.pow(1 - u, 6)
    return { z, w, h, d }
  }
  // сечение: от киля острым V к скуле, выше — почти отвесный борт с лёгким завалом внутрь
  const half = (w: number, t: number): number => w * (t < 0.55 ? Math.pow(Math.sin((t / 0.55) * Math.PI * 0.5), 0.75) : 1 - 0.05 * ((t - 0.55) / 0.45) ** 2)
  const J = 12
  // UV фактуры: u — вдоль корпуса (вся длина — одна текстура), v — по высоте, пояса по 0,12 м: швы
  // приходятся на рейки поясов обшивки (y 0,2 / 0,32 / 0,44, ниже)
  const len = B.bow - B.stern
  const hullUV = (_x: number, y: number, z: number): [number, number] => [(z - B.stern) / len, (y + 0.52) / 1.44]
  const transomUV = (x: number, y: number): [number, number] => [(x + 0.85) / len, (y + 0.52) / 1.44]
  const deckUV = (x: number, _y: number, z: number): [number, number] => [(z - B.stern) / len, (x + 0.75) / 1.5]
  const band =(lo: (s: ReturnType<typeof st>) => number, hi: (s: ReturnType<typeof st>) => number, mat: Material, name: string): void => {
    const v: number[] = []
    const idx: number[] = []
    for (const side of [-1, 1]) {
      const base = v.length / 3
      for (let k = 0; k <= K; k++) {
        const s = st(k)
        const a = Math.max(s.d, lo(s))
        const b = Math.max(a, Math.min(s.h, hi(s)))
        for (let j = 0; j <= J; j++) {
          const y = a + ((b - a) * j) / J
          const t = (y - s.d) / (s.h - s.d)
          v.push(side * half(s.w, t), y, s.z)
        }
      }
      for (let k = 0; k < K; k++)
        for (let j = 0; j < J; j++) {
          const p = base + k * (J + 1) + j
          idx.push(p, p + J + 1, p + 1, p + 1, p + J + 1, p + J + 2)
        }
    }
    add(mesh(geo(v, idx, true, (_x, y, z) => [0, Math.min(y, 0.2), z], hullUV), mat, name))
  }
  band(() => -9, () => 0.07, m.bottom, "hero-boat-bottom")
  band(() => 0.07, (s) => s.h - 0.1, m.hull, "hero-boat-hull")
  band((s) => s.h - 0.1, (s) => s.h, m.stripe, "hero-boat-stripe")

  // транец: плоская корма по сечению первого шпангоута
  {
    const s = st(0)
    const v: number[] = [0, (s.d + s.h) / 2, s.z]
    const idx: number[] = []
    const ts: number[] = []
    for (let j = 0; j <= J; j++) ts.push(j / J)
    const pts: V[] = [
      ...ts.map((t): V => [half(s.w, t), s.d + (s.h - s.d) * t, s.z]),
      ...ts.slice().reverse().map((t): V => [-half(s.w, t), s.d + (s.h - s.d) * t, s.z]),
    ]
    for (const p of pts) v.push(...p)
    for (let i = 1; i < pts.length; i++) idx.push(0, i, i + 1)
    add(mesh(geo(v, idx, false, (x, y, z) => [x, y, z + 1], transomUV), m.hull, "hero-boat-transom"))
  }

  // палуба и доски
  {
    const v: number[] = []
    const idx: number[] = []
    for (let k = 0; k <= K; k++) {
      const s = st(k)
      const t = (B.deck - s.d) / (s.h - s.d)
      const w = half(s.w, Math.max(0, Math.min(1, t))) * 0.96
      v.push(-w, B.deck, s.z, w, B.deck, s.z)
      if (k < K) idx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3)
    }
    add(mesh(geo(v, idx, true, (x) => [x, -1, 0], deckUV), m.deck, "hero-boat-deck"))
    for (const x of [-0.5, -0.25, 0.25, 0.5]) {
      const path: V[] = []
      for (let k = 0; k <= K; k++) {
        const s = st(k)
        const t = (B.deck - s.d) / (s.h - s.d)
        if (Math.abs(x) < half(s.w, Math.max(0, Math.min(1, t))) * 0.92) path.push([x, B.deck + 0.004, s.z])
      }
      if (path.length > 1) add(mesh(tube(path, 0.008, 3), m.plank, "hero-boat-plank"))
    }
  }

  // привальный брус по ширстреку обоих бортов
  for (const side of [-1, 1]) {
    const path: V[] = []
    for (let k = 0; k <= K; k++) {
      const s = st(k)
      path.push([side * (half(s.w, 1) + 0.02), s.h, s.z])
    }
    add(mesh(tube(path, 0.035, 6), m.stripe, "hero-boat-rail"))
  }

  // рубка: стены, крыша с выносом, окна с тёплым светом, дверь, поручни на крыше
  const cab = { z0: -0.55, z1: 0.42, w: 0.5, y0: B.deck, y1: 1.22 }
  const box = (name: string, mat: Material, at: V, size: V, rot?: V): Mesh =>
    Mesh.box({ name, material: mat, position: at, scale: size, eulerAngles: rot, castShadows: false, receiveShadows: false })
  const cz = (cab.z0 + cab.z1) / 2
  const ch = cab.y1 - cab.y0
  add(box("hero-boat-cabin", m.cabin, [0, cab.y0 + ch / 2, cz], [cab.w * 2, ch, cab.z1 - cab.z0]))
  add(box("hero-boat-roof", m.roof, [0, cab.y1 + 0.04, cz + 0.04], [cab.w * 2 + 0.14, 0.08, cab.z1 - cab.z0 + 0.2]))
  add(box("hero-boat-roof-trim", m.trim, [0, cab.y1 - 0.01, cz + 0.04], [cab.w * 2 + 0.16, 0.03, cab.z1 - cab.z0 + 0.22]))
  for (const x of [-0.3, 0, 0.3]) add(box("hero-boat-window", m.window, [x, cab.y0 + ch * 0.68, cab.z1 + 0.006], [0.22, 0.2, 0.012]))
  for (const side of [-1, 1])
    for (const z of [cz - 0.18, cz + 0.2]) add(box("hero-boat-window", m.window, [side * (cab.w + 0.006), cab.y0 + ch * 0.66, z], [0.012, 0.18, 0.24]))
  add(box("hero-boat-door", m.trim, [0.18, cab.y0 + ch * 0.45, cab.z0 - 0.006], [0.26, ch * 0.8, 0.012]))
  add(box("hero-boat-porthole", m.window, [-0.22, cab.y0 + ch * 0.66, cab.z0 - 0.006], [0.16, 0.14, 0.012]))
  for (const side of [-1, 1])
    add(mesh(tube([[side * 0.42, cab.y1 + 0.08, cab.z0 + 0.05], [side * 0.42, cab.y1 + 0.16, cab.z0 + 0.1], [side * 0.42, cab.y1 + 0.16, cab.z1 - 0.1], [side * 0.42, cab.y1 + 0.08, cab.z1 - 0.05]], 0.015, 5), m.metal, "hero-boat-roofrail"))
  // прожектор и антенна на крыше
  add(Mesh.cylinder({ name: "hero-boat-searchlight", radiusTop: 0.07, radiusBottom: 0.06, edges: 12, position: [-0.25, cab.y1 + 0.17, cab.z1 - 0.12], scale: [1, 0.12, 1], eulerAngles: [90, 0, 0], material: m.metal, castShadows: false }))
  add(mesh(tube([[0.28, cab.y1 + 0.08, cab.z0 + 0.15], [0.28, cab.y1 + 0.75, cab.z0 + 0.15]], 0.012, 4), m.trim, "hero-boat-antenna"))
  // выхлопная труба за рубкой: тёмная с красным пояском
  add(Mesh.cylinder({ name: "hero-boat-funnel", radius: 0.07, edges: 12, position: [-0.32, cab.y1 + 0.2, cab.z0 - 0.08], scale: [1, 0.55, 1], material: m.trim, castShadows: false }))
  add(Mesh.cylinder({ name: "hero-boat-funnel-band", radius: 0.075, edges: 12, position: [-0.32, cab.y1 + 0.34, cab.z0 - 0.08], scale: [1, 0.08, 1], material: m.roof, castShadows: false }))

  // мачта: ствол, рея, клотик, фонарь чуть ниже топа; ванты к бортам, штаги к носу и к рубке
  const mz = B.mastZ
  const top = B.mastTop[1]
  add(mesh(tube([[0, B.deck, mz], [0, top - 0.04, mz]], 0.045, 10), m.trim, "hero-boat-mast"))
  add(mesh(tube([[-0.42, top - 0.42, mz], [0.42, top - 0.42, mz]], 0.025, 6), m.trim, "hero-boat-yard"))
  add(Mesh.sphere({ name: "hero-boat-truck", radius: 0.06, widthSegments: 12, heightSegments: 8, position: [0, top - 0.02, mz], material: m.stripe, castShadows: false }))
  const bowTip: V = [0, st(K).h + 0.02, B.bow - 0.02]
  const stays: [V, V][] = [
    [[0, top - 0.08, mz], bowTip],
    [[0, top - 0.42, mz], [-0.78, B.sheer + 0.02, mz - 0.15]],
    [[0, top - 0.42, mz], [0.78, B.sheer + 0.02, mz - 0.15]],
    [[0, top - 0.08, mz], [0, cab.y1 + 0.08, cab.z1 - 0.05]],
  ]
  for (const [a, b] of stays) add(mesh(tube([a, b], 0.007, 4), m.rope, "hero-boat-stay"))
  // фонарь в клетке на мачте: стекло-шар и два кольца-обода
  const lantern = Mesh.sphere({ name: "intro-boat-lantern", radius: 0.075, widthSegments: 14, heightSegments: 10, position: B.lamp, material: Material.unlit({ color: "#ffa955" }), castShadows: false })
  add(lantern)
  for (const dy of [-0.08, 0.08]) {
    const r = mesh(torus(0.07, 0.01, 14, 5), m.trim, "hero-boat-lantern-cage", [B.lamp[0], B.lamp[1] + dy, B.lamp[2]], [90, 0, 0])
    add(r)
  }
  add(box("hero-boat-lantern-arm", m.trim, [0, B.lamp[1], (mz + B.lamp[2]) / 2], [0.025, 0.025, B.lamp[2] - mz]))

  // леера на баке: стойки и труба по борту
  for (const side of [-1, 1]) {
    const rail: V[] = []
    for (let k = 13; k <= K; k++) {
      const s = st(k)
      const x = side * (half(s.w, 1) - 0.03) * (k === K ? 0 : 1)
      rail.push([x, s.h + 0.26, s.z - (k === K ? 0.08 : 0)])
      if ((k - 13) % 3 === 0 && k < K) add(mesh(tube([[x, s.h, s.z], [x, s.h + 0.26, s.z]], 0.012, 4), m.metal, "hero-boat-stanchion"))
    }
    add(mesh(tube(rail, 0.016, 5), m.metal, "hero-boat-pulpit"))
  }
  // кнехты на баке, бухта каната
  for (const side of [-1, 1]) add(Mesh.cylinder({ name: "hero-boat-bitt", radius: 0.04, edges: 10, position: [side * 0.18, B.deck + 0.07, 1.25], scale: [1, 0.14, 1], material: m.trim, castShadows: false }))
  for (let i = 0; i < 3; i++) add(mesh(torus(0.16 - i * 0.035, 0.022, 16, 6), m.rope, "hero-boat-rope", [0.05, B.deck + 0.03 + i * 0.035, 0.98], [90, 0, 0]))

  // корма: сетевой барабан на стойках (зелёная сеть, оранжевые щёки), ящики с уловом, флагшток
  const drumZ = -1.15
  add(Mesh.cylinder({ name: "hero-boat-net", radius: 0.2, edges: 16, position: [0, B.deck + 0.32, drumZ], scale: [1, 0.74, 1], eulerAngles: [0, 0, 90], material: m.net, castShadows: false }))
  for (const side of [-1, 1]) {
    add(Mesh.cylinder({ name: "hero-boat-drum-cheek", radius: 0.27, edges: 16, position: [side * 0.39, B.deck + 0.32, drumZ], scale: [1, 0.035, 1], eulerAngles: [0, 0, 90], material: m.orange, castShadows: false }))
    add(box("hero-boat-drum-post", m.trim, [side * 0.44, B.deck + 0.17, drumZ], [0.05, 0.34, 0.08]))
  }
  add(box("hero-boat-crate", m.plank, [0.42, B.deck + 0.09, -0.75], [0.3, 0.18, 0.22], [0, 8, 0]))
  add(box("hero-boat-crate", m.orange, [0.4, B.deck + 0.27, -0.74], [0.26, 0.16, 0.2], [0, -6, 0]))
  add(box("hero-boat-crate", m.plank, [-0.44, B.deck + 0.09, -0.8], [0.26, 0.18, 0.24], [0, -10, 0]))
  add(mesh(tube([[0, st(0).h, B.stern + 0.06], [0, st(0).h + 0.75, B.stern + 0.06]], 0.014, 4), m.metal, "hero-boat-flagpole"))
  add(Mesh.plane({ name: "hero-boat-flag", normal: [1, 0, 0], position: [0, st(0).h + 0.64, B.stern - 0.06], scale: [1, 0.16, 0.22], material: Material.unlit({ color: "#c0392b", doubleSided: true }), castShadows: false }))

  // спасательный круг на стенке рубки, кранцы-покрышки по бортам
  const ring = mesh(torus(0.11, 0.035, 18, 8), m.orange, "hero-boat-lifering", [cab.w + 0.04, cab.y0 + 0.38, cz - 0.02], [0, 90, 0])
  add(ring)
  for (const side of [-1, 1])
    for (const z of [-0.9, 0.05, 0.9]) {
      const s = st(Math.round(((z - B.stern) / (B.bow - B.stern)) * K))
      add(mesh(torus(0.07, 0.035, 14, 6), m.rubber, "hero-boat-fender", [side * (half(s.w, 0.8) + 0.04), s.h - 0.22, z], [0, 90, 0]))
    }

  // ——— мелкие детали: камера пролога в паре метров от кормы и правого борта ———
  const at = (z: number): ReturnType<typeof st> => st(Math.max(0, Math.min(K, Math.round(((z - B.stern) / (B.bow - B.stern)) * K))))
  const sideX = (z: number, y: number, out = 0): number => {
    const s = at(z)
    return half(s.w, Math.max(0, Math.min(1, (y - s.d) / (s.h - s.d)))) + out
  }
  const glowM = (color: string): Material => Material.unlit({ color })
  const seam = lit(C.seam, 0.7)
  const brass = lit(C.brass, 0.35)

  // пояса обшивки — тонкие тёмные рейки по борту
  for (const side of [-1, 1])
    for (const y of [0.2, 0.32, 0.44]) {
      const path: V[] = []
      for (let k = 0; k <= K; k++) {
        const s = st(k)
        if (y > s.d + 0.02 && y < s.h - 0.12) path.push([side * (half(s.w, (y - s.d) / (s.h - s.d)) + 0.004), y, s.z])
      }
      if (path.length > 1) add(mesh(tube(path, 0.007, 4), seam, "hero-boat-seam"))
    }

  // иллюминаторы в борту: латунный обод и тёплое стекло
  for (const side of [-1, 1])
    for (const z of [-1.15, -0.6, -0.05]) {
      const y = 0.33
      const x = side * sideX(z, y, 0.006)
      add(mesh(torus(0.05, 0.012, 14, 5), brass, "hero-boat-porthole-ring", [x, y, z], [0, 90, 0]))
      add(Mesh.cylinder({ name: "hero-boat-porthole-glass", radius: 0.042, edges: 12, position: [x, y, z], scale: [1, 0.01, 1], eulerAngles: [0, 0, 90], material: m.window, castShadows: false }))
    }

  // рамы окон рубки
  for (const x of [-0.3, 0, 0.3]) add(box("hero-boat-window-frame", m.trim, [x, cab.y0 + ch * 0.68, cab.z1 + 0.003], [0.27, 0.25, 0.008]))
  for (const side of [-1, 1])
    for (const z of [cz - 0.18, cz + 0.2]) add(box("hero-boat-window-frame", m.trim, [side * (cab.w + 0.003), cab.y0 + ch * 0.66, z], [0.008, 0.23, 0.29]))
  add(box("hero-boat-porthole-frame", m.trim, [-0.22, cab.y0 + ch * 0.66, cab.z0 - 0.003], [0.2, 0.18, 0.008]))

  // ходовые огни на передних углах рубки: левый борт (+x) — красный, правый (−x) — зелёный, со щитками
  for (const [side, color] of [[1, "#ff4636"], [-1, "#3dff86"]] as [number, string][]) {
    const x = side * (cab.w + 0.035)
    add(box("hero-boat-sidelight-shield", m.trim, [x, cab.y0 + ch * 0.9, cab.z1 - 0.1], [0.012, 0.09, 0.16]))
    add(box("hero-boat-sidelight", glowM(color), [x + side * 0.012, cab.y0 + ch * 0.9, cab.z1 - 0.06], [0.02, 0.06, 0.07]))
  }
  // топовый огонь на мачте (белый) и вымпел на клотике
  add(Mesh.sphere({ name: "hero-boat-masthead-light", radius: 0.04, widthSegments: 10, heightSegments: 8, position: [0, top - 0.75, mz + 0.06], material: glowM("#fff4d8"), castShadows: false }))
  add(mesh(geo([0, top - 0.04, mz, 0, top - 0.16, mz, 0.03, top - 0.12, mz - 0.5], [0, 1, 2], false, () => [-1, top, mz]), Material.unlit({ color: "#c0392b", doubleSided: true }), "hero-boat-pennant"))

  // трап на задней стенке рубки — на крышу
  {
    const z = cab.z0 - 0.035
    for (const x of [-0.37, -0.47]) add(mesh(tube([[x, cab.y0, z], [x, cab.y1 + 0.1, z]], 0.01, 4), m.metal, "hero-boat-ladder"))
    for (let y = cab.y0 + 0.12; y < cab.y1; y += 0.13) add(mesh(tube([[-0.37, y, z], [-0.47, y, z]], 0.008, 4), m.metal, "hero-boat-ladder-rung"))
  }

  // табличка с названием на транце: светлая доска с тёмными «буквами»
  {
    const s = st(0)
    const y = s.h - 0.17
    add(box("hero-boat-nameboard", m.stripe, [0, y, B.stern - 0.008], [0.62, 0.11, 0.012]))
    for (let i = 0; i < 6; i++) add(box("hero-boat-letter", m.trim, [-0.22 + i * 0.088, y, B.stern - 0.016], [0.05, 0.055, 0.006]))
  }

  // буи с флажками по углам кормы (метят сети): шест, оранжевый поплавок, чёрный флажок
  for (const side of [-1, 1]) {
    const x = side * 0.5
    const z = -1.5
    add(mesh(tube([[x, B.deck, z], [x, B.deck + 1.05, z]], 0.011, 4), m.trim, "hero-boat-dan-pole"))
    add(Mesh.sphere({ name: "hero-boat-dan-float", radius: 0.08, widthSegments: 12, heightSegments: 8, position: [x, B.deck + 0.45, z], scale: [1, 1.25, 1], material: m.orange, castShadows: false }))
    add(Mesh.plane({ name: "hero-boat-dan-flag", normal: [1, 0, 0], position: [x, B.deck + 0.97, z - 0.09], scale: [1, 0.12, 0.17], material: Material.unlit({ color: "#1c1f26", doubleSided: true }), castShadows: false }))
  }

  // якоря у форштевня по обоим бортам: веретено, шток, рога
  for (const side of [-1, 1]) {
    const z = 1.42
    const x = side * sideX(z, 0.5, 0.03)
    const sh: V[] = [[x, 0.72, z], [x, 0.3, z]]
    add(mesh(tube(sh, 0.014, 5), m.trim, "hero-boat-anchor"))
    add(mesh(tube([[x, 0.66, z - 0.09], [x, 0.66, z + 0.09]], 0.01, 4), m.trim, "hero-boat-anchor-stock"))
    add(mesh(tube([[x, 0.4, z - 0.13], [x, 0.31, z - 0.07], [x, 0.29, z], [x, 0.31, z + 0.07], [x, 0.4, z + 0.13]], 0.012, 5), m.trim, "hero-boat-anchor-arms"))
    add(mesh(torus(0.025, 0.007, 10, 4), m.metal, "hero-boat-anchor-ring", [x, 0.75, z], [0, 90, 0]))
  }

  return { node, lantern }
}

// ——— чайка ———

/** Цвета чайки ночью (чуть светятся — читаются на синем) и в луче (тёплые, ниже порога bloom). */
const GULL_COLORS = {
  /** Тело: белое перо, спина серая по маске `gullMantle`. */
  body: ["#aeb9cf", "#1a2236", "#f2e7cb"],
  white: ["#aeb9cf", "#1a2236", "#f2e7cb"],
  gray: ["#6e7b96", "#111827", "#c7b58f"],
  black: ["#23262e", "#06080c", "#3a3128"],
  beak: ["#e7b04a", "#3a2508", "#ffd46a"],
  spot: ["#c0392b", "#300a06", "#e0503a"],
  eye: ["#0b0d12", "#000000", "#1a1410"],
  leg: ["#d39a8a", "#2a1610", "#efb7a2"],
} as const

type Paint = keyof typeof GULL_COLORS

/** Детальная чайка: `wings` — плечи, `tips` — локти, `hands` — запястья (машут по `eulerAngles` z, складываются
 *  по y), `head` — голова на шее (вертит ею сидя, в полёте держит ровно), `legs` — лапы (видны, только когда
 *  сидит), `paint(lit)` — ночная / в луче. Нос — +z; в масштабе 1 размах 3 м (как `gullRig` — масштабы
 *  пролога общие). */
export type HeroGull = { node: Node; head: Node; wings: Node[]; tips: Node[]; hands: Node[]; legs: Node; paint: (lit: boolean) => void }

export const heroGull = (name: string): HeroGull => {
  const mats = {} as Record<Paint, [Material, Material]>
  for (const k of Object.keys(GULL_COLORS) as Paint[]) {
    const [c, e, l] = GULL_COLORS[k]
    // в луче — тоже со светотенью (unlit делал из чайки плоскую кремовую кляксу), свечение — треть цвета
    const glow = "#" + [1, 3, 5].map((i) => Math.round(parseInt(l.slice(i, i + 2), 16) * 0.3).toString(16).padStart(2, "0")).join("")
    const map = k === "body" ? gullMantle() : undefined
    mats[k] = [
      Material.lit({ color: c, map, roughness: 0.85, emissive: e, doubleSided: true }),
      Material.lit({ color: l, map, roughness: 0.75, emissive: glow, doubleSided: true }),
    ]
  }
  const parts: [Mesh, Paint][] = []
  const part = <T extends Mesh>(m: T, p: Paint): T => {
    m.material = mats[p][0]
    m.castShadows = false
    m.receiveShadows = false
    parts.push([m, p])
    return m
  }
  const ball = (n: string, p: Paint, r: number, at: V, sc: V = [1, 1, 1]): Mesh =>
    part(Mesh.sphere({ name: n, radius: r, widthSegments: 20, heightSegments: 14, position: at, scale: sc }), p)

  const node = new Node()
  node.name = name
  const S = GULL_SHAPE
  // тело одним лофтом: белое, спина серая (маска `gullMantle`)
  node.add(part(Mesh.from(loft(S.body, 20, S.bodyEnds, mantleUv), { name: "gull-body" }), "body"))
  // голова на шее: клином к клюву, глаза, клюв с крючком и красным пятном на подклювье
  const head = new Node()
  head.position = S.neck
  head.add(
    part(Mesh.from(loft(S.head, 16, S.headEnds), { name: "gull-head" }), "white"),
    ball("gull-eye", "eye", 0.016, [-0.066, 0.09, 0.19]),
    ball("gull-eye", "eye", 0.016, [0.066, 0.09, 0.19]),
    part(Mesh.from(loft(S.beak, 8, S.beakEnds), { name: "gull-beak" }), "beak"),
    ball("gull-beak-spot", "spot", 0.0095, [0, 0.021, 0.362]),
  )
  node.add(head)
  // хвост веером: три пера
  for (const a of [-14, 0, 14])
    node.add(part(mesh(slab(1, 0.3, 0.075, 0.1, 0, 0, 0.018), mats.white[0], "gull-tail", [0, 0.01, -0.44], [0, -90 + a, 0]), "white"))

  // крылья: плечо → локоть → запястье; кисть — 5 маховых перьев веером (чёрные, с белым «зеркальцем»)
  const wings: Node[] = []
  const tips: Node[] = []
  const hands: Node[] = []
  for (const side of [-1, 1]) {
    const shoulder = new Node()
    shoulder.position = [side * 0.11, 0.07, 0.06]
    shoulder.add(part(Mesh.from(slab(side, 0.38, 0.36, 0.33, 0.0, -0.025, 0.05)), "gray"))
    // белая задняя кромка внутреннего крыла
    shoulder.add(part(Mesh.from(slab(side, 0.38, 0.05, 0.05, -0.19, -0.2, 0.012)), "white"))
    const elbow = new Node()
    elbow.position = [side * 0.36, 0, -0.02]
    elbow.add(part(Mesh.from(slab(side, 0.36, 0.33, 0.25, -0.01, -0.04, 0.04)), "gray"))
    elbow.add(part(Mesh.from(slab(side, 0.36, 0.045, 0.04, -0.19, -0.18, 0.01)), "white"))
    const wrist = new Node()
    wrist.position = [side * 0.34, 0, -0.04]
    wrist.add(part(Mesh.from(slab(side, 0.15, 0.25, 0.19, -0.01, -0.03, 0.03)), "gray"))
    for (let f = 0; f < 5; f++) {
      const feather = new Node()
      feather.position = [side * (0.06 + f * 0.025), 0, 0.06 - f * 0.055]
      feather.eulerAngles = [0, side * (-4 - f * 8), 0]
      const len = 0.36 - f * 0.035
      feather.add(part(Mesh.from(slab(side, len, 0.085, 0.035, 0, -0.012, 0.012)), "black"))
      if (f < 2) {
        const mirror = part(Mesh.from(slab(side, 0.05, 0.06, 0.045, 0, 0, 0.014)), "white")
        mirror.position = [side * (len - 0.08), 0.002, -0.005]
        feather.add(mirror)
      }
      wrist.add(feather)
    }
    elbow.add(wrist)
    shoulder.add(elbow)
    node.add(shoulder)
    wings.push(shoulder)
    tips.push(elbow)
    hands.push(wrist)
  }
  // лапы — только сидя
  const legs = new Node()
  for (const side of [-1, 1]) {
    legs.add(part(Mesh.cylinder({ name: "gull-leg", radius: 0.014, edges: 6, position: [side * 0.055, -0.2, 0.0], scale: [1, 0.14, 1] }), "leg"))
    legs.add(part(mesh(slab(1, 0.1, 0.014, 0.08, 0, 0, 0.008), mats.leg[0], "gull-foot", [side * 0.055, -0.27, -0.01], [0, 90 - side * 8, 0]), "leg"))
  }
  legs.visible = false
  node.add(legs)
  let litNow = false
  const paint = (lit: boolean): void => {
    if (lit === litNow) return
    litNow = lit
    for (const [m, p] of parts) m.material = mats[p][lit ? 1 : 0]
  }
  return { node, head, wings, tips, hands, legs, paint }
}

/** Взмах по фазе `ph` (рад): `amp` — размах плеча, °; `glide` 0…1 — парение («чайкой»: плечо вверх, кисть
 *  вниз). Удар вниз быстрее подъёма; локоть и кисть идут за плечом с нарастающим запаздыванием (волна по
 *  крылу); на подъёме кисть подгибается назад — крыло «складывается», как у живой птицы, а не машет
 *  пластиной. `fold` 0…1 — доля сложенных крыльев (взлёт: раскрываются из позы сидящей без скачка).
 *  Возвращает подъём тела −1…1 (тело ходит против крыла). */
export const heroFlap = (g: HeroGull, ph: number, amp: number, glide = 0, fold = 0): number => {
  const wave = (p: number): number => Math.sin(p + 0.35 * Math.sin(p))
  const f = (1 - glide) * (1 - fold)
  const sh = wave(ph)
  const el = wave(ph - 0.55)
  const hd = wave(ph - 1.1)
  // подъём крыла: скорость плеча > 0
  const rising = Math.max(0, Math.cos(ph))
  const gl = glide * (1 - fold)
  const lerp = (a: number, b: number): number => a + (b - a) * fold
  const zS = lerp(amp * sh * f + 9 * gl, FOLDED.zS)
  const zE = lerp(amp * 0.3 * el * f + 3 * gl, FOLDED.zE)
  const zH = lerp(amp * 0.38 * hd * f - 16 * gl, FOLDED.zH)
  const yS = lerp(2 + 4 * rising * f, FOLDED.yS)
  const yE = lerp(6 + 18 * rising * f, FOLDED.yE)
  const yH = lerp(4 + 30 * rising * f, FOLDED.yH)
  const len = lerp(1, FOLDED.len)
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1
    g.wings[i].quaternion = shoulderQ(s, yS, FOLDED.roll * fold, zS)
    g.tips[i].eulerAngles = [0, s * yE, s * zE]
    g.hands[i].eulerAngles = [0, s * yH, s * zH]
    g.wings[i].scale = [len, 1, 1]
  }
  g.legs.visible = fold > 0.5
  return -sh * f
}

/** Поза сложенных крыльев: плечо назад вдоль спины (`yS`°) и чуть вниз на бока, крыло короче (`len` —
 *  иначе кончики торчат за хвост плитой), локоть и кисть прижаты. */
const FOLDED = { yS: 84, zS: 8, roll: -35, yE: 0, zE: -6, yH: -10, zH: -4, len: 0.62 }

const RAD = Math.PI / 180
const AX: V = [1, 0, 0]
const AY: V = [0, 1, 0]
const AZ: V = [0, 0, 1]
/** Поворот плеча: взмах `z`° (вверх-вниз), крыло «крышей» — поворот вокруг своей длины `roll`° (передняя
 *  кромка вниз, на бок; сложенное крыло прижато к боку, а не лежит доской), потом назад/вперёд `y`°. `s` — сторона. */
const shoulderQ = (s: number, y: number, roll: number, z: number): Quat =>
  Quat.fromAxisAngle(AY, s * y * RAD).mul(Quat.fromAxisAngle(AX, roll * RAD)).mul(Quat.fromAxisAngle(AZ, s * z * RAD))

/** Крылья сложены вдоль спины (сидит): `shake` 0…1 — встряхнулась (крылья приоткрываются и дрожат). */
export const heroFold = (g: HeroGull, t: number, shake = 0): void => {
  heroFlap(g, 0, 0, 0, 1)
  if (shake <= 0) return
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1
    g.wings[i].quaternion = shoulderQ(s, FOLDED.yS - 40 * shake, FOLDED.roll * (1 - shake), FOLDED.zS + 30 * shake * Math.sin(t * 40))
    g.wings[i].scale = [FOLDED.len + 0.3 * shake, 1, 1]
  }
}
