// Кладка деревни — процедурные текстуры стен без файлов, в сказочном (мультяшном) духе: кирпич, побелка
// с трещинами-молниями и отбитыми кусками (под ними — красный кирпич со светлыми швами, по краю —
// обводка), камень цоколя. Всё — множитель цвета материала по каналам (≤ 1): палитра и перекраска по
// этапу в `village.ts` остаются как были. Без мипов (`Texture.fromPixels`) — линии сглажены по
// расстоянию (SDF), не ступеньками; стена в кадре ~80–150 px. Узор — по хешу, без `Math.random`.
import { hash2, noise2 } from "./flora"

type Rgb = [number, number, number]

/** Размер текстуры стены, px (на грань коробки: UV грани 0…1). */
const N = 128

/** Кирпич: `cols` × `rows` на грань, ряды вразбежку; шов `mortar` px темнее (`joint`), кирпичи чуть
 *  разные (`jitter`), изредка обожжённый (`burnt`). Под штукатуркой — красный `tint`, швы светлые `seam`. */
const BRICK = { cols: 8, rows: 16, mortar: 2, joint: 0.66, jitter: 0.1, burnt: 0.07, tint: [0.86, 0.5, 0.38] as Rgb, seam: [0.9, 0.84, 0.76] as Rgb }

/** Трещина-молния: от старта (u, v) вниз ломаной из `segs` отрезков по `len` px, зигзаг ±`zig` рад от
 *  направления `tilt`; толщина `width` px у начала сходит на нет к концу; ответвление со второго излома.
 *  Цвет — множитель `ink`. */
type Crack = { u: number; v: number; segs: number; len: number; tilt: number; width: number }
const CRACK = { zig: 0.62, ink: [0.36, 0.32, 0.38] as Rgb }

/** Штукатурка: мягкие пятна (`mottle`), сырость снизу до `damp` высоты грани (× `dampK`), отбитые куски
 *  `patches` — гладкое пятно (центр u, v; радиусы; лепестки) с обводкой `outline` px и тенью у кромки
 *  `rim` px; трещины `cracks` — от углов и от кусков. */
const PLASTER = {
  mottle: 0.05,
  damp: 0.28,
  dampK: 0.88,
  patches: [
    [0.2, 0.3, 0.15, 0.11, 1.3],
    [0.78, 0.74, 0.13, 0.1, 4.1],
  ] as [number, number, number, number, number][],
  outline: 1.6,
  rim: 3,
  cracks: [
    { u: 0.42, v: 0.97, segs: 4, len: 11, tilt: -0.25, width: 3 },
    { u: 0.95, v: 0.52, segs: 3, len: 10, tilt: 0.5, width: 2.6 },
    { u: 0.3, v: 0.18, segs: 3, len: 8, tilt: 0.3, width: 2.2 },
  ] as Crack[],
}

/** Камень цоколя: крупные блоки `cols` × `rows`, шов `mortar` px, разброс тона `jitter`. */
const STONE = { cols: 5, rows: 3, mortar: 3, joint: 0.5, jitter: 0.2 }

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))

/** Кирпич в пикселе (x, y): `k` — тон кирпича (1 — светлый), `seam` — 0…1 насколько это шов (сглажено). */
const brickAt = (x: number, y: number, cols: number, rows: number, mortar: number, jitter: number, burnt: number, s: number): { k: number; seam: number } => {
  const bh = N / rows
  const row = Math.floor(y / bh)
  const fy = y - row * bh
  const bw = N / cols
  const xs = x + (row % 2) * (bw / 2)
  const col = Math.floor(xs / bw)
  const fx = xs - col * bw
  // расстояние до шва (шов — по нижней и левой кромке кирпича)
  const d = Math.min(fy, fx, bh - fy + mortar * 0.5, bw - fx + mortar * 0.5)
  const seam = clamp01(mortar - d + 0.5)
  let k = 1 - jitter * hash2(col % cols, row, s)
  if (hash2(col % cols, row, s + 9) < burnt) k *= 0.74
  // верхняя кромка кирпича светлее — объём без света
  if (fy > mortar && fy < mortar + 2) k = Math.min(1, k * 1.07)
  return { k, seam }
}

const put = (px: Uint8Array, x: number, y: number, c: readonly number[]): void => {
  const i = (y * N + x) * 4
  for (let k = 0; k < 3; k++) px[i + k] = Math.max(0, Math.min(255, Math.round(255 * c[k])))
  px[i + 3] = 255
}

const get = (px: Uint8Array, x: number, y: number): Rgb => {
  const i = (y * N + x) * 4
  return [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255]
}

/** Расстояние от точки до отрезка и доля вдоль него. */
const segDist = (x: number, y: number, ax: number, ay: number, bx: number, by: number): [number, number] => {
  const dx = bx - ax, dy = by - ay
  const t = clamp01(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))
  return [Math.hypot(x - ax - dx * t, y - ay - dy * t), t]
}

/** Ломаная-молния: точки и толщина в каждой (сходит на нет). */
const bolt = (x0: number, y0: number, segs: number, len: number, dir: number, w0: number, s: number): { pts: [number, number][]; w: number[] } => {
  const pts: [number, number][] = [[x0, y0]]
  const w: number[] = [w0]
  let x = x0, y = y0
  for (let i = 0; i < segs; i++) {
    const a = dir + (i % 2 ? -1 : 1) * CRACK.zig * (0.75 + 0.5 * hash2(i, s, 61))
    const l = len * (0.8 + 0.4 * hash2(i, s, 62))
    // строка 0 — верх картинки: «вниз» — к большим y
    x += Math.sin(a) * l
    y += Math.cos(a) * l
    pts.push([x, y])
    w.push(w0 * (1 - (i + 1) / segs) + 0.35)
  }
  return { pts, w }
}

/** Трещина: молния и ответвление со второго излома; сглаженный край по расстоянию. */
const crack = (px: Uint8Array, c: Crack, s: number): void => {
  const main = bolt(c.u * N, (1 - c.v) * N, c.segs, c.len, c.tilt, c.width, s)
  const lines = [main]
  if (c.segs >= 3) {
    const [bx, by] = main.pts[2]
    lines.push(bolt(bx, by, 2, c.len * 0.7, c.tilt + (hash2(s, 3, 63) < 0.5 ? 1 : -1) * 0.9, main.w[2] * 0.8, s + 7))
  }
  for (const { pts, w } of lines) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1]
      const pad = Math.max(w[i], w[i + 1]) + 1
      for (let y = Math.max(0, Math.floor(Math.min(ay, by) - pad)); y <= Math.min(N - 1, Math.ceil(Math.max(ay, by) + pad)); y++)
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - pad)); x <= Math.min(N - 1, Math.ceil(Math.max(ax, bx) + pad)); x++) {
          const [d, t] = segDist(x + 0.5, y + 0.5, ax, ay, bx, by)
          const half = (w[i] + (w[i + 1] - w[i]) * t) / 2
          const cov = clamp01(half + 0.5 - d)
          if (cov <= 0) continue
          const c0 = get(px, x, y)
          put(px, x, y, c0.map((v, k) => v * (1 + (CRACK.ink[k] - 1) * cov)))
        }
    }
  }
}

/** Кирпичная стена: кирпич с тёмным швом, одна трещина-молния. */
export const brickTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const b = brickAt(x, y, BRICK.cols, BRICK.rows, BRICK.mortar, BRICK.jitter, BRICK.burnt, 11)
      const m = 1 - PLASTER.mottle * noise2(x / 18, y / 18, 5)
      const k = (b.k + (BRICK.joint - b.k) * b.seam) * m
      put(px, x, y, [k, k, k])
    }
  crack(px, { u: 0.3, v: 0.9, segs: 4, len: 10, tilt: 0.2, width: 2.6 }, 21)
  return Texture.fromPixels(N, N, px)
}

/** Побелка: пятна, сырость снизу, отбитые куски с кирпичом под ними, трещины-молнии. */
export const plasterTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = 1 - (y + 0.5) / N
      let k = 1 - PLASTER.mottle * noise2(x / 14, y / 14, 3)
      if (v < PLASTER.damp) k *= PLASTER.dampK + (1 - PLASTER.dampK) * (v / PLASTER.damp)
      // отбитый кусок: гладкое пятно с лепестками; `e` — px до кромки (> 0 — внутри)
      let e = -99
      for (const [cu, cv, ru, rv, ph] of PLASTER.patches) {
        const a = Math.atan2((v - cv) / rv, (u - cu) / ru)
        const r = 1 + 0.14 * Math.sin(3 * a + ph) + 0.07 * Math.sin(5 * a + ph * 2)
        const q = Math.hypot((u - cu) / ru, (v - cv) / rv) / r
        e = Math.max(e, (1 - q) * Math.min(ru, rv) * N)
      }
      let c: Rgb = [k, k, k]
      if (e > 0) {
        const b = brickAt(x, y, BRICK.cols, BRICK.rows, BRICK.mortar, BRICK.jitter, 0, 13)
        c = BRICK.tint.map((t, i) => (t * b.k + (BRICK.seam[i] * 0.85 - t * b.k) * b.seam) * k) as Rgb
        // тень у кромки: штукатурка толще кирпича
        const sh = clamp01(1 - e / PLASTER.rim)
        c = c.map((v) => v * (1 - 0.35 * sh)) as Rgb
      }
      // обводка по кромке — мультяшный контур
      const ol = clamp01(PLASTER.outline / 2 + 0.5 - Math.abs(e))
      c = c.map((v, i) => v * (1 + (CRACK.ink[i] - 1) * ol)) as Rgb
      put(px, x, y, c)
    }
  PLASTER.cracks.forEach((c, i) => crack(px, c, 31 + i))
  return Texture.fromPixels(N, N, px)
}

/** Камень цоколя: крупные блоки вразбежку, разный тон. */
export const stoneTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const b = brickAt(x, y, STONE.cols, STONE.rows, STONE.mortar, STONE.jitter, 0, 17)
      const m = 1 - 0.1 * noise2(x / 10, y / 10, 6)
      const k = (b.k + (STONE.joint - b.k) * b.seam) * m
      put(px, x, y, [k, k, k])
    }
  return Texture.fromPixels(N, N, px)
}
