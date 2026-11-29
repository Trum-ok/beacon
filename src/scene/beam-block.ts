// Где луч упирается в препятствие (#174): отрезок «фонарь → пятно на воде» против домов деревни и хутора
// (`HOUSES`, крыша — двускатная призма над стенами), молов и причала гавани (`MOLE`) и бровки ближнего
// берега (`shoreZ`, `SHORE.height`). Аналитически, без физики и коллайдеров (у домов — только InstancedMesh),
// без аллокаций в кадре. Только картинка: пятно для механики (`spot`) не меняется — `beam.ts` обрывает
// конус в точке удара и гасит пятно на воде.
import { HARBOR, LAMP, SHORE } from "../core/controls"
import { MOLE } from "./bay"
import { shoreZ } from "./nearshore"
import { EAVES, HOUSES } from "./village"

/** Доля пути «фонарь → пятно» (0…1) до первого препятствия; 1 — луч доходит до воды. */
export const beamBlock = (sx: number, sz: number): number => {
  const lx = LAMP.x, ly = LAMP.y, lz = LAMP.z
  const dx = sx - lx, dy = -ly, dz = sz - lz
  let best = 1

  // бровка берега: луч опускается до высоты суши раньше, чем выходит за урез (пятно у самого берега или
  // на суше у краёв залива — t > 1)
  if (dz < 0) {
    let t = (SHORE.z - lz) / dz
    t = (shoreZ(lx + dx * Math.max(0, Math.min(1, t))) - lz) / dz
    const ty = (ly - SHORE.height) / ly
    if (t > 0 && ty < t) best = Math.min(best, ty)
  }

  // дома: в системе дома (поворот `yaw`) — прямоугольник крыши со свесом, над ним скаты до конька
  for (let i = 0; i < HOUSES.length; i++) {
    const h = HOUSES[i]
    const r = (h.yaw * Math.PI) / 180
    const c = Math.cos(r), s = Math.sin(r)
    const ox = lx - h.x, oz = lz - h.z
    // мир → дом: lx = dx·c − dz·s, lz = dx·s + dz·c
    const px = ox * c - oz * s, pz = ox * s + oz * c
    const qx = dx * c - dz * s, qz = dx * s + dz * c
    const hw = (h.w + EAVES.w) / 2, hd = (h.d + EAVES.d) / 2
    const span = slab(px, qx, -hw, hw, slab(pz, qz, -hd, hd, SPAN.set(0, best)))
    if (!span) continue
    const ground = h.y ?? SHORE.height
    // поперёк конька: ridge "z" — скаты по x дома, "x" — по z
    const la = h.ridge === "z" ? px : pz
    const lb = h.ridge === "z" ? qx : qz
    const half = h.ridge === "z" ? hw : hd
    const t = roofHit(ly, dy, la, lb, half, ground + h.wall, h.roof, span.a, span.b)
    if (t < best) best = t
  }

  // молы и причал — бруски по осям, верх вровень с настилом
  const top = MOLE.y + 1.2
  const len = HARBOR.moleLen
  for (const side of MOLE_SIDES) {
    const mx = HARBOR.x + side * (HARBOR.width / 2 + MOLE.out)
    const w = Math.max(MOLE.width, MOLE.rootWidth) / 2
    best = boxHit(lx, ly, lz, dx, dy, dz, mx - w, mx + w, HARBOR.z, HARBOR.z + len, top, best)
  }
  const qw = (HARBOR.width + MOLE.quayWide) / 2
  const qz = HARBOR.z + len + MOLE.quayAt
  best = boxHit(lx, ly, lz, dx, dy, dz, HARBOR.x - qw, HARBOR.x + qw, qz - MOLE.quayDepth / 2, qz + MOLE.quayDepth / 2, top, best)
  return best
}

const MOLE_SIDES = [-1, 1]

/** Отрезок параметра луча — скретч на весь модуль. */
const SPAN = {
  a: 0,
  b: 0,
  set(a: number, b: number): typeof SPAN {
    this.a = a
    this.b = b
    return this
  },
}

/** Сужает `span` до части, где `p + q·t` внутри [lo, hi]; null — пусто. */
const slab = (p: number, q: number, lo: number, hi: number, span: typeof SPAN | null): typeof SPAN | null => {
  if (!span) return null
  if (Math.abs(q) < 1e-9) return p < lo || p > hi ? null : span
  let t0 = (lo - p) / q, t1 = (hi - p) / q
  if (t0 > t1) { const k = t0; t0 = t1; t1 = k }
  if (t0 > span.a) span.a = t0
  if (t1 < span.b) span.b = t1
  return span.a <= span.b ? span : null
}

/** Брусок [x0, x1] × [z0, z1] до высоты `top`: первая точка в нём на [0, best), иначе `best`. */
const boxHit = (lx: number, ly: number, lz: number, dx: number, dy: number, dz: number, x0: number, x1: number, z0: number, z1: number, top: number, best: number): number => {
  const span = slab(lz, dz, z0, z1, slab(lx, dx, x0, x1, SPAN.set(0, best)))
  if (!span) return best
  // луч идёт вниз (dy < 0): ниже `top` он с t = (top − ly) / dy
  const ty = (top - ly) / dy
  if (ty > span.b) return best
  return Math.max(span.a, ty)
}

/** Крыша дома: внутри прямоугольника (t ∈ [a, b]) луч ниже кровли — g(t) = y(t) − (eave + roof·(1 − |lat|/half)) ≤ 0.
 *  g кусочно-линейна (излом на коньке, lat = 0): ищем первый корень по кускам. */
const roofHit = (ly: number, dy: number, la: number, lb: number, half: number, eave: number, roof: number, a: number, b: number): number => {
  const g0 = roofGap(ly, dy, la, lb, half, eave, roof, a)
  if (g0 <= 0) return a
  const tk = Math.abs(lb) > 1e-9 ? -la / lb : -1
  let t0 = a
  let gp = g0
  if (tk > a && tk < b) {
    const gk = roofGap(ly, dy, la, lb, half, eave, roof, tk)
    if (gk <= 0) return a + ((tk - a) * g0) / (g0 - gk)
    t0 = tk
    gp = gk
  }
  const gb = roofGap(ly, dy, la, lb, half, eave, roof, b)
  return gb <= 0 ? t0 + ((b - t0) * gp) / (gp - gb) : 2
}

const roofGap = (ly: number, dy: number, la: number, lb: number, half: number, eave: number, roof: number, t: number): number =>
  ly + dy * t - (eave + roof * (1 - Math.abs(la + lb * t) / half))
