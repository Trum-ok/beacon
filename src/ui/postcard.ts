// Открытка ночи (Could из `docs/DESIGN.md`): рисуется кодом на `Canvas` — ночной залив в рамке бумаги,
// силуэт маяка с лучом, «спасено N из M», огоньки кораблей (спасённые горят) и одна строка из записки
// капитана. Кнопка «Поделиться» на рассвете (`ui/dawn.ts`) отдаёт её в системное меню: `Canvas.toFile()`
// → `share(file, text)`. Одна ночь (сид + итог) — та же открытка: звёзды и волны от сида, без `Math.random`.
import type { NightReport } from "../core/report"
import { C, FONT, W } from "./theme"

/** px — размер открытки (3:2, как бумажная). */
export const CARD_W = 1200
export const CARD_H = 800
/** px — поле бумаги вокруг картинки. */
const EDGE = 28

export type PostcardData = {
  saved: number
  of: number
  seed: number
  /** Строка записки (одна-две фразы) и корабль; `null` — записок нет, тогда строка журнала. */
  note: { text: string; ship: string | null } | null
}

/** Детерминированный ГПСЧ от сида (mulberry32): звёзды и пена одинаковы для одной ночи. */
const rng = (seed: number) => {
  let a = (seed * 2654435761) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Слова → строки не шире `max` (по `measureText`; без художника ширина 0 — тогда по числу знаков). */
const wrap = (c: Canvas, text: string, max: number, maxLines: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean)
  const width = (s: string) => c.measureText(s).width || s.length * 17
  const lines: string[] = []
  let cur = ""
  for (const w of words) {
    const next = cur ? cur + " " + w : w
    if (width(next) <= max || !cur) cur = next
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = kept[maxLines - 1].replace(/[\s,.;:!?…—-]*$/, "") + "…"
  return kept
}

/** Корпус лодки с мачтой — силуэт; `lit` — огонь на мачте горит янтарём. */
const boat = (c: Canvas, x: number, y: number, s: number, lit: boolean) => {
  c.fillStyle = lit ? "#101b38" : "rgba(16,27,56,0.55)"
  c.beginPath().moveTo(x - 14 * s, y).lineTo(x + 14 * s, y).lineTo(x + 9 * s, y + 7 * s).lineTo(x - 9 * s, y + 7 * s).closePath().fill()
  c.fillRect(x - 1 * s, y - 20 * s, 2 * s, 20 * s)
  c.beginPath().moveTo(x + 1 * s, y - 18 * s).lineTo(x + 11 * s, y - 3 * s).lineTo(x + 1 * s, y - 3 * s).closePath().fill()
  if (lit) {
    const g = c.createRadialGradient(x, y - 21 * s, 0, x, y - 21 * s, 12 * s)
    g.addColorStop(0, "rgba(255,214,130,0.95)").addColorStop(1, "rgba(242,184,75,0)")
    c.fillStyle = g
    c.beginPath().arc(x, y - 21 * s, 12 * s, 0, Math.PI * 2).fill()
    c.fillStyle = "#ffe2a0"
    c.beginPath().arc(x, y - 21 * s, 2.6 * s, 0, Math.PI * 2).fill()
  }
}

/** Рисует открытку ночи. Новая `Canvas` на каждый вызов: открытка — снимок одной ночи. */
export const drawPostcard = (d: PostcardData): Canvas => {
  const c = new Canvas(CARD_W, CARD_H)
  const r = rng(d.seed + 17)
  const x0 = EDGE
  const y0 = EDGE
  const w = CARD_W - EDGE * 2
  const h = CARD_H - EDGE * 2
  const horizon = y0 + h * 0.6

  // бумага и тонкая рамка «Лоции»
  c.fillStyle = C.sheet
  c.fillRect(0, 0, CARD_W, CARD_H)
  c.save()
  c.beginPath().rect(x0, y0, w, h).clip()

  // небо: сказочно-синее, к горизонту светлеет
  const sky = c.createLinearGradient(0, y0, 0, horizon)
  sky.addColorStop(0, "#0e1c45").addColorStop(0.55, "#23407a").addColorStop(1, "#8fa9d2")
  c.fillStyle = sky
  c.fillRect(x0, y0, w, horizon - y0)
  // звёзды — от сида, гуще вверху
  for (let i = 0; i < 90; i++) {
    const sx = x0 + r() * w
    const sy = y0 + Math.pow(r(), 1.8) * (horizon - y0) * 0.85
    c.globalAlpha = 0.35 + r() * 0.6
    c.fillStyle = C.sheet
    c.beginPath().arc(sx, sy, 0.8 + r() * 1.6, 0, Math.PI * 2).fill()
  }
  c.globalAlpha = 1
  // луна-серп
  c.fillStyle = "#f6ecd0"
  c.beginPath().arc(x0 + w * 0.62, y0 + 92, 30, 0, Math.PI * 2).fill()
  c.fillStyle = "#132552"
  c.beginPath().arc(x0 + w * 0.62 + 12, y0 + 84, 27, 0, Math.PI * 2).fill()

  // дальний берег — тёмная полоса на горизонте
  c.fillStyle = "#2a3f6e"
  c.beginPath().moveTo(x0, horizon)
  for (let i = 0; i <= 12; i++) c.lineTo(x0 + (w * i) / 12, horizon - 6 - r() * 14)
  c.lineTo(x0 + w, horizon).closePath().fill()

  // залив
  const sea = c.createLinearGradient(0, horizon, 0, y0 + h)
  sea.addColorStop(0, "#3b5c96").addColorStop(0.35, "#1c3566").addColorStop(1, "#0d1a3c")
  c.fillStyle = sea
  c.fillRect(x0, horizon, w, y0 + h - horizon)

  // маяк — на мысу справа
  const lx = x0 + w * 0.82
  const lampY = horizon - 210
  // луч: конус от фонаря влево-вниз к пятну на воде
  const spotX = x0 + w * 0.42
  const spotY = horizon + 120
  const beam = c.createLinearGradient(lx, lampY, spotX, spotY)
  beam.addColorStop(0, "rgba(255,222,150,0.78)").addColorStop(0.6, "rgba(242,184,75,0.3)").addColorStop(1, "rgba(242,184,75,0)")
  c.fillStyle = beam
  c.beginPath().moveTo(lx, lampY - 6).lineTo(spotX - 150, spotY - 34).lineTo(spotX + 120, spotY + 44).lineTo(lx, lampY + 8).closePath().fill()
  // пятно на воде
  const spot = c.createRadialGradient(spotX, spotY, 0, spotX, spotY, 160)
  spot.addColorStop(0, "rgba(255,226,160,0.75)").addColorStop(0.5, "rgba(242,184,75,0.28)").addColorStop(1, "rgba(242,184,75,0)")
  c.fillStyle = spot
  c.save()
  c.translate(spotX, spotY).scale(1, 0.38).translate(-spotX, -spotY)
  c.beginPath().arc(spotX, spotY, 160, 0, Math.PI * 2).fill()
  c.restore()

  // пена — короткие светлые штрихи, у пятна ярче
  c.strokeStyle = C.sheet
  c.lineCap = "round"
  for (let i = 0; i < 46; i++) {
    const fx = x0 + r() * w
    const fy = horizon + 18 + Math.pow(r(), 0.8) * (y0 + h - horizon - 24)
    const near = Math.max(0, 1 - Math.hypot((fx - spotX) / 260, (fy - spotY) / 110))
    c.globalAlpha = 0.12 + near * 0.55
    c.lineWidth = 1.5 + (fy - horizon) / 160
    const len = 14 + r() * 26 + (fy - horizon) / 8
    c.beginPath().moveTo(fx - len / 2, fy).quadraticCurveTo(fx, fy - 4, fx + len / 2, fy).stroke()
  }
  c.globalAlpha = 1

  // корабль в луче — идёт на свет
  boat(c, spotX + 10, spotY - 2, 2.2, true)

  // мыс и маяк — силуэт
  c.fillStyle = "#0b1226"
  c.beginPath().moveTo(lx - 190, y0 + h).lineTo(lx - 150, horizon + 40).lineTo(lx - 70, horizon - 6).lineTo(lx + 40, horizon - 22)
    .lineTo(lx + 150, horizon + 10).lineTo(x0 + w, horizon + 30).lineTo(x0 + w, y0 + h).closePath().fill()
  // башня: сужается кверху, две полосы
  const baseY = horizon - 14
  const towerTop = lampY + 26
  c.beginPath().moveTo(lx - 34, baseY).lineTo(lx + 34, baseY).lineTo(lx + 20, towerTop).lineTo(lx - 20, towerTop).closePath().fill()
  c.fillStyle = "rgba(238,228,203,0.16)"
  for (const k of [0.3, 0.62]) {
    const yA = baseY - (baseY - towerTop) * k
    const yB = yA - 22
    const hw = (y: number) => 34 - (14 * (baseY - y)) / (baseY - towerTop)
    c.beginPath().moveTo(lx - hw(yA), yA).lineTo(lx + hw(yA), yA).lineTo(lx + hw(yB), yB).lineTo(lx - hw(yB), yB).closePath().fill()
  }
  // галерея, фонарная комната, купол
  c.fillStyle = "#0b1226"
  c.fillRect(lx - 30, towerTop - 6, 60, 8)
  const glow = c.createRadialGradient(lx, lampY, 0, lx, lampY, 90)
  glow.addColorStop(0, "rgba(255,230,170,0.9)").addColorStop(0.35, "rgba(242,184,75,0.35)").addColorStop(1, "rgba(242,184,75,0)")
  c.fillStyle = glow
  c.beginPath().arc(lx, lampY, 90, 0, Math.PI * 2).fill()
  c.fillStyle = "#ffe6a8"
  c.fillRect(lx - 15, lampY - 14, 30, 28)
  c.fillStyle = "#0b1226"
  c.fillRect(lx - 2, lampY - 14, 4, 28)
  c.beginPath().moveTo(lx - 20, lampY - 14).lineTo(lx + 20, lampY - 14).lineTo(lx, lampY - 40).closePath().fill()

  c.restore()
  c.strokeStyle = C.amberInk
  c.globalAlpha = 0.5
  c.lineWidth = 1.5
  c.strokeRect(x0 - 8, y0 - 8, w + 16, h + 16)
  c.globalAlpha = 1

  // ── текст: слева, на тёмном небе ──
  const tx = x0 + 56
  c.textAlign = "left"
  c.textBaseline = "alphabetic"
  c.fillStyle = "rgba(238,228,203,0.78)"
  c.font = `${W.medium} 26px ${FONT}`
  c.letterSpacing = 6
  c.fillText(`МАЯК · НОЧЬ №${d.seed}`, tx, y0 + 76)
  c.letterSpacing = 0

  c.fillStyle = C.amber
  c.font = `${W.bold} 104px ${FONT}`
  c.fillText(`спасено ${d.saved} из ${d.of}`, tx, y0 + 186)

  // огоньки флотилии: по лодке на корабль ночи, спасённые горят
  const n = Math.min(d.of, 16)
  const docked = Math.min(d.saved, n)
  for (let i = 0; i < n; i++) boat(c, tx + 18 + i * 40, y0 + 250, 1.1, i < docked)

  if (d.note) {
    c.fillStyle = C.sheet
    c.font = `${W.regular} 38px ${FONT}`
    const lines = wrap(c, `«${d.note.text}»`, w * 0.5, 3)
    lines.forEach((l, i) => c.fillText(l, tx, y0 + 322 + i * 44))
    if (d.note.ship) {
      c.fillStyle = "rgba(238,228,203,0.7)"
      c.font = `${W.light} 30px ${FONT}`
      c.fillText(`— капитан «${d.note.ship}»`, tx, y0 + 322 + lines.length * 44 + 6)
    }
  }
  return c
}

/** Какая строка идёт на открытку: записка спасённого корабля (сначала — кого теряли чаще), иначе любая,
 *  иначе журнал смотрителя. Одна-две фразы — открытка читается с одного взгляда. */
export const pickPostcardNote = (
  notes: { ship: string; text: string }[],
  log: string | null,
  report: NightReport | null,
  shorten: (text: string, max: number) => string,
): PostcardData["note"] => {
  const ships = report?.ships ?? []
  const outcome = (name: string) => ships.find((s) => s.name === name)
  const docked = notes
    .filter((x) => outcome(x.ship)?.outcome === "docked")
    .sort((a, b) => (outcome(b.ship)?.lostTimes ?? 0) - (outcome(a.ship)?.lostTimes ?? 0))
  const best = docked[0] ?? notes[0]
  if (best) return { text: shorten(best.text, 110), ship: best.ship }
  return log ? { text: shorten(log, 110), ship: null } : null
}
