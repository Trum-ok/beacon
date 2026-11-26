// Геометрия тропы и рельефа — чистые функции от сида. Наружу всё отдаёт `trail.ts`.
//
// Тропа идёт в целом вдоль −Z и мягко виляет: ось x = centerX(s), где s — продвижение «вперёд», м.
// Мир вокруг описан от смещения поперёк тропы u = x − centerX(s): слева (u < 0) — пляж и море,
// справа — дюны. Один сид — та же тропа где угодно и на любом километре.
//
// Две системы координат:
//  - ИСТИННЫЕ (s, x) — float64 в JS, растут без предела (дистанция копится месяцами — сотни км);
//    по ним считаются шум и рельеф, поэтому мир не зависит от того, откуда на него смотрят;
//  - СЦЕНЫ (то, что отдают trailPoint / groundHeight и видит движок) — истинные минус «плавающий
//    центр» `origin`. Движок хранит float32: на 300 км шаг был бы ~3 см (дрожание), а возле центра
//    — доли миллиметра. Центр переносится, когда герой уходит от него на REBASE метров
//    (`maybeRebase`, вызывает Trail); кто держит мировые координаты между кадрами — `onOriginShift`.
import { distance, seed } from "../core/state"
import { blendAt, type BiomeId } from "./biome"
import { lerp, noise1, noise2, rng, smooth } from "./noise"

/** Ширина утоптанной части тропы, м. */
export const TRAIL_WIDTH = 1.6

/** Уровень моря (средний; прибой качает воду вокруг него). */
export const SEA_LEVEL = 0

/** Длина блока продвижения для таблицы длины пути, м. */
const BLOCK = 512

type Wave = { amp: number; k: number; phase: number }

/** Тропа одного сида: ось, длина пути, рельеф — всё в истинных координатах. */
class TrailPath {
  private readonly waves: Wave[]
  private readonly x0: number
  /** Длина пути на блок продвижения (средняя): d → блок без суммирования от нуля. */
  private readonly blockD: number
  private readonly blocks = new Map<number, Float64Array>()

  constructor(readonly seed: number) {
    const r = rng(seed, 7777)
    // амплитуда, м · длина волны, м: три синусоиды с несоизмеримыми длинами — повороты без повторов
    const spec: Array<[number, number]> = [[20, 340], [6.5, 140], [1.4, 60]]
    this.waves = spec.map(([a, l]) => ({
      amp: a * (0.8 + 0.4 * r()),
      k: (2 * Math.PI) / (l * (0.85 + 0.3 * r())),
      phase: r() * 2 * Math.PI,
    }))
    let x0 = 0
    for (const w of this.waves) x0 += w.amp * Math.sin(w.phase)
    this.x0 = x0
    // средняя длина ≈ 1 + <x'²>/2, <x'²> = Σ (A·k)² / 2
    let m = 0
    for (const w of this.waves) m += (w.amp * w.k) ** 2 / 2
    this.blockD = BLOCK * (1 + m / 2)
  }

  /** x оси на продвижении s. Старт (s = 0) — в x = 0. */
  centerX(s: number): number {
    let x = -this.x0
    for (const w of this.waves) x += w.amp * Math.sin(w.k * s + w.phase)
    return x
  }

  /** dx/ds оси. */
  slopeX(s: number): number {
    let d = 0
    for (const w of this.waves) d += w.amp * w.k * Math.cos(w.k * s + w.phase)
    return d
  }

  /** Накопленная длина пути внутри блока b с шагом 1 м (BLOCK + 1 значений). Кэш на 4 блока. */
  private block(b: number): Float64Array {
    let t = this.blocks.get(b)
    if (t) return t
    t = new Float64Array(BLOCK + 1)
    const s0 = b * BLOCK
    let prev = this.centerX(s0)
    for (let j = 1; j <= BLOCK; j++) {
      const x = this.centerX(s0 + j)
      t[j] = t[j - 1] + Math.sqrt(1 + (x - prev) * (x - prev))
      prev = x
    }
    if (this.blocks.size >= 4) this.blocks.delete(this.blocks.keys().next().value as number)
    this.blocks.set(b, t)
    return t
  }

  /** Продвижение s для пути d. Блок b — это d ∈ [b·blockD, (b+1)·blockD] ↔ s ∈ [b·BLOCK, (b+1)·BLOCK];
   *  внутри блока путь пропорционален настоящей длине дуги (скорость героя ровная ±1 %). O(1) при любом d. */
  progressAt(d: number): number {
    const b = Math.floor(d / this.blockD)
    const t = this.block(b)
    const target = ((d - b * this.blockD) / this.blockD) * t[BLOCK]
    let lo = 0
    let hi = BLOCK
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (t[mid] <= target) lo = mid
      else hi = mid
    }
    return b * BLOCK + lo + (target - t[lo]) / (t[lo + 1] - t[lo])
  }

  /** Где начинается вода (u, м, отрицательное): пляж то шире, то уже. */
  shoreOffset(s: number): number {
    return -(22 + 7 * noise1(s / 85, this.seed + 3))
  }

  /** Высота земли в истинной точке (x, s): рельеф биома, на стыке — смесь двух (`biome.ts`). Море и
   *  дюны — только у пляжа, поэтому на стыке они уходят плавно, по его весу. */
  height(x: number, s: number): number {
    const bl = blendAt(this.seed, s)
    const z = -s
    const u = x - this.centerX(s)
    const ha = this.relief(bl.a.name, x, z, u, s)
    return bl.t <= 0 ? ha : lerp(ha, this.relief(bl.b.name, x, z, u, s), bl.t)
  }

  /** Рельеф одного биома. У тропы (u ≈ 0) у всех одна основа `land` — герою не по чему спотыкаться. */
  private relief(id: BiomeId, x: number, z: number, u: number, s: number): number {
    const S = this.seed
    const land = 0.9 + 0.3 * noise2(x / 22, z / 22, S + 1)
    if (id === "beach") {
      // дюны вглубь суши и гряда у дальнего края — закрывает край куска
      const dunes = smooth(5, 45, u) * (2.2 + 1.8 * noise2(x / 38, z / 38, S + 2)) + smooth(42, 70, u) * 6
      // пляж полого уходит под воду, дальше — ровное дно
      const t = smooth(-4, this.shoreOffset(s) - 6, u)
      return lerp(land + dunes, -2.2, t)
    }
    // без моря: холмы по обе стороны и гряды у краёв куска (прячут край, туман — остальное)
    const a = Math.abs(u)
    const side = u < 0 ? S + 4 : S + 2
    if (id === "jungle") {
      const bumps = 0.35 * noise2(x / 9, z / 9, S + 6) * smooth(2.5, 8, a)
      return land + bumps + smooth(6, 42, a) * (2.4 + 2 * noise2(x / 30, z / 30, side)) + smooth(40, 68, a) * 7
    }
    // луга: широкие пологие увалы
    return land + smooth(7, 55, a) * (1.4 + 1.3 * noise2(x / 46, z / 46, side)) + smooth(48, 78, a) * 4.5
  }
}

const paths = new Map<number, TrailPath>()

/** Тропа сида (по умолчанию — текущего). */
export const pathFor = (s: number = seed.value): TrailPath => {
  let p = paths.get(s)
  if (!p) {
    p = new TrailPath(s)
    paths.set(s, p)
  }
  return p
}

// ── плавающий центр мира ──────────────────────────────────────────────────────────────────────

/** Как далеко (по продвижению) герой может уйти от центра мира, прежде чем центр переедет, м. */
const REBASE = 4096

/** Истинные координаты центра сцены: сцена (x, z) = (истинный x − ox, −(s − os)). */
let origin: { seed: number; s: number; x: number } | null = null
const shiftListeners: Array<(dx: number, dz: number) => void> = []

const originFor = (d: number) => {
  const p = pathFor()
  const s = Math.round(p.progressAt(d) / 64) * 64
  return { seed: p.seed, s, x: Math.round(p.centerX(s)) }
}

const o = () => {
  if (!origin || origin.seed !== seed.value) origin = originFor(distance.value)
  return origin
}

/** Истинный x и s → координаты сцены. */
export const toScene = (x: number, s: number): [number, number] => {
  const c = o()
  return [x - c.x, -(s - c.s)]
}

/** Координаты сцены → истинные (x, s). */
export const fromScene = (x: number, z: number): [number, number] => {
  const c = o()
  return [x + c.x, c.s - z]
}

/** Перенести центр к герою, если он ушёл дальше REBASE. Возвращает сдвиг сцены или null.
 *  Вызывает только Trail (в начале своего update — герой и камера в этом же кадре уже в новых
 *  координатах). Подписчики `onOriginShift` получают сдвиг: новое = старое + (dx, dz). */
export const maybeRebase = (): [number, number] | null => {
  const c = o()
  const s = pathFor().progressAt(distance.value)
  if (Math.abs(s - c.s) < REBASE) return null
  const next = originFor(distance.value)
  const dx = c.x - next.x
  const dz = next.s - c.s
  origin = next
  for (const fn of shiftListeners) fn(dx, dz)
  return [dx, dz]
}

/** Подписаться на перенос центра мира: всё, что хранит координаты сцены между кадрами (сглаженная
 *  камера, костёр, сценка), прибавляет (dx, dz). Возвращает отписку. */
export const onOriginShift = (fn: (dx: number, dz: number) => void): (() => void) => {
  shiftListeners.push(fn)
  return () => {
    const i = shiftListeners.indexOf(fn)
    if (i >= 0) shiftListeners.splice(i, 1)
  }
}

// ── контракт для героя и камеры (координаты сцены) ───────────────────────────────────────────

/** Продвижение s (истинное, м вдоль −Z) для пути d. */
export const progressAt = (d: number): number => pathFor().progressAt(d)

/** Точка на оси тропы на дистанции `d` метров от старта (координаты сцены, y = высота земли). */
export const trailPoint = (d: number): Vec3 => {
  const p = pathFor()
  const s = p.progressAt(d)
  const x = p.centerX(s)
  const [sx, sz] = toScene(x, s)
  return new Vec3(sx, p.height(x, s), sz)
}

/** Единичное направление тропы (куда идёт герой) на дистанции `d`, в плоскости XZ. */
export const trailDirection = (d: number): Vec3 => {
  const dx = pathFor().slopeX(progressAt(d))
  const len = Math.sqrt(1 + dx * dx)
  return new Vec3(dx / len, 0, -1 / len)
}

/** Высота земли в точке сцены (x, z) — для героя, камеры, декора. Непрерывна везде: без швов и провалов. */
export const groundHeight = (x: number, z: number): number => {
  const [tx, s] = fromScene(x, z)
  return pathFor().height(tx, s)
}

/** Смещение точки сцены (x, z) поперёк тропы, м: < 0 — к морю (слева по ходу), > 0 — к дюнам. */
export const trailOffset = (x: number, z: number): number => {
  const [tx, s] = fromScene(x, z)
  return tx - pathFor().centerX(s)
}
