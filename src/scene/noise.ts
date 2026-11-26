// Детерминированный шум и случайность мира: один сид — один и тот же мир на любом устройстве.
// Свой, а не SDK `Noise`: у того нет сида, а нам нужны одинаковые числа в headless и на телефоне.

/** Целочисленный хеш → [0, 1). */
const hash2 = (ix: number, iz: number, s: number): number => {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iz, 0x165667b1) ^ Math.imul(s, 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const fade = (t: number): number => t * t * (3 - 2 * t)

/** Гладкий шум значений 2D, результат в [-1, 1]. Непрерывен везде — без швов на стыках кусков. */
export const noise2 = (x: number, z: number, s: number): number => {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = fade(x - ix)
  const fz = fade(z - iz)
  const a = hash2(ix, iz, s)
  const b = hash2(ix + 1, iz, s)
  const c = hash2(ix, iz + 1, s)
  const d = hash2(ix + 1, iz + 1, s)
  const top = a + (b - a) * fx
  const bottom = c + (d - c) * fx
  return (top + (bottom - top) * fz) * 2 - 1
}

/** Гладкий шум 1D в [-1, 1]. */
export const noise1 = (x: number, s: number): number => noise2(x, 0.5, s)

/** Генератор mulberry32: отдельный поток на кусок (`rng(seed, i)`), порядок генерации не меняет мир. */
export const rng = (s: number, stream = 0): (() => number) => {
  let a = (Math.imul(s, 0x9e3779b1) ^ Math.imul(stream + 1, 0x85ebca6b)) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t)

/** smoothstep, порядок краёв любой (a > b — убывающая ступенька). */
export const smooth = (a: number, b: number, x: number): number => fade(clamp01((x - a) / (b - a)))

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
