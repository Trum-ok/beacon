// Кладка деревни — процедурные текстуры стен без файлов: кирпич, штукатурка с трещинами и отбитыми
// кусками (под ними кирпич), камень цоколя. Всё — множитель цвета материала по каналам (≤ 1): палитра
// и перекраска по этапу в `village.ts` остаются как были, текстура только рисует швы, трещины и пятна.
// Без мипов (`Texture.fromPixels`) — поэтому крупно: кирпич 8×4 px, шов в 1 px, стена в кадре ~80–150 px.
// Узор — по хешу, без `Math.random`: кадр тот же на любом сиде.
import { hash2, noise2 } from "./flora"

type Rgb = [number, number, number]

/** Размер текстуры стены, px (на грань коробки: UV грани 0…1). */
const N = 64

/** Кирпич: `cols` × `rows` на грань, ряды вразбежку; шов темнее (`joint`), кирпичи чуть разные
 *  (`jitter`), изредка тёмный обожжённый (`burnt`, доля). `tint` — оттенок кирпича под штукатуркой. */
const BRICK = { cols: 8, rows: 16, joint: 0.62, jitter: 0.12, burnt: 0.08, tint: [0.8, 0.5, 0.38] as Rgb }

/** Штукатурка: мягкие пятна (`mottle`), отбитые куски `patches` (центр u, v; радиусы) с тенью кромки
 *  `lip`, трещины `cracks` (старт u, v; длина, px), сырость снизу до `damp` высоты грани (× `dampK`). */
const PLASTER = {
  mottle: 0.06,
  patches: [
    [0.17, 0.32, 0.17, 0.13],
    [0.8, 0.74, 0.15, 0.11],
    [0.6, 0.2, 0.09, 0.08],
  ] as [number, number, number, number][],
  lip: 0.62,
  cracks: [
    [0.36, 0.95, 26],
    [0.93, 0.6, 20],
    [0.05, 0.75, 18],
    [0.5, 0.62, 16],
    [0.27, 0.44, 12],
  ] as [number, number, number][],
  crack: 0.36,
  damp: 0.3,
  dampK: 0.86,
}

/** Камень цоколя: крупные блоки `cols` × `rows`, шов `joint`, разброс тона `jitter`. */
const STONE = { cols: 5, rows: 3, joint: 0.5, jitter: 0.2 }

/** Множитель кирпичной кладки в пикселе (x, y) текстуры `n` × `n`: 1 — кирпич, `joint` — шов. */
const brickAt = (x: number, y: number, n: number, cols: number, rows: number, joint: number, jitter: number, burnt: number, s: number): number => {
  const bh = n / rows
  const row = Math.floor(y / bh)
  const fy = y - row * bh
  const bw = n / cols
  const xs = x + (row % 2) * (bw / 2)
  const col = Math.floor(xs / bw)
  const fx = xs - col * bw
  if (fy < 1 || fx < 1) return joint
  const h = hash2(col % cols, row, s)
  let k = 1 - jitter * h
  if (hash2(col % cols, row, s + 9) < burnt) k *= 0.72
  // светлее верхняя кромка кирпича — объём без света
  if (fy < 2) k = Math.min(1, k * 1.06)
  return k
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

/** Трещина: ломаная от (u, v) вниз-вбок шагами в пиксель, с ответвлением на середине. */
const crack = (px: Uint8Array, u: number, v: number, len: number, k: number, s: number): void => {
  const walk = (x0: number, y0: number, n: number, dir: number, seed: number): void => {
    let x = x0, y = y0
    for (let i = 0; i < n; i++) {
      const xi = Math.round(x), yi = Math.round(y)
      if (xi < 0 || yi < 0 || xi >= N || yi >= N) return
      put(px, xi, yi, get(px, xi, yi).map((c) => c * k))
      if (i === Math.floor(n / 2) && seed < 100) walk(x, y, Math.floor(n / 2), -dir, seed + 100)
      // строка 0 — верх картинки; трещина идёт «вниз» по строкам с уходом вбок
      y += 1
      x += dir * (hash2(i, seed, s) < 0.45 ? 1 : 0) + (hash2(i, seed, s + 1) < 0.15 ? -dir : 0)
    }
  }
  walk(u * N, (1 - v) * N, len, hash2(len, 1, s) < 0.5 ? 1 : -1, Math.round(u * 50))
}

/** Кирпичная стена: кирпич с тёмным швом, пара трещин по швам. */
export const brickTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = brickAt(x, y, N, BRICK.cols, BRICK.rows, BRICK.joint, BRICK.jitter, BRICK.burnt, 11)
      const m = 1 - PLASTER.mottle * noise2(x / 9, y / 9, 5)
      put(px, x, y, [k * m, k * m, k * m])
    }
  crack(px, 0.28, 0.88, 18, PLASTER.crack, 21)
  crack(px, 0.74, 0.55, 12, PLASTER.crack, 22)
  return Texture.fromPixels(N, N, px)
}

/** Побелка: пятна, сырость снизу, отбитые куски с кирпичом под ними, трещины от углов и кусков. */
export const plasterTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N, v = 1 - (y + 0.5) / N
      let k = 1 - PLASTER.mottle * noise2(x / 7, y / 7, 3)
      if (v < PLASTER.damp) k *= PLASTER.dampK + (1 - PLASTER.dampK) * (v / PLASTER.damp)
      // отбитый кусок: эллипс с рваным краем (шум по углу)
      let inside = -1
      for (const [cu, cv, ru, rv] of PLASTER.patches) {
        const d = Math.hypot((u - cu) / ru, (v - cv) / rv)
        const edge = 0.75 + 0.45 * noise2(Math.atan2(v - cv, u - cu) * 2.2 + cu * 9, cv * 7, 8)
        inside = Math.max(inside, edge - d)
      }
      if (inside > 0) {
        const b = brickAt(x, y, N, BRICK.cols, BRICK.rows, BRICK.joint, BRICK.jitter, 0, 13)
        put(px, x, y, BRICK.tint.map((t) => t * b * k))
      } else if (inside > -0.16) put(px, x, y, [k * PLASTER.lip, k * PLASTER.lip, k * PLASTER.lip])
      else put(px, x, y, [k, k, k])
    }
  for (const [u, v, len] of PLASTER.cracks) crack(px, u, v, len, PLASTER.crack, 31)
  return Texture.fromPixels(N, N, px)
}

/** Камень цоколя: крупные блоки вразбежку, разный тон. */
export const stoneTexture = (): Texture => {
  const px = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = brickAt(x, y, N, STONE.cols, STONE.rows, STONE.joint, STONE.jitter, 0, 17)
      const m = 1 - 0.1 * noise2(x / 5, y / 5, 6)
      put(px, x, y, [k * m, k * m, k * m])
    }
  return Texture.fromPixels(N, N, px)
}
