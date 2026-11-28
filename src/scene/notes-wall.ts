// Стена записок в фонарной комнате (#91): записки капитанов прошлых ночей копятся от ночи к ночи.
// На рассвете кнопка «на стену» (`ui/dawn.ts`) шлёт `pin` — записки этой ночи (`dawnNotes`) ложатся в
// сохранение (`core/save.ts`, ключ `mayak.notes-wall`) и на раму фонарной: заткнуты за латунный поручень,
// приклеены к стеклу над ними и висят на стойках переплёта — по краям окна, над нижней полосой кадра,
// гавань, луч и рукоять не закрыты. Новые записки влетают на место в начале следующей ночи (на
// рассвете камера снаружи). Все бумажки — одна сетка из четырёхугольников и одна текстура-атлас (Canvas):
// один draw, без света. Узлы добавляет сама (`this.scene.add`), `scene/world.ts` не трогает.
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
const VERSION = 1
/** Сколько записок держит стена (старые уходят) и сколько символов текста хранится. */
const MAX_NOTES = 16
const TEXT_MAX = 160
const SHIP_MAX = 24

/** Размер бумажки, м (пропорции ячейки атласа 3:4). */
const W = 0.22
const H = 0.293
/** Камера дальше от фонаря (по горизонтали) — снаружи, на проезде: бумажки прячутся вместе с рамой. */
const ROOM_WITHIN = 3

/** Атлас: 4×4 ячейки по 192×256. */
const COLS = 4
const CELL_W = 192
const CELL_H = 256

/** Геометрия комнаты — как `ROOM` в `world.ts` (высоты от `LAMP.y`): поручень на 0, радиус 2,78 от
 *  фонаря (широкое окно — грань z = −1,97), подоконник −0,44 (верх), стойки на углах ±45°. */
const RAIL_Z = LAMP.z - 2.78 * Math.SQRT1_2
const SILL_Z = LAMP.z - 3.12 * Math.SQRT1_2
const SILL_TOP = LAMP.y - 0.44

type Slot = { x: number; y: number; z: number; roll: number }

/** Места на раме по порядку заполнения: самые заметные — первыми. Все выше нижней полосы кадра (низ
 *  бумажки не ниже ~y 330 из 390): заткнуты за поручень (низ спрятан за ним), приклеены к стеклу над
 *  ними (только слева — справа гавань) и висят на стойках переплёта. Справа внизу — рукоять
 *  (`ui/crank.ts`): правее x 1,2 у поручня и ниже 0,9 на правой стойке не кладём; середину (|x| < 0,75)
 *  держим свободной — там гавань и из окна выходит луч. */
const tuck = (x: number): Slot => ({ x: LAMP.x + x, y: LAMP.y + 0.04 + H / 2 - 0.06, z: RAIL_Z - 0.04, roll: 0 })
const pane = (x: number): Slot => ({ x: LAMP.x + x, y: LAMP.y + 0.3 + H / 2, z: SILL_Z + 0.02, roll: 0 })
const post = (side: number, y: number): Slot => {
  const a = (side * 43 * Math.PI) / 180
  return { x: LAMP.x + 2.95 * Math.sin(a), y: LAMP.y + y, z: LAMP.z - 2.95 * Math.cos(a), roll: 0 }
}
const SLOTS: Slot[] = [
  tuck(-1.3), tuck(0.95), tuck(-1.0), post(-1, 0.45), tuck(-1.6), pane(-1.15), tuck(-0.75), post(1, 0.9),
  pane(-1.48), tuck(1.2), post(-1, 0.8), pane(-0.85), tuck(-1.9), post(1, 1.25), post(-1, 1.15), pane(-1.8),
]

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

/** Рисует записку `i` в её ячейку атласа: бумага, кнопка, «Чайка» крупно, текст мелко, номер ночи. */
const drawNote = (c: Canvas, i: number, n: WallNote): void => {
  const x0 = (i % COLS) * CELL_W
  const y0 = Math.floor(i / COLS) * CELL_H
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

type V = [number, number, number]
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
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
  private atlas = new Canvas(COLS * CELL_W, Math.ceil(MAX_NOTES / COLS) * CELL_H, { pixelRatio: 1 })
  private mesh: Mesh | null = null
  /** Время влёта (с от `night`), < 0 — не идёт. */
  private pop = -1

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
    evt("notes wall", "n=" + this.notes.length, "load")

    bus.on("pin", () => this.pin())
    bus.on("night", () => {
      evt("notes wall", "n=" + this.notes.length, "new=" + Math.max(0, this.notes.length - this.freshFrom))
      if (this.freshFrom < this.notes.length) this.pop = 0
    })
  }

  /** Записки этой ночи — на стену (один раз за рассвет). */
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
    evt("notes pinned", "n=" + this.notes.length, "added=" + added.length)
  }

  /** Перерисовать атлас целиком (≤ 16 ячеек — дёшево, и только на `pin`). */
  private paint(): void {
    const c = this.atlas
    c.reset()
    // фон рисуем всегда: пустая стена (пустой холст + нулевой четырёхугольник, см. `geometry`) роняла
    // desktop-хост (Filament PreconditionPanic); какое из двух — не разбирали, убраны оба
    c.fillStyle = "#cdb48a"
    c.fillRect(0, 0, c.width, c.height)
    this.notes.forEach((n, i) => drawNote(c, i, n))
    c.update()
  }

  /** Четырёхугольник на каждую записку; `k` — доля влёта для новых (1 — на месте). */
  private geometry(): Geometry {
    const count = Math.max(1, Math.min(this.notes.length, SLOTS.length))
    const pos = new Float32Array(count * 12)
    const nrm = new Float32Array(count * 12)
    const uv = new Float32Array(count * 8)
    const idx = new Uint16Array(count * 6)
    const cam = CAMERA.at as V
    const rowsTotal = Math.ceil(MAX_NOTES / COLS)
    for (let i = 0; i < count; i++) {
      const s = SLOTS[i]
      let k = 1
      if (i >= this.freshFrom) {
        const t = this.pop < 0 ? 0 : (this.pop - POP_DELAY - (i - this.freshFrom) * POP_STEP) / POP_TIME
        k = t <= 0 ? 0 : t >= 1 ? 1 : backOut(t)
      }
      if (this.notes.length === 0) k = 0
      const c: V = [s.x, s.y + (1 - Math.min(1, k)) * 0.25, s.z]
      // лицом к камере, лёгкий наклон по записке
      const n = norm(sub(cam, c))
      const r0 = norm(cross([0, 1, 0], n))
      const u0 = cross(n, r0)
      const roll = s.roll + (hash(i, 3) - 0.5) * 0.28 + (1 - Math.min(1, k)) * 0.6
      const cr = Math.cos(roll), sr = Math.sin(roll)
      const r: V = [r0[0] * cr + u0[0] * sr, r0[1] * cr + u0[1] * sr, r0[2] * cr + u0[2] * sr]
      const u: V = [u0[0] * cr - r0[0] * sr, u0[1] * cr - r0[1] * sr, u0[2] * cr - r0[2] * sr]
      // не ноль: нулевой четырёхугольник на пустой стене ронял desktop-хост (см. `paint`)
      const kk = Math.max(k, 0.002)
      const hw = (W / 2) * kk, hh = (H / 2) * kk
      const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      corners.forEach(([a, b], j) => {
        const o = i * 12 + j * 3
        for (let q = 0; q < 3; q++) {
          pos[o + q] = c[q] + r[q] * a * hw + u[q] * b * hh
          nrm[o + q] = n[q]
        }
      })
      // ячейка атласа: строка 0 — верх канваса (v = 1)
      const col = i % COLS, row = Math.floor(i / COLS)
      const u0v = col / COLS, u1v = (col + 1) / COLS
      const vTop = 1 - row / rowsTotal, vBot = 1 - (row + 1) / rowsTotal
      uv.set([u0v, vBot, u1v, vBot, u1v, vTop, u0v, vTop], i * 8)
      idx.set([0, 1, 2, 0, 2, 3].map((x) => x + i * 4), i * 6)
    }
    return new Geometry(pos, nrm, idx, uv)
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
    const end = POP_DELAY + (this.notes.length - this.freshFrom - 1) * POP_STEP + POP_TIME
    if (this.pop >= end) {
      this.pop = -1
      this.freshFrom = Infinity
      evt("notes wall", "settled", "n=" + this.notes.length)
    }
    this.reshape()
  }
}
