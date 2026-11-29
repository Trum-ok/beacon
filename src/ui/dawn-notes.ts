// Записки на рассвете в стиле «Лоция» (#131): у каждого корабля своя форма — судовой журнал (строки по
// времени из настоящих событий ночи, `ui/shiplog.ts`, и мини-карта курса с крестиком, где потеряли
// свет), телеграмма (полоски ленты прописными, «тчк») и изредка рисунок юнги (не больше одного за ночь,
// не каждую ночь). Текст записки — от ИИ или заготовка (`dawnNotes`); форма — детерминированно от сида.
import type { NightReport } from "../core/report"
import { C, FONT, TRACK, W, caps } from "./theme"
import { clockOf, DAWN_AT, shipLog, type LogEntry } from "./shiplog"

export type NoteForm = "log" | "tele" | "kid"
type Ship = NightReport["ships"][number]
type Note = { ship: string; text: string }

/** Строка → число: соль для выбора формы, фамилии, имени юнги. */
const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  return (h ^ (h >>> 15)) >>> 0
}
const pick = <T,>(list: readonly T[], key: string): T => list[hash(key) % list.length]

/** Доля ночей с рисунком юнги. */
const KID_CHANCE = 0.4

/**
 * Форма записки каждого корабля ночи `seed` (по порядку записок): чаще журнал, через раз — телеграмма;
 * рисунок юнги — одному рыбаку из гавани, и только в `KID_CHANCE` ночей.
 */
export const formsOf = (notes: Note[], r: NightReport | null): Map<string, NoteForm> => {
  const seed = r?.seed ?? 0
  const base = hash(`forms.${seed}`) % 3
  const out = new Map<string, NoteForm>()
  notes.forEach((n, i) => out.set(n.ship, (i + base) % 3 === 2 ? "tele" : "log"))
  const kids = notes.filter((n) => {
    const s = r?.ships.find((x) => x.name === n.ship)
    return s?.outcome === "docked" && s.kind !== "cargo"
  })
  if (kids.length > 0 && (hash(`kid1.${seed}`) % 1000) / 1000 < KID_CHANCE) out.set(pick(kids, `kid-ship.${seed}`).ship, "kid")
  return out
}

const SURNAMES = ["Ветров", "Сомов", "Бурунов", "Галкин", "Шквалов", "Рыбин", "Ершов", "Лоцманов", "Тихонов", "Волнов", "Кранцев", "Штилев"]
const captain = (ship: string, seed: number): string => pick(SURNAMES, `cap.${ship}.${seed}`)

const ENTER: Record<string, string> = {
  calm: "вошли в залив, видим маяк",
  fog: "вошли в залив, кругом туман",
  rain: "вошли в залив под дождём",
  storm: "вошли в залив, штормит",
  dawn: "вошли в залив",
}
const LOST: Record<string, string> = {
  calm: "потеряли свет маяка",
  fog: "туман, потеряли огонь",
  rain: "дождь, потеряли огонь",
  storm: "шторм, потеряли свет",
  dawn: "потеряли свет",
}

type Line = { at: string; text: string; ok?: boolean }

/** Строки журнала: вход, одно-два главных события середины (потеряли свет → луч нашёл; камни; ответ
 *  вспышкой), исход. Не больше `max` строк. */
const logLines = (log: LogEntry[], s: Ship | undefined, max: number): { lines: Line[]; lost: number | null } => {
  const at = (e: LogEntry) => clockOf(e.t)
  const lines: Line[] = []
  const enter = log.find((e) => e.kind === "enter")
  if (enter) lines.push({ at: at(enter), text: ENTER[enter.stage] ?? ENTER.calm })
  const mid: Line[] = []
  const lostAt = log.findIndex((e) => e.kind === "lost")
  const rock = s?.nearMiss?.trim()
  if (lostAt >= 0) {
    const e = log[lostAt]
    mid.push({ at: at(e), text: LOST[e.stage] ?? LOST.calm })
    const found = log.slice(lostAt + 1).find((x) => x.kind === "lit")
    if (found) {
      const nearRock = log.some((x) => x.kind === "warn" && Math.abs(x.t - found.t) < 8)
      mid.push({ at: at(found), text: nearRock ? "луч нашёл нас у скал" : "луч нашёл нас снова" })
    }
  } else {
    const warn = log.find((e) => e.kind === "warn")
    const reply = log.find((e) => e.kind === "reply")
    const lit = log.find((e) => e.kind === "lit")
    if (lit) mid.push({ at: at(lit), text: "луч нашёл нас, идём на свет" })
    if (warn) mid.push({ at: at(warn), text: rock ? `камни «${rock}» по носу` : "камни по носу, гудим" })
    else if (reply) mid.push({ at: at(reply), text: "мигнули — маяк ответил" })
  }
  const end = log.find((e) => e.kind === "docked" || e.kind === "wrecked")
  const wrecked = s?.outcome === "wrecked"
  const endText = wrecked ? "сели на камни. Все в шлюпке." : "в гавани. Все целы."
  lines.push(...mid.slice(0, Math.max(0, max - lines.length - 1)))
  lines.push({ at: end ? at(end) : "", text: endText, ok: true })
  return { lines, lost: lostAt >= 0 ? lostAt : null }
}

const INK_BLUE = "#2c4a7a"
const RULE = "rgba(40,70,120,0.2)"
const SHEET = "#f3ead2"
const SHADOW = "0 6px 16px rgba(70,45,20,0.28)"

/** Мини-карта курса: пунктир от горизонта к гавани, крестик — где потеряли свет, звезда — маяк. */
const routeMap = (log: LogEntry[], lostIdx: number | null, wrecked: boolean, key: string): Canvas => {
  const w = 120
  const h = 150
  const c = new Canvas(w, h, { pixelRatio: 2 })
  const ph = (hash(key) % 628) / 100
  const pts: [number, number][] = []
  for (let i = 0; i <= 40; i++) {
    const s = i / 40
    pts.push([22 + 46 * s + 18 * Math.sin(s * Math.PI * 2.1 + ph), 12 + s * (h - 44)])
  }
  // маяк справа и пунктир его лучей к курсу
  const lx = w - 16
  const ly = h * 0.46
  c.strokeStyle = C.amber
  c.lineWidth = 0.9
  c.setLineDash([2, 2])
  c.beginPath()
  c.moveTo(lx, ly)
  c.lineTo(lx - 48, ly - 18)
  c.moveTo(lx, ly)
  c.lineTo(lx - 44, ly + 16)
  c.stroke()
  c.setLineDash([])
  c.fillStyle = "#c98a2a"
  c.beginPath()
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5
    const r = k % 2 ? 3.2 : 7.5
    if (k === 0) c.moveTo(lx + r * Math.cos(a), ly + r * Math.sin(a))
    else c.lineTo(lx + r * Math.cos(a), ly + r * Math.sin(a))
  }
  c.closePath()
  c.fill()
  // курс
  c.strokeStyle = INK_BLUE
  c.lineWidth = 1.8
  c.setLineDash([4, 3.5])
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.stroke()
  c.setLineDash([])
  c.font = `${W.regular} 14px ${FONT}`
  const [ex, ey] = pts[pts.length - 1]
  if (wrecked) {
    // камни — три зубца
    c.strokeStyle = "#5a4632"
    c.lineWidth = 1.6
    c.beginPath()
    c.moveTo(ex - 12, ey + 6)
    c.lineTo(ex - 7, ey - 4)
    c.lineTo(ex - 2, ey + 3)
    c.lineTo(ex + 3, ey - 6)
    c.lineTo(ex + 8, ey + 2)
    c.lineTo(ex + 12, ey + 6)
    c.stroke()
    c.fillStyle = C.flare
    c.textAlign = "center"
    c.fillText("камни", ex, h - 6)
  } else {
    // гавань: точка и молы
    c.fillStyle = INK_BLUE
    c.beginPath()
    c.arc(ex, ey, 3.2, 0, Math.PI * 2)
    c.fill()
    c.strokeStyle = "#5a4632"
    c.lineWidth = 1.4
    c.beginPath()
    c.moveTo(ex - 16, ey - 6)
    c.lineTo(ex - 7, ey - 6)
    c.moveTo(ex + 7, ey - 6)
    c.lineTo(ex + 16, ey - 6)
    c.stroke()
    c.textAlign = "center"
    c.fillText("гавань", ex, h - 6)
  }
  if (lostIdx !== null) {
    const enter = log.find((e) => e.kind === "enter")?.t ?? 0
    const end = log.find((e) => e.kind === "docked" || e.kind === "wrecked")?.t ?? log[log.length - 1]?.t ?? enter + 1
    const f = Math.min(0.8, Math.max(0.15, (log[lostIdx].t - enter) / Math.max(1, end - enter)))
    const [x, y] = pts[Math.round(f * 40)]
    c.strokeStyle = C.amberInk
    c.lineWidth = 2
    c.beginPath()
    c.moveTo(x - 4.5, y - 4.5)
    c.lineTo(x + 4.5, y + 4.5)
    c.moveTo(x + 4.5, y - 4.5)
    c.lineTo(x - 4.5, y + 4.5)
    c.stroke()
    c.fillStyle = C.amberInk
    c.textAlign = x > w / 2 ? "right" : "left"
    c.fillText("потеряли", x > w / 2 ? x - 8 : x + 8, y + 5)
  }
  return c
}

/** Высота детского рисунка: небо (`KID_SKY`) над сценой 360×92 — рисунок заполняет лист стопки. */
const KID_H = 140
const KID_SKY = KID_H - 92

/** Детский рисунок: волны, полосатый маяк с лучами, кораблик под парусом; в небе солнце, облако, чайки. */
const kidDrawing = (key: string): Canvas => {
  const w = 360
  const c = new Canvas(w, KID_H, { pixelRatio: 2 })
  const j = (n: number) => ((hash(key + n) % 100) / 100 - 0.5) * 3 // дрожь руки
  c.lineCap = "round"
  c.lineJoin = "round"
  // небо: солнце с лучиками, облако, чайки
  const sx = w - 34
  const sy = 30
  c.strokeStyle = C.amber
  c.fillStyle = "rgba(242,184,75,0.35)"
  c.lineWidth = 3
  c.beginPath()
  c.arc(sx, sy, 15, 0, Math.PI * 2)
  c.fill()
  c.stroke()
  c.lineWidth = 2.5
  c.beginPath()
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4 + j(20 + k) * 0.05
    c.moveTo(sx + 20 * Math.cos(a), sy + 20 * Math.sin(a))
    c.lineTo(sx + 27 * Math.cos(a), sy + 27 * Math.sin(a))
  }
  c.stroke()
  const cx = 150 + j(30) * 8
  c.strokeStyle = "#8aa6cf"
  c.fillStyle = "#ffffff"
  c.lineWidth = 2.5
  c.beginPath()
  c.arc(cx, 30, 10, Math.PI * 0.5, Math.PI * 1.5)
  c.arc(cx + 14, 22, 13, Math.PI, Math.PI * 2)
  c.arc(cx + 32, 26, 10, Math.PI * 1.2, Math.PI * 0.5)
  c.closePath()
  c.fill()
  c.stroke()
  c.strokeStyle = "#5a4632"
  c.lineWidth = 2
  for (const [gx, gy] of [[40, 22], [64, 34]] as const) {
    c.beginPath()
    c.moveTo(gx, gy + j(gx))
    c.quadraticCurveTo(gx + 5, gy - 6, gx + 10, gy)
    c.quadraticCurveTo(gx + 15, gy - 6, gx + 20, gy)
    c.stroke()
  }
  // сцена — под небом
  c.translate(0, KID_SKY)
  const wave = (y: number, alpha: number) => {
    c.globalAlpha = alpha
    c.strokeStyle = "#3d6fb5"
    c.lineWidth = 3.5
    c.beginPath()
    c.moveTo(4, y)
    for (let x = 4; x < w - 4; x += 24) c.quadraticCurveTo(x + 12, y - 7 + j(x), x + 24, y)
    c.stroke()
    c.globalAlpha = 1
  }
  // маяк
  c.lineWidth = 3
  c.strokeStyle = "#9a4a14"
  c.fillStyle = "#f2e2c0"
  c.beginPath()
  c.moveTo(62, 74)
  c.lineTo(70, 24)
  c.lineTo(86, 24)
  c.lineTo(94, 74)
  c.closePath()
  c.fill()
  c.stroke()
  c.strokeStyle = "rgba(192,57,43,0.75)"
  c.lineWidth = 6
  c.beginPath()
  c.moveTo(67, 46 + j(1))
  c.lineTo(89, 47)
  c.moveTo(65, 62)
  c.lineTo(91, 61 + j(2))
  c.stroke()
  c.lineWidth = 3
  c.strokeStyle = "#9a4a14"
  c.fillStyle = C.amber
  c.beginPath()
  c.moveTo(68, 24)
  c.lineTo(78, 11)
  c.lineTo(88, 24)
  c.closePath()
  c.fill()
  c.stroke()
  // лучи
  c.strokeStyle = C.amber
  c.beginPath()
  c.moveTo(90, 18)
  c.lineTo(178, 4 + j(3))
  c.moveTo(90, 21)
  c.lineTo(182, 32 + j(4))
  c.stroke()
  c.lineWidth = 2
  c.globalAlpha = 0.7
  c.beginPath()
  c.moveTo(98, 19)
  c.lineTo(168, 18)
  c.stroke()
  c.globalAlpha = 1
  // кораблик
  const bx = 230 + j(5) * 6
  c.strokeStyle = "#5a4632"
  c.lineWidth = 3
  c.fillStyle = "#c98a2a"
  c.beginPath()
  c.moveTo(bx, 66)
  c.lineTo(bx + 62, 66)
  c.lineTo(bx + 52, 77)
  c.lineTo(bx + 9, 77)
  c.closePath()
  c.fill()
  c.stroke()
  c.fillStyle = "#ffffff"
  c.lineWidth = 2.5
  c.beginPath()
  c.moveTo(bx + 30, 66)
  c.lineTo(bx + 30, 28)
  c.lineTo(bx + 56, 60)
  c.closePath()
  c.fill()
  c.stroke()
  // человечки на палубе
  c.lineWidth = 2
  for (const dx of [14, 21]) {
    c.beginPath()
    c.arc(bx + dx, 54, 3, 0, Math.PI * 2)
    c.moveTo(bx + dx, 57)
    c.lineTo(bx + dx, 64)
    c.stroke()
  }
  // чайка у мачты
  c.beginPath()
  c.moveTo(bx + 44, 18)
  c.quadraticCurveTo(bx + 48, 13, bx + 52, 18)
  c.quadraticCurveTo(bx + 56, 13, bx + 60, 18)
  c.stroke()
  wave(78, 0.8)
  wave(88, 0.55)
  return c
}

const KIDS = ["Петя", "Ваня", "Федя", "Маша", "Соня", "Гриша"]
const KID_LINES = ["Спасибо маяку!!!", "Маяк самый лутший!", "Спасибо за свет!!!", "Я тоже буду смотритилем!"]

/** Не длиннее `max` знаков: по последнему слову с «…» (записка ИИ — до 120 знаков одной фразой). */
const clip = (s: string, max: number): string => {
  if (s.length <= max) return s
  const cut = s.slice(0, max - 1)
  const sp = cut.lastIndexOf(" ")
  return (sp > max / 2 ? cut.slice(0, sp) : cut).replace(/[,.;:—–\s-]+$/, "") + "…"
}

/** Первые фразы текста, пока влезают в `max` знаков: лист короче, а текст не режется на полуслове.
 *  Первая фраза — всегда, но длиннее `max` — по слову с «…», чтобы не вылезла за лист. */
export const firstSentences = (text: string, max: number): string => {
  const parts = text.trim().match(/[^.!?…]+(?:[.!?…]+[»"”)]*|$)/g)?.map((p) => p.trim()).filter(Boolean) ?? []
  if (parts.length === 0) return clip(text.trim(), max)
  let out = clip(parts[0], max)
  if (out !== parts[0]) return out
  for (const p of parts.slice(1)) {
    if (out.length + 1 + p.length > max) break
    out += " " + p
  }
  return out
}

/** Текст записки → полоски телеграммы: фразы прописными, конец фразы — «тчк». */
const tapesOf = (text: string): string[] =>
  (text.replace(/[«»"“”]/g, "").match(/[^.!?…]+[.!?…]*/g) ?? [])
    .map((p) => p.replace(/[.!?…]+$/, "").replace(/\s*[,—–-]\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((p) => caps(clip(p, TAPE_CHARS)) + " ТЧК")

/** Знаков в полоске телеграммы (без «ТЧК»): прописными вразрядку — две строки ленты. */
const TAPE_CHARS = 60

const tape = (s: string, i: number) =>
  UIBox(
    UIText(s).style({ fontFamily: FONT, fontSize: 16, fontWeight: W.medium, letterSpacing: "0.06em", color: C.ink, lineClamp: 2 }),
  ).style({
    alignSelf: "flex-start", bgColor: "#fbf6e8", px: 8, py: 2, mt: i ? 6 : 0, ml: i === 1 ? 6 : 0,
    boxShadow: "0 1px 0 rgba(0,0,0,0.14)",
  })

/** Подпись: капитан или команда из шлюпки. */
const signOf = (n: Note, s: Ship | undefined, seed: number): string =>
  s?.outcome === "wrecked" ? `— команда «${n.ship}», из шлюпки` : `— кап. ${captain(n.ship, seed)}`

/** Бумага записки формы `form`. `wide` — альбом (записка делит экран с пейзажем). */
export const noteSheet = (n: Note, form: NoteForm, r: NightReport | null): UINode => {
  const s = r?.ships.find((x) => x.name === n.ship)
  const seed = r?.seed ?? 0
  const wrecked = s?.outcome === "wrecked"
  const log = shipLog(n.ship)

  if (form === "tele") {
    const end = log.find((e) => e.kind === "docked" || e.kind === "wrecked")
    // у разбитых записка сама рассказывает про камни и шлюпку — первой полоской её не повторяем
    // не больше двух полосок: лента — короткая, остальное договаривает подпись
    const tapes = (wrecked ? tapesOf(n.text) : ["ВОШЛИ ГАВАНЬ ТЧК ВСЕ ЦЕЛЫ ТЧК", ...tapesOf(n.text)]).slice(0, 2)
    return UIColumn(
      UIRow(
        UIText("ТЕЛЕГРАММА").style({ fontFamily: FONT, fontSize: 20, fontWeight: W.bold, letterSpacing: "0.2em", color: C.ink }),
        UIText(clockOf(end?.t ?? DAWN_AT, true)).style({ fontFamily: FONT, fontSize: 15, color: C.amberInk }),
      ).style({
        justifyContent: "space-between", alignItems: "flex-end", pb: 5,
        borderBottomWidth: 1, borderColor: "rgba(90,60,30,0.3)",
      }),
      UIColumn(...tapes.map(tape)).style({ mt: 12, mb: 10 }),
      UIText(wrecked ? `«${n.ship}», команда из шлюпки` : `«${n.ship}», капитан ${captain(n.ship, seed)}`).style({
        fontFamily: FONT, fontSize: 15, letterSpacing: "0.04em", color: wrecked ? C.flare : "#6a5a46",
      }),
    ).style({
      alignSelf: "stretch", bgColor: "#ece3c9", px: 16, pt: 12, pb: 12, borderTopWidth: 4,
      borderColor: C.amberInk, boxShadow: SHADOW,
    })
  }

  if (form === "kid") {
    return UIColumn(
      UIImage(kidDrawing(`${n.ship}.${seed}`)).style({ width: "100%", aspectRatio: 360 / KID_H, flexShrink: 1, minHeight: 0 }),
      UIText(`${pick(KID_LINES, `kidl.${seed}`)} — ${pick(KIDS, `kidn.${n.ship}.${seed}`)}, юнга`).style({
        fontFamily: FONT, fontSize: 19, fontWeight: W.medium, color: INK_BLUE, mt: 4, lineClamp: 1,
      }),
      UIText(`${firstSentences(n.text, 70)} — капитан «${n.ship}»`).style({ fontFamily: FONT, fontSize: 15, color: "#6a5a46", mt: 4, lineClamp: 2 }),
    ).style({ alignSelf: "stretch", justifyContent: "center", bgColor: "#f6f0de", px: 12, pt: 8, pb: 10, boxShadow: SHADOW })
  }

  // судовой журнал
  // не больше трёх строк времени и одна фраза капитана: лист читается с одного взгляда
  const { lines, lost } = logLines(log, s, 3)
  const row = (l: Line) =>
    UIRow(
      UIText(l.at).style({ fontFamily: FONT, fontSize: 16, fontWeight: W.medium, color: INK_BLUE, width: 40, flexShrink: 0 }),
      UIText(l.text).style({ fontFamily: FONT, fontSize: 16, color: l.ok ? (wrecked ? C.flare : C.amberInk) : C.ink, flexShrink: 1, lineClamp: 2 }),
    ).style({ minHeight: 22, alignItems: "center", borderBottomWidth: 1, borderColor: RULE })
  const page = UIColumn(
    UIText(`«${n.ship}»`).style({
      fontFamily: FONT, fontSize: 17, fontWeight: W.medium, color: C.amberInk,
      pb: 2, borderBottomWidth: 1, borderColor: RULE,
    }),
    ...lines.map(row),
    UIText(firstSentences(n.text, 70)).style({ fontFamily: FONT, fontSize: 16, color: C.ink, mt: 6, lineClamp: 2 }),
    UIText(signOf(n, s, seed)).style({ fontFamily: FONT, fontSize: 15, color: "#5a4632", alignSelf: "flex-end", lineClamp: 1 }),
  ).style({ flex: 1, minWidth: 0, pl: 14, pr: 10, pt: 8, pb: 8, borderRightWidth: 1, borderColor: "rgba(40,70,120,0.25)" })
  const map = UIImage(routeMap(log, lost, wrecked, `${n.ship}.${seed}`)).style({ width: 96, height: 120, flexShrink: 0, m: 4, objectFit: "fill" })
  return UIRow(page, map).style({ alignSelf: "stretch", bgColor: SHEET, boxShadow: SHADOW, alignItems: "center" })
}
