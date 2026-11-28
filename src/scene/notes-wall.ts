// Стена записок в фонарной комнате (#91, #149): записки капитанов прошлых ночей копятся от ночи к ночи.
// На рассвете кнопка «на стену» (`ui/dawn.ts`) шлёт `pin` — записки этой ночи (`dawnNotes`) ложатся в
// сохранение (`core/save.ts`, ключ `mayak.notes-wall`) и на раму фонарной. На раме — только `SHOWN`
// последних, по краям: заткнуты за латунный поручень по углам и висят на стойках переплёта; стекло над
// заливом свободно, гавань, луч и рукоять не закрыты. Старые ложатся в пачку на подоконнике слева —
// стопка чуть разъехавшихся листков, перевязанная бечёвкой, толщина растёт с числом записок. Новые
// записки влетают на место в начале следующей ночи (на рассвете камера снаружи). Бумажки и пачка — одна
// сетка из четырёхугольников и одна текстура-атлас (Canvas): один draw, без света. Узлы добавляет сама
// (`this.scene.add`), `scene/world.ts` не трогает.
import { Clock } from "../core/clock"
import { LAMP } from "../core/controls"
import { bus, evt } from "../core/events"
import { loadSave, writeSave } from "../core/save"
import { dawnNotes } from "../core/state"
import type { DawnNotes } from "../core/report"
import { CAMERA } from "./world"

/** Записка на стене. `night` — порядковый номер ночи, с которой её прикрепили (1, 2, …). */
export type WallNote = { ship: string; text: string; night: number }

const KEY = "mayak.notes-wall"
/** Формат тот же, что при 16 записках (#91): массив `WallNote` — старые сохранения грузятся как есть. */
const VERSION = 1
/** Сколько записок хранится (старые уходят), сколько видно на раме, сколько символов текста хранится. */
const MAX_NOTES = 40
const SHOWN = 5
const TEXT_MAX = 160
const SHIP_MAX = 24

/** Пачка: лист на `PILE_PER` записок, не больше `PILE_MAX` листов. */
const PILE_PER = 2
const PILE_MAX = 14

/** Размер бумажки, м (пропорции ячейки атласа 3:4). */
const W = 0.22
const H = 0.293
/** Камера дальше от фонаря (по горизонтали) — снаружи, на проезде: бумажки прячутся вместе с рамой. */
const ROOM_WITHIN = 3

/** Атлас: 4×2 ячейки по 192×256 — `SHOWN` записок на раме и ячейка пачки (`PILE_CELL`). */
const COLS = 4
const ROWS = 2
const CELL_W = 192
const CELL_H = 256
const PILE_CELL = 7

/** Геометрия комнаты — как `ROOM` в `world.ts` (высоты от `LAMP.y`): латунный поручень — брус 7×7 см,
 *  центр на 0 (верх +0,035), передняя грань широкого окна z = −1,97 (радиус угла 2,78); стекло этой грани
 *  z = −2,26; стойки на углах ±45° (радиус 3,2, латунная кромка изнутри ~3,08). Подоконник (−0,44) ниже
 *  нижнего края кадра — его в кадре нет. */
const RAIL_Z = LAMP.z - 2.78 * Math.SQRT1_2
const RAIL_HALF = 0.035
const RAIL_TOP = LAMP.y + RAIL_HALF

/** Место на раме. `lean` задан — записка заткнута: (x, y, z) — середина нижнего края, лист отклонён назад
 *  от вертикали на `lean` (рад), поворот — вокруг низа, поэтому лист уходит только назад, к стеклу, и брус
 *  его не режет. Без `lean` — (x, y, z) — центр, лист лицом к камере. */
type Slot = { x: number; y: number; z: number; lean?: number }

/** Места на раме: только края, ни одно не пересекает раму (#149). Заткнуты за поручень: низ листа — за
 *  задней гранью бруса с зазором 3 см и на 3,5 см ниже его верха (брус закрывает низ от камеры), верх
 *  отклонён к стеклу на 30° — до стекла остаётся ~8 см. На стойках: у кромки стойки, на радиусе 2,65 —
 *  перед латунью стойки и стеклом на ≥ 7 см и с наклоном к камере, и поворотом; левая нижняя — на 7 см выше самой высокой пачки. Справа внизу — рукоять
 *  (`ui/crank.ts`): у поручня не правее x 1,0, на правой стойке — только высоко; середину (|x| < 0,9) и
 *  стекло над заливом держим свободными — гавань и луч. Записка `i` занимает место `i % SHOWN` — пока
 *  видна, не переезжает; новая встаёт на место ушедшей в пачку. */
const tuck = (x: number): Slot => ({ x: LAMP.x + x, y: LAMP.y, z: RAIL_Z - RAIL_HALF - 0.03, lean: 0.52 })
const post = (side: number, y: number): Slot => {
  const a = (side * 40 * Math.PI) / 180
  return { x: LAMP.x + 2.65 * Math.sin(a), y: LAMP.y + y, z: LAMP.z - 2.65 * Math.cos(a) }
}
const SLOTS: Slot[] = [tuck(-1.0), tuck(1.0), post(-1, 0.5), post(1, 0.88), post(-1, 0.88)]

/** Пачка слева, между стойкой и заткнутой запиской: центр низа, поворот (рад), полуразмеры листа (длинная
 *  сторона по x), толщина листа, разброс листов. Лежит на латунном поручне — нижняя грань ровно на его
 *  верхней плоскости (в кадре поручень и есть подоконник: настоящий ниже нижнего края кадра). Края
 *  (x −1,72…−1,38) — в 25 см от угла поручня и в 27 см от записки `tuck(-1.0)`. */
const PILE = { x: LAMP.x - 1.55, y: RAIL_TOP, z: RAIL_Z, yaw: 0.1, hx: 0.15, hz: 0.1, sheet: 0.016, dx: 0.024, dz: 0.016, dyaw: 0.1 }

/** Детерминированный «случай» 0…1 по номеру записки и соли — раскладка одна и та же кадр в кадр. */
const hash = (i: number, salt: number): number => {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 12
  return (h >>> 0) / 4294967296
}

const isWall = (x: unknown): x is WallNote[] =>
  Array.isArray(x) &&
  x.every(
    (n) =>
      typeof n === "object" && n !== null &&
      typeof (n as WallNote).ship === "string" &&
      typeof (n as WallNote).text === "string" &&
      typeof (n as WallNote).night === "number",
  )

/** Бумага: тёплые оттенки, чуть разные у каждой записки. */
const PAPERS = ["#f6e7c8", "#f3dfb8", "#efe4cf", "#f8ecd2", "#ead6b0"]
const INK = "#2b2a3a"
const RED = "#9a4a14"
/** Пачка: верх листа, торцы двух оттенков (листы читаются слоями), бечёвка. */
const PILE_TOP = "#f1dfbb"
const PILE_EDGE = ["#e6d2a8", "#cdb38a"]
const TWINE = "#5a3a22"

/** Шрифт записок — Yanone Kaffeesatz, как во всём UI (`ui/theme.ts`, `FONT`; области не импортируют друг
 *  друга — макрос `font()` с тем же файлом даёт то же имя семейства). Текст Canvas'а запекается один раз:
 *  атлас перерисовывается, когда начертания загружены (`fontsReady`, см. `paint` в `onAttach`). */
const WALL_FONT = font("../../assets/fonts/yanone-400.ttf")
const fontsReady = (): Promise<unknown> =>
  Promise.all([
    registerFont(WALL_FONT, asset("../../assets/fonts/yanone-400.ttf"), { weight: 400 }),
    registerFont(WALL_FONT, asset("../../assets/fonts/yanone-700.ttf"), { weight: 700 }),
  ]).catch(() => undefined)

/** Перенос текста по словам в ширину `max`, не больше `lines` строк (последняя с «…»). */
const wrap = (c: Canvas, text: string, max: number, lines: number): string[] => {
  const out: string[] = []
  let line = ""
  for (const word of text.split(/\s+/)) {
    const next = line ? line + " " + word : word
    if (c.measureText(next).width <= max || !line) {
      line = next
      continue
    }
    out.push(line)
    line = word
    if (out.length === lines) break
  }
  if (out.length < lines && line) out.push(line)
  else if (out.length === lines) out[lines - 1] = out[lines - 1].replace(/\s*\S*$/, "…")
  return out
}

/** Рисует записку `i` (номер в сохранении) в ячейку атласа `cell`: бумага, кнопка, «Чайка» крупно,
 *  текст мелко, номер ночи. */
const drawNote = (c: Canvas, cell: number, i: number, n: WallNote): void => {
  const x0 = (cell % COLS) * CELL_W
  const y0 = Math.floor(cell / COLS) * CELL_H
  c.fillStyle = "#cdb48a"
  c.fillRect(x0, y0, CELL_W, CELL_H)
  c.fillStyle = PAPERS[Math.floor(hash(i, n.night) * PAPERS.length)]
  c.fillRect(x0 + 4, y0 + 4, CELL_W - 8, CELL_H - 8)
  // кнопка-гвоздик сверху
  c.fillStyle = RED
  c.beginPath()
  c.arc(x0 + CELL_W / 2, y0 + 20, 9, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = INK
  c.textAlign = "center"
  c.font = `700 30px ${WALL_FONT}`
  c.fillText(`«${n.ship}»`, x0 + CELL_W / 2, y0 + 62, CELL_W - 20)
  c.textAlign = "left"
  c.font = `400 20px ${WALL_FONT}`
  const lines = wrap(c, n.text, CELL_W - 28, 7)
  lines.forEach((l, k) => c.fillText(l, x0 + 14, y0 + 92 + k * 21))
  c.fillStyle = RED
  c.textAlign = "right"
  c.font = `400 17px ${WALL_FONT}`
  c.fillText(`ночь ${n.night}`, x0 + CELL_W - 14, y0 + CELL_H - 14)
}

/** Ячейка пачки: полосы по высоте — верх листа (с парой строк чернилами), два торца, бечёвка. */
const PILE_BANDS = { top: [0, 150], edge0: [160, 190], edge1: [196, 226], twine: [232, 256] } as const
const drawPile = (c: Canvas): void => {
  const x0 = (PILE_CELL % COLS) * CELL_W
  const y0 = Math.floor(PILE_CELL / COLS) * CELL_H
  const band = (b: readonly [number, number], color: string): void => {
    c.fillStyle = color
    c.fillRect(x0, y0 + b[0], CELL_W, b[1] - b[0])
  }
  band(PILE_BANDS.top, PILE_TOP)
  c.fillStyle = "#b9a27c"
  for (let k = 0; k < 5; k++) c.fillRect(x0 + 30, y0 + 40 + k * 20, k === 4 ? 70 : 130, 4)
  band(PILE_BANDS.edge0, PILE_EDGE[0])
  band(PILE_BANDS.edge1, PILE_EDGE[1])
  band(PILE_BANDS.twine, TWINE)
}

type V = [number, number, number]
type UvRect = [number, number, number, number]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** UV ячейки атласа (строка 0 — верх канваса, v = 1); `band` — полоса по высоте ячейки в пикселях. */
const cellUv = (cell: number, band?: readonly [number, number]): UvRect => {
  const col = cell % COLS, row = Math.floor(cell / COLS)
  const py0 = row * CELL_H + (band ? band[0] + 2 : 0)
  const py1 = row * CELL_H + (band ? band[1] - 2 : CELL_H)
  const ins = band ? 2 : 0
  return [
    (col * CELL_W + ins) / (COLS * CELL_W), 1 - py1 / (ROWS * CELL_H),
    ((col + 1) * CELL_W - ins) / (COLS * CELL_W), 1 - py0 / (ROWS * CELL_H),
  ]
}

/** Собирает четырёхугольники сетки. */
class Quads {
  pos: number[] = []
  nrm: number[] = []
  uv: number[] = []
  idx: number[] = []
  /** Углы по кругу: низ-лево, низ-право, верх-право, верх-лево (как UV-прямоугольник). */
  add(a: V, b: V, c: V, d: V, n: V, r: UvRect): void {
    const base = this.pos.length / 3
    for (const p of [a, b, c, d]) {
      this.pos.push(p[0], p[1], p[2])
      this.nrm.push(n[0], n[1], n[2])
    }
    this.uv.push(r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3])
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  geometry(): Geometry {
    return new Geometry(new Float32Array(this.pos), new Float32Array(this.nrm), new Uint16Array(this.idx), new Float32Array(this.uv))
  }
}

/** Брусок, лежащий плашмя: центр низа `c`, поворот `yaw` вокруг y, полуразмеры `hx`/`hz`, высота `h`.
 *  Верх и четыре торца (низ не виден). `topUv`/`sideUv` — UV граней. */
const slab = (q: Quads, c: V, yaw: number, hx: number, hz: number, h: number, topUv: UvRect, sideUv: UvRect): void => {
  const cs = Math.cos(yaw), sn = Math.sin(yaw)
  const at = (x: number, z: number, y: number): V => [c[0] + x * cs + z * sn, c[1] + y, c[2] - x * sn + z * cs]
  const corners: [number, number][] = [[-hx, hz], [hx, hz], [hx, -hz], [-hx, -hz]]
  const [p0, p1, p2, p3] = corners.map(([x, z]) => at(x, z, h))
  q.add(p0, p1, p2, p3, [0, 1, 0], topUv)
  for (let k = 0; k < 4; k++) {
    const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4]
    q.add(at(ax, az, 0), at(bx, bz, 0), at(bx, bz, h), at(ax, az, h), [0, 0, 1], sideUv)
  }
}

/** Влёт новой записки: 0 → 1 с лёгким перехлёстом. */
const backOut = (t: number): number => {
  const k = 1.7
  const u = t - 1
  return 1 + (k + 1) * u * u * u + k * u * u
}

/** Задержка до начала влёта новых записок после `night` и шаг между ними, с. */
const POP_DELAY = 0.8
const POP_STEP = 0.3
const POP_TIME = 0.55

export class NotesWall extends System<"notesWall"> {
  static after = [Clock]
  private notes: WallNote[] = []
  /** С какой записки начинаются ещё не показанные в комнате (влетят в начале ночи). */
  private freshFrom = Infinity
  private pinnedFrom: DawnNotes | null = null
  private atlas = new Canvas(COLS * CELL_W, ROWS * CELL_H, { pixelRatio: 1 })
  private mesh: Mesh | null = null
  /** Время влёта (с от `night`), < 0 — не идёт. */
  private pop = -1

  /** Первая записка, видная на раме; до неё — в пачке. */
  private get shownFrom(): number {
    return Math.max(0, this.notes.length - SHOWN)
  }

  /** Листов в пачке: лист на `PILE_PER` записок, не больше `PILE_MAX`. */
  private get sheets(): number {
    return Math.min(PILE_MAX, Math.ceil(this.shownFrom / PILE_PER))
  }

  /** «shown=… pile=…» для логов: на раме и в пачке (записок). */
  private split(): string {
    return `shown=${this.notes.length - this.shownFrom} pile=${this.shownFrom}`
  }

  protected onAttach(): void {
    this.notes = (loadSave(KEY, VERSION, isWall) ?? []).slice(-MAX_NOTES)
    this.paint()
    this.mesh = Mesh.from(this.geometry(), {
      name: "notes-wall",
      material: Material.unlit({ map: this.atlas, color: "#e8d6b6", doubleSided: true }),
      castShadows: false,
    })
    this.mesh.visible = this.notes.length > 0
    this.scene.add(this.mesh)
    // начертания Yanone загружены — перерисовать атлас (первый `paint` мог запечь запасной шрифт)
    fontsReady().then(() => {
      if (this.notes.length > 0) this.paint()
    })
    evt("notes wall", "n=" + this.notes.length, "load", this.split(), "sheets=" + this.sheets)

    bus.on("pin", () => this.pin())
    bus.on("night", () => {
      evt("notes wall", "n=" + this.notes.length, "new=" + Math.max(0, this.notes.length - this.freshFrom))
      if (this.freshFrom < this.notes.length) this.pop = 0
    })
  }

  /** Записки этой ночи — на стену (один раз за рассвет). Вытесненные с рамы — в пачку сразу (камера
   *  на рассвете снаружи, перекладку не видно), новые влетят в начале ночи. */
  private pin(): void {
    const d = dawnNotes.value
    if (!d || d === this.pinnedFrom || d.notes.length === 0) return
    this.pinnedFrom = d
    const night = this.notes.reduce((m, n) => Math.max(m, n.night), 0) + 1
    const added = d.notes.map((x) => ({ ship: x.ship.slice(0, SHIP_MAX), text: x.text.slice(0, TEXT_MAX), night }))
    const all = [...this.notes, ...added]
    this.notes = all.slice(-MAX_NOTES)
    this.freshFrom = Math.max(0, Math.min(this.freshFrom - (all.length - this.notes.length), this.notes.length - added.length))
    writeSave(KEY, VERSION, this.notes)
    this.paint()
    this.reshape()
    evt("notes pinned", "n=" + this.notes.length, "added=" + added.length, this.split(), "sheets=" + this.sheets)
  }

  /** Перерисовать атлас целиком (≤ 5 записок и пачка — дёшево, и только на `pin`). */
  private paint(): void {
    const c = this.atlas
    c.reset()
    // фон рисуем всегда: пустая стена (пустой холст + нулевой четырёхугольник, см. `geometry`) роняла
    // desktop-хост (Filament PreconditionPanic); какое из двух — не разбирали, убраны оба
    c.fillStyle = "#cdb48a"
    c.fillRect(0, 0, c.width, c.height)
    for (let i = this.shownFrom; i < this.notes.length; i++) drawNote(c, i % SHOWN, i, this.notes[i])
    drawPile(c)
    c.update()
  }

  /** Четырёхугольник на каждую видную записку (`k` — доля влёта для новых, 1 — на месте) и пачка. */
  private geometry(): Geometry {
    const q = new Quads()
    const cam = CAMERA.at as V
    const from = this.shownFrom
    const freshVisible = Math.max(this.freshFrom, from)
    for (let i = from; i < Math.max(from + 1, this.notes.length); i++) {
      const s = SLOTS[i % SHOWN]
      let k = 1
      if (i >= this.freshFrom) {
        const t = this.pop < 0 ? 0 : (this.pop - POP_DELAY - (i - freshVisible) * POP_STEP) / POP_TIME
        k = t <= 0 ? 0 : t >= 1 ? 1 : backOut(t)
      }
      if (this.notes.length === 0) k = 0
      const c: V = [s.x, s.y + (1 - Math.min(1, k)) * 0.25, s.z]
      // заткнутая — вертикально по x, отклонена назад на `lean`; на стойке — лицом к камере
      let n: V, r0: V, u0: V
      if (s.lean !== undefined) {
        r0 = [1, 0, 0]
        u0 = [0, Math.cos(s.lean), -Math.sin(s.lean)]
        n = cross(r0, u0)
      } else {
        n = norm(sub(cam, c))
        r0 = norm(cross([0, 1, 0], n))
        u0 = cross(n, r0)
      }
      // лёгкий наклон в плоскости листа по записке
      const roll = (hash(i, 3) - 0.5) * 0.28 + (1 - Math.min(1, k)) * 0.6
      const cr = Math.cos(roll), sr = Math.sin(roll)
      const r: V = [r0[0] * cr + u0[0] * sr, r0[1] * cr + u0[1] * sr, r0[2] * cr + u0[2] * sr]
      const u: V = [u0[0] * cr - r0[0] * sr, u0[1] * cr - r0[1] * sr, u0[2] * cr - r0[2] * sr]
      // не ноль: нулевой четырёхугольник на пустой стене ронял desktop-хост (см. `paint`)
      const kk = Math.max(k, 0.002)
      const hw = (W / 2) * kk, hh = (H / 2) * kk
      // заткнутая поворачивается вокруг середины низа (`c` — низ), на стойке — вокруг центра
      const b0 = s.lean !== undefined ? 1 : 0
      const at = (a: number, b: number): V => [0, 1, 2].map((j) => c[j] + r[j] * a * hw + u[j] * (b + b0) * hh) as V
      q.add(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), n, cellUv(i % SHOWN))
    }
    this.pile(q)
    return q.geometry()
  }

  /** Пачка на поручне: листы-бруски чуть вразнобой (сдвиг и поворот по `hash(лист)`), сверху крест
   *  бечёвки по верхнему листу и вниз по торцам до поручня, узелок. Нижний лист — ровно на верхней
   *  плоскости поручня. Бечёвка нигде не совпадает с листами по плоскости (без z-fighting): верх — на 4 мм
   *  над верхним листом, торцы — на 6 мм снаружи самого выступающего листа. */
  private pile(q: Quads): void {
    const count = this.sheets
    if (count === 0) return
    const P = PILE
    const top = cellUv(PILE_CELL, PILE_BANDS.top)
    const edges = [cellUv(PILE_CELL, PILE_BANDS.edge0), cellUv(PILE_CELL, PILE_BANDS.edge1)]
    const twine = cellUv(PILE_CELL, PILE_BANDS.twine)
    for (let k = 0; k < count; k++) {
      const dx = (hash(k, 11) - 0.5) * P.dx, dz = (hash(k, 12) - 0.5) * P.dz
      const yaw = P.yaw + (hash(k, 13) - 0.5) * P.dyaw
      slab(q, [P.x + dx, P.y + k * P.sheet, P.z + dz], yaw, P.hx, P.hz, P.sheet, top, edges[k % 2])
    }
    // самый выступающий лист в осях пачки: сдвиг + угол листа, повёрнутого на ±dyaw/2
    const sy = Math.sin(P.dyaw / 2)
    const ex = P.hx + P.hz * sy + Math.hypot(P.dx, P.dz) / 2
    const ez = P.hz + P.hx * sy + Math.hypot(P.dx, P.dz) / 2
    const out = 0.006
    const h = count * P.sheet + 0.004
    const tw = 0.008
    slab(q, [P.x, P.y, P.z], P.yaw, tw, ez + out, h, twine, twine)
    slab(q, [P.x, P.y, P.z], P.yaw, ex + out, tw, h, twine, twine)
    // узелок посередине, на бечёвке
    slab(q, [P.x, P.y + h, P.z], P.yaw + 0.6, 0.018, 0.014, 0.008, twine, twine)
  }

  private reshape(): void {
    if (!this.mesh) return
    this.mesh.setGeometry(this.geometry())
  }

  update(realDt: number): void {
    const m = this.mesh
    if (!m || this.notes.length === 0) return
    // снаружи (проезд вступления, пролёт рассвета) рамы нет — и бумажек нет
    // скалярные геттеры — без Vec3 на кадр (`camera.position` создаёт новый)
    const cam = this.scene.camera
    const inside = Math.hypot(cam.x - LAMP.x, cam.z - LAMP.z) < ROOM_WITHIN
    if (m.visible !== inside) m.visible = inside
    if (this.pop < 0) return
    this.pop += realDt
    const end = POP_DELAY + (this.notes.length - Math.max(this.freshFrom, this.shownFrom) - 1) * POP_STEP + POP_TIME
    if (this.pop >= end) {
      this.pop = -1
      this.freshFrom = Infinity
      evt("notes wall", "settled", "n=" + this.notes.length, this.split())
    }
    this.reshape()
  }
}
