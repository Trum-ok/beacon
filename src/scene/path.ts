// Геометрия тропы и рельефа — чистые функции от сида, без состояния сцены (кэш длины пути — не в счёт).
// Тропа идёт в целом вдоль −Z и мягко виляет: ось x = centerX(s), где s = −z («вперёд», м).
// Мир вокруг описан от смещения поперёк тропы u = x − centerX(s): слева (u < 0) — пляж и море,
// справа — дюны. Один сид — та же тропа где угодно. Наружу всё отдаёт `trail.ts`.
import { seed } from "../core/state"
import { lerp, noise1, noise2, rng, smooth } from "./noise"

/** Ширина утоптанной части тропы, м. */
export const TRAIL_WIDTH = 1.6

/** Уровень моря (средний; прибой качает воду вокруг него). */
export const SEA_LEVEL = 0

// ── ось тропы ─────────────────────────────────────────────────────────────────────────────────

type Wave = { amp: number; k: number; phase: number }

let curSeed = Number.NaN
let waves: Wave[] = []
let x0 = 0
/** arc[k] — длина тропы от s = 0 до s = k, м (шаг 1 м, достраивается по мере надобности). */
let arc: number[] = [0]

/** Пересчитать параметры тропы, если сменился сид. */
const sync = (): number => {
  const s = seed.value
  if (s === curSeed) return s
  curSeed = s
  const r = rng(s, 7777)
  // амплитуда, м · длина волны, м: три синусоиды с несоизмеримыми длинами — повороты без повторов
  const spec: Array<[number, number]> = [[20, 340], [6.5, 140], [1.4, 60]]
  waves = spec.map(([a, l]) => ({
    amp: a * (0.8 + 0.4 * r()),
    k: (2 * Math.PI) / (l * (0.85 + 0.3 * r())),
    phase: r() * 2 * Math.PI,
  }))
  x0 = 0
  x0 = centerX(0)
  arc = [0]
  return s
}

/** x оси тропы на продвижении s (м вперёд, z = −s). Старт — в x = 0. */
export const centerX = (s: number): number => {
  sync()
  let x = -x0
  for (const w of waves) x += w.amp * Math.sin(w.k * s + w.phase)
  return x
}

/** dx/ds оси тропы. */
const slopeX = (s: number): number => {
  sync()
  let d = 0
  for (const w of waves) d += w.amp * w.k * Math.cos(w.k * s + w.phase)
  return d
}

/** Продвижение s (вдоль −Z) для длины пути d по тропе. До старта (d < 0) — прямо назад. */
export const progressAt = (d: number): number => {
  sync()
  if (d <= 0) return d
  while (arc[arc.length - 1] < d) {
    const k = arc.length - 1
    const dx = centerX(k + 1) - centerX(k)
    arc.push(arc[k] + Math.sqrt(1 + dx * dx))
  }
  // arc[k] ≥ k, поэтому искать в [0, floor(d)]
  let lo = 0
  let hi = Math.min(arc.length - 1, Math.floor(d) + 1)
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (arc[mid] <= d) lo = mid
    else hi = mid
  }
  const seg = arc[lo + 1] - arc[lo]
  return lo + (d - arc[lo]) / seg
}

/** Точка на оси тропы на дистанции `d` метров от старта (мировые координаты, y = высота земли). */
export const trailPoint = (d: number): Vec3 => {
  const s = progressAt(d)
  const x = centerX(s)
  return new Vec3(x, groundAt(x, s), -s)
}

/** Единичное направление тропы (куда идёт герой) на дистанции `d`, в плоскости XZ. */
export const trailDirection = (d: number): Vec3 => {
  const dx = slopeX(progressAt(d))
  const len = Math.sqrt(1 + dx * dx)
  return new Vec3(dx / len, 0, -1 / len)
}

/** Смещение точки (x, z) поперёк тропы, м: < 0 — к морю (слева по ходу), > 0 — к дюнам. */
export const trailOffset = (x: number, z: number): number => x - centerX(-z)

// ── рельеф ────────────────────────────────────────────────────────────────────────────────────

/** Где начинается вода (u, м, отрицательное), меняется вдоль тропы: пляж то шире, то уже. */
export const shoreOffset = (s: number): number => -(22 + 7 * noise1(s / 85, sync() + 3))

/** Высота земли по продвижению s и смещению u; x — мировой (для шума без швов). */
const heightAt = (x: number, s: number, u: number): number => {
  const S = sync()
  const z = -s
  const land = 0.9 + 0.3 * noise2(x / 22, z / 22, S + 1)
  // дюны вглубь суши и гряда у дальнего края — закрывает край куска
  const dunes = smooth(5, 45, u) * (2.2 + 1.8 * noise2(x / 38, z / 38, S + 2)) + smooth(42, 70, u) * 6
  // пляж полого уходит под воду, дальше — ровное дно
  const t = smooth(-4, shoreOffset(s) - 6, u)
  return lerp(land + dunes, -2.2, t)
}

const groundAt = (x: number, s: number): number => heightAt(x, s, x - centerX(s))

/** Высота земли в точке (x, z) — для героя, камеры, декора. Непрерывна везде: без швов и провалов. */
export const groundHeight = (x: number, z: number): number => groundAt(x, -z)
